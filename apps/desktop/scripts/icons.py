"""The macOS app icon, from the chosen app icon (A1, Figma « Icônes et logos » 832:181).

assets/brand/agora-icon-glass.png is the 1024 Figma render of A: a glass tile on black with the
orb in it. A1 is that render desaturated, contrast 1.12. A Mac icon keeps the tile itself (iOS
crops into it): cut out of the black, set in Apple's 1024 grid (824 px body), its drop shadow
under it. `pnpm --filter @agora/desktop icons` then derives every size from source.png.
Requires Pillow: python3 -m pip install Pillow
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[3]
RENDER = ROOT / "assets/brand/agora-icon-glass.png"
OUT = ROOT / "apps/desktop/src-tauri/icons/source.png"
SIDE, BODY = 1024, 824


def monochrome(image: Image.Image) -> Image.Image:
    """A1: the render without its colour, its contrast raised a little."""
    grey = ImageOps.grayscale(image).convert("RGB")
    return ImageEnhance.Contrast(grey).enhance(1.12)


def tile_mask(image: Image.Image) -> Image.Image:
    """The tile: everything the pure black around it doesn't reach (its rim is bright, so no leak)."""
    mask = image.convert("L").point(lambda v: 0 if v <= 4 else 255)
    for corner in ((0, 0), (SIDE - 1, 0), (0, SIDE - 1), (SIDE - 1, SIDE - 1)):
        ImageDraw.floodfill(mask, corner, 128)
    mask = mask.point(lambda v: 0 if v == 128 else 255)
    # Specks the fill went around (render noise just above black) go; the outline is smoothed,
    # then antialiased over a pixel.
    mask = mask.filter(ImageFilter.MinFilter(7)).filter(ImageFilter.MaxFilter(7))
    mask = mask.filter(ImageFilter.GaussianBlur(2)).point(lambda v: 255 if v >= 128 else 0)
    # Two pixels in: the edge falls on the glass rim, not the dark seam just outside it.
    mask = mask.filter(ImageFilter.MinFilter(5))
    return mask.filter(ImageFilter.GaussianBlur(0.8))


render = Image.open(RENDER).convert("RGB")
tile = monochrome(render).convert("RGBA")
tile.putalpha(tile_mask(render))
tile = tile.crop(tile.getbbox())

scale = BODY / max(tile.size)
tile = tile.resize((round(tile.width * scale), round(tile.height * scale)), Image.Resampling.LANCZOS)
x, y = (SIDE - tile.width) // 2, (SIDE - tile.height) // 2 - 6

shadow = Image.new("RGBA", (SIDE, SIDE), (0, 0, 0, 0))
shadow_alpha = Image.new("L", (SIDE, SIDE))
shadow_alpha.paste(tile.getchannel("A"), (x, y + 12))
shadow.putalpha(shadow_alpha.filter(ImageFilter.GaussianBlur(16)).point(lambda v: int(v * 0.4)))

icon = Image.new("RGBA", (SIDE, SIDE), (0, 0, 0, 0))
icon.alpha_composite(shadow)
icon.alpha_composite(tile, (x, y))
icon.save(OUT, optimize=True)
