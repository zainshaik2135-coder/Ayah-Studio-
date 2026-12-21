"""Measures our glitches against the originals on this PC's GPU.

    %LOCALAPPDATA%/AyahStudio/re-venv/Scripts/python.exe Tools/effects/node-fx/compare_node.py

Ours: the pictures left by EffectRenderTests (UiTestArtifacts/effects/glitch-*.png). Theirs: Node's own compiled shaders,
read from the private study folder (%LOCALAPPDATA%/AyahStudio/re/nodevideo/fx), run here only and never part of the app.
Writes sheets (theirs above ours) to UiTestArtifacts/effects/compare-<name>.png.
"""
import os, re
import moderngl, numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
PICS = os.path.join(ROOT, "UiTestArtifacts", "effects")
FX = os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "re", "nodevideo", "fx")
TIMES = [0.5, 1.7, 2.9, 4.1]
D = {
    "block": dict(_strength=.1, _scale=1., _speed=1., _rgb_shift=0., _noise=0.),
    "jump": dict(_amount=.1, _speed=3., _direction=1),
    "line": dict(_amount=.5, _width=.5, _offset=.5, _speed=1., _rgb_shift=0., _direction=0),
    "prism": dict(_amplitude=.5, _speed=3., _direction=-45.),
    "wave": dict(_type=0, _strength=(.5, 0.), _scale=1., _speed=.5, _rgb_shift=.5, _direction=0, _keep_edge=1),
    "wind": dict(_strength=.5, _scale=.1, _samples=7),
}
CASES = [("block", {}), ("block-strong", dict(_strength=.6, _rgb_shift=.5, _noise=.5)), ("jump", {}), ("jump-across", dict(_amount=.4, _direction=0)),
         ("line", {}), ("line-colour", dict(_amount=.8, _offset=-.7, _rgb_shift=1.)), ("line-vertical", dict(_amount=.8, _direction=1)),
         ("prism", {}), ("prism-strong", dict(_amplitude=1., _direction=30.)), ("wave", {}), ("wave-grain", dict(_type=1)),
         ("wave-vertical", dict(_strength=(.2, .8), _direction=1, _scale=3.)), ("wind", {}), ("wind-strong", dict(_scale=1., _samples=20))]


def lin(x): return np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)
def gam(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)
def load(name): return np.asarray(Image.open(os.path.join(PICS, name)).convert("RGB"), np.float32) / 255


ctx = moderngl.create_standalone_context()
src = load("glitch-source.png")
H, W = src.shape[:2]
rgba = np.dstack([lin(src), np.ones((H, W))]).astype("f4")[::-1]  # GL: bottom row first
tex = ctx.texture((W, H), 4, rgba.tobytes(), dtype="f4"); tex.repeat_x = tex.repeat_y = False
noises = []
for n in ("frost", "noise"):
    a = np.asarray(Image.open(os.path.join(FX, "tex", n + ".png")).convert("RGB"), np.float32) / 255
    if n == "noise": a = lin(a)
    noises.append(ctx.texture((256, 256), 3, a[::-1].astype("f4").tobytes(), dtype="f4"))
out = ctx.texture((W, H), 4, dtype="f4"); fbo = ctx.framebuffer([out])
vbo = ctx.buffer(np.array([-1, -1, 3, -1, -1, 3], "f4").tobytes())

for name, over in CASES:
    kind = name.split("-")[0]
    raw = open(os.path.join(FX, "NodeVideo_AssetStore_glitch_%s.p9.bin" % kind), "rb").read()
    text = raw[raw.index(b"#ifdef FRAGMENT") + 15:].decode("latin1").replace("\0", "")
    text = text[text.index("#version"):]
    text = text[:text.rindex("\n}") + 2]
    text = re.sub(r"UNITY_LOCATION\(\d+\)", "", re.sub(r"(?m)^#(?!version).*$", "", text)).replace("#version 300 es", "#version 330")
    text = re.sub(r"(?m)^\s*(layout\(location = \d\)\s*)?uniform", "uniform", text)
    prog = ctx.program(vertex_shader="#version 330\nin vec2 p; out vec2 vs_TEXCOORD0; void main(){vs_TEXCOORD0=p*.5+.5; gl_Position=vec4(p,0,1);}",
                       fragment_shader=text)
    vao = ctx.vertex_array(prog, [(vbo, "2f", "p")])
    values = dict(D[kind], **over, _resolution=(1080., 1080. * H / W), _use_inner_mask=0)
    rows, close, theirs_changed, ours_changed = [], [], [], []
    for k, t in enumerate(TIMES):
        for key, v in dict(values, _cur_time=t).items():
            if key in prog: prog[key].value = v
        tex.use(0)
        for j, n in enumerate(noises): n.use(1 + j)
        for key, unit in (("_SourceTex", 0), ("_texture0", 1), ("_texture1", 2), ("_texture2", 2), ("_texture3", 2), ("_Mask", 0)):
            if key in prog: prog[key].value = unit
        fbo.use(); vao.render()
        theirs = gam(np.frombuffer(out.read(), "f4").reshape(H, W, 4)[::-1, :, :3])
        ours = load("glitch-%s-%d.png" % (name, k))
        far = np.abs(theirs - ours).max(2) > 8 / 255
        close.append(1 - far.mean())
        theirs_changed.append(np.abs(theirs - src).mean() * 255); ours_changed.append(np.abs(ours - src).mean() * 255)
        rows.append(np.vstack([theirs, np.ones((6, W, 3)), ours]))
    Image.fromarray((np.hstack(rows) * 255).astype("uint8")).save(os.path.join(PICS, "compare-%s.png" % name))
    print("%-14s same pixels %s  mean change theirs %s ours %s" % (name, " ".join("%5.1f%%" % (100 * c) for c in close),
          " ".join("%4.1f" % c for c in theirs_changed), " ".join("%4.1f" % c for c in ours_changed)))
