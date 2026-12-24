"""The built-in pictures of the template 'Light on black', drawn by us: a pair of earphones and a figure that stands in for the
person until the user puts their own picture there.  python web/tools/stickers.py -> AssetSources/templates/light-on-black"""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter
OUT = Path(__file__).resolve().parents[2] / 'AssetSources/templates/light-on-black'
S = 4

def earphones():
    n = 512 * S
    a = Image.new('L', (n, n), 0); d = ImageDraw.Draw(a); u = n / 100
    d.ellipse([4*u, 8*u, 40*u, 38*u], fill=255)                                  # the bud
    d.polygon([(4*u, 14*u), (16*u, 9*u), (16*u, 36*u), (4*u, 32*u)], fill=255)
    d.rounded_rectangle([27*u, 14*u, 43*u, 82*u], 7*u, fill=255); d.pieslice([12*u, 8*u, 43*u, 40*u], 270, 360, fill=255)
    d.rectangle([27*u, 81*u, 43*u, 84*u], fill=0); d.rounded_rectangle([28.5*u, 85*u, 41.5*u, 92*u], 2.5*u, fill=255)
    d.ellipse([11*u, 18*u, 17*u, 27*u], fill=0)                                  # the opening
    a = ImageChops.lighter(a, a.transpose(Image.FLIP_LEFT_RIGHT))
    a = a.filter(ImageFilter.GaussianBlur(1.3 * u)).point(lambda v: 255 if v > 127 else 0)  # no sharp corners
    a = a.crop((0, int(4*u), n, int(96*u))); im = Image.new('RGBA', a.size, (255, 255, 255, 0)); im.putalpha(a)
    return im.resize((512, round(512 * a.size[1] / n)), Image.LANCZOS)

def person():
    n = 1024 * S // 2; u = n / 100
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    def shape(colour, draw, blur=0.0):
        m = Image.new('L', (n, n), 0); draw(ImageDraw.Draw(m))
        if blur: m = m.filter(ImageFilter.GaussianBlur(blur * u))
        im.alpha_composite(Image.composite(Image.new('RGBA', (n, n), colour), Image.new('RGBA', (n, n), colour[:3] + (0,)), m))
    pt = lambda *p: [(x * u, y * u) for x, y in p]
    shape((112, 112, 112, 255), lambda d: (d.ellipse([4*u, 52*u, 96*u, 150*u], fill=255), d.rectangle([30*u, 56*u, 70*u, 100*u], fill=255)), 0.25)     # shoulders
    shape((235, 235, 235, 255), lambda d: (d.ellipse([27*u, 2*u, 73*u, 56*u], fill=255), d.polygon(pt((27, 28), (73, 28), (80, 70), (66, 100), (34, 100), (20, 70)), fill=255)), 0.5)  # head cloth
    shape((205, 205, 205, 255), lambda d: d.polygon(pt((50, 60), (57, 100), (43, 100)), fill=255), 1.2)
    shape((92, 92, 92, 255), lambda d: d.ellipse([36*u, 15*u, 64*u, 53*u], fill=255), 0.35)      # no face: anybody
    return im.resize((1024, 1024), Image.LANCZOS)

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for name, im in (('earphones', earphones()), ('person', person())): im.save(OUT / (name + '.webp'), quality=90, method=6); print(name, im.size)
