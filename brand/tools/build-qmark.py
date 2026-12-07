"""The chosen mark: uppercase Q ring with the DeepSeek whale forming its lower right."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "reference" / "deepseek-whale-black.svg"
OUT = ROOT / "dshq"

s = SRC.read_text(encoding="utf-8")
d = re.search(r'd="([^"]+)"', s).group(1)
parts = [p.strip() + "Z" for p in d.split("Z") if p.strip()]
body, belly, eye, pupil = parts

WHALE = "translate(150,150) rotate(24) scale(2.45) translate(-28.1,-20.7)"
RING = '<path d="M200.8 133.5 A 78 78 0 1 0 137.5 196.8" fill="none" stroke="url(#qm-grad)" stroke-width="32" stroke-linecap="round"/>'
DESC = "M180 162 C204 180 226 206 242 232 C245 238 239 244 233 240 C212 220 190 196 166 182 Z"


def header(grad_id="#8B7BFF", grad_id2="#5E54FF"):
    return f'''  <defs>
    <linearGradient id="qm-grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="{grad_id}"/>
      <stop offset="1" stop-color="{grad_id2}"/>
    </linearGradient>
  </defs>'''


colored = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="dshq">
  <title>dshq — Q whale</title>
{header()}
  {RING}
  <path d="{DESC}" fill="url(#qm-grad)"/>
  <g transform="{WHALE}">
    <path d="{body}" fill="url(#qm-grad)"/>
    <path d="{belly}" fill="#FFFFFF"/>
    <path d="{eye}" fill="#FFFFFF"/>
    <path d="{pupil}" fill="#232B40"/>
  </g>
</svg>
'''
(OUT / "dshq-qmark.svg").write_text(colored, encoding="utf-8")

# monochrome knockout for the DSH sidebar (currentColor + transparent belly/eye)
mono = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="dshq">
  <title>dshq — Q whale</title>
  <defs>
    <mask id="qm-knock">
      <rect width="256" height="256" fill="#FFFFFF"/>
      <path d="{belly}" transform="{WHALE}" fill="#000000"/>
      <path d="{eye}" transform="{WHALE}" fill="#000000"/>
    </mask>
  </defs>
  <g fill="currentColor" mask="url(#qm-knock)">
    <circle cx="126" cy="120" r="84" fill="none" stroke="currentColor" stroke-width="34"/>
    <path d="{DESC}"/>
    <path d="{body}" transform="{WHALE}"/>
  </g>
  <path d="{pupil}" transform="{WHALE}" fill="currentColor"/>
</svg>
'''
(OUT / "dshq-qmark-mono.svg").write_text(mono, encoding="utf-8")
print("qmark written")
