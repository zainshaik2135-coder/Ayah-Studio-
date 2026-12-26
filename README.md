# Ayah Studio demo film
`Vertical` 1080x1920 and `Wide` 1920x1080, 45 s, 30 fps. Plan: 8 scenes, times and words in `src/timeline.ts`.
- **The user's 9 videos** go to `public/styles`: `1-example.mp4`, `1-template.mp4`, `1-result.mp4`, the same for 2 and 3. Then set ratio + start in `src/styles.ts`. A missing one is drawn as a stand-in that says so.
- Recitation must never be cut inside an ayah: fit `S` and the `volume` of the two sounding clips (`Film.tsx`) to the files.
- `CONTACT` in `src/timeline.ts` is still a stand-in.
- Preview `npx remotion studio`; stills `node tools/stills.mjs Vertical out/b 0.5 1.5,12.4` + `python tools/sheet.py out/b Vertical 5 out/board.jpg`; render in the cloud (`npx remotion render Vertical out/vertical.mp4 --crf=16`).
