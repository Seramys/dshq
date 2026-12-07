"""q icon with the official whale in the counter (two treatments)."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "reference" / "deepseek-whale-black.svg"
OUT = ROOT / "dshq"

s = SRC.read_text(encoding="utf-8")
d = re.search(r'd="([^"]+)"', s).group(1)
parts = [p.strip() + "Z" for p in d.split("Z") if p.strip()]
body, belly, eye, pupil = parts
BW, BH = 56.2024, 41.3595

WHALE_FILL = {
    "light": ("#EFEBFF", "#FFFFFF", "#FFFFFF"),
    "purple": ("url(#q_body)", "#FFFFFF", "#FFFFFF"),
}


def qicon(name, mode, whale_w, tile=False):
    sc = whale_w / BW
    tx = 96 - whale_w / 2
    ty = 96 - BH * sc / 2
    bfill, bellyfill, eyefill = WHALE_FILL[mode]
    grad = '''  <defs>
    <linearGradient id="q_body" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8B7BFF"/>
      <stop offset="1" stop-color="#5E54FF"/>
    </linearGradient>
  </defs>'''
    if mode == "light":
        bowl = '  <circle cx="96" cy="96" r="60" fill="url(#q_body)"/>'
    else:
        bowl = '  <circle cx="96" cy="96" r="60" fill="none" stroke="url(#q_body)" stroke-width="22"/>'
    frame = ''
    if tile:
        frame = '  <rect x="16" y="16" width="224" height="224" rx="52" fill="#F7F9FF" stroke="#232B40" stroke-width="8"/>\n'
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="dshq">
  <title>dshq — whale q</title>
{grad}
{frame}{bowl}
  <rect x="140" y="40" width="26" height="168" rx="13" fill="url(#q_body)"/>
  <g transform="translate({tx:.3f},{ty:.3f}) scale({sc:.4f})">
    <path d="{body}" fill="{bfill}"/>
    <path d="{belly}" fill="{bellyfill}"/>
    <path d="{eye}" fill="{eyefill}"/>
    <path d="{pupil}" fill="#232B40"/>
  </g>
  <circle cx="153" cy="214" r="10" fill="#3ECFBE" stroke="#232B40" stroke-width="4"/>
</svg>
'''
    (OUT / name).write_text(svg, encoding="utf-8")


qicon("dshq-qicon-light.svg", "light", 82)
qicon("dshq-qicon-ring.svg", "purple", 74)
qicon("dshq-qicon-ring-tile.svg", "purple", 70, tile=True)
print("qicons written")
