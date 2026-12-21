#!/usr/bin/env python3
"""Pull ARAM Mayhem augment names and descriptions from Community Dragon.

Community Dragon mirrors Riot's game files. This script keeps the game's
wording, strips markup, and replaces numbers it cannot resolve with an
ellipsis. It does not rank augments or write reasons.
"""

import json
import re
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "bundled" / "descriptions.json"
KIWI_URL = "https://raw.communitydragon.org/latest/game/maps/modespecificdata/kiwi.bin.json"
STRINGS_URL = "https://raw.communitydragon.org/latest/game/en_us/data/menu/en_us/lol.stringtable.json"
CACHE = Path("/tmp/cdragon")

TAG_RE = re.compile(r"<[^>]+>")
PLACE_RE = re.compile(r"@([^@]+)@")
ICON_RE = re.compile(r"%i:[^%]+%")
BRACE_RE = re.compile(r"\{\{[^}]*\}\}")
WS_RE = re.compile(r"\s+")


def fetch(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "mayhem-notes"})
    with urllib.request.urlopen(req, timeout=120) as response:
        dest.write_bytes(response.read())


def load_json(path: Path):
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def clean_effect(text: str) -> str:
    if not text:
        return ""
    text = text.replace("<br>", " ").replace("<br/>", " ").replace("&nbsp;", " ")
    text = TAG_RE.sub("", text)
    text = ICON_RE.sub("", text)
    text = BRACE_RE.sub("", text)
    text = PLACE_RE.sub("…", text)
    text = text.replace(" .", ".")
    text = WS_RE.sub(" ", text).strip()
    return text


def icon_url(tex_path: str) -> str:
    if not tex_path:
        return ""
    lowered = tex_path.replace("\\", "/").lstrip("/").lower()
    if lowered.endswith(".tex"):
        lowered = lowered[:-4] + ".png"
    return f"https://raw.communitydragon.org/latest/game/{lowered}"


def main() -> None:
    kiwi_path = CACHE / "kiwi.bin.json"
    strings_path = CACHE / "en_us.stringtable.json"
    fetch(KIWI_URL, kiwi_path)
    fetch(STRINGS_URL, strings_path)
    kiwi = load_json(kiwi_path)
    strings = load_json(strings_path)["entries"]

    by_key = {}
    for value in kiwi.values():
        if not isinstance(value, dict) or value.get("__type") != "AugmentData":
            continue
        name_key = (value.get("NameTra") or "").lower()
        desc_key = (value.get("DescriptionTra") or "").lower()
        name = strings.get(name_key, "").strip()
        effect = clean_effect(strings.get(desc_key, ""))
        if not name:
            continue
        record = {
            "name": name,
            "effect": effect,
            "icon": icon_url(value.get("AugmentLargeIconPath") or ""),
            "platformId": value.get("AugmentPlatformId"),
        }
        by_key[name.lower()] = record

    stats = load_json(ROOT / "bundled" / "arammayhem" / "augments.json")
    matched = {}
    missing = []
    for row in stats["rows"]:
        english = row["name"]["en"]
        record = by_key.get(english.lower())
        if record is None:
            missing.append(english)
            continue
        matched[row["augmentId"]] = record

    payload = {
        "source": "Community Dragon mirror of Riot game files (kiwi.bin.json and the English string table).",
        "sourceUrl": "https://raw.communitydragon.org/latest/game/maps/modespecificdata/kiwi.bin.json",
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "note": "Effect text is the game's description with markup removed. Unresolved numbers are shown as an ellipsis. This file is not a ranking.",
        "matched": len(matched),
        "missingNames": missing,
        "byAugmentId": matched,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT} matched={len(matched)} missing={len(missing)}")
    if missing:
        print("missing:", ", ".join(missing[:30]))


if __name__ == "__main__":
    main()
