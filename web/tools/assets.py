"""Prepares what the website serves from the app's own files: Quran data as it is, fonts as WOFF2 (same glyphs, about half the
size). Goes to %LOCALAPPDATA%/AyahStudio/web-assets (outside OneDrive); files already there are kept.  python web/tools/assets.py"""
import json, os, shutil, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / 'Assets/AyahStudio/Quran/Resources'
OUT = Path(os.environ.get('LOCALAPPDATA', Path.home())) / 'AyahStudio/web-assets'

def woff2(job):
    from fontTools.ttLib import TTFont
    src, dst = job
    dst.parent.mkdir(parents=True, exist_ok=True)
    f = TTFont(src, recalcTimestamp=False)
    f.flavor = 'woff2'
    tmp = dst.with_suffix('.tmp')
    f.save(tmp)
    tmp.replace(dst)

def copy(src, dst):
    if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime and dst.stat().st_size == src.stat().st_size: return
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)

def main():
    copy(RES / 'quran-uthmani.json', OUT / 'data/quran-uthmani.json')
    for f in (RES / 'scripts').glob('*.json'):
        if f.stem != 'indopak': copy(f, OUT / 'data/scripts' / f.name)
    for f in ('fonts/indopak.woff2', 'data/scripts/indopak.json'): (OUT / f).unlink(missing_ok=True)  # its owner forbids handing it out (2026-12-27); only the Unity app still has it
    for f in (ROOT / 'AssetSources/quran-scripts').glob('*.json'): copy(f, OUT / 'data/scripts' / f.name)  # Tools/build-digital-khatt.py, build-riwayat.py
    # The first ayah of every script, for the list to choose from: nobody loads all scripts for that.
    first = {f.stem: json.loads(f.read_text(encoding='utf-8'))['ayahs'][0] for f in sorted((OUT / 'data/scripts').glob('*.json')) if f.stem != 'samples'}
    (OUT / 'data/scripts/samples.json').write_text(json.dumps(first, ensure_ascii=False), encoding='utf-8')
    copy(RES / 'translations/index.json', OUT / 'data/translations/index.json')
    for f in (RES / 'translations').glob('*.bytes'): copy(f, OUT / 'data/translations' / (f.stem + '.gz.bin'))  # never a name a server would unpack
    for f in (ROOT / 'Assets/StreamingAssets/licenses').glob('*.txt'): copy(f, OUT / 'licenses' / f.name)
    copy(ROOT / 'AssetSources/brand/AyahStudio-mark.svg', OUT / 'brand/mark.svg')
    copy(ROOT / 'Assets/AyahStudio/UI/Brand/IconFull.png', OUT / 'brand/icon.png')
    # The automatic ayah finder: Tajweed-v2 (Apache-2.0), ONNX Runtime Web (MIT), the Quran's consonants.
    copy(ROOT / 'AssetSources/models/hisnlabs-tajweed-v2/onnx/model-int8.onnx', OUT / 'finder/tajweed-v2.bin')
    for f in ('ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'): copy(ROOT / 'Tools/aligner/web/vendor' / f, OUT / 'finder' / f)
    for f, n in (('v3_ref.bin', 'words.bin'), ('tokens.txt', 'tokens.txt')): copy(ROOT / 'Tools/v3-aligner-app/app/src/main/assets' / f, OUT / 'finder' / n)  # only for tests/recite.check.mjs, never published
    if not (OUT / 'finder/quran.bin').exists():
        import finder_data
        finder_data.build(OUT / 'finder/quran.bin')
    fonts = [(RES / 'fonts/UthmanicHafs_V22.ttf', 'hafs'), (RES / 'fonts/quran-common.ttf', 'quran-common'),
             (RES / 'fonts/surah-name-v4.ttf', 'surah-name'), (ROOT / 'Assets/AyahStudio/UI/Fonts/Inter-Regular.ttf', 'inter-regular'), (ROOT / 'Assets/AyahStudio/UI/Fonts/Inter-SemiBold.ttf', 'inter-semibold')]
    jobs = [(s, OUT / f'fonts/{n}.woff2') for s, n in fonts]
    jobs += [(f, OUT / 'fonts/translation' / (f.stem + '.woff2')) for f in (RES / 'fonts/translation').glob('*.ttf')]
    jobs += [(f, OUT / f'fonts/{f.stem}.woff2') for f in (ROOT / 'AssetSources/fonts/digital-khatt').glob('*.otf')]
    jobs += [(f, OUT / f'fonts/{f.stem}.woff2') for f in (ROOT / 'AssetSources/fonts/riwayat').glob('*.ttf')]
    jobs.append((ROOT / 'AssetSources/fonts/brackets/ayah-brackets.ttf', OUT / 'fonts/ayah-brackets.woff2'))
    for f in (ROOT / 'AssetSources/fonts/surah-names').glob('*.woff2'): copy(f, OUT / 'fonts' / f.name)
    copy(ROOT / 'AssetSources/fonts/digital-khatt/OFL.txt', OUT / 'licenses/DigitalKhatt-OFL.txt')
    jobs += [(ROOT / f'AssetSources/fonts/copper/{f}.ttf', OUT / f'fonts/translation/copper-{w}.woff2') for f, w in (('AyahCopper-Light', 'Regular'), ('CopperplateCC-Bold', 'Bold'))]
    copy(ROOT / 'AssetSources/fonts/copper/OFL.txt', OUT / 'licenses/Copperplate-CC-OFL.txt')
    copy(ROOT / 'AssetSources/templates/purple-flower/flower.webp', OUT / 'templates/flower.webp')  # made from a CC0 photo (tools/flower.py)
    for f in ('earphones', 'person'): copy(ROOT / f'AssetSources/templates/light-on-black/{f}.webp', OUT / f'templates/{f}.webp')  # ours (tools/stickers.py)
    for f in ('decoder-graph.bin', 'decoder-recipe.json'): copy(ROOT / 'AssetSources/models/cohere-transcribe-2.0-nano/web' / f, OUT / 'finder' / f)  # Nano's decoder without its weights
    copy(ROOT / 'Tools/v3-aligner-app/app/src/main/assets/quran-plain.txt', OUT / 'finder/quran-plain.txt')
    copy(ROOT / 'AssetSources/models/modnet/model_quantized.onnx', OUT / 'finder/modnet.bin')  # cuts people out of pictures: MODNet (Apache-2.0)
    copy(ROOT / 'AssetSources/models/modnet/README.md', OUT / 'licenses/MODNet-Apache-2.0.txt')
    for v in ('qpc-v2', 'qpc-v1'):
        jobs.append((RES / f'fonts/{v}/p1.ttf', OUT / f'fonts/pages/{v}/p1.woff2'))
        jobs += [(ROOT / f'AssetSources/page-fonts/{v}/p{n}.ttf', OUT / f'fonts/pages/{v}/p{n}.woff2') for n in range(2, 605)]
    missing = [str(s) for s, _ in jobs if not s.exists()]
    if missing: sys.exit('Missing fonts: ' + ', '.join(missing[:5]))
    todo = [j for j in jobs if not j[1].exists()]
    print(len(todo), 'fonts to convert', flush=True)
    with ProcessPoolExecutor(2) as pool:
        for i, _ in enumerate(pool.map(woff2, todo, chunksize=4), 1):
            if i % 100 == 0: print(i, flush=True)
    print('ready:', OUT, round(sum(f.stat().st_size for f in OUT.rglob('*') if f.is_file()) / 1e6), 'MB')

if __name__ == '__main__': main()
