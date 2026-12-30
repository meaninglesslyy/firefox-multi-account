#!/usr/bin/env python3
"""生成扩展图标：紫色渐变底 + 两个交叠的账号圆环。"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "extension" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

SIZE = 512
TOP = (139, 108, 245)
BOTTOM = (77, 47, 200)

canvas = Image.new("RGB", (SIZE, SIZE), BOTTOM)
pixels = canvas.load()
for y in range(SIZE):
    t = y / (SIZE - 1)
    color = tuple(round(TOP[i] * (1 - t) + BOTTOM[i] * t) for i in range(3))
    for x in range(SIZE):
        pixels[x, y] = color

# 圆角方形遮罩
mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, SIZE - 1, SIZE - 1), radius=116, fill=255)

layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(layer)

# 左上柔光
draw.ellipse((-120, -170, 330, 250), fill=(255, 255, 255, 26))

# 左实心圆、右描边圆：表示多个独立身份
draw.ellipse((118, 158, 306, 346), fill=(255, 255, 255, 238))
draw.ellipse((238, 158, 426, 346), outline=(255, 255, 255, 238), width=30)

# 两个圆之间的小连接点，增加层次
draw.ellipse((268, 238, 288, 258), fill=(120, 86, 240, 255))

canvas = canvas.convert("RGBA")
canvas.putalpha(mask)
canvas.alpha_composite(layer)

for size in (16, 32, 48, 96, 128):
    resized = canvas.resize((size, size), Image.Resampling.LANCZOS)
    resized.save(OUT / f"icon-{size}.png", optimize=True)

print(f"generated icons in {OUT}")
