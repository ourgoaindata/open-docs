#!/usr/bin/env python3
"""Upload the folder built by build_dataset.py to a Hugging Face dataset repo.

Log in once with `uvx --from huggingface_hub hf auth login` (a token with write access to the
organisation), then:

    uv run --with 'huggingface_hub<2' python scripts/publish_hf.py build/hf            # private
    uv run --with 'huggingface_hub<2' python scripts/publish_hf.py build/hf --public   # make public

The upload is resumable: if it stops, run the same command again.
"""

from __future__ import annotations

import argparse
import os

from huggingface_hub import HfApi


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", help="the hf/ folder written by build_dataset.py")
    ap.add_argument("--repo", default=os.environ.get("HF_REPO", "ourgoaindata/gczma-minutes"))
    ap.add_argument("--public", action="store_true", help="make the dataset public after upload")
    args = ap.parse_args()

    api = HfApi()
    print("Logged in as", api.whoami()["name"])
    api.create_repo(args.repo, repo_type="dataset", private=True, exist_ok=True)
    api.upload_large_folder(repo_id=args.repo, folder_path=args.folder, repo_type="dataset")
    if args.public:
        api.update_repo_settings(args.repo, repo_type="dataset", private=False)
    info = api.dataset_info(args.repo)
    print(f"Done: https://huggingface.co/datasets/{args.repo} ({'private' if info.private else 'public'})")


if __name__ == "__main__":
    main()
