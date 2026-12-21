# What in Hafs recitation changes the sounds, and how the V3 aligner handles each

Letter-level alignment = every heard V3 sound unit tied to a written letter group (base letter + its marks).
A rule matters when the sound heard differs from the letters written. Three layers handle it:

- **V3 data**: `ordered_quran_phonemes.json` already spells the recited sound (continuous reading, ayah ends stopped).
- **Word map** (`build_wordmap.py` -> `v3_ref.bin` AYV4): which letter each sound belongs to; flags
  `(optional)` = only at a stop/restart, `[wasl]` = only when reading on.
- **Matcher** (`align_v3.py`, `Matcher.kt`): what a difference costs (substitution, skip, jump for repeats).

Status: OK = handled, PART = partly, GAP = not handled (cost of a mismatch is paid instead).

## Diacritics (QPC Hafs code points in the bundled text)
| Mark | Effect on sound | Handling |
|---|---|---|
| fatha/damma/kasra U+064E-0650 | short vowel inside the unit (تَ) | OK: part of the unit; another vowel on the same letter = near (0.4) |
| sukun U+06E1 (khah head) | letter said with no vowel | OK |
| round sukun U+0652, rectangular zero U+06E0 | letter NEVER said (alif after waw al-jama'a, اْ, ا۠) | OK: skipping is cheap; lights with the next letter |
| shadda U+0651 | doubled letter (unit تت / تتَ) | OK |
| dagger alif U+0670, small waw/ya U+06E5/06E6, U+06E7 | written-small madd letter, said long | OK: own skeleton letter |
| maddah U+0653 | lengthen 4-6 counts (muttasil, munfasil, lazim) | OK: V3 writes اااا / اااااا; length differences cost 0.15 |
| hamza above/below U+0654/0655 | hamza | OK: mapped to ء |
| tanween U+064B-064D (clear) / U+0657 U+065E U+0656 (staggered, before a merge) | nun sound or merged into the next word | OK: nun flagged `[wasl]`, slid nun moved back |
| small meem U+06E2 / U+06ED | iqlab: nun -> meem with ghunna | OK: V3 ۾۾۾ on the written nun |
| small high seen U+06DC (يَبۡصُۜطُ, بَصۜطَةٗ, ٱلۡمُصَيۡطِرُونَ) | sin or sad allowed | PART: V3 picks one; the other letter costs 1 |
| small noon U+06E8 (نُۨجِي 21:88) | nun said | OK |
| waqf signs U+06D6-06DB (صلى قلى ج م ∴ لا) | where a stop is allowed/preferred | OK: stops are allowed on every word (go-backs stop anywhere) |
| tatweel U+0640, ۞ ۩ | none | OK: ignored |

## Noon sakinah and tanween
| Rule | Sound | Handling |
|---|---|---|
| Izhar (before ء ه ع ح غ خ) | clear nun | OK |
| Idgham with ghunna (ي ن م و) | nun vanishes into the next letter, nasal 2 counts | OK: V3 writes the doubled next letter (ممم, وووَ) on the next word |
| Idgham without ghunna (ل ر) | nun vanishes | OK |
| Iqlab (before ب) | meem with ghunna | OK: ۾۾۾ on the nun; plain ن `(optional)` at a stop |
| Ikhfa (15 letters) | hidden nasal ںںں | OK: on the nun; plain ن `(optional)` at a stop |
| Exceptions: دُنۡيَا, بُنۡيَٰنٞ, صِنۡوَانٞ, قِنۡوَانٞ (izhar mutlaq); يسٓ وَٱلۡقُرۡءَانِ, نٓ وَٱلۡقَلَمِ (izhar) | clear nun | OK: V3 data spells them |

## Meem sakinah
| Rule | Sound | Handling |
|---|---|---|
| Ikhfa shafawi (before ب) | meem hidden with ghunna (۾۾۾) | OK: `[wasl]`; plain م `(optional)` at a stop (fixes the stop in يَغُرَّنَّكُم بِٱللَّهِ) |
| Idgham mithlayn (م م) | doubled meem with ghunna | OK |
| Izhar shafawi | clear meem | OK |

## Ghunna
Mushaddad ن/م (2 counts) written by V3 as ننننَ / ممممَ. A shorter or longer hold costs 0.15. OK.

## Madd (lengthening)
| Type | Counts (Hafs, Shatibiyya) | Handling |
|---|---|---|
| Tabii (natural) | 2 | OK: اا ۥۥ ۦۦ |
| Muttasil (hamza in the same word) | 4-5 (6 at a stop) | OK: length = 0.15 |
| Munfasil (hamza starts the next word) | 2, 4 or 5, reciter's choice | OK: length = 0.15 |
| Lazim (kalimi/harfi, e.g. ٱلضَّآلِّينَ, the opening letters الٓمٓ) | 6 | OK |
| 'Arid lil-sukun (at a stop) | 2, 4 or 6 | OK at ayah ends (V3 writes the stop); mid-ayah stops = length 0.15 |
| Lin (ـَوۡ ـَيۡ at a stop) | 2, 4, 6 | OK: length |
| Badal (ءَا) | 2 | OK |
| Silah sughra / kubra (هُۥ هِۦ between vowels) | 2 / 4-5 | OK; dropped at a stop: flagged `[wasl]` |
| 'Iwad (tanween fath at a stop) | 2 | OK: long ا `(optional)` |
| Farq (ءَآلذَّكَرَيۡنِ, ءَآلۡـَٰٔنَ, ءَآللَّهُ) | 6 | OK: V3 data |

## Qalqala (ق ط ب ج د with sukun)
Echo on the letter: V3 marks it ڇ (قڇ دڇ). Sughra mid-word, kubra at a stop: the same unit. A reciter
whose echo is weak gives the plain letter: near (0.4). OK.

## Lam
| Rule | Handling |
|---|---|
| Lam shamsiyya (ٱلشَّمۡسُ: lam silent, next letter doubled) | OK: bare lam = silent, cheap to skip |
| Lam qamariyya (ٱلۡقَمَرُ: lam said) | OK |
| Lam of Allah heavy/light | no change of units: OK |
| Lam of verbs/particles before ر (قُل رَّبِّ, بَل رَّانَ) merged | OK: V3 data |

## Hamza
| Rule | Handling |
|---|---|
| Hamzat al-wasl mid-reading: silent | OK: alif wasl silent |
| Hamzat al-wasl at a restart (ibtida): ءَ (al-), ءُ (third letter has damma), ءِ (else) | OK: `(optional)` hamza on every alif wasl word |
| Ayah-opening alif wasl when joined to the previous ayah: not said | OK: flagged `[wasl]` |
| Tas-heel ءَا۬عۡجَمِيّٞ (41:44) | OK: V3 unit ٲ |
| Naql بِئۡسَ ٱلِٱسۡمُ (49:11) | OK: V3 data |

## Stops (waqf) and restarts (ibtida): the part repeats depend on
| Rule | Handling |
|---|---|
| Final vowel dropped (sukun) | near (0.4) |
| Tanween dropped (damm/kasr) | `[wasl]` nun cheap to skip |
| Tanween fath -> long alif | `(optional)` اا |
| ة -> ه | `(optional)` ه |
| Alif written but said only at a stop (أَنَا۠, لَّٰكِنَّا۠, سَلَٰسِلَاْ, قَوَارِيرَا۠, ٱلظُّنُونَا۠, ٱلرَّسُولَا۠, ٱلسَّبِيلَا۠) | `(optional)` اا |
| Merge into the next word undone (ikhfa, iqlab, idgham across the stop) | `[wasl]` + plain letter `(optional)` |
| Rawm / ishmam at a stop (partial vowel / lip rounding) | inaudible or near: OK |
| Silah dropped at a stop | `[wasl]` |
| Joining two ayahs (reading on over an ayah end) | PART: V3 writes ayah ends stopped; the read-on vowel/tanween costs a near/insert |

## Hafs special cases
| Case | Handling |
|---|---|
| Sakt (brief silent breath): عِوَجَاۜ 18:1, مَّرۡقَدِنَاۜ 36:52, مَنۡۜ رَاقٖ 75:27, بَلۡۜ رَانَ 83:14; optional مَالِيَهۡۜ 69:28 | OK: V3 units ااۜ نۜ لۜ; a pause there is never a hole |
| Imala مَجۡر۪ىٰهَا 11:41 | OK: V3 ر۪ ــ |
| Ishmam تَأۡمَ۬نَّا 12:11 (lip rounding, silent) | OK: no audible change |
| ضَعۡف 30:54 (fatha or damma allowed) | OK: near |
| ءَاتَىٰنِۦَ 27:36 at a stop (with or without ya) | PART: insert/skip cost |
| End of al-Anfal into at-Tawbah (no Bismillah) | OK: Bismillah not expected before 9 |
| Huroof muqatta'at (الٓمٓ, كٓهيعٓصٓ) spelled as letter names with madd lazim | OK: V3 data |

## Recitation behaviour (not grammar) that breaks alignment
| Behaviour | Handling |
|---|---|
| Repeat from a few words back | Matcher jump (4); hole re-hearing |
| Repeat the model does not hear: after the first reading the streaming model stays silent through the second one | FIXED 2026-12-05: gaps re-heard with lead-ins 3 s / 1 s / 0.3 s, the one hearing most wins (Luqman 31:33 وَلَا يَغُرَّنَّكُم) |
| Model deaf after a long held note | hole re-hearing |
| Stutter / partial word restart | Matcher insert/jump; training run 2 (compose stutter clips) |
| Echo, hall, crowd, music | V3 limits; our model's run 1 (hard.py augmentation) |

Sources: V3 phoneme data and token set (Ayah Studio v3 model); QPC Hafs text marks (bundled);
Hafs gharib list (imala 11:41, tas-heel 41:44, ishmam 12:11, naql 49:11, the four sakt);
Quranic Phonemizer (Hetchy, NeurIPS 2025 workshop: hamza_wasl_fatha/kasra/damma, waqf module, qalqala sughra/kubra);
Tilavet phonemizer madd table.
