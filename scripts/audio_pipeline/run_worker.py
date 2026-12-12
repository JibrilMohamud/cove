"""Run one bounded audio task without a platform-specific queue or HTTP host."""
from __future__ import annotations

import argparse
import json
from .worker import RunRequest, execute_pipeline


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kind", choices=("discover", "track", "align"))
    parser.add_argument("--max-jobs", type=int, default=1)
    parser.add_argument("--minutes", type=int, default=4)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--scan", action="store_true")
    args = parser.parse_args()
    request = RunRequest(
        kind=args.kind,
        execution_mode="direct",
        max_jobs=args.max_jobs,
        minutes=args.minutes,
        threads=args.threads,
        no_discovery=not args.scan,
    )
    executed = execute_pipeline(request)
    print(json.dumps({"executed": executed, "skipped": None if executed else "audio-compute-budget"}))


if __name__ == "__main__":
    main()
