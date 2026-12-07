"""Whale + q concept explorations."""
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
INK = "#232B40"
MINT = "#3ECFBE"


def whale_group(gid, width, tx, bottom, body_fill=None, belly_fill="#FFFFFF", eye_fill="#FFFFFF", pupil_fill=INK):
    sc = width / BW
    ty = bottom - BH * sc
    return f'''  <g transform="translate({tx:.3f},{ty:.3f}) scale({sc:.4f})">
    <path d="{body}" fill="{body_fill or f"url(#{gid})"}"/>
    <path d="{belly}" fill="{belly_fill}"/>
    <path d="{eye}" fill="{eye_fill}"/>
    <path d="{pupil}" fill="{pupil_fill}"/>
  </g>'''


def defs(gid):
    return f'''  <defs>
    <linearGradient id="{gid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8B7BFF"/>
      <stop offset="1" stop-color="#5E54FF"/>
    </linearGradient>
  </defs>'''


def write(name, inner, gid):
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="dshq">
  <title>dshq — concept</title>
{defs(gid)}
{inner}
</svg>
'''
    (OUT / name).write_text(svg, encoding="utf-8")


# 1) 鲸鱼吐出 q：水花凝成一个 q 气泡
q_spout = f'''{whale_group("s1", 150, 53, 236)}

  <!-- spout bubbles -->
  <circle cx="124" cy="120" r="4" fill="{MINT}" stroke="{INK}" stroke-width="2.5"/>
  <circle cx="116" cy="110" r="3.2" fill="{MINT}" stroke="{INK}" stroke-width="2.5"/>
  <circle cx="110" cy="99" r="2.6" fill="{MINT}" stroke="{INK}" stroke-width="2.5"/>

  <!-- q bubble -->
  <circle cx="110" cy="60" r="30" fill="none" stroke="{INK}" stroke-width="16"/>
  <circle cx="110" cy="60" r="30" fill="none" stroke="{MINT}" stroke-width="8"/>
  <path d="M140 60 V 110" stroke="{INK}" stroke-width="16" stroke-linecap="round"/>
  <path d="M140 60 V 110" stroke="{MINT}" stroke-width="8" stroke-linecap="round"/>
  <circle cx="140" cy="121" r="8" fill="{MINT}" stroke="{INK}" stroke-width="4"/>'''
write("dshq-concept-spoutq.svg", q_spout, "s1")

# 2) 鲸鱼把 q 当救生圈：q 的环套在鲸鱼身上
q_ring = f'''{whale_group("s2", 172, 42, 206)}
  <!-- q as a ring around the whale -->
  <circle cx="118" cy="150" r="58" fill="none" stroke="{INK}" stroke-width="18"/>
  <circle cx="118" cy="150" r="58" fill="none" stroke="{MINT}" stroke-width="9"/>
  <path d="M176 150 V 212" stroke="{INK}" stroke-width="18" stroke-linecap="round"/>
  <path d="M176 150 V 212" stroke="{MINT}" stroke-width="9" stroke-linecap="round"/>
  <circle cx="176" cy="223" r="8" fill="{MINT}" stroke="{INK}" stroke-width="4"/>'''
write("dshq-concept-ringq.svg", q_ring, "s2")

# 3) 鲸鱼白肚里藏一个 q
belly_q = f'''{whale_group("s3", 196, 30, 208)}
  <!-- q inside the white belly -->
  <circle cx="84" cy="150" r="16" fill="none" stroke="url(#s3)" stroke-width="9"/>
  <rect x="99" y="135" width="9" height="46" rx="4.5" fill="url(#s3)"/>'''
write("dshq-concept-bellyq.svg", belly_q, "s3")

print("concepts written")

# 4) 鲸鱼的尾巴变成 q
q_tail = f'''{whale_group("s4", 170, 43, 214)}
  <circle cx="196" cy="92" r="24" fill="none" stroke="{INK}" stroke-width="14"/>
  <circle cx="196" cy="92" r="24" fill="none" stroke="{MINT}" stroke-width="7"/>
  <path d="M220 92 V 150" stroke="{INK}" stroke-width="14" stroke-linecap="round"/>
  <path d="M220 92 V 150" stroke="{MINT}" stroke-width="7" stroke-linecap="round"/>
  <circle cx="220" cy="160" r="7" fill="{MINT}" stroke="{INK}" stroke-width="4"/>'''
write("dshq-concept-tailq.svg", q_tail, "s4")

# 5) 鲸鱼牵着 q 气球
q_balloon = f'''{whale_group("s5", 150, 36, 212)}
  <path d="M180 128 C 196 134 206 140 216 150" fill="none" stroke="{INK}" stroke-width="4" stroke-linecap="round"/>
  <circle cx="206" cy="72" r="24" fill="none" stroke="{INK}" stroke-width="14"/>
  <circle cx="206" cy="72" r="24" fill="none" stroke="{MINT}" stroke-width="7"/>
  <path d="M230 72 V 130" stroke="{INK}" stroke-width="14" stroke-linecap="round"/>
  <path d="M230 72 V 130" stroke="{MINT}" stroke-width="7" stroke-linecap="round"/>
  <circle cx="230" cy="140" r="7" fill="{MINT}" stroke="{INK}" stroke-width="4"/>'''
write("dshq-concept-balloonq.svg", q_balloon, "s5")

# 6) 鲸鱼从嘴里吐出 q 气泡
q_mouth = f'''{whale_group("s6", 150, 34, 218)}
  <circle cx="188" cy="190" r="3.4" fill="{MINT}" stroke="{INK}" stroke-width="2.5"/>
  <circle cx="198" cy="182" r="2.8" fill="{MINT}" stroke="{INK}" stroke-width="2.5"/>
  <circle cx="206" cy="140" r="22" fill="none" stroke="{INK}" stroke-width="14"/>
  <circle cx="206" cy="140" r="22" fill="none" stroke="{MINT}" stroke-width="7"/>
  <path d="M228 140 V 188" stroke="{INK}" stroke-width="14" stroke-linecap="round"/>
  <path d="M228 140 V 188" stroke="{MINT}" stroke-width="7" stroke-linecap="round"/>
  <circle cx="228" cy="198" r="7" fill="{MINT}" stroke="{INK}" stroke-width="4"/>'''
write("dshq-concept-mouthq.svg", q_mouth, "s6")
print("more concepts written")

# 1b) 吐 q — 更大的 q，鲸鱼略小
q_spout_big = f'''{whale_group("s7", 138, 59, 240)}
  <circle cx="130" cy="134" r="4" fill="{MINT}" stroke="{INK}" stroke-width="2.5"/>
  <circle cx="122" cy="122" r="3.2" fill="{MINT}" stroke="{INK}" stroke-width="2.5"/>
  <circle cx="114" cy="110" r="2.6" fill="{MINT}" stroke="{INK}" stroke-width="2.5"/>
  <circle cx="110" cy="62" r="34" fill="none" stroke="{INK}" stroke-width="16"/>
  <circle cx="110" cy="62" r="34" fill="none" stroke="{MINT}" stroke-width="8"/>
  <path d="M144 62 V 122" stroke="{INK}" stroke-width="16" stroke-linecap="round"/>
  <path d="M144 62 V 122" stroke="{MINT}" stroke-width="8" stroke-linecap="round"/>
  <circle cx="144" cy="133" r="8" fill="{MINT}" stroke="{INK}" stroke-width="4"/>'''
write("dshq-concept-spoutq-big.svg", q_spout_big, "s7")
print("big q written")
