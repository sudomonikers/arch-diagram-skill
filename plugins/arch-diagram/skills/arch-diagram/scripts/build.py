#!/usr/bin/env python3
"""Build the interactive diagram from an architecture.json.

  python3 build.py architecture.json [-o architecture.html] [--repo <repo root>]

Validates the model first and stops on errors. The page lays the diagram out with ELK when it opens. Fills layer colors and
descriptions from the defaults, picks colors for domains that have none,
resolves every node's icon, and writes one self-contained HTML file with the
icons, the model and the viewer inlined. The file works offline.
"""
import argparse
import base64
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "assets")
sys.path.insert(0, HERE)
from validate import check, icon_for, load_assets  # noqa: E402


def icon_data_uri(icon_id, brands):
    pack, name = icon_id.split("/", 1)
    if pack == "brand":
        b = brands[name]
        hexv = b["hex"]
        r, g, bl = int(hexv[0:2], 16), int(hexv[2:4], 16), int(hexv[4:6], 16)
        light = (0.299 * r + 0.587 * g + 0.114 * bl) > 186
        svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 32 32"><rect x="-4" y="-4" width="32" height="32" rx="6" fill="#%s"/>'
               '<path fill="%s" d="%s"/></svg>') % (hexv, "#111827" if light else "#ffffff", b["path"])
        data = svg.encode()
    else:
        with open(os.path.join(ASSETS, "icons", pack, name + ".svg"), "rb") as fh:
            data = fh.read()
    return "data:image/svg+xml;base64," + base64.b64encode(data).decode()


def kind_label(node, icon_map):
    if node.get("kindLabel"):
        return node["kindLabel"]
    kind = node.get("kind") or ""
    for sec in ("terraform", "cloudformation", "kubernetes", "packages", "images"):
        e = icon_map[sec].get(kind)
        if sec == "cloudformation" and e:
            e = icon_map["terraform"].get(e)
        if e and e.get("label"):
            return e["label"]
    if node.get("parent"):
        return "component"
    return kind.replace("_", " ") if kind else ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model")
    ap.add_argument("-o", "--out")
    ap.add_argument("--repo", help="repo root, to check evidence paths")
    args = ap.parse_args()
    model = json.load(open(args.model))
    errors, warnings = check(model, args.repo)
    for w in warnings:
        print("warning:", w)
    if errors:
        for e in errors:
            print("ERROR:", e)
        print("not built: fix the %d errors above" % len(errors))
        sys.exit(1)

    index, icon_map, defaults = load_assets()
    brands = json.load(open(os.path.join(ASSETS, "icons", "brands.json")))
    known = {l["id"]: l for l in defaults["layers"]}
    for l in model["layers"]:
        d = known.get(l["id"], {})
        l.setdefault("label", d.get("label", l["id"].title()))
        l.setdefault("color", d.get("color", "#64748b"))
        l.setdefault("description", d.get("description", ""))
    for i, d in enumerate(model["domains"]):
        d.setdefault("label", d["id"].replace("-", " ").title())
        d.setdefault("color", defaults["domainColors"][i % len(defaults["domainColors"])])
    icons = {}
    for n in model["nodes"]:
        n["icon"], _ = icon_for(n, icon_map, defaults)
        n["kindLabel"] = kind_label(n, icon_map)
        if n["icon"] not in icons:
            icons[n["icon"]] = icon_data_uri(n["icon"], brands)
    icons.setdefault("generic/service", icon_data_uri("generic/service", brands))

    # docs are read from the repo as they are now, so the page always matches them
    repo = args.repo or os.path.dirname(os.path.dirname(os.path.abspath(args.model)))
    docs = {}
    for d in model.get("docs", []):
        p = os.path.join(repo, d["file"])
        if not os.path.isfile(p):
            continue
        text = open(p, encoding="utf-8", errors="replace").read()
        title = d.get("title") or next((l.lstrip("#").strip() for l in text.split("\n") if l.startswith("# ")), os.path.basename(d["file"]))
        docs[d["id"]] = {"title": title, "kind": d.get("kind", "guide"), "file": d["file"], "text": text}

    html = open(os.path.join(ASSETS, "viewer.html")).read()
    js = open(os.path.join(ASSETS, "viewer.js")).read()
    esc = lambda s: s.replace("</", "<\\/")
    html = html.replace("__TITLE__", (model.get("title") or "Architecture").replace("<", "&lt;"))
    html = html.replace("/*__ARCH__*/null", esc(json.dumps(model, separators=(",", ":"))))
    html = html.replace("/*__ICONS__*/{}", esc(json.dumps(icons, separators=(",", ":"))))
    html = html.replace("/*__DOCS__*/{}", esc(json.dumps(docs, separators=(",", ":"))))
    # marked (MIT) renders the docs' markdown in the browser
    html = html.replace("/*__MARKED__*/", open(os.path.join(ASSETS, "marked.umd.js")).read().replace("</script", "<\\/script"))
    html = html.replace("/*__VIEWER_JS__*/", js)
    # ELK (Eclipse Layout Kernel, EPL-2.0) lays the diagram out in the browser
    elk = open(os.path.join(ASSETS, "elk.bundled.js")).read().replace("</script", "<\\/script")
    html = html.replace("/*__ELK__*/", elk)
    out = args.out or os.path.join(os.path.dirname(os.path.abspath(args.model)), "architecture.html")
    with open(out, "w") as fh:
        fh.write(html)
    print("built %s (%d nodes, %d edges, %d features, %d data models, %d icons, %d KB)" % (
        out, len(model["nodes"]), len(model["edges"]), len(model.get("features", [])), len(model.get("models", [])), len(icons), os.path.getsize(out) // 1024))


if __name__ == "__main__":
    main()
