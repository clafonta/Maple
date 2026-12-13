"""mochi final mark (files keep the mochinow- prefix): classic mochi, no face, three dots and soft shading. Light, dark and auto.

Outputs (in /home/claude/final):
  mochinow-icon.svg / -dark / -auto                512x512 app icon on a tile
  mochinow-mark-transparent.svg / -dark            mochi only, no tile
  mochinow-lockup.svg / -dark / -auto              icon + outlined "Mochi" + "Make it stick"
  mochinow-favicon.svg / -dark / -auto             simplified for 16-48 px

"-auto" files switch with the viewer's system setting via @media (prefers-color-scheme: dark).
"""
import os

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

OUT = "/home/claude/final"
FONT_DIR = "/home/claude/fontdl/ex/package/files"
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- palettes
LIGHT = dict(
    tile="#FDEFF4", ground="#F5D6E0", mochi="#FFFBF5", shade="#F1DCD0", shade_deep="#EBD2C4",
    dot="#D3AE9C", line="#EFCFC6", shine="#FFFFFF", word="#5B4B5A", tagline="#B58FA8",
)
DARK = dict(
    tile="#2B2331", ground="#1C1621", mochi="#F8EFE7", shade="#E2CCC0", shade_deep="#D6BCAE",
    dot="#B48A78", line="#D9B8AC", shine="#FFFFFF", word="#F6E9F0", tagline="#D9B2CB",
)
FAV_LIGHT = dict(LIGHT, tile="#F9D5E1", ground="#F1BFD0", line="#C99A8C")
FAV_DARK = dict(DARK, tile="#2B2331", ground="#1C1621", line="#C9A396")

ROLES_FILL = ["tile", "ground", "mochi", "shade", "shade_deep", "dot", "shine", "word", "tagline"]
ROLES_STROKE = ["line", "shine"]


def fixed(p):
    """Attribute strings with hard-coded colours."""
    a = {r: f'fill="{p[r]}"' for r in ROLES_FILL}
    a["line_s"] = f'stroke="{p["line"]}"'
    a["shine_s"] = f'stroke="{p["shine"]}"'
    return a


def auto():
    """Attribute strings that reference CSS classes (colours come from the <style> block)."""
    a = {r: f'class="f-{r}"' for r in ROLES_FILL}
    a["line_s"] = 'class="s-line"'
    a["shine_s"] = 'class="s-shine"'
    return a


def auto_style(light, dark):
    def rules(p):
        r = [f".f-{k} {{ fill: {p[k]}; }}" for k in ROLES_FILL]
        r += [f".s-line {{ stroke: {p['line']}; }}", f".s-shine {{ stroke: {p['shine']}; }}"]
        return "\n    ".join(r)
    return (f"<style>\n    {rules(light)}\n    @media (prefers-color-scheme: dark) {{\n    "
            f"{rules(dark)}\n    }}\n  </style>")


BODY = ("M132 350 C124 246 190 176 256 176 C322 176 388 246 380 350 "
        "C376 380 352 388 256 388 C160 388 136 380 132 350 Z")


def mark(a, uid, stroke=8, detail=True, dot_scale=1.0):
    """The mochi. a = attribute strings per role; uid keeps clipPath ids unique per file/embed."""
    s = dot_scale
    parts = [f'<ellipse cx="256" cy="396" rx="128" ry="16" {a["ground"]}/>',
             f'<path d="{BODY}" {a["mochi"]}/>']
    if detail:
        parts += [
            f'<g clip-path="url(#body-{uid})">'
            f'<rect x="100" y="150" width="320" height="260" {a["shade"]}/>'
            f'<ellipse cx="236" cy="262" rx="132" ry="108" {a["mochi"]}/>'
            f'<ellipse cx="270" cy="402" rx="170" ry="26" {a["shade_deep"]}/>'
            f'</g>',
            f'<path d="M176 250 C192 224 214 210 238 204" fill="none" {a["shine_s"]} stroke-width="14" stroke-linecap="round"/>',
            f'<circle cx="166" cy="276" r="6" {a["shine"]}/>',
        ]
    parts += [
        f'<ellipse cx="292" cy="246" rx="{7*s}" ry="{5.5*s}" transform="rotate(-20 292 246)" {a["dot"]}/>',
        f'<ellipse cx="226" cy="298" rx="{5.5*s}" ry="{4.5*s}" transform="rotate(15 226 298)" {a["dot"]}/>',
        f'<ellipse cx="318" cy="316" rx="{6*s}" ry="{5*s}" transform="rotate(-35 318 316)" {a["dot"]}/>',
        f'<path d="{BODY}" fill="none" {a["line_s"]} stroke-width="{stroke}" stroke-linejoin="round"/>',
    ]
    return "\n  ".join(parts)


def clip_def(uid):
    return f'<clipPath id="body-{uid}"><path d="{BODY}"/></clipPath>'


def svg(w, h, body, title, uid, vb=None, style=""):
    vb = vb or f"0 0 {w} {h}"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="{w}" height="{h}" role="img" aria-label="{title}">
<title>{title}</title>
<defs>{clip_def(uid)}</defs>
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


WORD_D, WORD_W = text_path(f"{FONT_DIR}/nunito-latin-800-normal.woff", "Mochi", 150)
TAG_D, TAG_W = text_path(f"{FONT_DIR}/nunito-latin-700-normal.woff", "Make it stick", 56, tracking=1.5)
ICON, GAP = 300, 40
TX = ICON + GAP
LOCK_W = int(TX + max(WORD_W, TAG_W) + 30)


def lockup(a, uid):
    return f"""<svg x="0" y="0" width="{ICON}" height="{ICON}" viewBox="0 0 512 512">
  {tile(a)}
  {mark(a, uid)}
  </svg>
  <path transform="translate({TX} 168)" d="{WORD_D}" {a["word"]}/>
  <path transform="translate({TX + 6} 238)" d="{TAG_D}" {a["tagline"]}/>"""


FAV_VB = "40 60 432 432"   # cropped so the mochi fills more of a tiny canvas


def favicon(a, uid):
    return (f'<rect x="40" y="60" width="432" height="432" rx="96" {a["tile"]}/>\n  '
            + mark(a, uid, stroke=22, detail=False, dot_scale=2.0))


# ---------------------------------------------------------------- write files
variants = [("", fixed(LIGHT), fixed(FAV_LIGHT), ""),
            ("-dark", fixed(DARK), fixed(FAV_DARK), "")]
for suffix, a, fa, style in variants:
    uid = suffix.strip("-") or "light"
    open(f"{OUT}/mochinow-icon{suffix}.svg", "w").write(
        svg(512, 512, tile(a) + "\n  " + mark(a, uid), "Mochi", uid))
    open(f"{OUT}/mochinow-mark-transparent{suffix}.svg", "w").write(
        svg(512, 512, mark(a, uid), "Mochi", uid))
    open(f"{OUT}/mochinow-lockup{suffix}.svg", "w").write(
        svg(LOCK_W, ICON, lockup(a, uid), "Mochi - Make it stick", uid))
    open(f"{OUT}/mochinow-favicon{suffix}.svg", "w").write(
        svg(512, 512, favicon(fa, uid), "Mochi", uid, vb=FAV_VB))

# auto-switching versions
A = auto()
open(f"{OUT}/mochinow-icon-auto.svg", "w").write(
    svg(512, 512, tile(A) + "\n  " + mark(A, "auto"), "Mochi", "auto", style=auto_style(LIGHT, DARK)))
open(f"{OUT}/mochinow-lockup-auto.svg", "w").write(
    svg(LOCK_W, ICON, lockup(A, "auto"), "Mochi - Make it stick", "auto", style=auto_style(LIGHT, DARK)))
open(f"{OUT}/mochinow-favicon-auto.svg", "w").write(
    svg(512, 512, favicon(A, "auto"), "Mochi", "auto", vb=FAV_VB, style=auto_style(FAV_LIGHT, FAV_DARK)))

print(sorted(os.listdir(OUT)))
