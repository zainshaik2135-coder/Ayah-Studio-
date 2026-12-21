# How Node Video's Glow works (study notes, 2026-12-07)

Source: Node Video 9.0.3 (`com.shallwaystudio.nodevideo`, a Unity 6 IL2CPP app) pulled from the test phone.
Study only: our glow is our own code. Never copy its shaders, code or assets.
Work files (outside the repo): `%LOCALAPPDATA%\AyahStudio\re\nodevideo\` (APKs, shader blobs, metadata dump).

## Controls (effect `_Effect/_Stylize/_Glow`, from the bundled `_glow.nv` sample project, JSON)
| UI | param | range | default |
|---|---|---|---|
| Scattering | `_BloomScattering` | 1 - 10 | 7 |
| Threshold (low-high) | `_BloomThreshold` (vec2) | 0 - 1 | 0.3 - 1.0 |
| Intensity | `_BloomIntensity` | 0 - 10 | 1 |
| Glow Color | `_glow_color` | colour | white |
| Preserve Alpha | `_preserve_alpha` | bool | off |

C# driver: `NodeVideo.AE.AEGlow` (fields `_bloomIterations`, `_bloomUpsampleSpread`, `_levels`; methods
`PrepareScattering`, `UpdateRenderBuffers`, `Render`). Shader `NodeVideo/Effect/Stylize/Glow`, 4 passes
(an older `GlowOld` also ships). Method addresses from Il2CppDumper (`%LOCALAPPDATA%\AyahStudio\re\nodevideo\dump\dump.cs`),
ARM64 read with capstone:
- `UpdateRenderBuffers(w, h)`: `scale = log2(max(w, h) / 2)`; calls `PrepareScattering(S, scale, ...)`; sets global
  `_BloomSpread`; allocates `iterations + 1` levels, level 0 at half size, each next halved (min 1 px).
- `PrepareScattering`: `v = clamp(S, 1, 10) + scale - 10`; `iterations = max(1, floor v)`;
  `spread = v > 1 ? 0.5 + v - iterations : 0.5`. Example 1080x1920, S 7: v 6.91 -> 6 iterations, 7 levels, spread 1.41.
  So Scattering reach is relative to frame size.

## Pipeline (observed in the GLES3 shader)
1. **Prefilter** (layer -> first mip): a wide 13-point blur of the source, then
   - colour clamped to length `high` (threshold y), scaled 0.909;
   - hard threshold on the brightest channel: `c *= max(br - low, 0) / br` (tiny 0.0001 knee);
   - multiplied by Glow Color (**tint before the blur chain**).
2. **Downsample** chain: same 13-point blur, each mip half size (count = `_bloomIterations`, set by Scattering).
3. **Upsample**: 5x5 weighted kernel scaled by `_BloomSpread`, result = blur(lower mip) **+** the higher mip.
   Not normalised: every level's light is ADDED, so near the letters all levels stack (very bright),
   far away only the coarse levels remain (soft tail).
4. **Composite**: `source + bloom * Intensity`, alpha included (the glow extends the layer's alpha, so the
   layer's glow lands on layers below). Optional mask pass (`_use_inner_mask`, `_b_clip_mask`).

## Colour space
Node is Unity 6000.0.60 + URP. LINEAR confirmed: its compiled URP Bloom prefilter has no SRGBToLinear step
(URP adds one only in gamma projects). Linear matters: the glow tail at 1% light shows as ~25/255
on screen (gamma: ~3/255), which is the wide haze in Node's default look. Sample switched to Linear 2026-12-07.

## Why it looks like a "colour band"
The stacked levels push the glow far above 1.0 next to the letters. Each colour channel clips at 1.0 in
turn, so a tint like (1, 0.6, 0.2) reads white at the letters, then yellow, then orange, then a fading red
tail. That hue shift is the band. It needs: tint applied before blurring, an unnormalised sum of levels,
and an 8-bit clamp at the end. Our sample follows this model since 2026-12-07 (own code), incl. Node's
Scattering formula. Node's composite also blurs the glow once more (5x5 x spread): ours does too. Its prefilter and
downsample use a wide 13-point kernel (reach ~2 texels): ours uses the public 13-tap bloom downsample. Levels go
down to 1 px. Text size matters: bigger text feeds the wide levels.

## User's Node project (2026-12-07, pulled from the phone)
1280x720 16:9, Roboto "Text" (font size 0.3), effect `_Effect/_AssetStore/_Shine/_Glow` (same AEGlow class):
Scattering 999 typed (param Clamp false, code caps at 10 -> 10 levels down to 1 px = whole-frame haze),
Threshold 0.1-1.0, Intensity 0.6, white. The sample uses these as defaults and a fixed 1280x720 frame.
Project files: phone `/sdcard/Android/data/com.shallwaystudio.nodevideo/files/Projects/<guid>/Untitled.nv` (JSON).
Our upsample is our own 5x5 Gaussian (sigma 1 tap, reach 2 x spread) like Node's reach;
weights differ slightly from Node's kernel.
