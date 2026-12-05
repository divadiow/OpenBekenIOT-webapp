# OBK Web App (for OBK devices) and Support Devices List
See deployed page at https://openbekeniot.github.io/webapp/devicesList.html

## Checking device entries

Run the same schema check used by GitHub Actions:

```sh
python -m pip install jsonschema==4.26.0
python scripts/validate-devices.py
```

`schema.json` describes the device catalogue, including entries whose GPIO mapping
is not yet known. Only `name` and `chip` are required. Empty or missing `pins` are
allowed, and `pin_notes` is optional descriptive information, not configuration.
Other metadata fields may be added without changing the schema.

Use `bDetailed: "1"` for a detailed flashing guide and `"0"` for an ordinary
discussion. Store a complete `flags` bitmask as a decimal string to avoid losing
bits in JavaScript. Omit it when flags should stay unchanged. The older `flag`
field is a single index to enable, so renaming it to `flags` changes its meaning.

The check validates record structure and the unsigned 64-bit range of flag masks.
Pin roles, command syntax and the target
firmware's byte limits still need to be checked when adding a configuration.

## Device database licence

The supported devices database in [`devices.json`](devices.json) is made available under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/), as explained in [LICENSE-DATA.md](LICENSE-DATA.md).

**This applies only to the device database**, not to the web application's source code, firmware or third-party content linked from device records (such as photos and teardown articles).

Reuse of licensed database material requires appropriate attribution to the OpenBeken contributors, a reference to CC BY 4.0, and identification of any changes. Include a link to the [original database](https://github.com/OpenBekenIOT/webapp/blob/main/devices.json) where reasonably practicable. Links to the original device discussions or teardown threads are also appreciated.
