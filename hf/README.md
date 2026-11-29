---
pretty_name: GCZMA Minutes of Meetings
language:
- en
license: cc-by-4.0
task_categories:
- text-retrieval
- question-answering
- summarization
tags:
- government
- india
- goa
- coastal-regulation
- crz
- environment
- public-records
- legal
- ocr
size_categories:
- 10K<n<100K
configs:
- config_name: documents
  default: true
  data_files:
  - split: train
    path: documents.parquet
- config_name: pages
  data_files:
  - split: train
    path: pages.parquet
---

# GCZMA Minutes of Meetings

Minutes of the meetings of the **Goa Coastal Zone Management Authority (GCZMA)**, the body that
decides on construction, repair, regularisation and complaints in Goa's Coastal Regulation Zone
(CRZ). The collection covers **{{N_DOCS}} documents ({{N_PAGES}} pages)** from {{FIRST_DATE}} to
{{LAST_DATE}}: each original scanned PDF, plus a machine-read text version in Markdown.

**Browse, search and read online:** https://ourgoaindata.github.io/open-docs/#/gczma-minutes

The minutes record site inspections, applicants and complainants, survey numbers, villages,
the Authority's findings and its decisions, often in response to High Court or National Green
Tribunal directions. They are public records, but until now they were only available as
scanned PDFs that could not be searched. This dataset is meant for:

- **People and groups** checking what was decided about a property, village or project.
- **Lawyers and activists** preparing complaints, RTI requests or public interest litigation.
- **Researchers** studying coastal governance in Goa over 25 years.
- **Developers** building search or question-answering tools (RAG) over the minutes.

## What's in the repository

| Path | What it is |
|---|---|
| `pdf/<year>/GCZMA_MoM-<no>_<date>.pdf` | The original PDF, as published by GCZMA |
| `markdown/<year>/GCZMA_MoM-<no>_<date>.md` | Text of the PDF, with a `[Page N]` marker before each page |
| `documents.parquet` | One row per document: metadata and the full text |
| `pages.parquet` | One row per PDF page: the text of that page (best for search and RAG) |
| `documents.csv` | The metadata only, for Excel or Google Sheets |

### Columns of `documents`

| Column | Meaning |
|---|---|
| `id` | Stable identifier, e.g. `MoM-112_2015-01-28` |
| `meeting_no` | Meeting number (empty for documents that are not numbered minutes) |
| `date` | Meeting date, `YYYY-MM-DD` |
| `year` | Year of the meeting |
| `kind` | `minutes`, `corrigendum`, `revised` (an updated version of a meeting's minutes) or `other` |
| `title` | Short title, e.g. "Minutes of the 112th meeting" |
| `heading` | The first line of the document, as printed |
| `pages` | Number of pages in the PDF |
| `pdf_path`, `md_path` | Paths in this repository |
| `pdf_url`, `md_url` | Direct download links |
| `pdf_bytes`, `md_bytes` | File sizes |
| `pdf_sha256` | Checksum of the PDF, to show it has not been altered |
| `source_file` | File name of the PDF before it was renamed for this dataset |
| `notes` | Anything unusual about the document |
| `text` | Full Markdown text |

`pages` has `id`, `meeting_no`, `date`, `kind`, `page`, `text` and `pdf_url` (which links to that
page of the PDF).

## How to use it

Download a single file by its link in `documents.csv`, or browse the **Files** tab.

Python:

```python
from datasets import load_dataset

docs = load_dataset("{{HF_REPO}}", "documents", split="train")
pages = load_dataset("{{HF_REPO}}", "pages", split="train")

hits = pages.filter(lambda r: "Ambelim" in r["text"])
for r in hits.select(range(5)):
    print(r["id"], "page", r["page"], r["pdf_url"])
```

pandas:

```python
import pandas as pd
meta = pd.read_csv("https://huggingface.co/datasets/{{HF_REPO}}/resolve/main/documents.csv")
```

Everything (about 1.3 GB):

```bash
hf download {{HF_REPO}} --repo-type dataset --local-dir gczma-minutes
```

## How it was made

1. The minutes were downloaded as PDFs from the GCZMA website (https://czma.goa.gov.in/). Its
   [minutes page](https://czma.goa.gov.in/MOM/mom_details.aspx) lists only the latest 10
   meetings; older ones are behind a captcha search and the PDF links are not stable, so cite a
   document by meeting number and date, plus the `pdf_url` in this dataset.
2. Each PDF was converted to Markdown with [Docling](https://github.com/docling-project/docling)
   by [bakasur](https://github.com/ourgoaindata/bakasur). Scanned pages were OCRed, and pages
   scanned sideways or upside down were turned upright first so tables read correctly.
3. A `[Page N]` marker is written before each page, numbered as in the PDF, so any quote can be
   checked against the original.
4. Files that were exact duplicates were dropped and files were renamed to a consistent pattern.

## Limitations: always check the PDF

The text is machine-read from scans. **Treat the PDF as the authoritative record** and use the
text to find things, not as a substitute for the original.

- OCR errors are common in older and lower-quality scans: misread letters, joined words, and
  tables whose columns are out of order. About 30 documents have pages where a sideways table
  came out garbled.
- Names written in Devanagari (Marathi or Konkani), mostly occupant names copied from land
  records (Form I & XIV) in 2024 to 2026 site inspection reports, are often missing from the
  text or turned into a few junk characters.
- Meetings 54, 56, 58 and 246 to 260 are not in the collection, and meetings after {{LAST_DATE}}
  (543 onwards) have not been added yet.
- `GCZMA_Other_2018-05-02_Technical-report-CRZ-III-survey` was filed among the minutes but is a
  technical report; its date is not confirmed.

If you find a mistake or a missing meeting, please open a discussion on the **Community** tab.

## Licence and citation

The PDFs are public records of the Goa Coastal Zone Management Authority, Government of Goa,
republished here unchanged so that they stay available. The text, metadata and page tables
are released under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): you can use them
for any purpose if you credit the source.

```bibtex
@misc{gczma_minutes,
  title  = {GCZMA Minutes of Meetings: scanned minutes and machine-read text, {{FIRST_DATE}} to {{LAST_DATE}}},
  author = {{Our Goa in Data}},
  year   = {2026},
  url    = {https://huggingface.co/datasets/{{HF_REPO}}},
  note   = {Source documents: Goa Coastal Zone Management Authority. Built {{BUILT}}.}
}
```
