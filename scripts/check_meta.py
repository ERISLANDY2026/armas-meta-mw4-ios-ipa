#!/usr/bin/env python3
"""Robot del canal de metas de «Armas Meta MW4».

Revisa las páginas de arma de CODMunity (la fuente del meta: estadísticas
y tasa de elección reales; Activision no publica un meta oficial) y, si la
mejor clase de Warzone de alguna arma seguida cambió (rol, código de
clase, accesorios o tasa de elección), republica `meta.json` en la raíz
del repo con la versión incrementada. La app lee ese JSON al abrir y al
pulsar «BUSCAR ACTUALIZACIONES DE ARMAS META».

Sin cambios -> no toca el archivo (el workflow no commitea nada).
Si una página falla o no parsea, esa arma conserva sus datos anteriores.
"""
import html
import json
import re
import sys
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
META = ROOT / "meta.json"
UA = {"User-Agent": "Mozilla/5.0 (meta-check bot; Armas Meta MW4)"}

SLUGS = {
    "osprey": "cronen-osprey",
    "hyeon": "hyeon-burst",
    "m4": "m4",
    "kastov": "kastov-762",
    "axion": "axion",
    "patriot": "patriot-xmr",
    "squall": "cronen-squall",
    "oden": "oden",
    "han86": "han-86",
    "vel46": "vel-46",
    "iso": "iso-nightshade",
    "striga": "wz-55-striga",
    "ppsh": "ppsh-41",
    "csg35": "csg-35",
    "nyx": "x-58-nyx",
}
ROLE_ES = {
    "Long Range": "Largo alcance",
    "Close Range": "Corto alcance",
    "Sniper Support": "Apoyo de francotirador",
    "Versatile": "Versátil",
    "All Range": "Todo alcance",
}
TYPE_ES = {
    "Optic": "Mira", "Muzzle": "Boca de cañón", "Barrel": "Cañón",
    "Underbarrel": "Acople inferior", "Magazine": "Cargador",
    "Ammunition": "Munición", "Stock": "Culata", "Laser": "Láser",
    "Rear Grip": "Empuñadura trasera", "Grip": "Empuñadura",
    "Apex": "Ápex", "Perk": "Ventaja", "Fire Mods": "Modos de disparo",
}
BUILD_RE = re.compile(
    r"build in Warzone:</strong> <!-- -->([^<]+)</p>"
    r"<ul class=\"wp2-atts\">(.*?)</ul>"
    r"<span class=\"wp2-code\"><small>Build code</small><b>([^<]+)</b>",
    re.S,
)
ATT_RE = re.compile(r"<li>(.*?)<!-- --> <small>([^<]+)</small></li>")
PICK_RE = re.compile(r"Pick Rate[^0-9]{0,30}([0-9.]+%)")


def fetch(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", errors="ignore")


def icon_url(name):
    slug = name.lower().replace('"', "").replace("-", "_")
    slug = re.sub(r"[^a-z0-9]+", "_", slug).strip("_")
    slug = re.sub(r"_+", "_", slug)
    return f"https://assets.codmunity.gg/optimized/{slug}_mw4_icon.webp"


STAT_LABELS = [
    ("TTK (0-10m)", "ttk_0_10"), ("TTK (10-40m)", "ttk_10_40"),
    ("TTK (40-80m)", "ttk_40_80"), ("TTK (80-120m)", "ttk_80_120"),
    ("Fire Rate", "fire_rate"), ("Bullet Velocity", "bullet_velocity"),
    ("Hitscan Range", "hitscan_range"), ("ADS Speed", "ads_speed"),
    ("Reload Speed", "reload_speed"),
]


def parse_stats(page):
    """Estadísticas reales de la página viva del arma (bloque Key Stats
    + TTK medio y EaseScore de su clase n.º 1). Lo que la fuente no
    publica (p. ej. daño por bala) no se inventa: se omite."""
    s = {}
    for label, key in STAT_LABELS:
        m = re.search(
            r"<span>" + re.escape(label) +
            r"</span><strong>([\d,]+)<!-- --> <small>([^<]+)</small>", page)
        if m:
            s[key] = m.group(1).replace(",", "") + " " + m.group(2)
    m = re.search(r"<span>Magazine Size</span><strong>([\d,]+)<!-- -->", page)
    if m:
        s["mag_size"] = m.group(1)
    m = re.search(r"base EaseScore of ([\d.]+)/10", page)
    if m:
        s["ease_score"] = m.group(1) + "/10"
    first = page.find('<div class="wx-stats">')
    if first >= 0:
        blk = page[first:first + 1600]
        avgs = re.findall(
            r"Avg TTK<!-- --> <!-- -->([\d\u2013\-]+) m</small><b>([\d,]+)<i>ms</i>", blk)
        if avgs:
            s["loadout_ttk"] = {
                "ttk_" + a.replace("\u2013", "_") + " m": b + " ms" for a, b in avgs}
        m = re.search(r"EaseScore</small><b>([\d.]+)<i>/10</i>", blk)
        if m:
            s["loadout_ease_score"] = m.group(1) + "/10"
    return s


def parse_weapon(slug):
    page = fetch(f"https://codmunity.gg/weapon/mw4/{slug}")
    m = BUILD_RE.search(page)
    if not m:
        return None
    role_en, atts_html, code = m.group(1).strip(), m.group(2), m.group(3).strip()
    atts = [
        {"name": html.unescape(a).strip(), "type": t.strip()}
        for a, t in ATT_RE.findall(atts_html)
    ]
    if not atts:
        return None
    pick = PICK_RE.search(page)
    return {
        "role": ROLE_ES.get(role_en, role_en),
        "build_code": code,
        "pick_rate": pick.group(1) if pick else None,
        "attachments": atts,
        "stats": parse_stats(page),
    }


def main():
    data = json.loads(META.read_text(encoding="utf-8"))
    changed = False
    for w in data["weapons"]:
        slug = SLUGS.get(w["id"])
        if not slug:
            continue
        try:
            fresh = parse_weapon(slug)
        except Exception as e:  # red caída o timeout: se conserva lo anterior
            print(f"AVISO: {slug}: {e}", file=sys.stderr)
            continue
        if fresh is None:
            print(f"AVISO: {slug}: sin bloque de clase parseable", file=sys.stderr)
            continue

        old_atts = [(a["name"], a["type"]) for a in w["attachments"]]
        new_atts = [(a["name"], a["type"]) for a in fresh["attachments"]]
        if (
            w["build_code"] != fresh["build_code"]
            or w["role"] != fresh["role"]
            or old_atts != new_atts
            or (fresh["pick_rate"] and w.get("pick_rate") != fresh["pick_rate"])
        ):
            changed = True
            print(f"CAMBIO en {w['name']}: {w['build_code']} -> {fresh['build_code']}")
            by_name = {a["name"]: a for a in w["attachments"]}
            merged = []
            for a in fresh["attachments"]:
                prev = by_name.get(a["name"])
                if prev:
                    merged.append(prev)
                else:
                    merged.append({
                        "name": a["name"],
                        "type": a["type"],
                        "type_es": TYPE_ES.get(a["type"], a["type"]),
                        "icon": icon_url(a["name"]),
                        "fit": "interno" if a["type"] in ("Ammunition", "Apex")
                               else "aproximado",
                    })
            w["attachments"] = merged
            w["build_code"] = fresh["build_code"]
            w["role"] = fresh["role"]
            if fresh["pick_rate"]:
                w["pick_rate"] = fresh["pick_rate"]
        # Estadísticas: se refrescan siempre que la fuente las dé y
        # difieran de las guardadas (sin tocar el resto de la ficha).
        if fresh.get("stats") and w.get("stats") != fresh["stats"]:
            changed = True
            print(f"ESTADÍSTICAS actualizadas en {w['name']}")
            w["stats"] = fresh["stats"]

    # Selección meta (v1.2): la app la compone desde su biblioteca
    # interna; el canal solo dice CUÁLES son meta (tasa ≥ 1%).
    def _pick(w):
        try:
            return float(str(w.get("pick_rate", "0")).rstrip("%").replace(",", "."))
        except ValueError:
            return 0.0

    new_meta = [w["id"] for w in data["weapons"] if _pick(w) >= 1.0]
    if new_meta != data.get("meta_ids"):
        changed = True
        print(f"Selección meta: {data.get('meta_ids')} -> {new_meta}")
        data["meta_ids"] = new_meta

    if changed:
        data["version"] = int(data.get("version", 1)) + 1
        data["updated_at"] = date.today().isoformat()
        META.write_text(
            json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True) + "\n",
            encoding="utf-8",
        )
        print(f"meta.json republicado: versión {data['version']}")
    else:
        print("Sin cambios en el meta.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
