"""Check catalogue structure and lossless 64-bit flag values."""

import argparse
import json
from pathlib import Path
import sys

from jsonschema import Draft202012Validator


root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("database", nargs="?", type=Path, default=root / "devices.json")
args = parser.parse_args()

with (root / "schema.json").open(encoding="utf-8") as source:
    schema = json.load(source)
with args.database.open(encoding="utf-8") as source:
    database = json.load(source)

Draft202012Validator.check_schema(schema)
errors = [
    f"{'/'.join(map(str, error.absolute_path)) or '/'}: {error.message}"
    for error in Draft202012Validator(schema).iter_errors(database)
]

# JSON Schema cannot apply a numeric maximum to a decimal string.
if not errors:
    for index, device in enumerate(database["devices"]):
        if "flags" in device and int(device["flags"]) > 18446744073709551615:
            errors.append(f"devices/{index}/flags: exceeds the unsigned 64-bit limit")

if errors:
    print("\n".join(errors), file=sys.stderr)
    sys.exit(1)

print(f"Validated {len(database['devices'])} device entries")
