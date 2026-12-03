#!/usr/bin/env python3
"""Inventory a repository for the arch-diagram skill.

Finds infrastructure-as-code, container and deployment files, dependency
manifests, cloud SDK and database clients, environment variable names, HTTP and
UI routes, event handlers and existing architecture docs. Prints a short summary
and writes the full inventory as JSON.

It reads only file text, never runs tools and never reads .env values (only the
names of variables referenced in code or in *.example files).

Usage: python3 scan.py <repo> [-o scan.json]
"""
import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ICON_MAP = json.load(open(os.path.join(HERE, "..", "assets", "icon-map.json")))

SKIP_DIRS = {".git", "node_modules", "target", "dist", "build", ".next", ".nuxt", ".svelte-kit", ".terraform", "vendor",
             "venv", ".venv", "env", "__pycache__", ".pytest_cache", ".mypy_cache", "coverage", ".idea", ".vscode",
             "cdk.out", ".serverless", ".aws-sam", "Pods", ".gradle", "bin", "obj", ".cache", ".turbo", "out",
             "architecture-diagram"}
CODE_EXT = {".rs", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".java", ".kt", ".cs", ".rb", ".php", ".scala", ".ex", ".exs", ".swift"}
MAX_FILE = 1_500_000
CAP = 400  # max entries per list in the output


def walk(root):
    for d, dirs, files in os.walk(root):
        dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS and not x.startswith(".") or x in {".github", ".circleci", ".gitlab"})
        for f in sorted(files):
            p = os.path.join(d, f)
            try:
                if os.path.getsize(p) > MAX_FILE:
                    continue
            except OSError:
                continue
            yield p


def read(p):
    try:
        with open(p, encoding="utf-8", errors="replace") as fh:
            return fh.read()
    except OSError:
        return ""


def lineno(text, idx):
    return text.count("\n", 0, idx) + 1


def rel(root, p):
    return os.path.relpath(p, root)


def classify(kind_key, section):
    e = ICON_MAP.get(section, {}).get(kind_key)
    if section == "cloudformation" and e:
        e = ICON_MAP["terraform"].get(e)
    return e or {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("repo")
    ap.add_argument("-o", "--out", help="write the full JSON here (default: stdout only summary)")
    args = ap.parse_args()
    root = os.path.abspath(args.repo)

    inv = {
        "repo": root, "terraform": [], "terraform_modules": [], "cloudformation": [], "cdk": [], "pulumi": [],
        "serverless": [], "kubernetes": [], "helm_charts": [], "compose_services": [], "dockerfiles": [],
        "manifests": [], "packages_matched": [], "sdk_calls": [], "env_vars": [], "http_routes": [],
        "ui_routes": [], "event_handlers": [], "docs": [], "ci": [],
        "schema_sources": [], "data_usage": [],
    }
    env_names = defaultdict(set)

    for p in walk(root):
        r = rel(root, p)
        name = os.path.basename(p)
        ext = os.path.splitext(p)[1].lower()
        low = r.lower()

        # ---- schema files for data models
        if name == "schema.prisma" or name == "schema.rb" or ext in (".sql", ".cypher", ".cql", ".graphql", ".avsc", ".proto"):
            t = read(p)
            kinds = []
            if re.search(r"\bCREATE\s+TABLE\b", t, re.I): kinds.append("sql tables")
            if re.search(r"^model\s+\w+\s*\{", t, re.M): kinds.append("prisma models")
            if re.search(r"CREATE\s+(CONSTRAINT|INDEX)|MERGE\s*\(|CREATE\s*\(", t): kinds.append("graph labels")
            if ext in (".graphql", ".avsc", ".proto"): kinds.append(ext[1:] + " types")
            if name == "schema.rb": kinds.append("rails schema")
            if kinds:
                inv["schema_sources"].append({"file": r, "kinds": kinds, "lines": t.count("\n") + 1})

        # ---- docs
        if ext in (".md", ".mdx", ".adoc", ".rst"):
            if re.search(r"(^|/)(docs?|documentation|adrs?|architecture|design|rfcs?)(/|$)", low) or name.lower().startswith(("readme", "architecture")):
                inv["docs"].append(r)
            continue

        # ---- CI
        if low.startswith((".github/workflows/", ".circleci/", ".gitlab-ci")) or name in ("Jenkinsfile", "buildspec.yml", "cloudbuild.yaml", "azure-pipelines.yml"):
            inv["ci"].append(r)

        if name.startswith("Dockerfile") or name.endswith(".dockerfile"):
            t = read(p)
            m = re.findall(r"^FROM\s+(\S+)", t, re.M)
            inv["dockerfiles"].append({"file": r, "from": m})
            continue

        text = None

        # ---- Terraform
        if ext == ".tf":
            text = read(p)
            for m in re.finditer(r'^\s*resource\s+"([\w-]+)"\s+"([\w-]+)"', text, re.M):
                e = classify(m.group(1), "terraform")
                inv["terraform"].append({"type": m.group(1), "name": m.group(2), "file": r, "line": lineno(text, m.start()),
                                         "role": e.get("role", "unknown"), "layer": e.get("layer"), "icon": e.get("icon")})
            for m in re.finditer(r'^\s*module\s+"([\w-]+)"\s*\{[^}]*?source\s*=\s*"([^"]+)"', text, re.M | re.S):
                inv["terraform_modules"].append({"name": m.group(1), "source": m.group(2), "file": r, "line": lineno(text, m.start())})
            for m in re.finditer(r'environment\s*\{\s*variables\s*=\s*\{([^}]*)\}', text, re.S):
                for k in re.findall(r'^\s*([A-Z][A-Z0-9_]+)\s*=', m.group(1), re.M):
                    env_names[k].add(r)
            continue

        if ext in (".yml", ".yaml", ".json", ".template"):
            text = read(p)
            # ---- CloudFormation / SAM
            if "AWSTemplateFormatVersion" in text or "AWS::Serverless" in text or re.search(r"Type:\s*['\"]?AWS::", text):
                for m in re.finditer(r'(?:Type|"Type")\s*:\s*["\']?(AWS::[\w:]+|Custom::\w+)', text):
                    e = classify(m.group(1), "cloudformation")
                    inv["cloudformation"].append({"type": m.group(1), "file": r, "line": lineno(text, m.start()), "role": e.get("role", "unknown"), "layer": e.get("layer"), "icon": e.get("icon")})
            # ---- serverless framework
            if name.startswith("serverless.") and ext in (".yml", ".yaml"):
                fns = re.findall(r"^  ([\w-]+):\s*\n\s+handler:", text, re.M)
                events = re.findall(r"^\s+- (http|httpApi|sqs|sns|s3|schedule|stream|eventBridge|websocket|cloudwatchEvent)\b", text, re.M)
                inv["serverless"].append({"file": r, "functions": fns, "event_types": dict(Counter(events))})
            # ---- Kubernetes
            if ext in (".yml", ".yaml") and re.search(r"^apiVersion:", text, re.M) and re.search(r"^kind:", text, re.M):
                for doc in re.split(r"^---\s*$", text, flags=re.M):
                    k = re.search(r"^kind:\s*(\w+)", doc, re.M)
                    n = re.search(r"^metadata:\s*\n(?:\s+.*\n)*?\s+name:\s*['\"]?([\w.-]+)", doc, re.M)
                    imgs = re.findall(r"^\s+image:\s*['\"]?([^\s'\"]+)", doc, re.M)
                    if k:
                        e = classify(k.group(1), "kubernetes")
                        inv["kubernetes"].append({"kind": k.group(1), "name": n.group(1) if n else None, "file": r, "images": imgs, "role": e.get("role", "unknown"), "layer": e.get("layer")})
            if name == "Chart.yaml":
                inv["helm_charts"].append(r)
            # ---- docker compose
            if re.match(r"(docker-)?compose(\.[\w-]+)?\.ya?ml$", name):
                m = re.search(r"^services:\s*\n((?:[ \t]+.*\n|\s*\n)*)", text + "\n", re.M)
                if m:
                    block = m.group(1)
                    for sm in re.finditer(r"^  ([\w.-]+):\s*\n((?:    .*\n|\s*\n)*)", block, re.M):
                        body = sm.group(2)
                        img = re.search(r"^\s+image:\s*['\"]?([^\s'\"]+)", body, re.M)
                        build = re.search(r"^\s+build:", body, re.M)
                        ports = re.findall(r"^\s+- ['\"]?(\d+:\d+)", body, re.M)
                        deps = re.findall(r"^\s+- ([\w.-]+)\s*$", body.split("depends_on:")[1], re.M) if "depends_on:" in body else []
                        icon = None
                        if img:
                            base = img.group(1).split("/")[-1].split(":")[0].lower()
                            for k2, e2 in ICON_MAP["images"].items():
                                if k2 in base:
                                    icon = e2.get("icon"); break
                        inv["compose_services"].append({"service": sm.group(1), "file": r, "image": img.group(1) if img else None, "build": bool(build), "ports": ports, "depends_on": deps[:10], "icon": icon})
            if name == "package.json":
                manifest_packages(inv, r, text, "npm")
            continue

        # ---- dependency manifests
        if name in ("Cargo.toml", "pyproject.toml", "go.mod", "Gemfile", "pom.xml", "build.gradle", "build.gradle.kts") or name.startswith("requirements") and ext == ".txt" or name.endswith(".csproj"):
            manifest_packages(inv, r, read(p), name)
            continue
        if name in (".env.example", ".env.sample", ".env.template", "example.env", ".env.dist"):
            for k in re.findall(r"^\s*([A-Z][A-Z0-9_]+)\s*=", read(p), re.M):
                env_names[k].add(r)
            continue

        # ---- code
        if ext in CODE_EXT:
            text = read(p)
            code_scan(inv, r, text, env_names)
            # CDK / Pulumi constructs
            if "aws-cdk-lib" in text or "from aws_cdk" in text or "import * as cdk" in text:
                for m in re.finditer(r"new\s+(\w+)\.(\w+)\(\s*this\s*,\s*['\"]([\w-]+)", text):
                    inv["cdk"].append({"construct": m.group(1) + "." + m.group(2), "id": m.group(3), "file": r, "line": lineno(text, m.start())})
                for m in re.finditer(r"(\w+)\.(\w+)\(\s*self\s*,\s*['\"]([\w-]+)", text):
                    if m.group(1).startswith(("_", "aws_")) or m.group(1) in ("lambda_", "s3", "sqs", "sns", "dynamodb", "apigw", "ec2", "ecs", "rds", "events", "targets"):
                        inv["cdk"].append({"construct": m.group(1) + "." + m.group(2), "id": m.group(3), "file": r, "line": lineno(text, m.start())})
            if "@pulumi/" in text or "import pulumi" in text:
                for m in re.finditer(r"new\s+(aws|gcp|azure|azure_native|k8s|kubernetes)\.([\w.]+)\(\s*['\"]([\w-]+)", text):
                    inv["pulumi"].append({"resource": m.group(1) + "." + m.group(2), "name": m.group(3), "file": r, "line": lineno(text, m.start())})
                for m in re.finditer(r"(aws|gcp|azure_native)\.([\w.]+)\(\s*['\"]([\w-]+)", text):
                    inv["pulumi"].append({"resource": m.group(1) + "." + m.group(2), "name": m.group(3), "file": r, "line": lineno(text, m.start())})

    inv["env_vars"] = [{"name": k, "files": sorted(v)[:5]} for k, v in sorted(env_names.items())]
    for k in ("http_routes", "ui_routes", "event_handlers", "sdk_calls"):
        if len(inv[k]) > CAP:
            inv[k + "_truncated"] = len(inv[k])
            inv[k] = inv[k][:CAP]

    summary(inv)
    if args.out:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        with open(args.out, "w") as fh:
            json.dump(inv, fh, indent=1)
        print("\nfull inventory written to", args.out)


PKG_ALIASES = {}


def manifest_packages(inv, r, text, kind):
    names = set()
    if kind == "npm":
        try:
            j = json.loads(text)
            for sec in ("dependencies", "devDependencies", "peerDependencies"):
                names.update((j.get(sec) or {}).keys())
        except ValueError:
            pass
    elif kind == "Cargo.toml":
        for sec in re.finditer(r"^\[(?:workspace\.)?(?:dev-)?dependencies\]\s*\n(.*?)(?=^\[|\Z)", text, re.M | re.S):
            names.update(re.findall(r"^([\w-]+)\s*=", sec.group(1), re.M))
    elif kind == "go.mod":
        names.update(re.findall(r"^\s*([\w./-]+)\s+v\d", text, re.M))
    elif kind.startswith("requirements"):
        names.update(m.lower() for m in re.findall(r"^\s*([A-Za-z0-9_.-]+)", text, re.M))
    elif kind == "pyproject.toml":
        names.update(m.lower() for m in re.findall(r'["\']([A-Za-z0-9_.-]+)\s*(?:[<>=~!\[;]|["\'])', text))
    else:
        names.update(re.findall(r"(?:artifactId>|gem\s+['\"]|implementation\s+['\"][\w.-]+:)([\w.-]+)", text))
    names = sorted(names)
    inv["manifests"].append({"file": r, "kind": kind, "count": len(names)})
    pk = ICON_MAP["packages"]
    for n in names:
        hit = pk.get(n) or pk.get(n.lower())
        if not hit and "/" in n:  # go modules: github.com/foo/bar
            hit = pk.get(n.rsplit("/", 1)[-1])
        if hit:
            inv["packages_matched"].append({"package": n, "manifest": r, "label": hit.get("label"), "icon": hit.get("icon"), "layer": hit.get("layer")})
        elif re.match(r"(aws-sdk-|@aws-sdk/client-|@google-cloud/|google-cloud-|@azure/|azure-)", n):
            inv["packages_matched"].append({"package": n, "manifest": r, "label": None, "icon": None, "layer": None, "note": "cloud SDK client with no icon-map entry: search icons with scripts/icons.py"})


ENV_PATTERNS = [
    r'env::var\(\s*"([A-Z][A-Z0-9_]+)"', r'std::env::var\(\s*"([A-Z][A-Z0-9_]+)"', r'process\.env\.([A-Z][A-Z0-9_]+)',
    r'process\.env\[\s*["\']([A-Z][A-Z0-9_]+)', r'import\.meta\.env\.([A-Z][A-Z0-9_]+)', r'os\.environ(?:\.get)?\(?\[?\s*["\']([A-Z][A-Z0-9_]+)',
    r'os\.getenv\(\s*["\']([A-Z][A-Z0-9_]+)', r'os\.Getenv\(\s*"([A-Z][A-Z0-9_]+)"', r'Environment\.GetEnvironmentVariable\(\s*"([A-Z][A-Z0-9_]+)"',
    r'ENV\[\s*["\']([A-Z][A-Z0-9_]+)',
]
ROUTE_PATTERNS = [
    ("axum", r'\.route\(\s*"([^"]+)"\s*,\s*([\w:]+)\(([\w:]+)'),
    ("actix/rocket", r'#\[(get|post|put|patch|delete)\("([^"]+)"'),
    ("express", r'\b(?:app|router|server|api)\.(get|post|put|patch|delete|all)\(\s*[\'"`]([^\'"`]+)'),
    ("fastapi/flask", r'@\w+\.(get|post|put|patch|delete|route)\(\s*["\']([^"\']+)'),
    ("spring", r'@(Get|Post|Put|Patch|Delete|Request)Mapping\(\s*(?:value\s*=\s*)?"([^"]+)"'),
    ("go", r'\.(HandleFunc|Handle|GET|POST|PUT|PATCH|DELETE)\(\s*"([^"]+)"'),
    ("nest", r'@(Get|Post|Put|Patch|Delete)\(\s*[\'"]([^\'"]*)'),
]
UI_PATTERNS = [
    r'<Route\s+[^>]*path=["\']([^"\']+)', r'\bpath:\s*["\'](/[^"\']*)["\']', r'createFileRoute\(\s*["\']([^"\']+)',
]
EVENT_PATTERNS = [
    ("aws lambda", r'lambda_runtime|aws_lambda_events|def\s+(?:lambda_)?handler\s*\(\s*event|exports\.handler\s*=|export\s+(?:const|async function)\s+handler'),
    ("queue consumer", r'\b(?:SqsEvent|SQSEvent|SNSEvent|EventBridgeEvent|CloudWatchEvent|S3Event|ScheduledEvent|SesEvent)\b'),
    ("message subscriber", r'\.(?:subscribe|consume|on_message|add_listener)\(|@(?:KafkaListener|RabbitListener|SqsListener|EventPattern|MessagePattern)\b|@app\.task|@shared_task'),
    ("event publish", r'put_events|PutEvents|\.publish\(|send_message\(|SendMessage|sendMessage\(|\.emit\(\s*["\']'),
]
SDK_CALL_PATTERNS = [
    ("boto3", r'boto3\.(?:client|resource)\(\s*["\']([\w-]+)'),
    ("aws-sdk-rust", r'aws_sdk_(\w+)::Client'),
    ("aws-sdk-js", r'new\s+(\w+)Client\('),
    ("fetch/http", r'(?:fetch|axios\.\w+|reqwest::\w+|requests\.\w+|http\.\w+)\(\s*[`"\'](https?://[^/`"\'$]+)'),
    ("url literal", r'["\'`](https://[\w.-]+\.[a-z]{2,})[/"\'`]'),
]
# hosts that show up in code without being a service the system calls
NOISE_HOSTS = re.compile(r"(^|\.)(w3\.org|schema\.org|example\.(com|org)|localhost|github\.com|githubusercontent\.com|"
                         r"mozilla\.org|wikipedia\.org|json-schema\.org|googleapis\.com/css|fonts\.(googleapis|gstatic)\.com|"
                         r"reactjs\.org|react\.dev|npmjs\.com|docs\.rs|crates\.io|stackoverflow\.com|youtube\.com|twitter\.com|x\.com)$")


MODEL_PATTERNS = [
    ("orm models", r"models\.Model\b|__tablename__|@Entity\b|pgTable\(|mysqlTable\(|sqliteTable\(|new\s+Schema\(|mongoose\.model\(|#\[derive\([^)]*(FromRow|Queryable|Insertable)|@Table\(|\bdefineModel\("),
    ("dynamo entities", r"new\s+Entity\(|dynamoose\.model\(|\b(PK|pk|SK|sk)\s*[:=]\s*[`'\"][A-Z_]+#"),
]
GRAPH_LABEL = re.compile(r"\(\s*\w{0,20}\s*:\s*([A-Z][A-Za-z0-9_]+)\b")
SQL_TABLE = re.compile(r"\b(?:FROM|JOIN|INTO|UPDATE)\s+[\"`]?([a-z_][a-z0-9_]{2,})[\"`]?", re.I)
SQL_NOISE = {"the", "this", "that", "with", "where", "select", "values", "set", "dual", "unnest", "json_each"}


def data_usage(inv, r, text):
    labels, tables = Counter(), Counter()
    if re.search(r"\b(MATCH|MERGE|OPTIONAL MATCH)\s*\(", text):  # only files that hold Cypher
        for m in GRAPH_LABEL.finditer(text):
            labels[m.group(1)] += 1
    if re.search(r"\bSELECT\b|\bINSERT\b|\bUPDATE\b", text):
        for m in SQL_TABLE.finditer(text):
            t = m.group(1).lower()
            if t not in SQL_NOISE:
                tables[t] += 1
    if labels or tables:
        inv["data_usage"].append({"file": r, "graph_labels": dict(labels.most_common(25)), "sql_tables": dict(tables.most_common(25))})
    for kind, pat in MODEL_PATTERNS:
        m = re.search(pat, text)
        if m:
            inv["schema_sources"].append({"file": r, "kinds": [kind], "line": lineno(text, m.start())})


def code_scan(inv, r, text, env_names):
    data_usage(inv, r, text)
    for pat in ENV_PATTERNS:
        for k in re.findall(pat, text):
            env_names[k].add(r)
    for fw, pat in ROUTE_PATTERNS:
        for m in re.finditer(pat, text):
            g = m.groups()
            if fw == "axum":
                inv["http_routes"].append({"framework": fw, "path": g[0], "method": g[1].split("::")[-1], "handler": g[2], "file": r, "line": lineno(text, m.start())})
            else:
                inv["http_routes"].append({"framework": fw, "method": g[0], "path": g[1], "file": r, "line": lineno(text, m.start())})
            # axum chains: .route("/x", get(a).post(b))
        if fw == "axum":
            for m in re.finditer(r'\.route\(\s*"([^"]+)"\s*,\s*[\w:]+\([\w:]+\)((?:\s*\.\s*(?:get|post|put|patch|delete)\([\w:]+\))+)', text):
                for mm in re.finditer(r'\.(get|post|put|patch|delete)\(([\w:]+)\)', m.group(2)):
                    inv["http_routes"].append({"framework": fw, "path": m.group(1), "method": mm.group(1), "handler": mm.group(2), "file": r, "line": lineno(text, m.start())})
    if os.path.splitext(r)[1] in (".tsx", ".jsx", ".ts", ".js", ".vue", ".svelte") and re.search(r"react-router|@tanstack/react-router|vue-router|createBrowserRouter|<Routes", text):
        for pat in UI_PATTERNS:
            for m in re.finditer(pat, text):
                inv["ui_routes"].append({"path": m.group(1), "file": r, "line": lineno(text, m.start())})
    for kind, pat in EVENT_PATTERNS:
        m = re.search(pat, text)
        if m:
            inv["event_handlers"].append({"kind": kind, "file": r, "line": lineno(text, m.start()), "match": m.group(0)[:60]})
    for kind, pat in SDK_CALL_PATTERNS:
        for m in set(re.findall(pat, text)):
            if kind == "url literal" and NOISE_HOSTS.search(m.split("://", 1)[1]):
                continue
            inv["sdk_calls"].append({"kind": kind, "target": m, "file": r})


def summary(inv):
    out = sys.stdout
    def line(s=""):
        out.write(s + "\n")
    line("# Inventory of " + inv["repo"])
    tf = inv["terraform"]
    if tf:
        roles = Counter(x["role"] for x in tf)
        line("\nTerraform: %d resources (%s)" % (len(tf), ", ".join("%s %d" % kv for kv in roles.most_common())))
        for x in tf:
            if x["role"] in ("node", "group", "unknown"):
                line("  %-7s %-45s %-28s %s:%d" % (x["role"], x["type"] + "." + x["name"], x.get("layer") or "-", x["file"], x["line"]))
        folded = Counter(x["type"] for x in tf if x["role"] == "fold")
        if folded:
            line("  folded into their parents: " + ", ".join("%s x%d" % kv for kv in folded.most_common()))
    for k in ("terraform_modules", "cloudformation", "cdk", "pulumi", "serverless", "kubernetes", "helm_charts", "compose_services", "dockerfiles"):
        if inv[k]:
            line("\n%s: %d" % (k, len(inv[k])))
            for x in inv[k][:60]:
                line("  " + json.dumps(x, separators=(",", ":")))
    if inv["packages_matched"]:
        line("\nServices found through dependencies:")
        seen = set()
        for x in inv["packages_matched"]:
            key = (x["package"], x["manifest"])
            if key in seen:
                continue
            seen.add(key)
            line("  %-36s %-26s %s%s" % (x["package"], x.get("label") or "?", x["manifest"], "  (" + x["note"] + ")" if x.get("note") else ""))
    if inv["sdk_calls"]:
        line("\nSDK clients and outbound URLs in code:")
        for kind, tgt in sorted(Counter((x["kind"], x["target"]) for x in inv["sdk_calls"])):
            files = sorted({x["file"] for x in inv["sdk_calls"] if x["target"] == tgt})
            line("  %-12s %-40s %s" % (kind, tgt, ", ".join(files[:3]) + (" +%d" % (len(files) - 3) if len(files) > 3 else "")))
    if inv["env_vars"]:
        line("\nEnvironment variables referenced (%d): %s" % (len(inv["env_vars"]), ", ".join(x["name"] for x in inv["env_vars"])))
    if inv["http_routes"]:
        line("\nHTTP routes: %d" % len(inv["http_routes"]))
        by_file = Counter(x["file"] for x in inv["http_routes"])
        for f, c in by_file.most_common(40):
            line("  %3d  %s" % (c, f))
    if inv["ui_routes"]:
        line("\nUI routes: %d" % len(inv["ui_routes"]))
        for x in inv["ui_routes"][:50]:
            line("  %-40s %s:%d" % (x["path"], x["file"], x["line"]))
    if inv["event_handlers"]:
        line("\nEvent handling and publishing:")
        for x in inv["event_handlers"][:80]:
            line("  %-18s %s:%d  %s" % (x["kind"], x["file"], x["line"], x["match"]))
    if inv["schema_sources"]:
        line("\nSchema sources for data models (%d):" % len(inv["schema_sources"]))
        for x in inv["schema_sources"][:60]:
            line("  %-60s %s" % (x["file"], ", ".join(x["kinds"])))
    if inv["data_usage"]:
        by_label, by_table = defaultdict(list), defaultdict(list)
        for x in inv["data_usage"]:
            for k in x["graph_labels"]:
                by_label[k].append(x["file"])
            for k in x["sql_tables"]:
                by_table[k].append(x["file"])
        for title, d in (("Graph labels in queries", by_label), ("SQL tables in queries", by_table)):
            if d:
                line("\n%s (%d), with the files that mention them:" % (title, len(d)))
                for k in sorted(d, key=lambda k: -len(d[k]))[:80]:
                    fs = sorted(d[k])
                    line("  %-28s %2d  %s" % (k, len(fs), ", ".join(fs[:3]) + (" +%d" % (len(fs) - 3) if len(fs) > 3 else "")))
    if inv["docs"]:
        line("\nDocs that may describe the architecture or domains (%d):" % len(inv["docs"]))
        for d in inv["docs"][:60]:
            line("  " + d)
    if inv["ci"]:
        line("\nCI/CD: " + ", ".join(inv["ci"][:10]))


if __name__ == "__main__":
    main()
