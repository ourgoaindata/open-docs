# Goa Open Documents

Public records from Goa's government bodies, made browsable, searchable and downloadable.
The first collection is the minutes of the Goa Coastal Zone Management Authority (GCZMA).

- **Website:** https://ourgoaindata.github.io/open-docs/ (a Drive-style browser: folders by
  collection and year, search, sort, read the PDF or the text, download one file or a whole folder as a ZIP)
- **Data:** one Hugging Face dataset per collection, e.g.
  https://huggingface.co/datasets/ourgoaindata/gczma-minutes (PDFs, Markdown, Parquet, CSV)

PDFs are converted to Markdown by [bakasur](https://github.com/ourgoaindata/bakasur). This
repo turns that output into datasets and the website.

## Layout

| Path | What |
|---|---|
| `docs/` | The static website. GitHub Pages serves this folder as is; no build step. |
| `docs/config.js` | Site title and the list of collections (dataset, index file, labels, source) |
| `docs/data/<collection>.json` | A collection's document index |
| `docs/vendor/` | pdf.js 3.11.174, marked 12.0.2, DOMPurify 3.1.6 (with licences) |
| `scripts/build_dataset.py` | GCZMA minutes: builds the Hugging Face folder and the index from bakasur's output |
| `scripts/publish_hf.py` | Uploads a built folder to a Hugging Face dataset (resumable, private unless `--public`) |
| `scripts/publish.sh` | GCZMA build + upload + copy the index into the site |
| `hf/README.md` | GCZMA dataset card template |

## Publishing the website

On GitHub: **Settings → Pages → Build and deployment → Deploy from a branch**, branch `main`,
folder `/docs`. The site updates a minute or two after each push.

GitHub Pages lets browsers cache files for 10 minutes. When you change `app.js`, `config.js` or
`style.css`, bump the `?v=` number on their tags in `docs/index.html` so visitors get the new
files together with the new page.

## Updating GCZMA after new meetings

```bash
uv run bakasur mom convert new_pdfs/ -o ~/Desktop/amche/gczma_mom_output   # in bakasur
./scripts/publish.sh --public                                               # here
git add docs/data/gczma-minutes.json && git commit -m "Add new meetings" && git push
```

`publish.sh` needs a one-time `hf auth login` with a token that can write to the `ourgoaindata`
organisation on Hugging Face.

## Adding a collection

1. Convert the PDFs with bakasur (`bakasur to-md-batch in_dir -o out_dir`).
2. Write a builder for it (copy `scripts/build_dataset.py`; usually only the folder-name parsing
   and titles change). It must produce the Hugging Face folder (PDFs, Markdown,
   `documents.parquet`, `pages.parquet`, `documents.csv`, a card) and an index file.
3. Upload with `scripts/publish_hf.py <folder> --repo ourgoaindata/<collection>`.
4. Put the index at `docs/data/<collection>.json` and add an entry to `collections` in
   `docs/config.js`.

Index format: `{"generated": ISO time, "dataset": "...", "docs": [ ... ]}`, one object per
document with `id`, `n` (number or null), `d` (date `YYYY-MM-DD`), `k` (kind: `minutes`,
`corrigendum`, `revised`, `other`, ...), `t` (title), `h` (first line), `p` (pages), `pdf` and
`md` (paths in the dataset), `pb` and `mb` (sizes), `s` (subjects: `[[heading, page], ...]`)
and optionally `note`. The `pages` dataset config needs columns `id`, `page`, `text`.

## How the website works

The browser loads each collection's index once, so browsing, sorting and the quick search
(numbers, dates, case subjects) need no server. PDFs and Markdown come straight from Hugging
Face. Full-text search uses the Hugging Face dataset viewer's search API over each collection's
`pages` table, so every hit opens the PDF at the right page. That only works for public
datasets.

Links keep state, e.g.
`#/gczma-minutes/y/2015?c=gczma-minutes&doc=MoM-112_2015-01-28&page=106` opens meeting 112 at
page 106, so they can be cited.

To test locally, put a few files under `docs/local-data/<collection>/` in the same paths as on
Hugging Face, set that collection's `fileBase` to that folder in `config.js`, and run
`python3 -m http.server -d docs`.
