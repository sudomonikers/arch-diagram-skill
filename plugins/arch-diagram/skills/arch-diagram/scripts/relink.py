#!/usr/bin/env python3
"""Keep evidence line numbers current as the code changes.

  python3 relink.py architecture.json --repo <repo root> [--dry-run]

Every evidence entry with a "match" (text that appears on the cited line) is
checked against the file as it is now:
- still on its line: left alone
- moved: the line number is updated to where the text is now (the nearest
  occurrence to the old line, when it appears more than once)
- gone: reported, so the step or node can be traced again

Entries without "match" are listed so they can be given one. Writes the file
in place unless --dry-run.
"""
import argparse
import json
import os
import sys

_files = {}


def lines_of(repo, path):
    if path not in _files:
        p = os.path.join(repo, path)
        _files[path] = open(p, encoding="utf-8", errors="replace").read().split("\n") if os.path.isfile(p) else None
    return _files[path]


def locate(lines, match, near):
    """Line number (1-based) of match nearest to `near`, or None."""
    hits = [i + 1 for i, l in enumerate(lines) if match in l]
    if not hits:
        return None
    return min(hits, key=lambda n: abs(n - (near or 0)))


def walk_evidence(model):
    """Yield (where, evidence dict) for every evidence entry in the model."""
    for n in model.get("nodes", []):
        for ev in n.get("evidence", []) or []:
            yield "node " + n["id"], ev
    for e in model.get("edges", []):
        for ev in e.get("evidence", []) or []:
            yield "edge %s -> %s" % (e.get("from"), e.get("to")), ev
    for f in model.get("features", []):
        for i, s in enumerate(f.get("steps", []), 1):
            for ev in s.get("evidence", []) or []:
                yield "feature %s step %d" % (f.get("id"), i), ev
    for m in model.get("models", []):
        for ev in m.get("evidence", []) or []:
            yield "model " + m["id"], ev
        for u in m.get("usedBy", []) or []:
            for ev in u.get("evidence", []) or []:
                yield "model %s used by %s" % (m["id"], u.get("node")), ev
    for r in model.get("relations", []):
        for ev in r.get("evidence", []) or []:
            yield "relation %s %s %s" % (r.get("from"), r.get("label"), r.get("to")), ev
    for b in model.get("boundaries", []):
        for ev in b.get("evidence", []) or []:
            yield "boundary " + b["id"], ev


def check(model, repo):
    """(moved, gone, unanchored) lists; moved entries carry their new line."""
    moved, gone, bare = [], [], []
    for where, ev in walk_evidence(model):
        lines = lines_of(repo, ev.get("file", ""))
        if lines is None:
            gone.append((where, ev, "file not found"))
            continue
        m = ev.get("match")
        if not m:
            bare.append((where, ev))
            continue
        line = ev.get("line")
        if line and 0 < line <= len(lines) and m in lines[line - 1]:
            continue
        new = locate(lines, m, line)
        if new:
            moved.append((where, ev, new))
        else:
            gone.append((where, ev, "text not found: %r" % m))
    return moved, gone, bare


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("model")
    ap.add_argument("--repo", required=True)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    model = json.load(open(args.model))
    moved, gone, bare = check(model, args.repo)
    for where, ev, new in moved:
        print("moved  %-40s %s:%s -> %d" % (where, ev["file"], ev.get("line"), new))
        ev["line"] = new
    for where, ev, why in gone:
        print("GONE   %-40s %s:%s  %s" % (where, ev.get("file"), ev.get("line"), why))
    if bare:
        print("%d evidence entries have no \"match\" and can't be checked, e.g. %s" % (len(bare), ", ".join("%s (%s:%s)" % (w, e.get("file"), e.get("line")) for w, e in bare[:3])))
    print("%d moved, %d gone, %d without match" % (len(moved), len(gone), len(bare)))
    if moved and not args.dry_run:
        with open(args.model, "w") as fh:
            json.dump(model, fh, indent=1)
        print("updated", args.model)
    sys.exit(1 if gone else 0)


if __name__ == "__main__":
    main()
