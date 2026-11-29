#!/usr/bin/env python3
"""Build the Hugging Face dataset folder and the browse site's index from bakasur's MoM output.

Input: the folder written by ``bakasur mom convert`` (one ``<name>/<name>.pdf`` + ``<name>.md``
per meeting). Output:

    <out>/hf/                      upload this folder to the Hugging Face dataset repo
        README.md                  dataset card (copied from hf/README.md)
        documents.parquet          one row per document: metadata + full Markdown text
        pages.parquet              one row per PDF page: text of that page
        documents.csv              same metadata as documents.parquet, no text (for spreadsheets)
        pdf/<year>/<file>.pdf      hard links to the source PDFs (no extra disk space)
        markdown/<year>/<file>.md  hard links to the Markdown
    <out>/site-index.json          copy to docs/data/gczma-minutes.json

Usage:
    uv run --with pyarrow python scripts/build_dataset.py ~/Desktop/amche/gczma_mom_output -o build

Folders named "... copy N" are byte-identical duplicates and are skipped, as are folders
listed in SKIP below.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sys
from pathlib import Path

HF_REPO = os.environ.get("HF_REPO", "ourgoaindata/gczma-minutes")
RESOLVE = f"https://huggingface.co/datasets/{HF_REPO}/resolve/main/"

# Folders that are not separate documents.
SKIP = {
    # Same PDF and Markdown, byte for byte, as "MoM 100 (2014-03-19)".
    "MoM 100 (2018-07-01) CHECK LABEL",
}

# Folders whose name does not describe the document. Values override parsed fields.
OVERRIDES = {
    "MoM 012 (2018-05-02) CHECK LABEL": {
        "kind": "other",
        "meeting_no": None,
        "title": "Technical report: survey and inquiry in CRZ-III of Goa coast 2008 (RSI, Hyderabad)",
        "slug": "GCZMA_Other_2018-05-02_Technical-report-CRZ-III-survey",
        "date_note": "Filed as MoM 012 (2018-05-02); it is a technical report and the date is not confirmed.",
    },
    "Other - Minutes SEAC combined (2011-01-05)": {
        "title": "Minutes of Goa-SEAC meetings (combined)",
    },
}

DUP_RE = re.compile(r" copy \d+$")
MOM_RE = re.compile(
    r"^MoM (?P<no>\d+)(?P<corr> Corrigendum)? \((?P<date>\d{4}-\d{2}-\d{2})\)(?P<suffix> .+)?$"
)
OTHER_RE = re.compile(r"^Other - (?P<title>.+) \((?P<date>\d{4}-\d{2}-\d{2})\)$")
PAGE_RE = re.compile(r"^\[Page (\d+)\]\s*$", re.M)

# Headings that are form fields or numbering, not a case subject. Used to keep the site's
# search index small and useful.
BORING = re.compile(
    r"^(item|case|agenda|sr|sl|s\.?\s?no|annexure|page|table|minutes of the|the following|"
    r"conclusion|recommendation|observation|suggestion|finding|background|decision|"
    r"date|name|location|distance|accessibility|classification|approvals?|details|height|"
    r"payment|status|key highlights|phase|overall|site inspection|inspection|remarks?|"
    r"[ivxlc]+[).]|\d+[.)]|[a-z][).])",
    re.I,
)


def ordinal(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def parse_folder(name: str) -> dict | None:
    m = MOM_RE.match(name)
    if m:
        no, date = int(m["no"]), m["date"]
        suffix = (m["suffix"] or "").strip().lower()
        if m["corr"]:
            kind, title = "corrigendum", f"Corrigendum to minutes of the {ordinal(no)} meeting"
            slug = f"GCZMA_MoM-{no:03d}-Corrigendum_{date}"
        elif suffix == "updated":
            kind, title = "revised", f"Minutes of the {ordinal(no)} meeting (updated version)"
            slug = f"GCZMA_MoM-{no:03d}-Updated_{date}"
        else:
            kind, title = "minutes", f"Minutes of the {ordinal(no)} meeting"
            slug = f"GCZMA_MoM-{no:03d}_{date}"
        return {"meeting_no": no, "date": date, "kind": kind, "title": title, "slug": slug}
    m = OTHER_RE.match(name)
    if m:
        t = m["title"].replace("Itroductory", "Introductory")
        t = t[0].upper() + t[1:]
        words = re.sub(r"[^A-Za-z0-9]+", "-", t).strip("-")
        return {
            "meeting_no": None,
            "date": m["date"],
            "kind": "other",
            "title": t,
            "slug": f"GCZMA_Other_{m['date']}_{words}",
        }
    return None


def split_pages(md: str) -> list[tuple[int, str]]:
    """[(page_number, text)] using the ``[Page N]`` markers bakasur writes."""
    marks = list(PAGE_RE.finditer(md))
    if not marks:
        return [(1, md.strip())]
    out = []
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(md)
        body = md[m.end() : end].strip()
        body = re.sub(r"\n---\s*$", "", body).strip()
        out.append((int(m.group(1)), body))
    return out


def clean_heading(h: str) -> str:
    h = h.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    return re.sub(r"\s+", " ", h).strip(" .:-")


def subjects(md: str, limit: int = 60) -> list[list]:
    """Case subjects for the site's quick search: [[heading, page], ...]."""
    out, seen, page = [], set(), 1
    for line in md.splitlines():
        pm = PAGE_RE.match(line)
        if pm:
            page = int(pm.group(1))
            continue
        if not line.startswith("#"):
            continue
        h = clean_heading(line.lstrip("#"))
        if len(h) < 25 or BORING.match(h) or h.lower() in seen:
            continue
        seen.add(h.lower())
        out.append([h[:200], page])
        if len(out) >= limit:
            break
    return out


def first_line(md: str) -> str:
    for line in md.splitlines():
        s = clean_heading(line.lstrip("#"))
        if len(s) > 15 and not PAGE_RE.match(line) and not s.startswith("<!--"):
            return s[:400]
    return ""


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def link_or_copy(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        dst.unlink()
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("src", type=Path, help="bakasur MoM output folder")
    ap.add_argument("-o", "--out", type=Path, default=Path("build"))
    ap.add_argument("--no-files", action="store_true", help="skip linking PDFs/Markdown into hf/")
    ap.add_argument("--no-hash", action="store_true", help="skip sha256 of PDFs (faster)")
    args = ap.parse_args()

    hf = args.out / "hf"
    hf.mkdir(parents=True, exist_ok=True)
    docs, pages, problems = [], [], []

    for folder in sorted(p for p in args.src.iterdir() if p.is_dir()):
        name = folder.name
        if name.startswith((".", "_")) or DUP_RE.search(name) or name in SKIP:
            continue
        meta = parse_folder(name)
        if meta is None:
            problems.append(f"unrecognised folder name: {name}")
            continue
        meta.update(OVERRIDES.get(name, {}))
        pdf, md_path = folder / f"{name}.pdf", folder / f"{name}.md"
        if not pdf.exists() or not md_path.exists():
            problems.append(f"missing pdf or md: {name}")
            continue
        md = md_path.read_text(encoding="utf-8")
        page_list = split_pages(md)
        year = meta["date"][:4]
        pdf_rel = f"pdf/{year}/{meta['slug']}.pdf"
        md_rel = f"markdown/{year}/{meta['slug']}.md"
        doc_id = meta["slug"].removeprefix("GCZMA_")
        row = {
            "id": doc_id,
            "meeting_no": meta["meeting_no"],
            "date": meta["date"],
            "year": int(year),
            "kind": meta["kind"],
            "title": meta["title"],
            "heading": first_line(md),
            "pages": max(n for n, _ in page_list),
            "pdf_path": pdf_rel,
            "md_path": md_rel,
            "pdf_url": RESOLVE + pdf_rel,
            "md_url": RESOLVE + md_rel,
            "pdf_bytes": pdf.stat().st_size,
            "md_bytes": md_path.stat().st_size,
            "pdf_sha256": "" if args.no_hash else sha256(pdf),
            "source_file": pdf.name,
            "notes": meta.get("date_note", ""),
        }
        docs.append((row, md, subjects(md)))
        for n, text in page_list:
            pages.append(
                {
                    "id": doc_id,
                    "meeting_no": meta["meeting_no"],
                    "date": meta["date"],
                    "kind": meta["kind"],
                    "page": n,
                    "text": text,
                    "pdf_url": RESOLVE + pdf_rel + f"#page={n}",
                }
            )
        if not args.no_files:
            link_or_copy(pdf, hf / pdf_rel)
            link_or_copy(md_path, hf / md_rel)

    docs.sort(key=lambda d: (d[0]["date"], d[0]["meeting_no"] or 0, d[0]["kind"]))
    rows = [d[0] for d in docs]

    # documents.csv: metadata only, opens in Excel / Sheets.
    with (hf / "documents.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)

    try:
        import pyarrow as pa
        import pyarrow.parquet as pq

        full = [dict(r, text=md) for r, md, _ in docs]
        pq.write_table(pa.Table.from_pylist(full), hf / "documents.parquet", compression="zstd")
        pq.write_table(pa.Table.from_pylist(pages), hf / "pages.parquet", compression="zstd")
    except ImportError:
        print("pyarrow not installed: writing JSONL instead of Parquet", file=sys.stderr)
        with (hf / "documents.jsonl").open("w", encoding="utf-8") as f:
            for r, md, _ in docs:
                f.write(json.dumps(dict(r, text=md), ensure_ascii=False) + "\n")
        with (hf / "pages.jsonl").open("w", encoding="utf-8") as f:
            for p in pages:
                f.write(json.dumps(p, ensure_ascii=False) + "\n")

    card = Path(__file__).resolve().parent.parent / "hf" / "README.md"
    if card.exists():
        text = card.read_text(encoding="utf-8")
        first, last = rows[0]["date"], rows[-1]["date"]
        text = (
            text.replace("{{N_DOCS}}", str(len(rows)))
            .replace("{{N_PAGES}}", f"{len(pages):,}")
            .replace("{{FIRST_DATE}}", first)
            .replace("{{LAST_DATE}}", last)
            .replace("{{HF_REPO}}", HF_REPO)
            .replace("{{BUILT}}", dt.date.today().isoformat())
        )
        (hf / "README.md").write_text(text, encoding="utf-8")

    # Compact index for the browse site. Short keys keep it small.
    site = {
        "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "dataset": HF_REPO,
        "docs": [
            {
                "id": r["id"],
                "n": r["meeting_no"],
                "d": r["date"],
                "k": r["kind"],
                "t": r["title"],
                "h": r["heading"],
                "p": r["pages"],
                "pdf": r["pdf_path"],
                "md": r["md_path"],
                "pb": r["pdf_bytes"],
                "mb": r["md_bytes"],
                "s": subj,
                **({"note": r["notes"]} if r["notes"] else {}),
            }
            for r, _, subj in docs
        ],
    }
    (args.out / "site-index.json").write_text(
        json.dumps(site, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    total_pdf = sum(r["pdf_bytes"] for r in rows)
    print(f"{len(rows)} documents, {len(pages)} pages, {total_pdf / 1e9:.2f} GB of PDFs")
    kinds: dict[str, int] = {}
    for r in rows:
        kinds[r["kind"]] = kinds.get(r["kind"], 0) + 1
    print("kinds:", kinds)
    for p in problems:
        print("WARNING:", p, file=sys.stderr)


if __name__ == "__main__":
    main()
