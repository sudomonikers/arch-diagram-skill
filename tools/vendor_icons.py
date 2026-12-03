#!/usr/bin/env python3
"""Maintainer tool: refresh the icon sets bundled with the arch-diagram skill.

Downloads the official AWS, Google Cloud and Azure architecture icon packs plus
a curated list of brand icons from simple-icons, and writes them into
plugins/arch-diagram/skills/arch-diagram/assets/icons/ along with an index.

Usage:
  python3 tools/vendor_icons.py                 # refresh everything
  python3 tools/vendor_icons.py --brand stripe  # add one more brand slug, then refresh

Needs network access and npm (for the aws-icons and simple-icons packages).
"""
import argparse
import io
import json
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS = os.path.join(ROOT, "plugins/arch-diagram/skills/arch-diagram/assets/icons")
BRAND_LIST = os.path.join(ROOT, "tools/brands.txt")

GCP_ZIP = "https://cloud.google.com/static/icons/files/google-cloud-icons.zip"
AZURE_ZIP = "https://arch-center.azureedge.net/icons/Azure_Public_Service_Icons_V21.zip"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "arch-diagram-icon-vendor"})
    with urllib.request.urlopen(req) as r:
        return r.read()


def npm_package(name, workdir):
    out = subprocess.check_output(["npm", "pack", name, "--silent"], cwd=workdir).decode().strip().splitlines()[-1]
    dest = os.path.join(workdir, name.replace("/", "_"))
    with tarfile.open(os.path.join(workdir, out)) as t:
        t.extractall(dest)
    return os.path.join(dest, "package")


def reset(dirname):
    path = os.path.join(ICONS, dirname)
    shutil.rmtree(path, ignore_errors=True)
    os.makedirs(path)
    return path


def vendor_aws(workdir):
    pkg = npm_package("aws-icons", workdir)
    out = reset("aws")
    count = 0
    for sub in ("architecture-service", "architecture-group"):
        src = os.path.join(pkg, "icons", sub)
        for f in sorted(os.listdir(src)):
            if f.endswith(".svg"):
                shutil.copy(os.path.join(src, f), os.path.join(out, f))
                count += 1
    return count


def vendor_gcp():
    out = reset("gcp")
    z = zipfile.ZipFile(io.BytesIO(fetch(GCP_ZIP)))
    count = 0
    for n in z.namelist():
        if n.endswith(".svg"):
            with open(os.path.join(out, os.path.basename(n)), "wb") as f:
                f.write(z.read(n))
            count += 1
    return count


def vendor_azure():
    out = reset("azure")
    z = zipfile.ZipFile(io.BytesIO(fetch(AZURE_ZIP)))
    count = 0
    for n in z.namelist():
        if not n.endswith(".svg"):
            continue
        base = os.path.basename(n)
        # 10021-icon-service-Function-Apps.svg -> Function-Apps.svg
        name = re.sub(r"^\d+-icon-service-", "", base)
        dest = os.path.join(out, name)
        if not os.path.exists(dest):
            with open(dest, "wb") as f:
                f.write(z.read(n))
            count += 1
    return count


def vendor_brands(workdir):
    pkg = npm_package("simple-icons", workdir)
    meta = {i["slug"]: i for i in json.load(open(os.path.join(pkg, "data/simple-icons.json")))}
    wanted = [l.strip() for l in open(BRAND_LIST) if l.strip() and not l.startswith("#")]
    out = {}
    missing = []
    for slug in wanted:
        svg = os.path.join(pkg, "icons", slug + ".svg")
        if slug not in meta or not os.path.exists(svg):
            missing.append(slug)
            continue
        path = re.search(r' d="([^"]+)"', open(svg).read()).group(1)
        out[slug] = {"title": meta[slug]["title"], "hex": meta[slug]["hex"], "path": path}
    with open(os.path.join(ICONS, "brands.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"), sort_keys=True)
    if missing:
        print("brand slugs not in simple-icons:", ", ".join(missing))
    return len(out)


def write_index():
    """index.json: every icon id with search words, used by scripts/icons.py."""
    index = {}
    for pack in ("aws", "gcp", "azure", "generic"):
        d = os.path.join(ICONS, pack)
        if not os.path.isdir(d):
            continue
        for f in sorted(os.listdir(d)):
            if f.endswith(".svg"):
                name = f[:-4]
                words = re.sub(r"([a-z])([A-Z])", r"\1 \2", name).replace("_", " ").replace("-", " ").lower()
                index[pack + "/" + name] = words
    brands = json.load(open(os.path.join(ICONS, "brands.json")))
    for slug, b in brands.items():
        index["brand/" + slug] = b["title"].lower() + " " + slug
    with open(os.path.join(ICONS, "index.json"), "w") as f:
        json.dump(index, f, indent=0, sort_keys=True)
    return len(index)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--brand", action="append", default=[], help="simple-icons slug to add to tools/brands.txt")
    ap.add_argument("--only", choices=["aws", "gcp", "azure", "brands", "index"], help="refresh one set")
    args = ap.parse_args()
    if args.brand:
        with open(BRAND_LIST, "a") as f:
            for b in args.brand:
                f.write(b + "\n")
    with tempfile.TemporaryDirectory() as work:
        if args.only in (None, "aws"):
            print("aws", vendor_aws(work))
        if args.only in (None, "gcp"):
            print("gcp", vendor_gcp())
        if args.only in (None, "azure"):
            print("azure", vendor_azure())
        if args.only in (None, "brands"):
            print("brands", vendor_brands(work))
    print("index", write_index())


if __name__ == "__main__":
    main()
