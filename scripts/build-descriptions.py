#!/usr/bin/env python3
"""Pull ARAM Mayhem augment names and descriptions from Community Dragon.

Numbers come from the augment's own spell values. A phrase whose number
cannot be resolved is dropped. Nothing in the output is a ranking.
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
ICON_RE = re.compile(r"%i:[^%]+%")
BRACE_RE = re.compile(r"\{\{[^}]*\}\}")
TOKEN_RE = re.compile(r"@([A-Za-z_][A-Za-z0-9_]*)(?:\*([0-9.]+))?@%?")
WS_RE = re.compile(r"\s+")
PLACEHOLDER_RE = re.compile(r"[…↓]|#\s*$|@[^@\s]+@")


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


def flat_number(values):
    if not values:
        return None
    rounded = [round(float(value), 4) for value in values]
    unique = sorted(set(rounded))
    if len(unique) == 1:
        return unique[0]
    return (unique[0], unique[-1])


def format_number(value):
    if isinstance(value, tuple):
        return f"{format_number(value[0])} to {format_number(value[1])}"
    number = float(value)
    if abs(number - round(number)) < 0.001:
        return str(int(round(number)))
    text = f"{number:.2f}".rstrip("0").rstrip(".")
    return text


def data_values(spell):
    found = {}
    for entry in (spell or {}).get("DataValues") or []:
        number = flat_number(entry.get("values") or [])
        if number is not None and entry.get("name"):
            found[entry["name"]] = number
    return found


def simple_calculation(calc, values):
    """Resolve a calculation only when it is a plain number or flat data values."""
    if not isinstance(calc, dict):
        return None
    parts = calc.get("mFormulaParts") or []
    if not parts:
        return None
    if all(part.get("__type") == "NumberCalculationPart" and "mNumber" in part for part in parts):
        return format_number(sum(float(part["mNumber"]) for part in parts))
    if len(parts) == 1 and parts[0].get("__type") == "ByCharLevelInterpolationCalculationPart":
        start = float(parts[0].get("mStartValue") or 0)
        end = float(parts[0].get("mEndValue") or start)
        if abs(start - end) < 0.01:
            return format_number(start)
        return f"{format_number(start)} to {format_number(end)}"
    total = 0
    for part in parts:
        if part.get("__type") != "NamedDataValueCalculationPart":
            return None
        name = part.get("mDataValue")
        if name not in values or isinstance(values[name], tuple):
            return None
        total += values[name]
    multiplier = 1
    mult = calc.get("mMultiplier") or {}
    if isinstance(mult, dict) and "mNumber" in mult:
        multiplier = float(mult["mNumber"])
    total *= multiplier
    if calc.get("mDisplayAsPercent"):
        return f"{format_number(total * 100)}%"
    return format_number(total)


def tooltip_percent(spell, values):
    """One tooltip-only percent calculation, used when the token name is a hash."""
    calcs = (spell or {}).get("mSpellCalculations") or {}
    tooltip = [calc for calc in calcs.values() if isinstance(calc, dict) and calc.get("tooltipOnly")]
    if len(tooltip) != 1:
        return None
    calc = tooltip[0]
    parts = calc.get("mFormulaParts") or []
    if len(parts) != 1 or parts[0].get("__type") != "NamedDataValueCalculationPart":
        return None
    name = parts[0].get("mDataValue")
    if name not in values or isinstance(values[name], tuple):
        return None
    multiplier = 1
    mult = calc.get("mMultiplier") or {}
    if isinstance(mult, dict) and "mNumber" in mult:
        multiplier = float(mult["mNumber"])
    return format_number(values[name] * multiplier)


def resolve_token(name, multiplier, values, calcs, spell):
    if name in values:
        number = values[name]
        if isinstance(number, tuple):
            scaled = tuple(part * multiplier for part in number)
        else:
            scaled = number * multiplier
        return format_number(scaled)
    if multiplier == 1 and name in calcs:
        return simple_calculation(calcs[name], values)
    if multiplier == 1 and ("Percent" in name or "Tooltip" in name):
        return tooltip_percent(spell, values)
    return None


def tidy(text):
    text = text.replace(" .", ".")
    text = re.sub(r"\s+([,.;])", r"\1", text)
    text = re.sub(r"\(\s*\)", "", text)
    text = re.sub(r"\b(below|of|by|per|equal to)\s+(?=[,.]|$)", "", text)
    text = re.sub(r"\bGain\s*(?=[,.])", "", text)
    text = WS_RE.sub(" ", text).strip(" ,;-")
    text = re.sub(r"\s+\.", ".", text)
    if text and text[0].islower():
        text = text[0].upper() + text[1:]
    return text


def clean_effect(raw, spell):
    if not raw:
        return ""
    values = data_values(spell)
    calcs = (spell or {}).get("mSpellCalculations") or {}
    text = raw.replace("&nbsp;", " ")
    text = re.sub(r"(<br\s*/?>\s*)+", ". ", text, flags=re.I)
    text = TAG_RE.sub("", text)
    text = ICON_RE.sub("", text)
    text = BRACE_RE.sub("", text)
    text = re.sub(r"\.{2,}", ". ", text)

    def replace(match):
        multiplier = float(match.group(2)) if match.group(2) else 1
        resolved = resolve_token(match.group(1), multiplier, values, calcs, spell)
        if resolved is None:
            return match.group(0)
        if match.group(0).endswith("%") or resolved.endswith("%"):
            return resolved if resolved.endswith("%") else f"{resolved}%"
        return resolved

    text = TOKEN_RE.sub(replace, text)
    kept = []
    for sentence in re.split(r"(?<=[.!?])\s+", text):
        if "@" in sentence:
            continue
        sentence = tidy(sentence)
        if not sentence or PLACEHOLDER_RE.search(sentence):
            continue
        if not sentence.endswith((".", "!", "?")):
            sentence = f"{sentence}."
        kept.append(sentence)
    result = tidy(" ".join(kept))
    result = re.sub(r"\.{2,}", ".", result)
    if PLACEHOLDER_RE.search(result) or "@" in result:
        return ""
    return result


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

    by_name = {}
    for value in kiwi.values():
        if not isinstance(value, dict) or value.get("__type") != "AugmentData":
            continue
        name = strings.get((value.get("NameTra") or "").lower(), "").strip()
        raw = strings.get((value.get("DescriptionTra") or "").lower(), "")
        root = value.get("RootSpell")
        spell = {}
        if root and isinstance(kiwi.get(root), dict):
            spell = kiwi[root].get("mSpell") or {}
        effect = clean_effect(raw, spell)
        if not name:
            continue
        by_name[name.lower()] = {
            "name": name,
            "effect": effect,
            "icon": icon_url(value.get("AugmentLargeIconPath") or ""),
        }

    stats = load_json(ROOT / "bundled" / "arammayhem" / "augments.json")
    matched = {}
    missing = []
    empty = []
    for row in stats["rows"]:
        english = row["name"]["en"]
        record = by_name.get(english.lower())
        if record is None:
            missing.append(english)
            continue
        if not record["effect"]:
            empty.append(english)
        matched[row["augmentId"]] = record

    payload = {
        "source": "Community Dragon mirror of Riot game files (kiwi.bin.json and the English string table).",
        "sourceUrl": "https://raw.communitydragon.org/latest/game/maps/modespecificdata/kiwi.bin.json",
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "note": "Augment text is from the game, via Community Dragon.",
        "matched": len(matched),
        "missingNames": missing,
        "unresolvedNames": empty,
        "byAugmentId": matched,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT} matched={len(matched)} missing={len(missing)} unresolved={len(empty)}")
    if empty:
        print("unresolved:", ", ".join(empty[:20]))


if __name__ == "__main__":
    main()
