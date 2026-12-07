"""Whale + q fusion mark: the whale body is the q bowl, the tail feeds the q stem."""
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


def build(name, width, tx, bottom, stem_x, stem_top, stem_bottom, stem_w, dot_cy, dot_r=13, tile=False, front=False):
    sc = width / BW
    ty = bottom - BH * sc
    gid = name.replace("-", "_") + "_body"
    whale = f'''  <g transform="translate({tx:.3f},{ty:.3f}) scale({sc:.4f})">
    <path d="{body}" fill="url(#{gid})"/>
    <path d="{belly}" fill="#FFFFFF"/>
    <path d="{eye}" fill="#FFFFFF"/>
    <path d="{pupil}" fill="#232B40"/>
  </g>'''
    stem = f'''  <rect x="{stem_x}" y="{stem_top}" width="{stem_w}" height="{stem_bottom - stem_top}" rx="{stem_w/2:.1f}" fill="url(#{gid})"/>'''
    dot = f'''  <circle cx="{stem_x + stem_w/2:.1f}" cy="{dot_cy}" r="{dot_r}" fill="#3ECFBE" stroke="#232B40" stroke-width="4"/>''' if dot_r else ''
    frame = ''
    if tile:
        frame = '  <rect x="16" y="16" width="224" height="224" rx="52" fill="#F7F9FF" stroke="#232B40" stroke-width="8"/>\n'
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="dshq">
  <title>dshq — whale q</title>
  <defs>
    <linearGradient id="{gid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8B7BFF"/>
      <stop offset="1" stop-color="#5E54FF"/>
    </linearGradient>
  </defs>
{frame}{whale if front else stem}
{stem if front else whale}
{dot}
</svg>
'''
    (OUT / name).write_text(svg, encoding="utf-8")


# standalone fusion: whale 186 wide, stem right of the head, mint dot at the descender
build("dshq-qwhale.svg", 186, 30, 178, 190, 88, 206, 26, 0, 0)

# tile version: a bit smaller inside the rounded square
build("dshq-qwhale-tile.svg", 158, 50, 182, 182, 96, 206, 24, 212, 9, tile=True)
print("qwhale written")

# variant with a small dot
build("dshq-qwhale-dot.svg", 186, 30, 178, 190, 88, 206, 26, 212, 9)

build("dshq-qwhale-front.svg", 186, 30, 178, 190, 44, 206, 26, 0, 0, front=True)
build("dshq-qwhale-front-dot.svg", 186, 30, 178, 190, 44, 206, 26, 212, 9, front=True)
