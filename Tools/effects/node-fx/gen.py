"""Builds the Node-style effects from effects.hlsl + Node's effect settings.

    python Tools/effects/node-fx/gen.py

Reads:  Tools/effects/node-fx/effects.hlsl (our shader code, one `// @effect Name` per effect)
        %LOCALAPPDATA%/AyahStudio/re/nodevideo/node-effect-settings.json (settings read from Node's effect objects)
        Tools/effects/node-fx/node-names.json (English names of effects, settings and groups, from Node's text tables)
Writes: Assets/AyahStudio/Runtime/Media/Resources/AyahNodeFx.shader
        Assets/AyahStudio/Runtime/Editor/Overlays/NodeEffects.cs
Only settings (names, defaults, ranges, choices) come from Node; the drawing is ours.
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
SETTINGS = os.path.join(os.environ["LOCALAPPDATA"], "AyahStudio", "re", "nodevideo", "node-effect-settings.json")
NAMES = os.path.join(HERE, "node-names.json")
SHADER = os.path.join(ROOT, "Assets", "AyahStudio", "Runtime", "Media", "Resources", "AyahNodeFx.shader")
CS = os.path.join(ROOT, "Assets", "AyahStudio", "Runtime", "Editor", "Overlays", "NodeEffects.cs")

# Node menu group -> our chip and where in the chain it draws (camera first, cuts last).
GROUPS = {
    "Distort": ("Distort", 600), "Displacement": ("Displacement", 700), "Blur": ("Blur", 1100),
    "ColorCorrection": ("Colour correction", 2100), "Other": ("Colour correction", 2100), "RGB": ("RGB", 2500),
    "Nature": ("Nature", 3100), "Shine": ("Shine", 4100), "Stylize": ("Stylize", 5100), "Glitch": ("Glitch", 6100),
}


def cs_float(v):
    s = ("%.4f" % v).rstrip("0").rstrip(".")
    return (s if s not in ("", "-0") else "0") + "f"


def cs_str(s):
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


def step_for(lo, hi, is_int, value=0.0):
    if is_int:
        return 1.0
    span = hi - lo
    step = 0.01 if span <= 2.5 else 0.05 if span <= 10 else 0.5 if span <= 100 else 1.0
    while step > 0.001 and abs(round(value / step) * step - value) > 1e-6:
        step /= 10.0  # the slider must land on Node's default exactly
    return step


def hexcol(c):
    return "#%02X%02X%02X" % tuple(int(round(max(0, min(1, x)) * 255)) for x in c[:3])


def label(names, key, fallback):
    return names["params"].get(key.lower()) or fallback.strip("_").replace("_", " ").title()


def main():
    names = json.load(open(NAMES, encoding="utf-8"))
    data = json.load(open(SETTINGS, encoding="utf-8"))
    src = open(os.path.join(HERE, "effects.hlsl"), encoding="utf-8").read()
    tags = re.findall(r"^// @effect (\w+)([^\n]*)$", src, re.M)
    effects, uniforms = [], {}
    for name, rest in tags:
        cls = re.search(r"class=(\w+)", rest)
        cands = [e for e in data if e["object"] == "_" + name and (not cls or e["class"] == cls.group(1))]
        if not cands:
            sys.exit("no Node effect " + name)
        e = cands[0]
        if "frag_" + name + "(" not in src:
            sys.exit("no frag_" + name)
        group = names["menu"].get("_" + name)
        if group not in GROUPS:
            sys.exit("no group for " + name + ": " + str(group))
        fields = []
        skip = re.search(r"skip=([\w,]+)", rest)
        skip = set(skip.group(1).split(",")) if skip else set()
        top = dict(re.findall(r"max=(\w+):([\d.]+)", rest))  # choices that do nothing in Node are not offered
        for p in e["params"]:
            key = p["name"].lstrip("_")
            if key in skip:
                continue  # needs what a video has not (alpha): left out, never shown doing nothing
            t = p["type"]
            lab = label(names, p["name"], p["name"])
            if p["name"].startswith("_enable") and p["group"]:
                lab = label(names, p["group"], p["group"])
            if t in ("Float", "Int"):
                lo, hi, v = p["min"], float(top.get(key, p["max"])), p["float"]
                lo, hi = min(lo, v), max(hi, v)
                fields.append(("num", key, lab, v, lo, hi, step_for(lo, hi, t == "Int", v)))
                uniforms["_" + key] = "float"
            elif t in ("Vector2", "Vector3"):
                n = 2 if t == "Vector2" else 3
                vals = p["vec2"] if n == 2 else p["vec3"]
                los = p["vec2min"] if n == 2 else p["vec3min"]
                his = p["vec2max"] if n == 2 else p["vec3max"]
                for k, axis in enumerate("xyz"[:n]):
                    lo, hi, v = los[k], his[k], vals[k]
                    if lo == hi:
                        lo, hi = min(-1.0, v), max(1.0, v * 2 if v > 0 else 1.0)
                    lo, hi = min(lo, v), max(hi, v)
                    fields.append(("num", key + "_" + axis, lab + " " + axis.upper(), v, lo, hi, step_for(lo, hi, False, v)))
                    uniforms["_" + key + "_" + axis] = "float"
            elif t == "Color":
                fields.append(("col", key, lab, hexcol(p["color"])))
                uniforms["_" + key + "_rgb"] = "float4"
            elif t == "Enum":
                opts = [names["params"].get(o.lower()) or o for o in p["enums"]]
                seen = set()
                opts = [o if o not in seen and not seen.add(o) else o + " 2" for o in opts]
                fields.append(("cho", key, lab, opts, max(0, min(len(opts) - 1, int(p["float"])))))
                uniforms["_" + key] = "float"
            elif t == "Bool":
                fields.append(("cho", key, lab, None, 1 if p["float"] > 0 else 0))
                uniforms["_" + key] = "float"
            else:
                sys.exit(name + ": setting type " + t + " is not supported yet (" + p["name"] + ")")
        used = set(re.findall(r"\b(_\w+)\b", src[src.index("frag_" + name + "("):].split("\n// @effect")[0]))
        for f in fields:
            u = "_" + f[1] + ("_rgb" if f[0] == "col" else "")
            if u not in used:
                sys.exit(name + ": setting " + f[1] + " does nothing in frag_" + name)
        if " targets" in rest:  # ours, not Node's: what it lies on (Node puts an effect on one layer)
            fields[:0] = [("cho", k, k.title(), None, 1) for k in ("video", "arabic", "translation")]
        chip, base = GROUPS[group]
        effects.append(dict(name=name, label=names["effects"].get("_" + name.lower()) or re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name),
                            chip=chip, base=base, moves="moves" in rest, fields=fields))

    counts = {}
    for e in effects:
        counts[e["base"]] = counts.get(e["base"], 0) + 1
        e["slot"] = e["base"] + counts[e["base"]]

    # Shader.
    decl = "\n".join("    %s %s;" % (t, n) for n, t in sorted(uniforms.items()))
    passes = "\n".join("        Pass { CGPROGRAM\n            #pragma vertex vert\n            #pragma fragment frag_%s\n            ENDCG }" % e["name"] for e in effects)
    shader = """// GENERATED by Tools/effects/node-fx/gen.py from effects.hlsl: edit that file, then run gen.py.
// Node Video-style effects drawn with our own code; pass order = NodeEffects.cs Pass numbers.
Shader "Hidden/AyahNodeFx"
{
    Properties { _MainTex ("Texture", 2D) = "black" {} }

    CGINCLUDE
    #include "UnityCG.cginc"
    #include "AyahFx.cginc"
    sampler2D _MainTex;
    float4 _MainTex_TexelSize;
    float _T, _Aspect, _Zoom, _Linear, _Res; // _Res: working size / the picture's (a slow phone's preview)
%s
    struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
    v2f vert(appdata_img v) { v2f o; o.pos = UnityObjectToClipPos(v.vertex); o.uv = v.texcoord; return o; }

%s
    ENDCG

    SubShader
    {
        Cull Off ZWrite Off ZTest Always Blend Off
%s
    }
}
""" % (decl, src, passes)
    open(SHADER, "w", encoding="utf-8", newline="\n").write(shader)

    # Catalog.
    rows = []
    for k, e in enumerate(effects):
        fl = []
        for f in e["fields"]:
            if f[0] == "num":
                fl.append("Num(%s, %s, %s, %s, %s, %s)" % (cs_str(f[1]), cs_str(f[2]), cs_float(f[3]), cs_float(f[4]), cs_float(f[5]), cs_float(f[6])))
            elif f[0] == "col":
                fl.append("Col(%s, %s, %s)" % (cs_str(f[1]), cs_str(f[2]), cs_str(f[3])))
            elif f[3] is None:
                fl.append("Switch(%s, %s, %d)" % (cs_str(f[1]), cs_str(f[2]), f[4]))
            else:
                fl.append("Pick(%s, %s, %d, %s)" % (cs_str(f[1]), cs_str(f[2]), f[4], ", ".join(cs_str(o) for o in f[3])))
        rows.append("""            Def(%s, %s, %s, %d, %s, %d,
                %s),""" % (cs_str("nv" + e["name"]), cs_str(e["label"]), cs_str(e["chip"]), e["slot"], "true" if e["moves"] else "false", k,
                         ",\n                ".join(fl)))
    cs = """// GENERATED by Tools/effects/node-fx/gen.py: do not edit. Settings = Node Video's (names, defaults, ranges, choices);
// the drawing is our own (AyahNodeFx.shader). Type ids are stored in projects: never rename.
using System.Collections.Generic;

namespace AyahStudio.Editor
{
    /// <summary>Node Video's effects, each with Node's own settings, drawn by AyahNodeFx.shader pass <c>Pass</c>.</summary>
    public static class NodeEffects
    {
        public const string Shader = "AyahNodeFx";
        // Own copy, declared before All: reading OverlayCatalog's statics here would start its initialiser, which reads All.
        private static readonly string[] OffOn = { "Off", "On" };

        public static readonly IReadOnlyList<OverlayDef> All = new List<OverlayDef>
        {
%s
        };

        private static OverlayDef Def(string type, string label, string group, int slot, bool moves, int pass, params StyleField[] fields) =>
            new OverlayDef { Type = type, Label = label, Group = group, Slot = slot, Moves = moves, Pass = pass, Fields = fields };
        private static StyleField Num(string key, string label, float value, float min, float max, float step) =>
            CaptionStyleSchema.Num(key, label, OverlayCatalog.GroupMain, value, value, min, max, step, string.Empty);
        private static StyleField Col(string key, string label, string hex) =>
            CaptionStyleSchema.Col(key, label, OverlayCatalog.GroupMain, hex, hex);
        private static StyleField Switch(string key, string label, int on) =>
            CaptionStyleSchema.Cho(key, label, OverlayCatalog.GroupMain, OffOn, on);
        private static StyleField Pick(string key, string label, int value, params string[] options) =>
            CaptionStyleSchema.Cho(key, label, OverlayCatalog.GroupMain, options, value);
    }
}
""" % "\n".join(rows)
    open(CS, "w", encoding="utf-8", newline="\n").write(cs)
    print(len(effects), "effects,", len(uniforms), "settings uniforms")


if __name__ == "__main__":
    main()
