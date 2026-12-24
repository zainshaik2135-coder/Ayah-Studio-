"""Puts Node's own picture of an effect above the website's, on this PC's GPU (study only: nothing of Node's goes into the app).

    %LOCALAPPDATA%/AyahStudio/re-venv/Scripts/python.exe Tools/effects/node-fx/compare_web.py [out dir] [effect ...]

Theirs: compiled shaders and noise pictures in the private folder %LOCALAPPDATA%/AyahStudio/re/nodevideo/fx.
Ours: web/src/render/natureFx.ts and web/src/generated/shaders.json, through node. Both get Node's default settings.
Other settings: Name:key=value,key=value. BUSY=1 = a picture with detail everywhere: use it for everything that bends the picture.
"""
import json, os, re, subprocess, sys
import moderngl, numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
RE = os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "re", "nodevideo"); FX = os.path.join(RE, "fx")
OUT = sys.argv[1] if len(sys.argv) > 1 else "."; PICK = [a.split(":")[0] for a in sys.argv[2:]]; SET = {a.split(":")[0]: {"_" + p.split("=")[0]: float(p.split("=")[1]) for p in a.split(":")[1].split(",")} for a in sys.argv[2:] if ":" in a}
W, H = 1280, 720; TIMES = [1.0, 2.7, 6.3]
JS = """import {writeFileSync} from 'node:fs'; import {NATURE,HEAD,noisePixels,rainSheet} from './src/render/natureFx.ts'; import {LOOKS} from './src/render/lookFx.ts'; import {WATERS,ice,cracks,frost} from './src/render/waterFx.ts'; import {readFileSync} from 'node:fs'; import {NODE_EFFECTS} from './src/generated/nodeEffects.ts';
const g=JSON.parse(readFileSync('src/generated/shaders.json')); const d=process.argv.at(-1);
const all=Object.fromEntries(NODE_EFFECTS.map(e=>[e.type,g['AyahNodeFx.'+e.pass].f])); for(const k in NATURE) all[k]=HEAD+NATURE[k]; for(const k in LOOKS) all[k]=HEAD+LOOKS[k]; for(const k in WATERS) all[k]=HEAD+WATERS[k]; writeFileSync(d+'/ice.raw',ice()); writeFileSync(d+'/frost.raw',frost()); writeFileSync(d+'/cracks.raw',cracks());
writeFileSync(d+'/ours.json',JSON.stringify(all)); writeFileSync(d+'/noise.raw',noisePixels()); writeFileSync(d+'/rain.raw',rainSheet());"""
subprocess.run(["node", "--input-type=module", "-e", JS, "--", OUT], cwd=os.path.join(ROOT, "web"), check=True)
ours = json.load(open(os.path.join(OUT, "ours.json")))
settings = {e["object"].lstrip("_"): e for e in json.load(open(os.path.join(RE, "node-effect-settings.json"), encoding="utf-8")) if e["class"] in ("AESinglePass", "AERipple")}
def lin(x): return np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)
def gam(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)
ctx = moderngl.create_standalone_context()
def tex(a, srgb=False, wrap=True):
    a = np.asarray(a, np.float32); a = a / 255 if a.max() > 1.5 else a
    if srgb: a = np.dstack([lin(a[:, :, :3])] + ([a[:, :, 3:]] if a.shape[2] > 3 else []))
    t = ctx.texture((a.shape[1], a.shape[0]), a.shape[2], a[::-1].astype("f4").tobytes(), dtype="f4"); t.repeat_x = t.repeat_y = wrap; return t
yy, xx = np.mgrid[0:H, 0:W]  # a night scene with edges: sky, hills, a lit window grid
sky = np.dstack([.04 + .10 * yy / H, .06 + .12 * yy / H, .14 + .20 * yy / H]); hill = yy > H * (.68 + .08 * np.sin(xx / 170.) + .04 * np.sin(xx / 61.))
sky[hill] *= .45; win = hill & (xx % 90 < 22) & (yy % 60 < 16) & ((xx // 90 * 7 + yy // 60 * 5) % 3 == 0); sky[win] = [.85, .62, .3]
if os.environ.get("BUSY"): sky = np.dstack([.5 + .45 * np.sin(xx / 23. + np.sin(yy / 31.)), .5 + .45 * np.sin(yy / 19. + xx / 57.), .5 + .45 * np.sin((xx + yy) / 37.)])  # detail everywhere: shows a wrong bend that flat sky hides
SRC = sky.astype("f4"); src_lin = tex(np.dstack([lin(SRC), np.ones((H, W))]), wrap=False); src_gam = tex(np.dstack([SRC, np.ones((H, W))]), wrap=False)
MIRROR = src_lin
def pic(n): return np.asarray(Image.open(os.path.join(FX, "tex", n + ".png")).convert("RGB"))
T = {"noise": tex(pic("noise"), True), "frost": tex(pic("frost")), "FX_Rainy": tex(pic("FX_Rainy"), True)}
raw = lambda n, k: np.frombuffer(open(os.path.join(OUT, n), "rb").read(), np.uint8).reshape(k, k, 4)
NOISE, RAIN = tex(raw("noise.raw", 256)[::-1], True), tex(raw("rain.raw", 1024), True)
ICE = tex(np.frombuffer(open(os.path.join(OUT, "ice.raw"), "rb").read(), np.uint8).reshape(512, 512, 4)[::-1]); CRACK = tex(np.frombuffer(open(os.path.join(OUT, "cracks.raw"), "rb").read(), np.uint8).reshape(512, 2304, 4)[::-1], wrap=False)
FROST = tex(np.frombuffer(open(os.path.join(OUT, "frost.raw"), "rb").read(), np.uint8).reshape(384, 512, 4)[::-1], wrap=False)
target = ctx.texture((W, H), 4, dtype="f4"); fbo = ctx.framebuffer([target]); vbo = ctx.buffer(np.array([-1, -1, 3, -1, -1, 3], "f4").tobytes())
VERT = "#version 330\nin vec2 p; out vec2 vs_TEXCOORD0; void main(){vs_TEXCOORD0=p*.5+.5; gl_Position=vec4(p,0,1);}"
def draw(frag, values, textures):
    prog = ctx.program(vertex_shader=VERT, fragment_shader=frag); unit = 0
    for k in prog:
        m = prog[k]
        if not isinstance(m, moderngl.Uniform): continue
        if k in textures: textures[k].use(unit); m.value = unit; unit += 1
        elif k in values:
            v = values[k]; n = m.dimension
            if n > 1: v = tuple((list(v) + [1.0] * 4)[:n])
            m.value = v if n > 1 else (int(v) if m.gl_type in (0x1404, 0x1405) else float(v))
    fbo.use(); ctx.vertex_array(prog, [(vbo, "2f", "p")]).render(); a = np.frombuffer(target.read(), "f4").reshape(H, W, 4)[::-1]; a = a[:, :, :3] * np.clip(a[:, :, 3:], 0, 1); prog.release(); return a  # over black, as it is shown
NAMES = {"Snow": "snow", "SnowFlake": "snowflake", "FireFlies": "fire_flies", "StarChain": "star_chain", "Fire": "fire", "Rainy": "rainy", "HeatWave": "heat_wave", "Water": "water", "Glitch1": "glitch1",
         "GlitchBlock": "glitch_block", "GlitchJump": "glitch_jump", "GlitchLine": "glitch_line", "GlitchPrism": "glitch_prism", "GlitchWave": "glitch_wave", "GlitchWind": "glitch_wind"}
NAMES.update({"Smoke": "NodeVideo_Fill_AssetStore_smoke.p9.bin", "WaterCaustics": "NodeVideo_Fill_AssetStore_water_caustics.p9.bin", "WaterCaustics2": "NodeVideo_Fill_AssetStore_water_caustics2.p9.bin", "IceCaustics": "NodeVideo_Fill_AssetStore_ice_caustics.p9.bin", "RipplePro": "ripple_pro", "WaterReflection3": "water_reflection3", "Frost2": "frost2", "CrackedGlass": "broken_glass", "Ripple": "ripple"})
NAMES0 = set(NAMES)
NAMES["Grain"] = "NodeVideo_Effect_Noise_Grain_grain.p9.bin"
files = {f: re.sub(r"[^a-z0-9]", "", f[:-7].lower()) for f in sorted(os.listdir(FX)) if f.endswith(".p9.bin") and re.match("NodeVideo_(AssetStore|Effect)_", f)}
for k in ours:  # the others by name: NodeVideo_Effect_Blur_spin_blur is SpinBlur
    hit = sorted((f for f, n in files.items() if n.endswith(k[2:].lower())), key=len); NAMES.setdefault(k[2:], hit[0] if hit else None)
for name, file in NAMES.items():
    if PICK and name not in PICK: continue
    if "nv" + name not in ours: print(name, "not ours yet"); continue
    if not file or name not in settings: print("%-14s no original found" % name); continue
    b = open(os.path.join(FX, file if file.endswith(".bin") else "NodeVideo_AssetStore_%s.p9.bin" % file), "rb").read(); t = b[b.index(b"#ifdef FRAGMENT") + 15:].decode("latin1").split("\0")[0]
    t = t[t.index("#version"):]; t = t[:t.rindex("\n}") + 2]; t = re.sub(r"UNITY_LOCATION\(\d+\)", "", re.sub(r"(?m)^#(?!version).*$", "", t)).replace("#version 300 es", "#version 330")
    t = re.sub(r"(?m)^\s*(layout\(location = \d\)\s*)?uniform", "uniform", t)
    theirs_v, ours_v = {}, {}
    if t.count("uniform sampler2D") > 9 or "samplerCube" in t: print("%-14s needs more than a picture" % name); continue
    for p in settings[name]["params"]:
        k = "_" + p["name"].lstrip("_"); ty = p["type"]
        if ty == "Color": theirs_v[k] = p["color"]; ours_v[k + "_rgb"] = p["color"][:3] + [1]
        elif ty == "Bool": theirs_v[k] = ours_v[k] = 1 if p["float"] > 0 else 0
        elif ty == "Enum": theirs_v[k] = ours_v[k] = int(p["float"])
        elif ty.startswith("Vector"): v = p["vec2"] if ty == "Vector2" else p["vec3"]; theirs_v[k] = v; ours_v.update({k + "_" + a: x for a, x in zip("xyz", v)})
        else: theirs_v[k] = p["float"]; ours_v[k] = p["float"]
    extra = {}
    if name == "Frost2": extra = {"_texture%d" % i: tex(pic(n), n == "frost_diffuse") for i, n in enumerate(("frost_diffuse", "Frost_normal", "Frost_coverage", "frost_square", "frost_radial", "frost_heart"))}
    if name == "CrackedGlass": extra = {"_texture%d" % i: tex(pic(n), True) for i, n in enumerate(("broken_glass", "broken_glass_decal", "broken_glass2", "broken_glass_decal2", "broken_glass3", "broken_glass_decal3"))}
    if name == "Ripple":
        x = np.linspace(0, 1, 2048); ks = [(0, .5), (.05, 1), (.15, .1), (.25, .8), (.35, .3), (.45, .6), (.55, .4), (.65, .55), (.75, .46), (.85, .52), (.99, .5)]; y = np.full(2048, .5)
        for (a, u), (c, v) in zip(ks, ks[1:]): f = np.clip((x - a) / (c - a), 0, 1); y = np.where((x >= a) & (x <= c), u + (v - u) * f * f * (3 - 2 * f), y)
        extra = {"_GradTex": tex(np.dstack([y] * 4).reshape(1, 2048, 4).astype("f4"), wrap=False)}
    for k, v in SET.get(name, {}).items(): theirs_v[k] = ours_v[k] = v
    if name == "Ripple": theirs_v.update(_Reflection=theirs_v["_color"], _Params1=(W / H, 1, 1, 0), _Params2=(1, H / W, theirs_v["_strength"], theirs_v["_intensity"]), _Drop1=(.5 * W / H, .5, 0))
    rows, line = [], []
    for time in TIMES if name in NAMES0 else TIMES[:1]:
        n0 = T["FX_Rainy"] if name == "Rainy" else T["frost"] if name == "GlitchWave" else T["noise"]
        a = gam(draw(t, dict(theirs_v, _cur_time=time, _resolution=(1920, 1080), _viewport_ratio=(1, H / W), _use_inner_mask=0), {"_SourceTex": src_lin, "_SourceTexMirror": MIRROR, "_texture0": n0, "_texture1": T["noise"], "_texture2": T["noise"], "_texture3": T["noise"], "_Mask": src_lin, **extra}))
        o = np.clip(draw(ours["nv" + name].replace("#version 300 es", "#version 330"), dict(ours_v, _T=time, _Aspect=W / H, _Zoom=1, _Res=1, _Linear=0, _Size=(1920, 1080, 0, 0), _MainTex_TexelSize=(1 / 1920, 1 / 1080, 1920, 1080)), {"_MainTex": src_gam, "_NoiseTex": NOISE, "_RainTex": RAIN, "_IceTex": ICE, "_CrackTex": CRACK, "_FrostTex": FROST}), 0, 1)
        line.append("same %.0f%% light %.1f/%.1f spread %.1f/%.1f" % (100 * (np.abs(a - o).max(2) < 8 / 255).mean(), (a - SRC).mean() * 255, (o - SRC).mean() * 255, (a - SRC).std() * 255, (o - SRC).std() * 255))
        rows.append(np.vstack([a, np.ones((6, W, 3)), o]))
    Image.fromarray((np.hstack(rows) * 255).astype("uint8")).resize((1500, 565)).save(os.path.join(OUT, "cmp-%s.png" % name)); print("%-12s (theirs/ours) %s" % (name, " | ".join(line)), flush=True)
