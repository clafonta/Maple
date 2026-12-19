"""Maple's mark: a maple-leaf shortbread cookie with a baked edge, a shine and three docking
holes. Light, dark and auto versions.

    uv run --with fonttools python brand/build.py <dir with nunito-latin-{700,800}-normal.woff>

(The Nunito files come from the @fontsource/nunito npm package.) Writes, in brand/:
  maple-icon.svg / -dark / -auto        512x512 app icon on a tile
  maple-mark-transparent.svg / -dark    the cookie only, no tile
  maple-lockup.svg / -dark / -auto      icon + outlined "Maple" + "Make it stick"
  maple-favicon.svg / -dark / -auto     simplified for 16-48 px
and copies the icons the app uses into public/: brand/maple-icon(-dark).svg and favicon.svg
(the auto favicon). "-auto" files follow the viewer's light/dark setting.
"""
import os
import shutil
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, "..", "public")
FONT_DIR = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "fonts")

# ---------------------------------------------------------------- palettes
LIGHT = dict(
    tile="#FFF4DA", ground="#F3DDAE", cookie="#EDBB6E", top="#F6D08E", edge="#C88A43",
    hole="#B97835", shine="#FFF6E2", word="#5A4632", tagline="#B7884E",
)
DARK = dict(
    tile="#2A2219", ground="#1A150F", cookie="#E3AE62", top="#EEC37E", edge="#A8722F",
    hole="#9A6427", shine="#FFF1D6", word="#F7EBDC", tagline="#D9B27C",
)
FAV_LIGHT = dict(LIGHT, tile="#FCE6B6", ground="#F0CF8E", edge="#B07434")
FAV_DARK = dict(DARK, edge="#B07A36")

ROLES_FILL = ["tile", "ground", "cookie", "top", "hole", "shine", "word", "tagline"]
ROLES_STROKE = ["edge", "cookie", "top", "shine"]


def fixed(p):
    """Attribute strings with hard-coded colours."""
    a = {r: f'fill="{p[r]}"' for r in ROLES_FILL}
    a.update({f"{r}_s": f'stroke="{p[r]}"' for r in ROLES_STROKE})
    return a


def auto():
    """Attribute strings that reference CSS classes (colours come from the <style> block)."""
    a = {r: f'class="f-{r}"' for r in ROLES_FILL}
    a.update({f"{r}_s": f'class="s-{r}"' for r in ROLES_STROKE})
    return a


def auto_style(light, dark):
    def rules(p):
        r = [f".f-{k} {{ fill: {p[k]}; }}" for k in ROLES_FILL]
        r += [f".s-{k} {{ stroke: {p[k]}; }}" for k in ROLES_STROKE]
        return "\n    ".join(r)
    return (f"<style>\n    {rules(light)}\n    @media (prefers-color-scheme: dark) {{\n    "
            f"{rules(dark)}\n    }}\n  </style>")


# ---------------------------------------------------------------- the leaf
# Right half of a maple leaf, top tip to stem; the left half mirrors it. Drawn with a thick
# round-joined stroke in its own colour, so the points come out soft like a baked cookie.
RIGHT = [
    (256, 86), (280, 140), (308, 124), (298, 214), (334, 184), (348, 206), (414, 178),
    (398, 238), (424, 254), (350, 308), (362, 334), (270, 324),
]


def leaf_path(cx=256, cy=256, k=1.0):
    pts = RIGHT + [(512 - x, y) for x, y in reversed(RIGHT[1:])]
    pts = [(cx + (x - 256) * k, cy + (y - 256) * k) for x, y in pts]
    return "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in pts) + " Z"


LEAF = leaf_path()
TOP = leaf_path(cy=246, k=0.74)  # the raised middle, a little above centre


def mark(a, detail=True, edge=10, puff=34, hole_scale=1.0):
    """The cookie. a = attribute strings per role."""
    s = hole_scale
    rim = puff + 2 * edge
    parts = [
        f'<ellipse cx="256" cy="414" rx="132" ry="15" {a["ground"]}/>',
        # stem, then the leaf: baked rim underneath, the dough on top
        f'<path d="M262 336 L259 380" fill="none" {a["edge_s"]} stroke-width="{26 + 2 * edge}" stroke-linecap="round"/>',
        f'<path d="{LEAF}" fill="none" {a["edge_s"]} stroke-width="{rim}" stroke-linejoin="round"/>',
        f'<path d="M262 336 L259 380" fill="none" {a["cookie_s"]} stroke-width="26" stroke-linecap="round"/>',
        f'<path d="{LEAF}" {a["cookie"]} {a["cookie_s"]} stroke-width="{puff}" stroke-linejoin="round"/>',
    ]
    if detail:
        parts += [
            f'<path d="{TOP}" {a["top"]} {a["top_s"]} stroke-width="26" stroke-linejoin="round"/>',
            f'<path d="M186 214 C196 192 212 178 232 170" fill="none" {a["shine_s"]} stroke-width="13" stroke-linecap="round"/>',
            f'<circle cx="176" cy="238" r="6" {a["shine"]}/>',
        ]
    parts += [
        f'<circle cx="290" cy="232" r="{8 * s}" {a["hole"]}/>',
        f'<circle cx="228" cy="284" r="{7 * s}" {a["hole"]}/>',
        f'<circle cx="300" cy="298" r="{7.5 * s}" {a["hole"]}/>',
    ]
    return "\n  ".join(parts)


def svg(w, h, body, title, vb=None, style=""):
    vb = vb or f"0 0 {w} {h}"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="{w}" height="{h}" role="img" aria-label="{title}">
<title>{title}</title>
  {style}
  {body}
</svg>
"""


def tile(a):
    return f'<rect x="16" y="16" width="480" height="480" rx="112" {a["tile"]}/>'


# ---------------------------------------------------------------- wordmark
def text_path(font_file, text, size, tracking=0):
    font = TTFont(font_file)
    gs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font["hmtx"]
    scale = size / font["head"].unitsPerEm
    pen = SVGPathPen(gs)
    cx = 0
    for ch in text:
        g = cmap[ord(ch)]
        gs[g].draw(TransformPen(pen, (scale, 0, 0, -scale, cx, 0)))
        cx += hmtx[g][0] * scale + tracking
    return pen.getCommands(), cx - tracking


WORD_D, WORD_W = text_path(f"{FONT_DIR}/nunito-latin-800-normal.woff", "Maple", 150)
TAG_D, TAG_W = text_path(f"{FONT_DIR}/nunito-latin-700-normal.woff", "Make it stick", 56, tracking=1.5)
ICON, GAP = 300, 40
TX = ICON + GAP
LOCK_W = int(TX + max(WORD_W, TAG_W) + 30)


def lockup(a):
    return f"""<svg x="0" y="0" width="{ICON}" height="{ICON}" viewBox="0 0 512 512">
  {tile(a)}
  {mark(a)}
  </svg>
  <path transform="translate({TX} 168)" d="{WORD_D}" {a["word"]}/>
  <path transform="translate({TX + 6} 238)" d="{TAG_D}" {a["tagline"]}/>"""


FAV_VB = "40 48 432 432"  # cropped so the cookie fills more of a tiny canvas


def favicon(a):
    return (f'<rect x="40" y="48" width="432" height="432" rx="96" {a["tile"]}/>\n  '
            + mark(a, detail=False, edge=16, puff=40, hole_scale=1.8))


# ---------------------------------------------------------------- write files
def write(name, text):
    with open(os.path.join(HERE, name), "w") as f:
        f.write(text)


for suffix, a, fa in [("", fixed(LIGHT), fixed(FAV_LIGHT)), ("-dark", fixed(DARK), fixed(FAV_DARK))]:
    write(f"maple-icon{suffix}.svg", svg(512, 512, tile(a) + "\n  " + mark(a), "Maple"))
    write(f"maple-mark-transparent{suffix}.svg", svg(512, 512, mark(a), "Maple"))
    write(f"maple-lockup{suffix}.svg", svg(LOCK_W, ICON, lockup(a), "Maple - Make it stick"))
    write(f"maple-favicon{suffix}.svg", svg(512, 512, favicon(fa), "Maple", vb=FAV_VB))

A = auto()
write("maple-icon-auto.svg",
      svg(512, 512, tile(A) + "\n  " + mark(A), "Maple", style=auto_style(LIGHT, DARK)))
write("maple-lockup-auto.svg",
      svg(LOCK_W, ICON, lockup(A), "Maple - Make it stick", style=auto_style(LIGHT, DARK)))
write("maple-favicon-auto.svg",
      svg(512, 512, favicon(A), "Maple", vb=FAV_VB, style=auto_style(FAV_LIGHT, FAV_DARK)))

os.makedirs(os.path.join(PUBLIC, "brand"), exist_ok=True)
for name in ["maple-icon.svg", "maple-icon-dark.svg"]:
    shutil.copy(os.path.join(HERE, name), os.path.join(PUBLIC, "brand", name))
shutil.copy(os.path.join(HERE, "maple-favicon-auto.svg"), os.path.join(PUBLIC, "favicon.svg"))
print(sorted(n for n in os.listdir(HERE) if n.startswith("maple-")))
