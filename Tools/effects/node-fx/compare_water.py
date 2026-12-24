"""Node's own picture above the website's for the three water effects that are more than one shader (study only).

    %LOCALAPPDATA%/AyahStudio/re-venv/Scripts/python.exe Tools/effects/node-fx/compare_water.py <out dir>

Runs Node's compute programs (Water Caustics 3), its step-by-step surface (Random Ripples) and its still drops (Raindrop Pro,
trails off: those come from a particle system that cannot be run here) next to web/src/render/waterFx.ts.
"""
import json, math, os, re, subprocess, sys
import moderngl, numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); WEB = os.path.join(HERE, "..", "..", "..", "web"); FX = os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "re", "nodevideo", "fx"); OUT = os.path.abspath(sys.argv[1])
JS = """import {writeFileSync} from 'node:fs'; import {HEAD,noisePixels} from './src/render/natureFx.ts'; import {WATERS,SHAPES3,lightWater} from './src/render/waterFx.ts'; import {GLOWS,glowLevels} from './src/render/glowFx.ts'; import {NATURE_EFFECTS} from './src/rules/natureEffects.ts';
const d=process.argv.at(-1), v={}; for (const e of NATURE_EFFECTS) { v[e.type]={}; for (const f of e.fields) { if (f.kind==='number') v[e.type]['_'+f.key]=Number.parseFloat(f.def); else if (f.kind==='choice') v[e.type]['_'+f.key]=f.options.indexOf(f.def); else if (f.kind==='color') v[e.type]['_'+f.key+'_rgb']=[1,3,5].map(i=>parseInt(f.def.slice(i,i+2),16)/255).concat(1); } }
const c=v.nvWaterCaustics3; writeFileSync(d+'/water.json',JSON.stringify({f:Object.fromEntries(Object.entries({...WATERS,...GLOWS}).map(([k,t])=>[k,HEAD+t])),s:SHAPES3,g:Object.fromEntries([1,4.5,7,10].map(s=>[s,glowLevels(1920,1080,s)])),v,l:[1,2.7,6.3].flatMap(t=>[0,1,2].map(s=>lightWater({...c,_style:s},t)))})); writeFileSync(d+'/noise.raw',noisePixels());"""
subprocess.run(["node", "--input-type=module", "-e", JS, "--", OUT], cwd=WEB, check=True)
O = json.load(open(os.path.join(OUT, "water.json"))); W, H = 1280, 720; ctx = moderngl.create_standalone_context(require=430); vbo = ctx.buffer(np.array([-1, -1, 3, -1, -1, 3], "f4").tobytes())
lin = lambda x: np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)
gam = lambda x: np.where(np.clip(x, 0, 1) <= .0031308, np.clip(x, 0, 1) * 12.92, 1.055 * np.clip(x, 1e-9, 1) ** (1 / 2.4) - .055)
def tex(a, wrap=False, dtype="f4"): t = ctx.texture((a.shape[1], a.shape[0]), a.shape[2], a[::-1].astype(dtype).tobytes(), dtype=dtype); t.repeat_x = t.repeat_y = wrap; return t
yy, xx = np.mgrid[0:H, 0:W]; sky = np.dstack([.04 + .10 * yy / H, .06 + .12 * yy / H, .14 + .20 * yy / H]); hill = yy > H * (.68 + .08 * np.sin(xx / 170.) + .04 * np.sin(xx / 61.)); sky[hill] *= .45; sky[hill & (xx % 90 < 22) & (yy % 60 < 16)] = [.85, .62, .3]
A1 = np.ones((H, W)); GAM, LIN = tex(np.dstack([sky, A1])), tex(np.dstack([lin(sky), A1]))
n = np.frombuffer(open(os.path.join(OUT, "noise.raw"), "rb").read(), np.uint8).reshape(256, 256, 4) / 255.; OWN = tex(np.dstack([lin(n[:, :, :3]), n[:, :, 3:]])[::-1], True)
n = np.asarray(Image.open(os.path.join(FX, "tex", "noise.png")).convert("RGB")) / 255.; NODE = tex(lin(n), True)
def prog(f, v="#version 330\nin vec2 p; out vec2 vs_TEXCOORD0; void main(){vs_TEXCOORD0=p*.5+.5; gl_Position=vec4(p,0,1);}"): return ctx.program(vertex_shader=v.replace("#version 300 es", "#version 330"), fragment_shader=f.replace("#version 300 es", "#version 330"))
def node(file, k):
    b = open(os.path.join(FX, file + ".p9.bin"), "rb").read().split(b"#ifdef FRAGMENT")[k].decode("latin1").split("\0")[0]; t = b[b.index("#version"):]; t = t[:t.rindex("\n}") + 2]
    return prog(re.sub(r"(?m)^\s*(layout\(location = \d\)\s*)?uniform", "uniform", re.sub(r"UNITY_LOCATION\(\d+\)", "", re.sub(r"(?m)^#(?!version).*$", "", t))))
def draw(p, dst, vals, texs, how=None):
    unit = 0
    for k in p:
        m = p[k]
        if not isinstance(m, moderngl.Uniform): continue
        if k in texs: texs[k].use(unit); m.value = unit; unit += 1
        elif k in vals: x = vals[k]; d = m.dimension; m.value = tuple((list(x) + [1.0] * 4)[:d]) if d > 1 else (int(x) if m.gl_type in (0x1404, 0x1405) else float(x))
    dst.use()
    if how: how(p)
    else: ctx.vertex_array(p, [(vbo, "2f", "p")]).render()
def target(w=W, h=H, c=4, dt="f4"): t = ctx.texture((w, h), c, dtype=dt); return t, ctx.framebuffer([t])
def shot(t, w=W, h=H): a = np.frombuffer(t.read(), "f4").reshape(h, w, 4)[::-1]; return a[:, :, :3]
def say(name, a, b, base=None):
    d = np.abs(a - b).max(2); c = np.abs(a - (0 if base is None else base)).max(2) > 8 / 255; print("%-26s same %.0f%% (%.0f%% of what changed)  light %.1f/%.1f  spread %.1f/%.1f" % (name, 100 * (d < 8 / 255).mean(), 100 * (d[c] < 16 / 255).mean(), (a if base is None else a - base).mean() * 255, (b if base is None else b - base).mean() * 255, (a if base is None else a - base).std() * 255, (b if base is None else b - base).std() * 255), flush=True)
def save(name, a, b): Image.fromarray((np.clip(np.vstack([a, np.ones((6, a.shape[1], 3)), b]), 0, 1) * 255).astype("uint8")).save(os.path.join(OUT, "cmp-%s.png" % name))
common = {"_resolution": (1920, 1080), "_viewport_ratio": (1, H / W), "_Aspect": W / H, "_Size": (1920, 1080, 0, 0), "_Linear": 0, "_use_inner_mask": 0}

# ---- Glow: Node's four steps against ours, on the scene (video) and on letters-like shapes that are see-through elsewhere
GN = [node("NodeVideo_Effect_Stylize_Glow", i) for i in range(1, 5)]; GO = {k: prog(O["f"][k]) for k in ("glowPick", "glowDown", "glowSide", "glowUp", "nvGlow")}
bars = np.zeros((H, W, 4)); m = (np.abs((yy - 360) + 60 * np.sin(xx / 90.)) < 9) & (xx > 300) & (xx < 980); bars[m] = [1, .9, .7, 1]; busy = np.dstack([.5 + .45 * np.sin(xx / 23. + np.sin(yy / 31.)), .5 + .45 * np.sin(yy / 19. + xx / 57.), .5 + .45 * np.sin((xx + yy) / 37.)])
for label, g_in, l_in, base, linear in (("scene", GAM, LIN, sky, 0), ("busy picture", tex(np.dstack([busy, A1])), tex(np.dstack([lin(busy), A1])), busy, 0), ("letters", tex(bars), tex(bars), None, 1)):
    for S_, low, power in ((7, .3, 1), (10, .1, .6), (4.5, .5, 3), (1, 0, 1)):
        sizes, spread = O["g"][str(S_)]["sizes"], O["g"][str(S_)]["spread"]; v = {**{"_low": low, "_high": 1, "_intensity": power, "_color_rgb": (1, .8, .6, 1), "_Linear": linear}, "_BloomThreshold": (low, 1), "_glow_color": (1, .8, .6, 1), "_BloomIntensity": power, "_BloomSpread": spread, "_Spread": spread, "_use_inner_mask": 0}; res = []
        for own in (0, 1):
            down = []; tx = lambda s: (1 / s[0], 1 / s[1], s[0], s[1])
            for i, s in enumerate(sizes):
                t, f = target(*s); last = down[-1][0] if down else (g_in if own else l_in); size = sizes[i - 1] if i else (1920, 1080)
                draw(GO["glowDown" if i else "glowPick"] if own else GN[1 if i else 0], f, {**v, "_Texel": tx(size), "_SourceTex_TexelSize": tx(size), "_BloomTex_TexelSize": tx(size)}, {"_MainTex": last, "_SourceTex": last, "_BloomTex": last}); down.append((t, s))
            cur, cs = down.pop()
            def side(cur, cs, w): t, f = target(w, cs[1]); draw(GO["glowSide"], f, {**v, "_Texel": tx(cs)}, {"_MainTex": cur}); return t
            while down:
                fin, fs = down.pop(); t, f = target(*fs)
                if own: draw(GO["glowUp"], f, {**v, "_Texel": tx(cs)}, {"_MainTex": side(cur, cs, fs[0]), "_Finer": fin})
                else: draw(GN[2], f, {**v, "_BloomTex_TexelSize": tx(cs)}, {"_BloomTex": cur, "_HigherMipBloomTex": fin})
                cur, cs = t, fs
            t, f = target()
            if own: draw(GO["nvGlow"], f, {**v, "_Texel": tx(cs)}, {"_MainTex": g_in, "_Light": side(cur, cs, W)}); a = shot(t); res.append(gam(a) if linear else np.clip(a, 0, 1))
            else: draw(GN[3], f, {**v, "_BloomTex_TexelSize": tx(cs)}, {"_BloomTex": cur, "_SourceTex": l_in}); res.append(gam(shot(t)))
        say("Glow %s S%g" % (label, S_), res[0], res[1], base)
        if S_ == 7: save("Glow-" + label.split()[0], *res)

# ---- Random Ripples: both stepped 60 times a second
v = O["v"]["nvRandomRipples"]; ns, nd, os_, od = node("NodeVideo_Effect_random_ripples", 1), node("NodeVideo_Effect_random_ripples", 2), prog(O["f"]["pond"]), prog(O["f"]["nvRandomRipples"])
A, B, C, D = [target(640, 360) for _ in range(4)]
for i in range(0, 379):
    A, B = B, A; draw(ns, A[1], {**common, **v, "_cur_time": i / 60 + 1e-5, "_frame": i}, {"_channel0": B[0]})
    C, D = D, C; draw(os_, C[1], {**common, **v, "_Grid": (640, 360, 0, 0), "_Tick": i / 60, "_Fresh": 1 if i == 0 else 0}, {"_Pond": D[0]})
    if i in (60, 162, 378):
        t, f = target(); draw(nd, f, {**common, **v}, {"_channel0": A[0], "_SourceTex": LIN}); a = gam(shot(t)); draw(od, f, {**common, **v}, {"_Pond": C[0], "_MainTex": GAM}); b = np.clip(shot(t), 0, 1); say("RandomRipples %.1fs" % (i / 60), a, b, sky)
save("RandomRipples", a, b)

# ---- Raindrop Pro: still and sliding drops, with Node's noise on both sides, then ours with our noise
v = O["v"]["nvRaindropPro"]; p, q = node("NodeVideo_AssetStore_rain_drop_pro", 1), prog(O["f"]["nvRaindropPro"]); t, f = target()
for label, over in (("still", {}), ("sliding", {"_enable_static1": 0, "_enable_static2": 0, "_enable_dynamic": 1})):
    for time in (1.0, 6.3):
        w = {**common, **v, **over, "_cur_time": time, "_T": time, "_enable_trail": 0, "_enable_trail2": 0, "_View": (10, 5.6, 0, 0)}
        draw(p, f, w, {"_texture0": NODE, "_SourceTex": LIN}); a = gam(shot(t)); draw(q, f, w, {"_NoiseTex": NODE, "_MainTex": GAM}); b = np.clip(shot(t), 0, 1); say("RaindropPro %s %.1fs" % (label, time), a, b, sky)
    draw(q, f, w, {"_NoiseTex": OWN, "_MainTex": GAM}); say("  with our own noise", a, np.clip(shot(t), 0, 1), sky); save("RaindropPro-" + label, a, b)

# ---- Water Caustics 3: Node's compute programs against ours
def compute(k, var):
    t = open(os.path.join(FX, "caustics_cs__variants_0_kernels_%d_uniqueVariants_%d_code.bin" % (k, var)), "rb").read().decode("latin1").split("\0")[0]; t = t[t.index("#version"):]; t = t[:t.rindex("}") + 1]
    t = re.sub(r"(?m)^#(?!version|define|undef|if|else|endif).*$", "", t); t = re.sub(r"#version.*", "#version 430", t, count=1); return ctx.compute_shader(t)
def block(l):
    s, b = l["values"], bytearray(256); w1, w2 = s["_Wave1"], s["_Wave2"]; pk = lambda o, *x: b.__setitem__(slice(o, o + 4 * len(x)), np.array(x, "f4").tobytes()); pi = lambda o, x: b.__setitem__(slice(o, o + 4), np.array([x], "u4").tobytes())
    pi(0, 2); pk(16, *w1[:3]); pk(32, *w2[:3]); pk(80, *s["_Shift"][:2]); pk(96, *s["_Shift"][2:]); pk(144, *s["_Way"][:2]); pk(160, *s["_Way"][2:]); N = l["cells"]; pi(208, N); pk(212, 1 / N, N); e = l["etas"][0]; pk(224, *s["_Sun"][:3]); pk(240, e, e, e); b.extend(b"\0" * 64); pk(252, s["_Power"], s["_Gamma"], s["_clamp"]); pi(264, 1); pk(272, 0, 0); return bytes(b)
noise, bend, colour = compute(0, 0), compute(1, 3), [compute(3, i) for i in range(3)]
obend, olight = prog(O["s"]["bend"]["f"]), prog(O["s"]["light"]["f"], O["s"]["light"]["v"])
VN = """#version 430
struct S { uint value[5]; }; layout(std430, binding=0) readonly buffer B { S b[]; }; uniform int N, Side, Edge; out float bright;
void main() { ivec2 c = ivec2(gl_VertexID % Side, gl_VertexID / Side) - Edge, w = (c % N + N) % N; int i = w.y * N + w.x; bright = uintBitsToFloat(b[i].value[2]); gl_Position = vec4((vec2(c) / float(N) + vec2(uintBitsToFloat(b[i].value[0]), uintBitsToFloat(b[i].value[1]))) * 2.0 - 1.0, 0.0, 1.0); }"""
mesh = ctx.program(vertex_shader=VN, fragment_shader="#version 430\nin float bright; out vec4 o; void main() { o = vec4(max(bright, 0.0)); }"); ix = None
for i, l in enumerate(O["l"]):
    N, st = l["cells"], int(l["values"]["_Style"]); edge = math.ceil(N * .08); side = N + 1 + edge * 2
    if ix is None: g = (np.arange(side - 1)[:, None] * side + np.arange(side - 1)).ravel(); ix = ctx.buffer(np.stack([g, g + 1, g + side, g + 1, g + side + 1, g + side], 1).astype("u4").tobytes())
    def grid(p): ctx.enable(moderngl.BLEND); ctx.blend_func = moderngl.ONE, moderngl.ONE; ctx.vertex_array(p, [], index_buffer=ix, index_element_size=4).render(moderngl.TRIANGLES); ctx.disable(moderngl.BLEND)
    ub = ctx.buffer(block(l)); nb, rb = ctx.buffer(reserve=N * N * 4), ctx.buffer(reserve=N * N * 20)
    ub.bind_to_uniform_block(0); nb.bind_to_storage_buffer(0); noise.run(N // 16, N // 16); ctx.memory_barrier(); rb.bind_to_storage_buffer(0); nb.bind_to_storage_buffer(1); bend.run(N // 16, N // 16); ctx.memory_barrier(); colour[st].run(N // 16, N // 16); ctx.memory_barrier()
    t, f = target(1024, 1024); f.clear(); mesh["N"], mesh["Side"], mesh["Edge"] = N, side, edge; f.use(); grid(mesh); a = shot(t, 1024, 1024)
    e = ctx.texture((N, N), 4); ef = ctx.framebuffer([e]); draw(obend, ef, {**l["values"], "_Eta": l["etas"][0]}, {}); f.clear(); draw(olight, f, {**l["values"], "_Side": side, "_Edge": edge}, {"_Bend": e}, grid); b = shot(t, 1024, 1024)
    look = lambda x: gam(x * np.sqrt(np.clip(x, 0, None))); say("WaterCaustics3 %.1fs style %s" % ((1, 2.7, 6.3)[i // 3], "ABC"[st]), look(a), look(b))
    if i == 0: save("WaterCaustics3", look(a)[::2, ::2], look(b)[::2, ::2])
