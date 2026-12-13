#!/usr/bin/env python3
"""Aion2DpsMeter : les codes des compétences du Pugiliste (Brawler) en forme Rampage.

Le Pugiliste passe en Rampage (sa forme berserk) et lance alors d'autres
compétences, chacune avec son propre code : « Whirlwind [Rampage] » 19080000…
Ce script les relève dans les noms anglais du jeu (src/data/i18n/skills/en.json)
et écrit public/src/js/a2dFighterForms.js, que le panneau Détails lit pour
séparer les dégâts « forme normale » et « Rampage ».

À relancer après chaque mise à jour des données du jeu (nouveaux codes au 16/12) :
    python3 tools/fighter-forms.py
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src/data/i18n/skills/en.json"
OUT = ROOT / "public/src/js/a2dFighterForms.js"

# « [Rampage] » marque une compétence de la forme ; « Rampage » seul est la
# compétence qui y fait entrer (comptée en forme normale, on la lance avant).
TAG = re.compile(r"\[Rampage\]", re.I)


def main() -> None:
    names = json.loads(SRC.read_text(encoding="utf-8"))
    codes = sorted(
        int(k) for k, v in names.items()
        if k.isdigit() and 19_000_000 <= int(k) < 20_000_000 and isinstance(v, str) and TAG.search(v)
    )
    body = ",".join(str(c) for c in codes)
    OUT.write_text(
        "// Aion2DpsMeter : les compétences du Pugiliste en forme Rampage (berserk).\n"
        "// Généré par tools/fighter-forms.py depuis src/data/i18n/skills/en.json : ne pas modifier à la main.\n"
        f"window.A2D_RAMPAGE = new Set([{body}]);\n",
        encoding="utf-8",
    )
    print(f"{len(codes)} codes Rampage écrits dans {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
