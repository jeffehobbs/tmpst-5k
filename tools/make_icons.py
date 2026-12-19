#!/usr/bin/env python3
"""Generate Tempest 2000 PWA icons: concentric neon web + claw dot, glow, dark bg."""

import math
import os
from PIL import Image, ImageDraw, ImageFilter, ImageChops

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
OUT = os.path.normpath(OUT)
os.makedirs(OUT, exist_ok=True)

BG = (7, 0, 17)  # #070011
S = 1024  # supersampled draw size
RINGS = 5
SPOKES = 16


def hsv(h, s, v):
    def f(n, k=(h * 6 + n) % 6):
        return v - v * s * max(0, min(k, 4 - k, 1))

    return (
        tuple(
            int(round(f(5) * 255))
            if n in (4, 0)
            else int(round(f(n if n < 4 else 1) * 255))
            for n in (3, 5, 1)
        )
        if False
        else None
    )


# simple hue->rgb (s=1,v=1)
def hue_rgb(h):
    i = math.floor(h * 6) % 6
    f = h * 6 - math.floor(h * 6)
    p, q, t = 0.0, f, 1.0 - f
    r, g, b = [(1, t, 0), (q, 1, 0), (0, 1, t), (0, q, 1), (t, 0, 1), (1, 0, q)][i]
    return int(r * 255), int(g * 255), int(b * 255)


def make_icon(size, maskable=False):
    cx = cy = S / 2
    scale = 0.78 if maskable else 0.96
    Rmax = (S / 2) * scale
    Rmin = Rmax * 0.18

    base = Image.new("RGB", (S, S), BG)

    # faint radial bg glow
    rad = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(rad)
    d.ellipse(
        [cx - Rmax * 1.15, cy - Rmax * 1.15, cx + Rmax * 1.15, cy + Rmax * 1.15],
        fill=26,
    )
    rad = rad.filter(ImageFilter.GaussianBlur(90))
    base = ImageChops.screen(
        base,
        Image.merge(
            "RGB",
            (
                rad,
                rad,
                ImageChops.screen(rad, rad).point(lambda p: 0) if False else rad,
            ),
        ),
    )
    # simpler: tint radial glow purple via colored layer
    glowbg = Image.new("RGB", (S, S), (0, 0, 0))
    dg = ImageDraw.Draw(glowbg)
    dg.ellipse([cx - Rmax, cy - Rmax, cx + Rmax, cy + Rmax], fill=(26, 4, 48))
    glowbg = glowbg.filter(ImageFilter.GaussianBlur(70))
    base = ImageChops.screen(base, glowbg)

    # glow layer (thick, blurred) and sharp layer (thin)
    glow = Image.new("RGB", (S, S), (0, 0, 0))
    sharp = Image.new("RGB", (S, S), (0, 0, 0))
    dglow = ImageDraw.Draw(glow)
    dsharp = ImageDraw.Draw(sharp)

    for j in range(RINGS):
        t = j / (RINGS - 1)
        r = Rmin + (Rmax - Rmin) * t
        col = hue_rgb(0.52 + 0.36 * t)  # cyan -> magenta
        dglow.ellipse([cx - r, cy - r, cx + r, cy + r], outline=col, width=14)
        dsharp.ellipse([cx - r, cy - r, cx + r, cy + r], outline=col, width=4)

    for i in range(SPOKES):
        a = (i / SPOKES) * math.tau
        x1, y1 = cx + math.cos(a) * Rmin, cy + math.sin(a) * Rmin
        x2, y2 = cx + math.cos(a) * Rmax, cy + math.sin(a) * Rmax
        col = hue_rgb(0.58 + 0.24 * (i / SPOKES))
        dglow.line([x1, y1, x2, y2], fill=col, width=8)
        dsharp.line([x1, y1, x2, y2], fill=col, width=3)

    # player claw: bright white dot + triangle at bottom rim
    pa = math.pi / 2
    px, py = cx + math.cos(pa) * Rmax, cy + math.sin(pa) * Rmax
    dglow.ellipse([px - 26, py - 26, px + 26, py + 26], fill=(210, 250, 255), width=10)
    dsharp.ellipse([px - 12, py - 12, px + 12, py + 12], fill=(255, 255, 255))
    dsharp.polygon(
        [(px - 16, py + 2), (px + 16, py + 2), (px, py + 30)],
        outline=(210, 250, 255),
        width=4,
    )

    glow = glow.filter(ImageFilter.GaussianBlur(22))
    img = ImageChops.screen(base, glow)
    img = ImageChops.screen(img, sharp)

    img = img.resize((size, size), Image.LANCZOS)
    return img


for name, size, mask in [
    ("icon-512.png", 512, False),
    ("icon-192.png", 192, False),
    ("icon-180.png", 180, False),
    ("icon-maskable-512.png", 512, True),
]:
    make_icon(size, mask).save(os.path.join(OUT, name), "PNG")
    print("wrote", name)
