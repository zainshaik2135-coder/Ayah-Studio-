"""python tools/sheet.py <folder> <name start> <columns> <out.jpg>   many stills on one sheet, with their seconds"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw
d, start, n, out = Path(sys.argv[1]), sys.argv[2], int(sys.argv[3]), sys.argv[4]
f = sorted(d.glob(start + "-*.png")); im = [Image.open(x).convert("RGB") for x in f]; w, h = im[0].size; g = 8; rows = -(-len(im) // n)
s = Image.new("RGB", (n * (w + g) + g, rows * (h + g + 16) + g), "#666"); p = ImageDraw.Draw(s)
for i, x in enumerate(im): a, b = g + i % n * (w + g), g + i // n * (h + g + 16); p.text((a, b), f[i].stem.split("-")[1] + " s", "white"); s.paste(x, (a, b + 14))
s.save(out, quality=90)
