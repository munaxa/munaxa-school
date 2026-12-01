"""Draws the Munaxa School launcher icons from the platform's School symbol.

    python3 tool/school_icons.py <munaxa-platform>/packages/platform/assets/school/logos/symbol.png

The symbol (abyssal teal) is redrawn white on the School brand colour #063F47: the legacy Android
icons, the adaptive icon's foreground (its background is the colour, in values/colors.xml), the iOS
app icons and assets/icon/ (flutter_launcher_icons' sources). Re-run it when the platform's School
symbol changes.
"""

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

BRAND = (0x06, 0x3F, 0x47, 255)
HERE = Path(__file__).resolve().parent.parent
RES = HERE / 'android/app/src/main/res'
IOS = HERE / 'ios/Runner/Assets.xcassets/AppIcon.appiconset'


def white(symbol: Image.Image) -> Image.Image:
    alpha = symbol.getchannel('A')
    out = Image.new('RGBA', symbol.size, (255, 255, 255, 0))
    out.putalpha(alpha)
    solid = Image.new('RGBA', symbol.size, (255, 255, 255, 255))
    return Image.composite(solid, out, alpha)


def placed(mark: Image.Image, size: int, share: float, background) -> Image.Image:
    canvas = Image.new('RGBA', (size, size), background)
    side = round(size * share)
    scaled = mark.resize((side, side), Image.LANCZOS)
    canvas.alpha_composite(scaled, ((size - side) // 2, (size - side) // 2))
    return canvas


def rounded(image: Image.Image, radius_share: float) -> Image.Image:
    mask = Image.new('L', image.size, 0)
    radius = round(image.size[0] * radius_share)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, *image.size), radius=radius, fill=255)
    out = image.copy()
    out.putalpha(mask)
    return out


def main(symbol_path: str) -> None:
    symbol = Image.open(symbol_path).convert('RGBA')
    mark = white(symbol)

    # Legacy Android icons (before 8.0): the rounded square, as the platform's app icon.
    for folder, size in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
        icon = rounded(placed(mark, size * 4, 0.58, BRAND), 0.22).resize((size, size), Image.LANCZOS)
        icon.save(RES / f'mipmap-{folder}/ic_launcher.png', optimize=True)
    # Adaptive foreground: 108dp; the XML insets it 16% a side, so the symbol lands near 54% of the icon.
    for folder, size in {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}.items():
        placed(mark, size, 0.8, (0, 0, 0, 0)).save(
            RES / f'drawable-{folder}/ic_launcher_foreground.png', optimize=True
        )

    # iOS: full square, no transparency (the system rounds it).
    square = placed(mark, 1024, 0.56, BRAND).convert('RGB')
    contents = json.loads((IOS / 'Contents.json').read_text())
    for entry in contents['images']:
        name = entry.get('filename')
        if not name:
            continue
        points = float(entry['size'].split('x')[0])
        scale = int(entry['scale'].rstrip('x'))
        side = round(points * scale)
        square.resize((side, side), Image.LANCZOS).save(IOS / name, optimize=True)

    # flutter_launcher_icons' sources, so a later run draws the same icons.
    square.save(HERE / 'assets/icon/ic_launcher.png', optimize=True)
    placed(mark, 1024, 0.62, (0, 0, 0, 0)).save(
        HERE / 'assets/icon/ic_launcher_foreground.png', optimize=True
    )


if __name__ == '__main__':
    main(sys.argv[1])
