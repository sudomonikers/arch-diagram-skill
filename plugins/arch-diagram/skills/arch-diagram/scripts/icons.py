#!/usr/bin/env python3
"""Find icons for the arch-diagram skill.

  python3 icons.py search <words...>   best matching icon ids (aws/, gcp/, azure/, brand/, generic/)
  python3 icons.py type <kind>         the icon-map entry for a resource type, package or image
  python3 icons.py list <pack>         every icon id in a pack (aws, gcp, azure, brand, generic)
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "assets")
INDEX = json.load(open(os.path.join(ASSETS, "icons", "index.json")))
ICON_MAP = json.load(open(os.path.join(ASSETS, "icon-map.json")))


def search(words):
    words = [w.lower() for w in words]
    scored = []
    for icon_id, text in INDEX.items():
        hay = icon_id.lower() + " " + text
        score = sum(3 if (" " + w + " ") in (" " + text + " ") else 1 for w in words if w in hay)
        if score and all(w in hay for w in words[:1]):
            scored.append((-score, len(icon_id), icon_id))
    for _, _, i in sorted(scored)[:15]:
        print(i)


def by_type(kind):
    for sec in ("terraform", "cloudformation", "kubernetes", "packages", "images"):
        e = ICON_MAP[sec].get(kind)
        if e:
            if sec == "cloudformation":
                print("cloudformation ->", e)
                e = ICON_MAP["terraform"][e]
            print(sec, json.dumps(e))
            return
    print("no entry for", kind, "- try: icons.py search <service name>")


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    cmd, rest = sys.argv[1], sys.argv[2:]
    if cmd == "search":
        search(rest)
    elif cmd == "type":
        by_type(rest[0])
    elif cmd == "list":
        for i in sorted(INDEX):
            if i.startswith(rest[0] + "/"):
                print(i)
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
