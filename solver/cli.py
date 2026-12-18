import argparse
import json
from pathlib import Path

from api import solve


def main() -> None:
    parser = argparse.ArgumentParser(description="Print a ShaadiSync plan summary.")
    parser.add_argument("wedding", type=Path, help="Path to the wedding JSON file")
    args = parser.parse_args()

    try:
        with args.wedding.open(encoding="utf-8") as wedding_file:
            wedding = json.load(wedding_file)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))

    plan = solve(wedding)
    print(f"Wedding: {wedding['weddingId']}")
    print(f"Plan version: {plan['version']}")
    print(f"Status: {plan['status']}")
    print(f"Seated: {len(plan['assignments'])}/{len(wedding['guests'])}")
    print(f"Peace score: {plan['peaceScore']:.2f}/100")
    for violation in plan["violations"]:
        print(f"Violation: {violation}")


if __name__ == "__main__":
    main()
