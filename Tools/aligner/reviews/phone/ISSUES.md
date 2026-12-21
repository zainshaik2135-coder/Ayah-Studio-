# Phone test issues (aligner app v0.8, model v3.1); raw app output in pull-*/ (alignment-<file>.json: words, heard, path)
All 3 FIXED in app v0.10 (ASR-2.0), checked with `python Tools/aligner/v3/replay_phone.py <json>` (matcher on the phone's heard units); awaiting phone check.
- 1: ض~ل confusable + after a short stop a restart at the current ayah's first word is cheap (JUMP_SHORT).
- 2: `shift_repeats` moves identical words read before a backward jump into the restart.
- 3: a confusable-only sound counts 0.75 (EDGE_NEAR) toward a trailing word's evidence (0.5 cost live 0.04 s).

## 1. 15-furqan-69-77.mp4 (range 25:1-25:77): restart يُضَٰعَفۡ after مُهَانًا not captioned (user, 2026-12-05)
- Reciter: 25:69 to مُهَانًا (ends ~19.2 s), stops 0.38 s, goes back to يُضَٰعَفۡ لَهُ ٱلۡعَذَابُ ...
- App shows 16.88-19.72 مُهَانًا, then 20.04 لَهُ (restart starts one word late; يُضَٰعَفۡ missing).
- Heard by the phone: 19.24 للَ (quiet before 0.38 s), 19.56 اا, 19.72 عَ, 20.04 لَ, 20.24 هُ ...
  First reading at 3.64 was heard well: يُ ضَ اا عَ ف.
- Path: اا at 19.56 joined مُهَانًا (word 816), عَ at 19.72 matched ءِ of إِلَّا (817), للَ at 19.24 dropped as insertion; restart jump lands on لَهُ (810).
- Likely causes, to check: (a) the model missed يُ and heard ضَ as للَ (ض is a lateral letter, close to ل; ض/ل is not in CONFUSABLE), and ف was missed;
  (b) after a stop the leftover sounds are cheaper as madd tail + next-ayah start than as a restart of a garbled word.
  Ideas: add ضل to the confusable groups; let a restart after a stop start inside a word's first letters; re-hear the 0.5 s after a stop.

## 2. 14-nisa-75-76.mp4 (range 4:1-4:176): repeat start labelled as the NEXT identical word (user, 2026-12-05; raw pull-1744)
- 4:75 ends: وَٱجۡعَل(22) لَّنَا(23) مِن لَّدُنكَ وَلِيّٗا(26) وَٱجۡعَل(27) لَّنَا(28) مِن لَّدُنكَ نَصِيرًا(31).
- Reciter after وَلِيّٗا (48.36 s) repeats from word 22: وَٱجۡعَل لَّنَا مِن لَّدُنكَ وَلِيّٗا, then goes on to 27-31.
- App: 48.36 وَٱجۡعَل = word 27, then 48.80 لَّنَا = word 23 (jumped back), 24, 25, 26, then 27-31 correct.
- Cause: a TIE. Path A (shown): read on 26->27 for free, then jump back 27->23. Path B (right): jump back 26->22, read on.
  Both cost one backward jump; the same text in 22 and 27 makes the sounds score the same.
- Fix (cheap, safe): before each backward jump, if the last k words of the run before it have the same text as
  the k words just before the jump target, move them into the restart (label 22 instead of 27). Never changes timings,
  only which ayah word is lit. Matters for the karaoke ayah display / editor captions (word index), not the text shown.

## 3. 12-tahrim.mp4 (range 66:1-66:12): two never-recited words added after the final stretched ٱلۡأَنۡهَٰرُ (user, 2026-12-05; raw pull-1754)
- Recitation ENDS on ٱلۡأَنۡهَٰرُ (66:8 word 20), held to the end of the file.
- App: 52.80-53.92 ٱلۡأَنۡهَٰرُ, then 53.92-55.76 يَوۡمَ (66:8:21), 55.92 لَا (66:8:22): never said.
- Heard: ...هَ 53.32, اا 53.60, رُ 53.76, مَ 53.92, then اا 55.80, رُ 55.92 (the held "ـاارُ" ending heard again, plus a stray مَ).
- Path: مَ -> مَ of يَوۡمَ; اا dropped; رُ -> لَ of لَا (ل/ر confusable, cost 0.6).
- Why the guess filter (EDGE_MIN) kept them: a confusable match (<= 0.6) counts as a GOOD sound, so لَا had 1 of 2 sounds = 50%: kept,
  and يَوۡمَ (1 of 3) sits inside the pass so it is never trimmed.
- Causes: (a) a held madd at a stop is re-heard as its last syllable again (اا رُ), not merged (merge_held only joins same-vowel pairs);
  (b) confusable/near matches count as full evidence for a trailing word; (c) trimming stops at the first word that passes.

## 4. 14-nisa-75-76.mp4, model Tajweed-v2: first ٱلشَّيۡطَٰنِۖ (4:76:15) not shown before a repeat (user, 2026-12-05; raw pull-2244)
- Reciter: فَقَٰتِلُوٓا۟ أَوۡلِيَآءَ ٱلشَّيۡطَٰنِ (72.89-75.75), stop, back to فَقَٰتِلُوٓا۟ ... ٱلشَّيۡطَٰنِ (76.19-83.06): only the 2nd shown.
- Heard first time: سِ قَ اااا ن (ش->س, ط->ق, ي missed); second time شَ طَ اا ن (clean).
- Matcher DID match it (path 280-283 -> word 1658); the trailing-word filter (`occurrences`, EDGE_MIN 0.5 x 5 sounds = 2.5)
  dropped it: only اااا + ن counted (2.0); س/ش was SUB_FAR.
- FIXED (Python + Kotlin): "سش" confusable group -> سِ counts EDGE_NEAR 0.75 -> 2.75 kept. Replay of all pull-2244 files:
  only this word changes. tune_costs unchanged (1.74 s, +3, 9/9). Needs app rebuild.
- Seen, not fixed: Tajweed-v2 heard ط as ق once (73.33). Idea if it recurs: a trailing word holding >=1 s of voiced
  matched long vowel is not a habit guess.

## 5. 02-luqman-live.mp4, Tajweed-v2: idgham ghunna shown on the wrong word (user, 2026-12-05; raw pull-2300)
- عَن وَلَدِهِۦ 12.29 s: the 1.3 s ghunna was HEARD (وو 12.45-13.71) but the reference puts idgham's doubled letter (وووَ) on the
  NEXT word, so وَلَدِهِۦ lit during the stretch. User called it iqlab; it is idgham with ghunna (ن + و).
- FIXED (`occurrences`, Python + Kotlin): a word-initial idgham unit (ييي/ننن/ممم/وووَ) matched right after the previous word ->
  boundary = unit end - 0.12 s (`IDGHAM_RELEASE`). Ikhfa/iqlab nasals already sit on the nun's own word.
## 6. same video: restart إِنَّ after ٱلۡحَيَوٰةُ shown 1.6 s late
- Heard ِ ننن (32.05) then نَ (33.63): the mushaddad nun's ghunna + release as two units; the matcher read on into ٱلدُّنۡيَا
  with ِ ننن, then jumped back at نَ. FIXED: `run_v3.merge_ghunna` (+ Kotlin `Level.mergeGhunna`): bare ننن/ممم + same letter
  with haraka, no stop between = one ننننَ. إِنَّ now 32.01. (A general cheap same-letter insertion was tried: broke qiyamah كَلَّآ.)
## 7. 10-haqqah-luhaidan.mp4, Tajweed-v2: خُذُوهُ read alone not shown (user, 2026-12-05; raw pull-2305)
- Tajweed-v2 misses خ: heard تُ ذ م (7.5 s), قَ كَ دَ اا ۥ ا ۥ اا (12.6 s), قُ ذَ ا ۥ هُ (16.4 s, with فَغُلُّوهُ).
- 7.5 s: matched, then dropped by EDGE_MIN (last word of a pass, only ذ good). FIXED: a word STARTED after a stop (>=0.2 s)
  is kept at EDGE_ALONE 0.25 (Python + Kotlin); خ added to the ق/ك/غ confusable group. Shown now.
- 12.6 s: NOT fixed: the sounds hold no خُذُوهُ (fit 69:19 ٱقۡرَءُوا۟). Tried + dropped: merging madd-piece runs (-> تَخۡفَىٰ),
  dearer far-back restarts (-> 69:49 مِنكُم). ASR-2.0 hears all 4 readings here (tune_costs check). Needs model work.
- Replays of all pull-2305 files + tune_costs (1.74 s, +3, 9/9): no other change. App v0.14.
## 8. 12-tahrim.mp4, Tajweed-v2: held تُوبُوٓا۟ (11.25 s) caption ended mid-madd (user, 2026-12-05; raw pull-2310)
- Heard ۥۥۥۥ 12.07-12.39, stray ۦ 12.41 (unmatched), then nothing till إِلَى 14.39 with no quiet (madd still sounding).
- Hold rule "never past the next heard sound" counted the stray ۦ -> caption ended 12.41. FIXED (Python + Kotlin): only
  MATCHED sounds limit the hold; the word now holds while voiced (to ~14.4 on the phone). tune_costs unchanged. App v0.15.
## 9. 04-furqan-luhaidan.mp3, Nano + MFA (user, 2026-12-12; raw pull-1434-furqan): caption jumps to هَبَآءٗ at 16.2 s, reciter still on فَجَعَلۡنَٰهُ
- Matched فَجَعَلۡنَٰهُ 15.28-16.24. Nano wrote فجعلناهما 18.17-19.59 and أباء 19.60-23.69, no هباء, so 23:8 is an ESTIMATE:
  start = previous word end (16.24), end = next word start (23.54). Caption moves at 16.24, the reciter is still on فجعلناه.
- CAUSES (2026-12-12 replay, pull-1434-furqan): (a) skeleton kept Quranic marks Nano never writes (U+0657 ٗ on هَبَآءٗ):
  أباء vs هباء = 0.5 = BAD, repeat dropped. FIXED (WordMatcher.isMark, nano_chain.py). Replay: repeat now 7,8,9 at d 0.14/0.33/0.2.
  (b) estimated word kept the estimate start (previous end) through MFA : lit هباء at 16.24 during the stop word.
  FIXED: MfaRefine takes MFA times for estimated words. Not device-tested; the stop itself (فجعلناه held 15.3-18) still
  needs checking on device. Built into the next APK (not built yet).
## 10. 10-haqqah-luhaidan.mp4, Nano + MFA (user, 2026-12-12; raw pull-1445-haqqah): repeats of خُذُوهُ and ذِرَاعًا not on screen
- 7.43 s خذوه (Nano 7.43-12.00) not captioned: first match is 12.26. Reciter reads it at 8 s, appears only on the 2nd reading.
- 19.8-25.9 s: Nano wrote هدوء / فظلوه (reciter: خذوه ثم فغلوه, read at 21 s and again at 25 s): no match, nothing captioned.
- 38.3 s and 41.9 s ذراعا: Nano wrote دراعا 38.27-39.36 and 41.91-42.75; not matched. Only 45.02 (after سبعون) is captioned.
- Pattern: repeated readings are the misses; Nano's wording on the second reading differs (ذ->د, ف->ظ, ت->ه).
- Saved: pull-1445-haqqah (last-alignment.json). Status: NOT FIXED.
## 11. 02-luqman-live.mp4, Nano + MFA (user, 2026-12-12; raw pull-1452-luqman): STOP word الحياة at ~42 s not recognised
- User (corrected): the reciter STOPPED on الحياة at ~42 s. Nano did NOT write it there. The reciter then went back two words
  and read on without stopping; Nano wrote الحياة at 45.06 in that continued reading, and that is the caption shown.
- So the miss is a stop-word miss (last word before a stop/restart lost), the same class as the v3 `_recover_stop_words`
  idea. Audio: voice continuous 36-47 s (-15 to -19 dB), no quiet gap to mark the stop.
- Re-running Nano on the slice 38-46.5 s alone also writes الحياة only at 45 (continued part), not at the stop.
- Status: NOT FIXED; data in pull-1452-luqman.
## 12. 15-furqan-69-77 / 04-furqan-luhaidan (Nano + MFA, 0.21; user 2026-12-12; raw pull-0.21-furqan-malaika): Malaika held, then Tanzila twice (1:06.8 and 1:08.7)
- Nano: ونزل 65.22, الملائكة 66.00-68.68 (held lam), تنزيلا 68.76-70.45. Matcher kept all three.
- Stop-word recovery (MfaRefine) MFA-split the pair: MFA squeezed the madd to 66.77 and put تنزيلا at 66.77-68.23,
  cut الملائكة there, and ADDED a second تنزيلا. The matched تنزيلا at 68.75 remained, hence the duplicate.
- FIXED 0.22: recovery skipped when the next word starts 0-300 ms after the held word (overlap, <0, still recovers: a stop can hide there).
  Not device-tested; the recovery can still misfire when Nano heard a word with no gap (not seen yet).
- 0.22 DID NOT FIX IT (user 2026-12-12, pull-0.22-furqan-malaika): same duplicate. Cause: the stop-gap test used nx.startMs
  AFTER MFA had moved Tanzila 68.76 -> 66.77 (widening), so the gap looked negative (overlap) and the recovery ran.
  FIXED 0.23: gap from the matcher's own times; MFA widening floored at the previous word's end in the stretch
  (else Tanzila lit inside Malaika's lam). Not device-tested.
## 13. 10-haqqah-luhaidan, Nano (user 2026-12-12; raw pull-0.23-haqqah): first خذوه at 7.43 s not recognised
- Cause = the same as #10: the matcher MERGED Nano's سلطانيا + خذوه into one سلطانيه (merge distance 0.45 < BAD 0.5),
  swallowing the first خذوه. Alone سلطانيا fits at 0.14 and خذوه at 0.0.
- FIXED 0.24 (`WordMatcher.mergeOk`, nano_chain.py `merge_ok`): a merge must be <=0.2 or better than either part alone.
  Replay: all three readings now matched (7.43, 12.56, 16.30). Not device-tested. Also explains #10 (7.43 خذوه).
## 14. 10-haqqah-luhaidan, Nano (user 2026-12-12; raw pull-0.24-haqqah): خذوه فغلوه repeated at 21 s and 26 s, not captioned
- khuzu readings 7.4, 12.3, 16.0 s now OK (0.24). Repeats: Nano wrote فظلوه 20.49 and 25.86 (فغلوه) and هدوء 19.75 / 25.21 (خذوه).
- Cause: the restart back to فغلوه was paid JUMP 0.5 (no measured silence >=500 ms, voice runs on); with zero pauses the
  replay drops it entirely. The restart rule: restart onto a word the next heard word matches (<=0.35) costs 0.2.
- FIXED 0.25 (WordMatcher RESTART_MATCH, nano_chain.py): فغلوه repeats matched (replay). هدوء (dist 0.5 to خذوه) still NOT
  matched: Nano's wording, not the matcher. Furqan 25:23-26 and Luqman 31:33 replays unchanged. Not device-tested.
- User 2026-12-12 on 0.25: فغلوه captioned at 20 s and 26 s; خذوه (Nano هدوء) still missing. Tested and dropped (no build):
  tie-break toward substitution + restart threshold 0.5: no change; هدوء vs خذوه = 0.75 (د/ذ, ء/ه), out of reach of any
  restart/tie rule. Needs a confusion table for ذ/د and ه/ء (changes every match): not done. Status: OPEN, Nano wording.
- 0.26 CONFUSION TABLE (2026-12-12): WordMatcher.distance substitution 0.5 for د/ذ, ه/ء, خ/ه, ف/ظ, ت/ه (both ways).
  Replay over all 12 saved Nano recordings (`Tools/aligner/chain/match_replay.py`, `CONF=1`): Haqqah +هدوء->خذوه (19.75 s),
  +دراعا->ذراعا (38.27, 41.91, 45.02 s), +فظلوه 25.86; Furqan أباء 0.33 -> 0.17 (same match). No pair lost, no new wrong match.
  Only 5 recordings with Nano output: a larger test is needed before trusting the table. Not device-tested.
## 15. ROOT CAUSE of #10, #13, #14 (and #9, #11) found 2026-12-12 by running Nano on the PC with one factor changed at a time
- Haqqah: app pieces were <=20 s, cut at 19.6 s; piece 2 starts at the repeat -> هدوء فظلوه. Same phone model on 0-30 s: all خذوه فغلوه right.
  Raw vs cleaned audio and full precision: same error. 0.26's table treated the symptom; its replay used guessed pauses (wrong at 19.75 s).
- Furqan 15.3 s / Luqman 39-43 s: with context Nano writes an immediate repeat once; audio ending at the gap gives both readings.
- FIXED 0.27: 35 s pieces + relisten + hold capped at the next reading. Held word at its own end is not a repeat (Nisa 4:76 الله).
  PC checked, not device-tested. Haqqah ذرعها (35.2 s) may light ~1.4 s late: Nano writes an extra word there.

## 16. Furqan 25:76 (0.27, 123.9 s): وَمُقَامٗا captioned as وَقَوۡمَ of 25:37; same fault at 132.7 s (25:77 كَذَّبۡتُمۡ -> 25:11 كَذَّبُواْ)
- Nano wrote وقواما / كذبنا. A jump anywhere in the surah cost 0.5, less than accepting the misheard word in place (side effect of 0.17's JUMP 3.0 -> 0.5).
- FIXED 0.28: jump cost grows with distance, far jumps 3.0. `pull-0.27-furqan` replayed on the PC: both right. Not device-tested.
