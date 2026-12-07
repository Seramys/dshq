"""Build the horizontal / stacked lockups from the mark SVG and wordmark path data."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "dshq"
WM = json.loads((ROOT / "tools" / "wordmark.json").read_text(encoding="utf-8"))
GLYPHS = WM["glyphs"]


def inner_svg(path: Path, renames=None):
    s = path.read_text(encoding="utf-8")
    inner = s[s.index(">") + 1: s.rindex("</svg>")]
    for a, b in (renames or {}).items():
        inner = inner.replace(a, b)
    return inner


def wordmark(scale, ink, qfill, ty):
    parts = []
    for g in GLYPHS:
        fill = qfill if g["char"] == "q" else ink
        parts.append(
            f'    <path d="{g["d"]}" transform="translate({g["x"]},0)" fill="{fill}"/>'
        )
    return (
        f'  <g transform="translate(0,{ty}) scale({scale},-{scale})">\n'
        + "\n".join(parts)
        + "\n  </g>"
    )


def lockup_horizontal(out_name, mark_file, ink, qfill, mark_renames=None):
    mark = inner_svg(BRAND / mark_file, mark_renames)
    body = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 496 160" width="496" height="160" role="img" aria-label="dshq">
  <title>dshq — horizontal lockup</title>
  <defs>
    <linearGradient id="wordq" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#8B7BFF"/>
      <stop offset="1" stop-color="#635BFF"/>
    </linearGradient>
  </defs>
  <g transform="translate(16,16) scale(0.5)">
{mark}
  </g>
  <g transform="translate(176,0)">
{wordmark(0.0626, ink, qfill, 116)}
  </g>
</svg>
"""
    (BRAND / out_name).write_text(body, encoding="utf-8")


def lockup_stacked(out_name, mark_file, ink, qfill):
    mark = inner_svg(BRAND / mark_file)
    body = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 380" width="440" height="380" role="img" aria-label="dshq">
  <title>dshq — stacked lockup</title>
  <defs>
    <linearGradient id="wordq" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#8B7BFF"/>
      <stop offset="1" stop-color="#635BFF"/>
    </linearGradient>
  </defs>
  <g transform="translate(78,0) scale(0.9765625)">
{mark}
  </g>
  <g transform="translate(32,0)">
{wordmark(0.078, ink, qfill, 320)}
  </g>
</svg>
"""
    (BRAND / out_name).write_text(body, encoding="utf-8")


lockup_horizontal("dshq-logo-horizontal.svg", "dshq-mark.svg", "#232B40", "url(#wordq)")
lockup_horizontal("dshq-logo-horizontal-dark.svg", "dshq-mark-reversed.svg", "#F2F4FA", "#A99CFF",
                  {"bodygrad-r": "bodygrad-dark"})
lockup_stacked("dshq-logo-stacked.svg", "dshq-mark.svg", "#232B40", "url(#wordq)")
print("lockups written")
