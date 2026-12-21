# Effects: what we learned and what we build

Sources: 38 TikTok videos and 17 Gemini notes (user, 2026-12-14), Node Video Editor 9.0.3 studied with REA (settings and
behaviour only: our shaders, code and pictures are our own, nothing of Node's is copied).

## What the videos use
- Nearly all: dark, desaturated footage, white glowing Arabic, small capital English under it.
- Blurred background with slowly drifting glowing dots, white, blue or red: 08, 11, 23, 29, 33, 34, 37.
- Text glitch, one line sliced sideways for a moment, tiny horizontal dashes on the picture: 03, 07, 29-31, 33, 37, 39.
- Real snowflake shapes: 10, 26, 32. Snow at night: 39. Star lines: 08. Light leak / film burn: 19, 20.
- Fine dust on black: 07, 16. RGB fringe + zoom blur: 09. Coloured key words (green, gold, cyan, red, magenta): several.
- Title cards (surah, reciter): 01, 15, 18, 20, 30, 38. Scrolling ayahs + player card: 04. Framed text: 35. Tafsir lines: 13.
- In the notes (of 17): glow 17, vignette 15, B&W or desaturated 13, slow zoom 10, dust 9, light leak or flash 9, RGB split 7,
  glitch 6, film scratches 5, embers 4, grain 3, light sweep 3, snow 3, rain 2.

## Node's settings (default [range]) for what we build
| Effect | Settings |
|---|---|
| Snow | amount .8, size .1, direction 0-360, intensity 1 [0-2], speed, flicker 1, colour |
| SnowFlake | speed 1, rotation .15, amount .2, size .3, depth 1, opacity .3, feather .1, turbulence .5 |
| Rainy / RainDrops | intensity .3, scale .6, direction, speed .5 / glass: blur .1, distortion .4, 3 layers |
| FireFlies | amount 20 [1-30], size 2 [0-4], speed 1.8 [0-3], amplitude .1, frequency .1, glow .5, colour, seed |
| StarChain | amount 3, size .3, line .5, speed 2, flicker 2, colour |
| OldFilm | vignetting .1, shake, spot, scratch (amount .5, flicker .4, speed 1), fiber |
| Grain | amount .8, intensity .2, scale 6, colour on/off |
| Vignette | amount .5 [-1-1], keep aspect |
| Glitch 1/2/Block/Line/Wave | intensity, white noise, wave noise, RGB shift, speed, scale |
| ChromaticAberration | separate .3 [-2-2], direction |
| LightSweep / GlowScan | angle -45, intensity 1, width, hardness, tint / threshold .25, radius .8 |
| GaussianBlur / Shake | amount .3 [0-5] / amount .2, frequency 10, smoothness 1, zoom 1 |

Not in Node: light leak, lightning. Node's per-letter text animations cannot be used: they break joined Arabic.

## Built (step 1, 2026-12-14)
Video: snow (dots | flakes), rain, glowing dots, black and white, vignette, blur, light leak, film scratches + grain, glitch.
Text: text glow, light sweep, gold, glitch.

## Next
- Step 2: rain on glass, embers, star lines, lightning, VHS, lens flare, dark cinematic, cold blue, glitch lines, RGB split,
  zoom blur, slow zoom, shake, neon edges. Text: glow pulse, gradient fill, RGB split, scan lines.
- Step 3: the rest of the approved tables (fireflies, smoke, leaves, petals, bubbles, old TV, soft glow, ...).
- Left out: 3D, page curl, green screen, masks and depth, pixel sorting, hearts, butterflies.
