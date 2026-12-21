# Node's glitch group: how each one behaves (studied 2026-12-20)

Read from the compiled shaders in Node Video 9.0.3 (private copies in `%LOCALAPPDATA%\AyahStudio\re\nodevideo\fx`). Ours is
written by us (`node-fx/effects.hlsl`); `node-fx/compare_node.py` measures it against theirs on the PC's GPU.
Clock = seconds on the layer's own timeline. Node mixes in linear light. An effect lies on ONE layer (video, image, text).

| Glitch | Behaviour |
|---|---|
| Block | Whole picture shakes by 0.5 + 8 x strength px (1080p) every frame; rare thin torn line; blocks (simplex noise on columns x rows, 20 and 25 new patterns a second) show a copy slid up to 20%; overlapping blocks go bright; noise = dark scan lines |
| Jump | Cross-slide: `p -> p + amount x (frac(p + t x speed) - p)`: a wrap line rolls through, nothing random |
| Line | 8 zones with their own tick rate, bands travel in jumps; slide up to 10% x offset; RGB shift turns the bands' HUE (no channel split). Width counts the other way for vertical (Node's own quirk, kept) |
| Prism | Smear along the direction, blue near end to red far end; length wobbles as sin^3 over the picture; 100 taps (ours 6-40, same picture) |
| Wave | Displacement read from a noise picture: 1/scale of it across, t x speed along. Type 0 = rough surface, 1 = white noise; types 2-4 have NO picture in Node and do nothing (not offered). RGB shift = green and blue displaced further |
| Wind | 6 gusts a second pick a cell grid and a side; rows per cell; each step goes further; red first, blue last; new jitter every frame |

Differences left on purpose: Block on text keeps the text see-through (Node gives an opaque black box); per-frame jitter
runs at 30/s; the wave's noise is our own (same mean, spread and grain size, no copied picture).
Measured: block, jump, prism 98-100% of pixels the same. Line and wind: same look, some bands land elsewhere; Node differs
from itself as much when only float rounding changes.
