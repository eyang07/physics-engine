"""``python -m casestudies [id ...] [--list] [--out DIR] [--viewer DIR] [--synthesis]``."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from casestudies import DEFAULT_OUT, STUDIES, load, publish, run


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m casestudies", description=__doc__)
    parser.add_argument("ids", nargs="*", help="case studies to run (default: all)")
    parser.add_argument("--list", action="store_true", help="list the case studies and exit")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help=f"output directory (default {DEFAULT_OUT})")
    parser.add_argument("--viewer", type=Path, default=None,
                        help="also copy the packages there with an index.json (make casestudies: "
                        "viewer/public/data/casestudies)")
    parser.add_argument("--synthesis", action="store_true",
                        help="also run Lyapunov synthesis where a study offers it (not deterministic)")
    args = parser.parse_args(argv)
    if args.list:
        for study_id in STUDIES:
            print(f"{study_id:20s} {load(study_id).TITLE}")
        return
    for study_id in args.ids or STUDIES:
        path = run(study_id, args.out, synthesis=args.synthesis)
        claims = json.loads(path.read_text(encoding="utf-8"))["claims"]
        print(f"{study_id}: {path}")
        for claim in claims:
            print(f"  {claim['id']:40s} {claim['standing']} ({claim['vacuity']})")
    if args.viewer is not None:
        print(f"index: {publish(args.out, args.viewer)}")


if __name__ == "__main__":
    main()
