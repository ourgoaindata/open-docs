#!/usr/bin/env bash
# Rebuild everything from bakasur's MoM output and upload it. Run from the repo root on the
# computer that has the files. Add --public to make the dataset public.
set -euo pipefail
SRC="${SRC:-$HOME/Desktop/amche/gczma_mom_output}"
export HF_REPO="${HF_REPO:-ourgoaindata/gczma-minutes}"

uv run --with pyarrow python scripts/build_dataset.py "$SRC" -o build
cp build/site-index.json docs/data/gczma-minutes.json
uv run --with 'huggingface_hub<2' python scripts/publish_hf.py build/hf "$@"
echo "Now commit docs/data/gczma-minutes.json and push to update the website."
