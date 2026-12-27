# The stock clips behind the text, made small enough for a website.   python web/tools/footage.py [id ...]
# Reads %LOCALAPPDATA%/AyahStudio/footage/raw/<id>.mp4 (Pixabay originals) and chosen.json beside it (id, set, d, user, page);
# writes site/footage/<id>-wide.mp4 (1920x1080), <id>-tall.mp4 (1080x1920), <id>.webp there, and web/src/generated/footage.json.
# These files are never part of the website's build (tools/build.mjs): 65 clips are far more than Firebase's free 360 MB a day.
import json, os, subprocess, sys
from pathlib import Path
HOME = Path(os.environ['LOCALAPPDATA']) / 'AyahStudio/footage'
OUT = HOME / 'site/footage'
WEB = Path(__file__).resolve().parent.parent
LONG = 14
DROP = set(json.loads((HOME / 'drop.json').read_text())) if (HOME / 'drop.json').exists() else set()  # looked at and not good enough
LEFT = json.loads((HOME / 'left.json').read_text()) if (HOME / 'left.json').exists() else {}  # where the tall cut stands, 0..1 (0.5 = the middle)
START = json.loads((HOME / 'start.json').read_text()) if (HOME / 'start.json').exists() else {}  # seconds left out at the beginning (a fade from black)

def run(*a): return subprocess.run(a, check=True, capture_output=True, text=True).stdout
def make(x):
    i, src = str(x['id']), HOME / f"raw/{x['id']}.mp4"
    wide, tall, pic = (OUT / f'{i}{e}' for e in ('-wide.mp4', '-tall.mp4', '.webp'))
    if wide.exists() and tall.exists() and pic.exists(): return
    go = START.get(i, 0); s, at = min(LONG, x['d'] - go - 0.5), LEFT.get(i, 0.5)
    f = (r"[0:v]fps=min(source_fps\,30),split[a][b];[a]scale=1920:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=1920:1080,format=yuv420p,setsar=1[w];"
         rf"[b]crop='min(iw,ih*9/16)':'min(ih,iw*16/9)':'(iw-ow)*{at}',scale=1080:1920:flags=lanczos,format=yuv420p,setsar=1[t]")
    enc = ['-an', '-map_metadata', '-1', '-t', str(s), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-maxrate', '4M', '-bufsize', '8M', '-g', '30', '-movflags', '+faststart', '-f', 'mp4']
    run('ffmpeg', '-v', 'error', '-y', '-ss', str(go), '-i', str(src), '-filter_complex', f, '-map', '[w]', *enc, f'{wide}.part', '-map', '[t]', *enc, f'{tall}.part')
    run('ffmpeg', '-v', 'error', '-y', '-ss', '2', '-i', f'{wide}.part', '-frames:v', '1', '-vf', 'scale=320:-2', '-f', 'webp', str(pic))
    os.replace(f'{wide}.part', wide); os.replace(f'{tall}.part', tall)
    print(i, round((wide.stat().st_size + tall.stat().st_size) / 1e6, 1), 'MB', flush=True)

words = lambda t: ', '.join([w.strip().lower() for w in t.split(',') if w.strip()][:14])  # what the library's search looks through
OUT.mkdir(parents=True, exist_ok=True)
items = [x for x in json.loads((HOME / 'chosen.json').read_text('utf-8')) if x['id'] not in DROP]
for x in items:
    if not sys.argv[1:] or str(x['id']) in sys.argv[1:]: make(x)
length = lambda i: min(float(run('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(OUT / f'{i}-{k}.mp4'))) for k in ('wide', 'tall'))
if not sys.argv[1:]:
    rows = [dict(id=str(x['id']), set=x['set'], s=int(length(x['id']) * 100) / 100, by=x['user'], page=x['page'], tags=words(x['tags'])) for x in items]
    (WEB / 'src/generated/footage.json').write_text(json.dumps(rows, ensure_ascii=False, indent=0), 'utf-8', newline='\n')
    print(len(rows), 'clips,', round(sum(f.stat().st_size for f in OUT.iterdir()) / 1e6), 'MB')
