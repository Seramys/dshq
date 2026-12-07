"""Build the official-whale-based dshq mark (v2) from the extracted DeepSeek whale path."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "reference" / "deepseek-whale-black.svg"
OUT = ROOT / "dshq"

s = SRC.read_text(encoding="utf-8")
d = re.search(r'd="([^"]+)"', s).group(1)
parts = [p.strip() + "Z" for p in d.split("Z") if p.strip()]
assert len(parts) == 4, len(parts)
body, belly, eye, pupil = parts

# actual path bbox (measured): x 0..56.20, y 0..41.36
BW, BH = 56.2024, 41.3595

# standalone: whale 190 wide, bottom at 222 in a 256 square
S = 190 / BW
TX = (256 - 190) / 2
TY = 222 - BH * S
T = f"translate({TX:.3f},{TY:.3f}) scale({S:.4f})"

ECG = "M120 88 L120 72 L132 72 L139 48 L151 88 L160 72 L172 72 L183 84 L204 54"
SPARKLE = "M230 36 C232.2 46.1 236.9 50.8 247 53 C236.9 55.2 232.2 59.9 230 70 C227.8 59.9 223.1 55.2 213 53 C223.1 50.8 227.8 46.1 230 36 Z"


def mark(prefix: str, sparkle=True) -> str:
    sp = f'\n  <path d="{SPARKLE}" fill="#5B8BF0"/>' if sparkle else ""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="dshq">
  <title>dshq — whale</title>
  <defs>
    <linearGradient id="{prefix}-body" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8B7BFF"/>
      <stop offset="1" stop-color="#5E54FF"/>
    </linearGradient>
  </defs>

  <g transform="{T}">
    <path d="{body}" fill="url(#{prefix}-body)"/>
    <path d="{belly}" fill="#FFFFFF"/>
    <path d="{eye}" fill="#FFFFFF"/>
    <path d="{pupil}" fill="#232B40"/>
  </g>

  <path d="{ECG}" fill="none" stroke="#232B40" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{ECG}" fill="none" stroke="#3ECFBE" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>{sp}
</svg>
'''


def tile() -> str:
    # tile: whale 150 wide, bottom at 200, inside a 256 tile; no sparkle at icon sizes
    ts = 150 / BW
    tx = 16 + (224 - 150) / 2
    ty = 200 - BH * ts
    tt = f"translate({tx:.3f},{ty:.3f}) scale({ts:.4f})"
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="dshq">
  <title>dshq — whale icon</title>
  <defs>
    <linearGradient id="tile-body" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8B7BFF"/>
      <stop offset="1" stop-color="#5E54FF"/>
    </linearGradient>
  </defs>

  <rect x="16" y="16" width="224" height="224" rx="52" fill="#F7F9FF" stroke="#232B40" stroke-width="8"/>

  <g transform="{tt}">
    <path d="{body}" fill="url(#tile-body)"/>
    <path d="{belly}" fill="#FFFFFF"/>
    <path d="{eye}" fill="#FFFFFF"/>
    <path d="{pupil}" fill="#232B40"/>
  </g>

  <path d="M128 92 L128 78 L139 78 L146 56 L157 94 L165 78 L176 78 L186 89 L202 62" fill="none" stroke="#232B40" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M128 92 L128 78 L139 78 L146 56 L157 94 L165 78 L176 78 L186 89 L202 62" fill="none" stroke="#3ECFBE" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
'''


(OUT / "dshq-mark-v2.svg").write_text(mark("v2"), encoding="utf-8")
(OUT / "dshq-mark-v2-nosparkle.svg").write_text(mark("v2n", sparkle=False), encoding="utf-8")
(OUT / "dshq-icon-v2.svg").write_text(tile(), encoding="utf-8")
print("v2 written", TX, TY, S)
