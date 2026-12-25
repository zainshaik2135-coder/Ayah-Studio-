# Al Noor Teachers Portal film: sources

- **Voice:** Qwen3-TTS (Apache-2.0). The narrator was designed from a text description with `Qwen3-TTS-12Hz-1.7B-VoiceDesign` (no real person imitated), and all lines were read in that voice with `Qwen3-TTS-12Hz-1.7B-Base`.
- **Mouse click:** BigSoundBank #1742, Joseph Sardin (CC0).
- **Keyboard:** "Single key press sounds" by eklee, OpenGameArt (CC0).
- **Cloth, pages, cards, chips, pencil stroke:** Kenney RPG Audio and Casino Audio (CC0).
- **Fonts:** Inter, Plus Jakarta Sans, Amiri Quran, Noto Sans Arabic, Outfit (all OFL).
- **Icons:** Lucide (ISC).
- **Quran text:** Surah Al-Fatihah copied from the portal's page view.
- **People, phone numbers and points shown are invented.** Phone numbers are from Ofcom's range reserved for drama.

Preview: `npx remotion studio`. Render: `npx remotion render AlNoorTeachersPortal out/film.mp4 --crf=16`.

The logo in `src/logo-paths.ts` is a hand-made vector redraw of the academy logo, because the portal only has a small screenshot of it.

Parent portal film (`AlNoorParentPortal`, 1080 x 1920): same sounds, fonts and icons. Voice: `Qwen3-TTS-12Hz-1.7B-CustomVoice`, built-in speaker "Aiden" (Apache-2.0). The family, code, invoices and ranks shown are invented. The "Verify your email" screen is drawn in the style of the portal's account pages, because the real one only opens during a sign-up.

Teacher training videos (`TrainingPoints`, `TrainingDiary`, `TrainingProfile`): same sounds, fonts and icons. Voice: `Qwen3-TTS-12Hz-1.7B-CustomVoice`, built-in speaker "Aiden" (Apache-2.0).

Teachers' portal film for phones (`AlNoorTeachersPortalPhone`): same sounds, fonts and icons. Voice: `Qwen3-TTS-12Hz-1.7B-CustomVoice`, built-in speaker "Aiden" (Apache-2.0).
