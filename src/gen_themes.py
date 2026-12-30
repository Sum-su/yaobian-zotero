#!/usr/bin/env python3
"""Generate src/themes.js from the 72 generated VS Code themes.

The 36 projected families come from C:/temp/yaobian-vscode/themes (the
cherry.py -> roles.py -> gen.py pipeline). This script only *reads* colours
out of it. AUTHORED_FAMILIES are written here instead: palettes that exist
only in the Zotero plugin and have no VS Code counterpart yet.

Two consumers, two contracts:

  * the Zotero reader theme wants exactly {background, foreground}
  * the Zotero main-window chrome wants the role set that maps onto Zotero's
    --material-* / --fill-* / --accent-* variables

For projected families both are views of the same VS Code theme. Authored
families specify both directly.

Run:  python gen_themes.py
"""
import glob
import json
import os
import re
import sys

THEMES_DIR = os.environ.get("YAOBIAN_THEMES", r"C:\temp\yaobian-vscode\themes")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "themes.js")

SUFFIX = re.compile(r"[（(]\s*(浅色?|深色?|light|dark)\s*[）)]\s*$", re.I)

# VS Code role -> the slot name bootstrap.js reads. First hit wins.
ROLES = {
    "background": ["editor.background"],
    "foreground": ["editor.foreground"],
    "side": ["sideBar.background"],
    "tab": ["editorGroupHeader.tabsBackground", "tab.inactiveBackground", "sideBar.background"],
    "surface": ["menu.background", "editorWidget.background", "dropdown.background"],
    "ink2": ["descriptionForeground", "sideBar.foreground"],
    "ink3": ["activityBar.inactiveForeground", "editorLineNumber.foreground"],
    "line": ["sideBar.border", "panel.border"],
    "accent": ["focusBorder", "button.background"],
    # Already carries its own alpha in the VS Code theme (e.g. #7BA89840), which
    # is exactly the "釉色半透明" the list selection wants.
    "select": ["list.activeSelectionBackground", "selection.background"],
}


# Zotero-only families. 高对比度 (issue #3) is an accessibility palette, not a
# port of an upstream VS Code theme, so it is authored here and appended after
# the projected 36. Besides the ten required roles it may set optional ones
# that bootstrap.js honours only when present:
#   onAccent    text painted on accent-coloured fills (buttons, inputs)
#   azure       accent used for graphics (progress, strokes)
#   quaternary  stronger 4th-level fill / muted ink
#   quinary     5th-level fill / dividers
#   onSelect    text on the selected-row fill; Zotero's own white icons
#               are used on that fill, so select must be dark enough for them
#   stripe      alternate-row fill (same as background keeps paper uniform)
# Contrast is not a matter of taste here: tests/high-contrast.test.mjs measures
# every pair below and fails if a tweak drops one under its target.
AUTHORED_FAMILIES = [
    {
        "id": "gao-dui-bi",
        "name": "高对比度",
        # Empty like the projected Chinese-named families: the menu shows
        # 高对比度 alone rather than a stray bilingual suffix.
        "nameEn": "",
        # Selection is always a solid fill that works with Zotero's stock
        # white selected-row icons; the label colour is given by onSelect.
        # Pure white paper, pure black ink. Blue is the one chromatic accent:
        # #0033B3 keeps 9.88:1 on white and 9.88:1 for white text on itself.
        "light": {
            "background": "#FFFFFF",
            "foreground": "#000000",
            "side": "#FFFFFF",
            "tab": "#FFFFFF",
            "surface": "#FFFFFF",
            "ink2": "#1F1F1F",
            "ink3": "#3D3D3D",
            "line": "#000000",
            "accent": "#0033B3",
            # Selected rows use the accent as a solid fill carrying white text
            # and Zotero's stock white selected-row icons: #0033B3 gives both
            # 9.88:1, and stands 9.88:1 apart from the white paper. A
            # translucent tint would wash them out on a pale blue.
            "select": "#0033B3",
            "onAccent": "#FFFFFF",
            "azure": "#0033B3",
            "quaternary": "#757575",
            "quinary": "#8A8A8A",
            "onSelect": "#FFFFFF",
            "stripe": "#FFFFFF",
        },
        # Pure black paper, pure white ink. Amber is the accent role and its
        # foreground is black (14.88:1), never white. Greys for secondary and
        # tertiary text stay brighter than AAA (7:1). Selected rows use their
        # own solid deep blue below rather than the accent fill; its white
        # label and icons clear AA at 6.66:1 without giving up the 3:1 edge.
        "dark": {
            "background": "#000000",
            "foreground": "#FFFFFF",
            "side": "#000000",
            "tab": "#000000",
            "surface": "#000000",
            "ink2": "#E6E6E6",
            "ink3": "#CCCCCC",
            "line": "#B3B3B3",
            "accent": "#FFD60A",
            # Amber stays the accent for text, buttons and focus rings, with
            # black on it (14.88:1). The selected row is different: Zotero
            # swaps in its stock white icons there, which vanish on amber.
            # A solid deep blue carries white text and those white icons at
            # 6.66:1, and stands 3.15:1 apart from the pure black paper.
            "select": "#005EA6",
            "onAccent": "#000000",
            "azure": "#FFD60A",
            "quaternary": "#757575",
            "quinary": "#666666",
            "onSelect": "#FFFFFF",
            "stripe": "#000000",
        },
    },
]


def pick(colors, names):
    for name in names:
        value = colors.get(name)
        if value and value != "#00000000":
            return value
    return None


def roles(colors):
    out = {}
    for slot, names in ROLES.items():
        value = pick(colors, names)
        if value is None:
            raise KeyError("no source colour for role %r in %s" % (slot, names[0]))
        out[slot] = value
    return out


def load_families():
    families = []
    for light_path in sorted(glob.glob(os.path.join(THEMES_DIR, "*-light.json"))):
        key = os.path.basename(light_path)[: -len("-light.json")]
        dark_path = os.path.join(THEMES_DIR, key + "-dark.json")
        if not os.path.exists(dark_path):
            continue
        with open(light_path, encoding="utf-8") as fh:
            light = json.load(fh)
        with open(dark_path, encoding="utf-8") as fh:
            dark = json.load(fh)
        name = SUFFIX.sub("", light.get("name", key)).strip() or key
        name_en = SUFFIX.sub("", dark.get("name", key)).strip() or name
        families.append(
            {
                "id": key,
                "name": name,
                "nameEn": name_en if name_en != name else "",
                "light": roles(light["colors"]),
                "dark": roles(dark["colors"]),
            }
        )
    projected = {family["id"] for family in families}
    for family in AUTHORED_FAMILIES:
        if family["id"] in projected:
            raise ValueError("authored family %r shadows a projected one" % family["id"])
    return families + [json.loads(json.dumps(family)) for family in AUTHORED_FAMILIES]


def main():
    families = load_families()
    if not families:
        sys.exit("no families found in %s" % THEMES_DIR)

    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(
            "/* Generated by gen_themes.py -- do not hand-edit.\n"
            "   %d families: the projected VS Code themes at %s\n"
            "   followed by the authored Zotero-only families. */\n" % (len(families), THEMES_DIR)
        )
        fh.write(
            "var YAOBIAN_THEMES = %s;\n"
            % json.dumps(families, ensure_ascii=False, indent=1)
        )
    print("wrote %s  (%d families)" % (OUT, len(families)))


if __name__ == "__main__":
    main()
