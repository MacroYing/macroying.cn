#!/usr/bin/env python3
"""Rebuild the Sarasa Gothic SC web font subsets used by the site.

Source fonts: Sarasa Gothic SC (SIL OFL 1.1) — Light / Regular / Semibold / Bold.
Subset corpus: tools/fonts/subset-chars.txt (通用规范汉字表 + GB2312 + every
character used by the site), so the site never falls back to a system CJK font.

Each weight is emitted as one woff2 file under assets/fonts/. Deploy limit: a
single file must stay below 4 MB; the current subsets land around 1.2 MB.

  1) npm pack sarasa-gothic-sc@0.36.0 && tar -xzf sarasa-gothic-sc-0.36.0.tgz
  2) pip install fonttools brotli
  3) python tools/build_fonts.py --dir /path/to/package
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

WEIGHTS = {
    "300": "sarasa-gothic-sc-light.ttf",
    "400": "sarasa-gothic-sc-regular.ttf",
    "600": "sarasa-gothic-sc-semibold.ttf",
    "700": "sarasa-gothic-sc-bold.ttf",
}
FEATURES = "kern,liga,ccmp,locl,calt"
LIMIT = 4 * 1024 * 1024


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", required=True, help="directory containing the Sarasa TTFs")
    parser.add_argument("--out", default="assets/fonts", help="output directory")
    args = parser.parse_args()

    root = Path(__file__).resolve().parent.parent
    corpus = root / "tools" / "fonts" / "subset-chars.txt"
    if not corpus.is_file():
        print(f"missing corpus: {corpus}", file=sys.stderr)
        return 1

    outdir = root / args.out
    outdir.mkdir(parents=True, exist_ok=True)
    src = Path(args.dir)

    for weight, name in WEIGHTS.items():
        source = src / name
        if not source.is_file():
            print(f"missing source font: {source}", file=sys.stderr)
            return 1
        target = outdir / f"sarasa-gothic-sc-{weight}.woff2"
        subprocess.run(
            [
                sys.executable,
                "-m",
                "fontTools.subset",
                str(source),
                f"--text-file={corpus}",
                f"--output-file={target}",
                "--flavor=woff2",
                f"--layout-features={FEATURES}",
                "--no-hinting",
                "--desubroutinize",
            ],
            check=True,
        )
        size = target.stat().st_size
        flag = "OK" if size < LIMIT else "TOO BIG"
        print(f"{target.name}: {size / 1024 / 1024:.2f} MB ({flag})")
        if size >= LIMIT:
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
