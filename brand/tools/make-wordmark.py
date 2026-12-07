"""Convert the 'dshq' wordmark to SVG path data using Inter 800 (OFL)."""
import json
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen

FONT = sys.argv[1]
OUT = sys.argv[2]
TEXT = sys.argv[3] if len(sys.argv) > 3 else "dshq"

tt = TTFont(FONT)
glyph_set = tt.getGlyphSet()
cmap = tt.getBestCmap()
hmtx = tt["hmtx"]
upm = tt["head"].unitsPerEm
tracking = -0.025 * upm  # tight optical tracking

glyphs = []
x = 0.0
min_x = None
max_x = None
for ch in TEXT:
    name = cmap[ord(ch)]
    g = glyph_set[name]
    pen = SVGPathPen(glyph_set)
    g.draw(pen)
    d = pen.getCommands()
    adv = hmtx[name][0]
    glyphs.append({"char": ch, "name": name, "d": d, "x": round(x, 2), "advance": adv})
    x += adv + tracking

# glyph bounds via bounds pen
from fontTools.pens.boundsPen import BoundsPen
for item in glyphs:
    bp = BoundsPen(glyph_set)
    glyph_set[item["name"]].draw(bp)
    b = bp.bounds
    if b:
        left = item["x"] + b[0]
        right = item["x"] + b[2]
        min_x = left if min_x is None else min(min_x, left)
        max_x = right if max_x is None else max(max_x, right)

os2 = tt["OS/2"]
metrics = {
    "upm": upm,
    "xHeight": getattr(os2, "sxHeight", None),
    "capHeight": getattr(os2, "sCapHeight", None),
    "ascender": tt["hhea"].ascender,
    "descender": tt["hhea"].descender,
    "width": round(max_x - min_x, 2),
    "minX": round(min_x, 2),
    "maxX": round(max_x, 2),
    "tracking": round(tracking, 2),
    "glyphs": glyphs,
}
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(metrics, f, indent=2)
print(json.dumps({k: v for k, v in metrics.items() if k != "glyphs"}, indent=2))
