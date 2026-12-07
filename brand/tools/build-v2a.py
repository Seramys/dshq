"""v2 layout explorations: baseline monitor / spout check."""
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


def whale(prefix, width, bottom, grad_from="#8B7BFF", grad_to="#5E54FF"):
    sc = width / BW
    tx = (256 - width) / 2
    ty = bottom - BH * sc
    gid = f"{prefix}-body"
    return f'''  <defs>
    <linearGradient id="{gid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="{grad_from}"/>
      <stop offset="1" stop-color="{grad_to}"/>
    </linearGradient>
  </defs>
  <g transform="translate({tx:.3f},{ty:.3f}) scale({sc:.4f})">
    <path d="{body}" fill="url(#{gid})"/>
    <path d="{belly}" fill="#FFFFFF"/>
    <path d="{eye}" fill="#FFFFFF"/>
    <path d="{pupil}" fill="#232B40"/>
  </g>'''


def write(name, inner):
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="dshq">
  <title>dshq — whale</title>
{inner}
</svg>
'''
    (OUT / name).write_text(svg, encoding="utf-8")


# A — baseline monitor: whale above a heartbeat + check line
PULSE_A = "M48 214 H60 L70 198 L82 232 L94 190 L106 214 H150 L162 226 L198 190"
write("dshq-mark-v2a.svg", f'''{whale("v2a", 200, 186)}

  <path d="{PULSE_A}" fill="none" stroke="#232B40" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{PULSE_A}" fill="none" stroke="#3ECFBE" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>''')

# B — compact check rising from the blowhole, plus sparkle
SPOUT_B = "M144 70 L144 54 L157 54 L166 67 L190 34"
write("dshq-mark-v2b.svg", f'''{whale("v2b", 200, 216)}

  <path d="{SPOUT_B}" fill="none" stroke="#232B40" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{SPOUT_B}" fill="none" stroke="#3ECFBE" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M224 58 C226.2 68.1 230.9 72.8 241 75 C230.9 77.2 226.2 81.9 224 92 C221.8 81.9 217.1 77.2 207 75 C217.1 72.8 221.8 68.1 224 58 Z" fill="#5B8BF0"/>''')

# C — baseline only under the tail side + check, less busy
PULSE_C = "M40 206 H96 L106 190 L118 222 L130 182 L142 206 H176 L188 218 L220 186"
write("dshq-mark-v2c.svg", f'''{whale("v2c", 196, 182)}

  <path d="{PULSE_C}" fill="none" stroke="#232B40" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{PULSE_C}" fill="none" stroke="#3ECFBE" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M226 52 C228.4 62.6 233.4 67.6 244 70 C233.4 72.4 228.4 77.4 226 88 C223.6 77.4 218.6 72.4 208 70 C218.6 67.6 223.6 62.6 226 52 Z" fill="#5B8BF0"/>''')
print("variants written")


# A tile — whale + baseline inside a rounded icon
TILE_PULSE = "M60 202 H70 L79 188 L89 217 L99 181 L109 202 H147 L157 212 L188 181"
tile = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="dshq">
  <title>dshq — whale icon</title>
  <defs>
    <linearGradient id="tile2-body" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8B7BFF"/>
      <stop offset="1" stop-color="#5E54FF"/>
    </linearGradient>
  </defs>
  <rect x="16" y="16" width="224" height="224" rx="52" fill="#F7F9FF" stroke="#232B40" stroke-width="8"/>
  {whale("tile2", 170, 178)[whale("tile2", 170, 178).index("  <g transform"):]}
  <path d="{TILE_PULSE}" fill="none" stroke="#232B40" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{TILE_PULSE}" fill="none" stroke="#3ECFBE" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
'''
(OUT / "dshq-icon-v2a.svg").write_text(tile, encoding="utf-8")
print("tile written")
