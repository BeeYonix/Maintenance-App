"""Generate Android launcher artwork from the Breakdown Buddy vector geometry.

The animated intro and web logo stay vector; Android launcher assets require PNG.
"""
from pathlib import Path

import aggdraw
from PIL import Image, ImageDraw

ASSETS = Path(__file__).resolve().parents[1] / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)
SCALE = 8
SIZE = 128 * SCALE
INK = "#111827"
STEEL = "#9CA3AF"
YELLOW = "#FBBF24"


def box(values):
    return tuple(round(value * SCALE) for value in values)


logo = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(logo)
draw.rounded_rectangle(box((0, 0, 128, 128)), radius=30 * SCALE, fill=INK)

tool_a = Image.new("RGBA", logo.size, (0, 0, 0, 0))
art = ImageDraw.Draw(tool_a)
art.rounded_rectangle(box((58, 22, 70, 106)), radius=6 * SCALE, fill=STEEL)
art.ellipse(box((51, 13, 77, 39)), fill=STEEL)
art.rectangle(box((60, 10, 68, 26)), fill=INK)
logo.alpha_composite(tool_a.rotate(-45, resample=Image.Resampling.BICUBIC, center=(SIZE // 2, SIZE // 2)))

tool_b = Image.new("RGBA", logo.size, (0, 0, 0, 0))
art = ImageDraw.Draw(tool_b)
art.rounded_rectangle(box((58, 22, 70, 106)), radius=6 * SCALE, fill=STEEL)
art.rounded_rectangle(box((61, 14, 67, 26)), radius=2 * SCALE, fill=STEEL)
logo.alpha_composite(tool_b.rotate(45, resample=Image.Resampling.BICUBIC, center=(SIZE // 2, SIZE // 2)))

hat = aggdraw.Path()
hat.moveto(34 * SCALE, 78 * SCALE)
hat.curveto(34 * SCALE, 54 * SCALE, 48 * SCALE, 42 * SCALE, 64 * SCALE, 42 * SCALE)
hat.curveto(80 * SCALE, 42 * SCALE, 94 * SCALE, 54 * SCALE, 94 * SCALE, 78 * SCALE)
hat.close()
context = aggdraw.Draw(logo)
context.path(hat, aggdraw.Brush(YELLOW), aggdraw.Pen(INK, 3 * SCALE))
context.flush()
draw = ImageDraw.Draw(logo)
draw.rounded_rectangle(box((28, 76, 100, 87)), radius=5.5 * SCALE, fill=YELLOW, outline=INK, width=3 * SCALE)
draw.rounded_rectangle(box((60, 42, 68, 64)), radius=2 * SCALE, fill=INK)

for filename, background in (
    ("app-icon.png", "#0A0E18"),
    ("adaptive-icon.png", (0, 0, 0, 0)),
    ("splash-icon.png", (0, 0, 0, 0)),
):
    icon = Image.new("RGBA", (1024, 1024), background)
    mark = logo.resize((680, 680), Image.Resampling.LANCZOS)
    icon.alpha_composite(mark, (172, 172))
    icon.save(ASSETS / filename)
    print(ASSETS / filename)
