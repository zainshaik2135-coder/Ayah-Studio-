"""The purple flower of the template: six petals and a middle made from one petal of a CC0 photo of a hepatica
(commons.wikimedia.org, "Anemone hepatica, 2022-04-12, Mount Lebanon, 03", Cbaile19).
    python web/tools/flower.py      # AssetSources/templates/purple-flower/hepatica-cc0.webp -> flower.webp (see-through)
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
HERE = Path(__file__).resolve().parents[2] / 'AssetSources/templates/purple-flower'
N, C, rng = 1078, (552, 432), np.random.default_rng(5); move = lambda im, *m: im.transform((N, N), Image.AFFINE, m, Image.BICUBIC)
im = Image.open(HERE / 'hepatica-cc0.webp').convert('RGB').resize((N, N), Image.LANCZOS)
M = Image.new('L', (N, N), 0)
ImageDraw.Draw(M).polygon([(562,440),(600,384),(650,336),(712,303),(775,289),(812,292),(830,312),(831,345),(812,385),(776,425),(728,455),(676,470),(616,466),(575,452)], fill=255)
M = M.filter(ImageFilter.GaussianBlur(9)).point(lambda v: max(0, min(255, int((v - 128) * 6 + 128)))).filter(ImageFilter.GaussianBlur(1.5))
P = im.copy(); P.putalpha(M); P = move(P, 1, 0, C[0] - N / 2, 0, 1, C[1] - N / 2).rotate(-20.3, Image.BICUBIC)
yy, xx = np.mgrid[0:N, 0:N].astype(float); ramp = np.array([[12, 5, 52], [44, 25, 128], [84, 62, 204], [152, 128, 252]], float); all_ = Image.new('RGBA', (N, N), (0, 0, 0, 0))
for ang, s, w, flip, light in ((5, 1, .8, 0, .8), (58, .97, .8, 1, .85), (118, 1, .82, 0, .95), (182, .93, .8, 1, 1), (238, 1, .78, 0, 1.25), (300, .98, .8, 1, 1.15)):
    q = np.asarray(P.transpose(Image.FLIP_TOP_BOTTOM) if flip else P).astype(float); l = q[..., :3] @ [.35, .35, .3] / 255
    soft = np.asarray(Image.fromarray((l * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(5))) / 255.
    along, across = (xx - N / 2) / 285, (yy - N / 2 - (4 if flip else -4)) / 85                       # a pale rib down the middle, darker sides
    t = np.clip((soft * .8 + l * .2 - .33) * .75 + .22 + .42 * np.exp(-(across * 2.6) ** 2) * np.clip(1.25 - along, 0, 1) - .16 * np.clip(np.abs(across) - .5, 0, 1), 0, 1) * light
    p = np.clip(t, 0, .999) * 3; i = p.astype(int); f = (p - i)[..., None]; col = (ramp[i] * (1 - f) + ramp[i + 1] * f) * np.clip((along - .1) * 4, .12, 1)[..., None]
    k = 1.78 * s; one = Image.fromarray(np.clip(np.dstack([col, q[..., 3]]), 0, 255).astype('uint8'), 'RGBA')
    all_.alpha_composite(move(one, 1 / k, 0, N / 2 - N / 2 / k, 0, 1 / (k * w), N / 2 - N / 2 / (k * w)).rotate(-ang, Image.BICUBIC))
c = Image.new('RGBA', (N, N), (18, 7, 30, 0)); d = ImageDraw.Draw(c); d.ellipse([N/2-92, N/2-92, N/2+92, N/2+92], fill=(18, 7, 30, 235)); c = c.filter(ImageFilter.GaussianBlur(18)); d = ImageDraw.Draw(c)
for n in range(120):
    r, a, e, g = 34 * rng.random() ** .6, rng.random() * 7, 3 + 4 * rng.random(), rng.random(); X, Y = N/2 + r * np.cos(a), N/2 + r * np.sin(a); d.ellipse([X-e, Y-e, X+e, Y+e], fill=(int(64+80*g), int(54+64*g), int(18+22*g), 255))
for n in range(30):
    a, r, g = (n + rng.random() * .8) * 2 * np.pi / 30, 58 + 48 * rng.random() + (34 if n % 11 == 3 else 0), .7 + .3 * rng.random(); X, Y = N/2 + r * np.cos(a), N/2 + r * np.sin(a)
    d.line([N/2 + 30 * np.cos(a), N/2 + 30 * np.sin(a), X, Y], fill=(80, 46, 100, 130), width=3)
    for _ in range(3): e, (ox, oy) = 3.5 + 4 * rng.random(), rng.normal(0, 5, 2); d.ellipse([X+ox-e, Y+oy-e, X+ox+e, Y+oy+e], fill=(int(238*g), int(178*g), int(196*g), 255))
all_.alpha_composite(c.filter(ImageFilter.GaussianBlur(1.2))); all_.resize((900, 900), Image.LANCZOS).save(HERE / 'flower.webp', quality=90)
