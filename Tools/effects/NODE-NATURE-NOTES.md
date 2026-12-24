# How Node Video's effects behave, and ours beside them (studied 2026-12-24)

Read from the compiled shaders of Node Video 9.0.3 (private copies, `%LOCALAPPDATA%\AyahStudio\re\nodevideo\fx`, never shipped). Ours: `web/src/render/{natureFx,lookFx,waterFx}.ts`, written by us.
Measure: `re-venv python Tools/effects/node-fx/compare_web.py <out dir> [Name ...]` = Node's picture above ours, share of equal pixels, light added.

| Part | Behaviour in Node |
|---|---|
| Mask | Every effect has its own: `picture x (1 - m) + effect x m` in linear light. Shapes rectangle, ellipse, star, heart, polygon, pen path, brush; own position, size, rotation, feather, opacity, roundness, invert. Effects keep their own place on the canvas; the mask only opens a window |
| Snow | two sheets of one white noise slide over each other, multiplied, raised to 50 - 49 x amount, x 18 |
| Snow Flake | grid cells in 5 depths, rows repeat every 25; six-armed flakes, soft round ones below `feather` |
| Fire Flies | up to 300 points on small circles, light 1/distance ^ (1/glow), fading at the picture's rim |
| Star Chain | layers of one star per cell, neighbours joined when close, everything x 0.2; mottled moon |
| Fire | log rings divided by folded noise, colour curve run past 1 = white core |
| Rainy | one sheet of streaks at 5 scales, wandering brightness, splashes on the picture's edges only |
| Heat Wave, Water | value noise pushes the picture; edges mirrored |

Equal pixels with default settings: 99-100% for 6 glitches (Wave 94%: own noise), Glitch, Snow, Snow Flake, Fire Flies, Star Chain, Heat Wave, Water and 24 others.
Rainy, Fire: same look and amount of light, other places (our own noise and rain sheets, Node's pictures are not copied). Tile Shift 87%: same tiles, other random numbers. Rays2 97%: 64 samples instead of 256.
Not measured (need more than one picture): RGB Radial, 8Bit, Soft Glow, Basic Correction. NOT from Node (own effects): the `fx*` and `text*` ones.
Unknown: which side `_viewport_ratio` keeps at 1 (taken: the longer one); Node's own colour conversion of the colour settings.

## Smoke, water, ice, glass (2026-12-24, `waterFx.ts`, Node's settings in `web/src/rules/natureEffects.ts`)

`compare_web.py` (settings: `Name:key=value`; `BUSY=1` = picture with detail everywhere, ALWAYS use it for effects that bend: a flat sky hid wrong waves) and `compare_water.py` (runs Node's compute programs, step-by-step surface and still drops).

| Effect | How it works | Against Node |
|---|---|---|
| Smoke, Water Caustics 1, 2, Ice Caustics | one formula each; Blend Mode Overlay (default) covers the video, Multiply, Add. Smoke's background has opacity 0 in Node = see-through smoke over the video (ours: Background Opacity) | 97-100% (Smoke measured with a solid background; the compare script does not show opacity) |
| Water Caustics 3 | wave heights on a tile -> rays bent at 512 x 512 points -> net drawn adding light, brighter where pulled together | 92-94%, same lines (bends stored in 8-bit pairs) |
| Ripple, Ripple Pro, Water Reflection 3 | bends; all options checked | 99-100% |
| Random Ripples | surface stepped 60 times/s; Node steps once per drawn frame. A jump = again from up to 720 steps before | 99-100% |
| Raindrop Pro, still + sliding drops | noise grid, first of 4 sizes wins | 96%+ of changed pixels with Node's noise; our noise = other places |
| Raindrop Pro, trails | Node: Unity particle system (settings read from its prefab). Ours: every drop worked out from its number and the time | look only, not measurable |
| Raindrop Pro, streaks | Node: 64-frame picture sheet. Ours: drawn by formula | look only |
| Frost, Cracked Glass | same formula, our own ice, fern and crack pictures (`ice()`, `frost()`, `cracks()`) | look only (frost 86%, glass 87% at defaults) |

Constants: read them from the program text, never from the shortened listing (0.137844697 cut to 0.1378 gave other waves).
Dead in Node, left out: Ripple Count, Raindrop Pro Trail 2 Amount + Tint. `Evolution Speed` (default 0) is ours: Node uses keyframes.
Glow (`glowFx.ts`): 99-100% on video, busy picture and letters (`compare_water.py`). Threshold high cuts the LENGTH of the colour, so plain white never passes a low threshold above 0.52. Preserve Alpha is dead in Node.
Blur: only Glitch, Prism Glitch, Wind Glitch smear in Node (loops over the picture); our `blur` Off = three clean copies.
Frost colour has opacity 0.137.
Not done: Droplets, River, Water Reflection 4, Saber Edge, Mercury, Fluid.
