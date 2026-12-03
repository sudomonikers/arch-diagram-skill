#!/usr/bin/env python3
"""Check an architecture.json for the arch-diagram skill.

  python3 validate.py architecture.json [--repo <repo root>]

Errors (exit 1): broken references, duplicate ids, a node with no layer, a
feature step between two nodes that no edge connects.
Warnings: evidence that points at a missing file or a line past its end, or whose
"match" text has moved or disappeared (fix moved ones with relink.py), icons
that fall back to a generic shape, domains with no features, unused layers.
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "assets")
ID_RE = re.compile(r"^[A-Za-z0-9_.:\-/]+$")
MODES = {"sync", "async", "data"}


def load_assets():
    return (json.load(open(os.path.join(ASSETS, "icons", "index.json"))),
            json.load(open(os.path.join(ASSETS, "icon-map.json"))),
            json.load(open(os.path.join(ASSETS, "defaults.json"))))


def icon_for(node, icon_map, defaults):
    """The icon id a node will be drawn with, and whether it is a fallback."""
    if node.get("icon"):
        return node["icon"], False
    kind = node.get("kind") or ""
    for sec in ("terraform", "cloudformation", "kubernetes", "packages", "images"):
        e = icon_map[sec].get(kind)
        if sec == "cloudformation" and e:
            e = icon_map["terraform"].get(e)
        if e and e.get("icon"):
            return e["icon"], False
    if node.get("parent"):
        return defaults["componentIconByLayer"].get(node.get("layer"), "generic/module"), False
    return defaults["fallbackIconByLayer"].get(node.get("layer"), "generic/service"), True


def check(model, repo=None):
    index, icon_map, defaults = load_assets()
    errors, warnings = [], []
    E, W = errors.append, warnings.append

    for key in ("title", "layers", "domains", "nodes", "edges"):
        if key not in model:
            E("missing top-level key: " + key)
    if errors:
        return errors, warnings

    def ids(items, what):
        seen = set()
        for it in items:
            i = it.get("id")
            if not i or not ID_RE.match(str(i)):
                E("%s with a missing or odd id: %r" % (what, i))
            elif i in seen:
                E("duplicate %s id: %s" % (what, i))
            seen.add(i)
        return seen

    layer_ids = ids(model["layers"], "layer")
    domain_ids = ids(model["domains"], "domain")
    if "shared" in domain_ids:
        E("'shared' is reserved: leave it out of the domains list and use it only in a node's domains")
    node_ids = ids(model["nodes"], "node")
    nodes = {n["id"]: n for n in model["nodes"] if n.get("id")}

    for n in model["nodes"]:
        nid = n.get("id")
        if not n.get("label"):
            E("node %s has no label" % nid)
        if n.get("layer") not in layer_ids:
            E("node %s has layer %r, which is not in the layers list" % (nid, n.get("layer")))
        doms = n.get("domains") or []
        if not doms:
            E("node %s has no domains: give it one or more domain ids, or [\"shared\"]" % nid)
        for d in doms:
            if d != "shared" and d not in domain_ids:
                E("node %s names domain %r, which is not in the domains list" % (nid, d))
        p = n.get("parent")
        if p:
            if p not in node_ids:
                E("node %s has parent %r, which is not a node" % (nid, p))
            else:
                seen, cur = set(), n
                while cur and cur.get("parent"):
                    if cur["id"] in seen:
                        E("parent cycle at node %s" % nid)
                        break
                    seen.add(cur["id"])
                    cur = nodes.get(cur["parent"])
        icon, fallback = icon_for(n, icon_map, defaults)
        if icon not in index:
            E("node %s uses icon %r, which does not exist (scripts/icons.py search ...)" % (nid, icon))
        elif fallback:
            W("node %s (kind %r) gets the generic %s icon: set \"icon\" if a real one exists" % (nid, n.get("kind"), icon))
        check_evidence(n.get("evidence"), "node " + str(nid), repo, W)

    pairs = set()
    edge_ids = set()
    for e in model["edges"]:
        f, t = e.get("from"), e.get("to")
        if f not in node_ids or t not in node_ids:
            E("edge %s -> %s references a node that does not exist" % (f, t))
            continue
        if f == t:
            E("edge from %s to itself" % f)
        if e.get("mode", "sync") not in MODES:
            E("edge %s -> %s has mode %r; use sync, async or data" % (f, t, e.get("mode")))
        if e.get("id"):
            if e["id"] in edge_ids:
                E("duplicate edge id " + e["id"])
            edge_ids.add(e["id"])
        pairs.add((f, t))
        check_evidence(e.get("evidence"), "edge %s -> %s" % (f, t), repo, W)

    def lineage(x):
        out = []
        while x and x not in out:
            out.append(x)
            x = nodes.get(x, {}).get("parent")
        return out

    def connected(a, b):
        # an edge to a deployable also reaches its components (the CDN -> API edge carries a step to api.auth)
        if a == b:
            return True
        return any((x, y) in pairs or (y, x) in pairs for x in lineage(a) for y in lineage(b))

    feature_ids = set()
    domains_with_features = set()
    for f in model.get("features", []):
        fid = f.get("id")
        if not fid or fid in feature_ids:
            E("feature with a missing or duplicate id: %r" % fid)
        feature_ids.add(fid)
        fdoms = f.get("domain") if isinstance(f.get("domain"), list) else [f.get("domain")]
        for fd in fdoms:
            if fd not in domain_ids:
                E("feature %s has domain %r, which is not in the domains list" % (fid, fd))
            domains_with_features.add(fd)
        if not f.get("steps"):
            E("feature %s has no steps" % fid)
        for i, s in enumerate(f.get("steps", []), 1):
            a, b = s.get("from"), s.get("to")
            if a not in node_ids or b not in node_ids:
                E("feature %s step %d references a node that does not exist (%s -> %s)" % (fid, i, a, b))
                continue
            if not connected(a, b):
                E("feature %s step %d goes %s -> %s but no edge connects them: add the edge" % (fid, i, a, b))
            if not s.get("action"):
                E("feature %s step %d has no action" % (fid, i))
            if s.get("mode", "sync") not in MODES:
                E("feature %s step %d has mode %r" % (fid, i, s.get("mode")))
            if not s.get("evidence"):
                W("feature %s step %d has no evidence" % (fid, i))
            check_evidence(s.get("evidence"), "feature %s step %d" % (fid, i), repo, W)

    check_boundaries(model, nodes, repo, E, W)
    check_docs(model, repo, E, W)
    model_ids = check_models(model, node_ids, repo, E, W)
    for f in model.get("features", []):
        for i, st in enumerate(f.get("steps", []), 1):
            for m in st.get("models", []):
                if m not in model_ids:
                    E("feature %s step %d names model %r, which is not in models" % (f.get("id"), i, m))

    # coverage: what no feature exercises is a missing feature or an unused piece of the system
    if model.get("features"):
        def lineage_ids(x):
            out = []
            while x and x not in out:
                out.append(x)
                x = nodes.get(x, {}).get("parent")
            return out
        used_edges, used_nodes = set(), set()
        for f in model["features"]:
            for st in f.get("steps", []):
                a, b = st.get("from"), st.get("to")
                used_nodes.update(lineage_ids(a)); used_nodes.update(lineage_ids(b))
                for e in model["edges"]:
                    la, lb = lineage_ids(a), lineage_ids(b)
                    if (e["from"] in la and e["to"] in lb) or (e["from"] in lb and e["to"] in la):
                        used_edges.add((e["from"], e["to"]))
        idle_edges = ["%s -> %s" % (e["from"], e["to"]) for e in model["edges"] if (e["from"], e["to"]) not in used_edges]
        idle_nodes = sorted(n for n in nodes if n not in used_nodes)
        if idle_edges:
            W("coverage: %d of %d connections are in no feature: %s" % (len(idle_edges), len(model["edges"]), ", ".join(idle_edges)))
        if idle_nodes:
            W("coverage: %d of %d nodes are in no feature: %s" % (len(idle_nodes), len(nodes), ", ".join(idle_nodes)))

    used_layers = {n.get("layer") for n in model["nodes"]}
    for l in layer_ids - used_layers:
        W("layer %s has no nodes (it will be hidden)" % l)
    for d in domain_ids - domains_with_features:
        W("domain %s has no traced features" % d)
    lonely = node_ids - {e["from"] for e in model["edges"]} - {e["to"] for e in model["edges"]} - {n.get("parent") for n in model["nodes"]}
    for nid in sorted(lonely):
        if not nodes[nid].get("parent"):
            W("node %s has no connections" % nid)
    return errors, warnings


DOC_KINDS = {"overview", "architecture", "decision", "data-model", "guide", "readme"}


def doc_headings(path):
    import re as _re
    with open(path, encoding="utf-8", errors="replace") as fh:
        return {_re.sub(r"\s+#*$", "", l.lstrip("#").strip()).lower() for l in fh if _re.match(r"^#{1,6}\s", l)}


def check_docs(model, repo, E, W):
    docs = model.get("docs", [])
    ids, heads = set(), {}
    for d in docs:
        did = d.get("id")
        if not did or did in ids:
            E("doc with a missing or duplicate id: %r" % did)
            continue
        ids.add(did)
        if d.get("kind", "guide") not in DOC_KINDS:
            E("doc %s has kind %r; use %s" % (did, d.get("kind"), ", ".join(sorted(DOC_KINDS))))
        if not d.get("file"):
            E("doc %s has no file" % did)
        elif repo:
            p = os.path.join(repo, d["file"])
            if os.path.isfile(p):
                heads[did] = doc_headings(p)
            else:
                E("doc %s: file not found: %s" % (did, d["file"]))
    def links(where, items):
        for l in items or []:
            if l.get("doc") not in ids:
                E("%s links doc %r, which is not in docs" % (where, l.get("doc")))
            elif l.get("section") and l["doc"] in heads and l["section"].lower() not in heads[l["doc"]]:
                W("%s links %s section %r, which is not a heading there" % (where, l["doc"], l["section"]))
    for key in ("nodes", "domains", "layers", "features", "models", "boundaries"):
        for x in model.get(key, []):
            links("%s %s" % (key[:-1], x.get("id")), x.get("docs"))


BOUNDARY_KINDS = {"internet", "cloud", "account", "region", "network", "subnet", "cluster", "trust", "third-party", "on-prem", "other"}


def check_boundaries(model, nodes, repo, E, W):
    bounds = model.get("boundaries", [])
    if not bounds:
        return
    ids, owner = {}, {}
    for b in bounds:
        bid = b.get("id")
        if not bid or not ID_RE.match(str(bid)) or bid in ids:
            E("boundary with a missing, odd or duplicate id: %r" % bid)
            continue
        ids[bid] = b
        if not b.get("label"):
            E("boundary %s has no label" % bid)
        if b.get("kind", "other") not in BOUNDARY_KINDS:
            E("boundary %s has kind %r; use %s" % (bid, b.get("kind"), ", ".join(sorted(BOUNDARY_KINDS))))
        for n in b.get("nodes", []):
            if n not in nodes:
                E("boundary %s holds %r, which is not a node" % (bid, n))
            elif nodes[n].get("parent"):
                E("boundary %s holds %s, which is a component: list its top-level node %s instead" % (bid, n, nodes[n]["parent"]))
            elif n in owner:
                E("node %s is in two boundaries (%s and %s): keep only the innermost" % (n, owner[n], bid))
            else:
                owner[n] = bid
        check_evidence(b.get("evidence"), "boundary " + str(bid), repo, W)
    for bid, b in ids.items():
        seen, cur = set(), b
        while cur and cur.get("parent"):
            if cur["parent"] not in ids:
                E("boundary %s has parent %r, which is not a boundary" % (cur["id"], cur["parent"]))
                break
            if cur["id"] in seen:
                E("boundary parent cycle at %s" % bid)
                break
            seen.add(cur["id"])
            cur = ids[cur["parent"]]
    loose = [n for n, v in nodes.items() if not v.get("parent") and n not in owner]
    if loose:
        W("not in any boundary (drawn outside them all): " + ", ".join(sorted(loose)))
    def chain(n):
        top = n
        while nodes.get(top, {}).get("parent"):
            top = nodes[top]["parent"]
        out, b = [], owner.get(top)
        while b and b not in out:
            out.append(b)
            b = ids[b].get("parent") if b in ids else None
        return out
    bare = [e for e in model["edges"] if e.get("from") in nodes and e.get("to") in nodes and chain(e["from"])[:1] != chain(e["to"])[:1] and not e.get("auth")]
    if bare:
        W("%d boundary crossings have no auth recorded, e.g. %s" % (len(bare), ", ".join("%s -> %s" % (e["from"], e["to"]) for e in bare[:4])))


MODEL_KINDS = {"node", "table", "view", "collection", "document", "item", "object", "key", "event", "index", "other"}
FIELD_KEYS = {"primary", "partition", "sort", "foreign", "unique", "index"}
ACCESS = {"read", "write", "readwrite"}
RELATION_KINDS = {"relationship", "foreign-key", "embedded", "reference"}


def check_models(model, node_ids, repo, E, W):
    ids = set()
    for m in model.get("models", []):
        mid = m.get("id")
        if not mid or not ID_RE.match(str(mid)):
            E("model with a missing or odd id: %r" % mid)
            continue
        if mid in ids:
            E("duplicate model id: %s" % mid)
        ids.add(mid)
        if not m.get("label"):
            E("model %s has no label" % mid)
        if m.get("store") not in node_ids:
            E("model %s has store %r, which is not a node" % (mid, m.get("store")))
        if m.get("kind", "other") not in MODEL_KINDS:
            E("model %s has kind %r; use one of %s" % (mid, m.get("kind"), ", ".join(sorted(MODEL_KINDS))))
        for fd in m.get("fields", []):
            if not fd.get("name"):
                E("model %s has a field with no name" % mid)
            keys = fd.get("key") or []
            for k in ([keys] if isinstance(keys, str) else keys):
                if k not in FIELD_KEYS:
                    E("model %s field %s has key %r; use %s" % (mid, fd.get("name"), k, ", ".join(sorted(FIELD_KEYS))))
        if not m.get("usedBy"):
            W("model %s has no usedBy: nothing will light up when it's selected" % mid)
        for u in m.get("usedBy", []):
            if u.get("node") not in node_ids:
                E("model %s is used by %r, which is not a node" % (mid, u.get("node")))
            if u.get("access", "readwrite") not in ACCESS:
                E("model %s usedBy %s has access %r; use read, write or readwrite" % (mid, u.get("node"), u.get("access")))
            check_evidence(u.get("evidence"), "model %s used by %s" % (mid, u.get("node")), repo, W)
        check_evidence(m.get("evidence"), "model " + str(mid), repo, W)
    for r in model.get("relations", []):
        if r.get("from") not in ids or r.get("to") not in ids:
            E("relation %s -> %s references a model that does not exist" % (r.get("from"), r.get("to")))
        if r.get("kind", "relationship") not in RELATION_KINDS:
            E("relation %s -> %s has kind %r" % (r.get("from"), r.get("to"), r.get("kind")))
        check_evidence(r.get("evidence"), "relation %s %s %s" % (r.get("from"), r.get("label"), r.get("to")), repo, W)
    return ids


_line_cache = {}


def check_evidence(evs, where, repo, W):
    if not repo or not evs:
        return
    for ev in evs:
        f = ev.get("file")
        if not f:
            W("%s: evidence without a file" % where)
            continue
        p = os.path.join(repo, f)
        if not os.path.isfile(p):
            W("%s: evidence file not found: %s" % (where, f))
            continue
        if p not in _line_cache:
            with open(p, encoding="utf-8", errors="replace") as fh:
                _line_cache[p] = fh.read().split("\n")
        lines = _line_cache[p]
        if ev.get("line") and ev["line"] > len(lines):
            W("%s: %s has %d lines, evidence points at line %d" % (where, f, len(lines), ev["line"]))
        m = ev.get("match")
        if m and ev.get("line") and ev["line"] <= len(lines) and m not in lines[ev["line"] - 1]:
            hits = [i + 1 for i, l in enumerate(lines) if m in l]
            if hits:
                W("%s: %r moved from %s:%d to line %d (run relink.py)" % (where, m, f, ev["line"], min(hits, key=lambda n: abs(n - ev["line"]))))
            else:
                W("%s: %r is no longer in %s: trace this again" % (where, m, f))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model")
    ap.add_argument("--repo", help="repo root, to check that evidence files and lines exist")
    args = ap.parse_args()
    model = json.load(open(args.model))
    errors, warnings = check(model, args.repo)
    for w in warnings:
        print("warning:", w)
    for e in errors:
        print("ERROR:", e)
    print("%d errors, %d warnings" % (len(errors), len(warnings)))
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
