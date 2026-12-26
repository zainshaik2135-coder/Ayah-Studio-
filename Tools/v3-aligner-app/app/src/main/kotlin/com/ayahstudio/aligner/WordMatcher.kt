package com.ayahstudio.aligner

/**
 * Words Cohere Transcribe 2 Nano wrote (plain spelling, no harakat) matched to the Quran words of the chosen range:
 * the same dynamic programming as Matcher but per word, on letter skeletons (harakat, alifs, small letters dropped;
 * hamza seats, ta marbuta, alif maqsura folded), so imla'i and Uthmani spellings meet. Two written words may be one
 * Quran word (يا أيها = يَـٰٓأَيُّهَا) and the reverse. A jump to any word start = repeat / skip / restart; going
 * back after a stop is cheap. Text always comes from the Quran; Nano gives the times.
 */
class WordMatcher {
    companion object {
        const val INS = 1.0; const val DEL = 1.0; const val SUB = 2.0   // SUB x letter distance (0..1)
        // JUMP 3.0 skipped repeats: a 1-2 word repeat cost 1 per word to skip, but 6 to jump there and back.
        // Tuned on Nano output vs hetchyy (occurrence repeats missed 34 -> 16 on 5 files).
        const val JUMP = 0.5; const val JUMP_BACK_PAUSE = 0.3
        // a restart onto the word the next heard word matches closely is cheap without a measured silence (the reciter's
        // voice runs on: Haqqah 69:30 فغلوه heard again at 20.5 s and 25.9 s, no match). Furqan/Luqman replays unchanged.
        const val RESTART_MATCH = 0.2; const val RESTART_MATCH_D = 0.35
        const val STOP = 0.02         // a hair cheaper after a stop: of two places that fit alike the reciter went back where they paused (5:23 عليهما ادخلوا عليهم)
        const val LAST_ALIF = 0.02    // the skeleton drops alifs: عليهم and عليهما would be alike
        const val FIRST = 0.05        // heard a little wrong right before a word that fits: rather that word than nothing (بل أتاك = هل أتاك); also before a stop the mushaf marks (إلا .. إذا دكت = كـلاۖ إذا دكت)
        const val JUMP_BEGIN = 2.0    // far back, but to the beginning of an ayah whose first two words fit (the passage said again)
        private const val STOPS = "ۖۗۘۚۛ"
        // A jump costs more the further it goes; beyond NEAR words it must be paid for by several matching words. One flat
        // price let a single misheard word be fetched 39 ayahs away (Furqan 25:76 ومقاما written وقواما -> 25:37 وقوم).
        const val NEAR_BACK = 40; const val NEAR_FWD = 10; const val JUMP_FAR = 3.0
        const val BACK_STEP = 0.02; const val FWD_STEP = 0.1
        const val BAD = 0.5  // letter distance above this = a different word
        private const val DROP_LETTERS = "ـاٱآۥۦ"
        /** Every Quranic mark. Nano writes none: a missing one (ٗ U+0657 on هَبَآءٗ, ٖ, ٞ) left an extra letter in the
         *  skeleton and pushed the right word over BAD. */
        fun isMark(c: Char): Boolean = c in '\u064B'..'\u065F' || c == '\u0670' || c in '\u06D6'..'\u06ED'
        fun skeleton(w: String): String {
            val sb = StringBuilder()
            for (c in w) {
                if (isMark(c) || c in DROP_LETTERS || c.isWhitespace()) continue
                sb.append(when (c) { 'أ', 'إ', 'ؤ', 'ئ' -> 'ء'; 'ى' -> 'ي'; 'ة' -> 'ه'; else -> c })
            }
            return sb.toString()
        }
        /** A merge (two written words = one Quran word, or the reverse) only when it fits better than either part alone. */
        fun mergeOk(merged: Double, a: Double, b: Double): Boolean = merged <= 0.2 || merged < minOf(a, b)
        /** Letter pairs Nano writes for each other (its errors on the phone): substitution costs CONF_COST, not 1.
         *  Haqqah: هدوء for خذوه, دراعا for ذراعا, فظلوه for فغلوه. Furqan/Luqman/Baqarah replays: no new wrong match. */
        private val CONFUSABLE = setOf('د' to 'ذ', 'ذ' to 'د', 'ه' to 'ء', 'ء' to 'ه', 'خ' to 'ه', 'ه' to 'خ', 'ف' to 'ظ', 'ظ' to 'ف', 'ت' to 'ه', 'ه' to 'ت')
        const val CONF_COST = 0.5
        private const val NOTHING = "########"  // fits no word

        /** What is said between recitations in a prayer: takbir, tasmi', tahmid, taslim, amin. Its "Allah" was shown as words of
         *  al-Fatihah, with others guessed around it. */
        private val PRAYER = listOf("سمع الله لمن حمده", "الله أكبر", "ربنا ولك الحمد", "ربنا لك الحمد", "السلام عليكم ورحمة الله وبركاته", "السلام عليكم ورحمة الله", "السلام عليكم", "آمين")
            .map { p -> p.split(' ').map(::skeleton) }
        private val TAKBIR_IN_QURAN = setOf("ولذكر", "من", "لمقت", "ذكر").map(::skeleton).toSet()  // 29:45, 9:72, 40:10: "... Allahu akbar" is Quran

        fun prayer(words: List<NanoWord>): BooleanArray {
            val out = BooleanArray(words.size); val h = words.map { w -> skeleton(w.text).filter { it.isLetter() } }
            for (i in h.indices) for (p in PRAYER) {
                if (out[i] || i + p.size > h.size) continue
                if (p.indices.any { distance(h[i + it], p[it]) > (if (p.size > 2) 0.4 else 0.0) }) continue
                if (p.size == 2 && i > 0 && h[i - 1] in TAKBIR_IN_QURAN) continue
                for (k in p.indices) out[i + k] = true
            }
            return out
        }

        // The letters that open 29 surahs, spelled by their names as skeletons: كهيعص is heard "كاف ها يا عين صاد", one word per letter
        private val NAMES = mapOf('ا' to "لف", 'ل' to "لم", 'م' to "ميم", 'ص' to "صد", 'ر' to "ر", 'ك' to "كف", 'ه' to "ه", 'ي' to "ي",
            'ع' to "عين", 'ط' to "ط", 'س' to "سين", 'ح' to "ح", 'ق' to "قف", 'ن' to "نون")
        private val OPENING = listOf("الم", "المص", "الر", "المر", "كهيعص", "طه", "طسم", "طس", "يس", "ص", "حم", "عسق", "ق", "ن")
            .map { o -> o to o.map { NAMES[it] }.joinToString("") }
        private val BEFORE = setOf("لرحيم", "لرجيم")  // the end of Bismillah and A'udhu

        private const val NEAR_LETTERS = 0.2

        /** Letter names at the beginning of a surah -> the one word that stands in the Quran, over the same time. */
        fun joinLetters(words: List<NanoWord>): List<NanoWord> {
            val out = ArrayList<NanoWord>(words.size); var i = 0; var opening = true
            val s = words.map { w -> skeleton(w.text).filter { it.isLetter() && it != 'ء' } }
            while (i < words.size) {
                var hit: Pair<String, Int>? = null; var said = ""; var near: Pair<String, Int>? = null; var least = NEAR_LETTERS
                for (n in 1..5) {
                    if (i + n > words.size) break
                    said += s[i + n - 1]
                    val o = OPENING.firstOrNull { it.second == said }
                    if (o != null) { if (opening || n >= 3) hit = o.first to n; continue }
                    // a letter of a long opening misheard: كافايا عين صاد (19:1)
                    if (n >= 2) for (x in OPENING) if (x.second.length >= 7) { val d = distance(said, x.second); if (d < least) { least = d; near = x.first to n } }
                }
                if (hit == null) hit = near
                if (hit != null) { out.add(NanoWord(hit.first, words[i].startMs, words[i + hit.second - 1].endMs)); i += hit.second; opening = true }
                else { out.add(words[i]); opening = s[i] in BEFORE; i++ }
            }
            return out
        }
        fun distance(a: String, b: String): Double {
            if (a == b) return 0.0
            if (a.isEmpty() || b.isEmpty()) return 1.0
            var prev = DoubleArray(b.length + 1) { it.toDouble() }; var cur = DoubleArray(b.length + 1)
            for (i in 1..a.length) {
                cur[0] = i.toDouble()
                for (j in 1..b.length) {
                    val sub = if (a[i - 1] == b[j - 1]) 0.0 else if ((a[i - 1] to b[j - 1]) in CONFUSABLE) CONF_COST else 1.0
                    cur[j] = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + sub)
                }
                val t = prev; prev = cur; cur = t
            }
            return prev[b.length] / maxOf(a.length, b.length)
        }
    }

    /** Match (one Nano word span hi1..hi2) to (Quran words rj1..rj2). */
    class Pair2(val h1: Int, val h2: Int, val r1: Int, val r2: Int, val d: Double)

    /** Returns passes (split at jumps) of matched pairs. pauses[i] = quiet ms before Nano word i. */
    fun run(hyp: List<NanoWord>, ref: Reference, pauses: LongArray): List<List<Pair2>> {
        val skip = prayer(hyp)
        val h = hyp.mapIndexed { i, w -> if (skip[i]) NOTHING else skeleton(w.text) }
        val r = ref.words.map { skeleton(it.text) }
        val nH = h.size; val m = r.size
        val ha = BooleanArray(h.size) { hyp[it].text.trimEnd { c -> !c.isLetter() }.endsWith('ا') }; val ra = BooleanArray(m) { ref.words[it].text.trimEnd { c -> isMark(c) || !c.isLetter() }.let { t -> t.endsWith('ا') || t.endsWith('ٱ') } }
        fun sub(i: Int, j: Int): Double {
            val d = distance(h[i], r[j]); var c = SUB * d
            if (d == 0.0 && ha[i] != ra[j]) c += LAST_ALIF
            if (d in 0.45..BAD && i + 1 < h.size && j + 1 < r.size && ref.words[j].ayah == ref.words[j + 1].ayah && ref.words[j].surah == ref.words[j + 1].surah && distance(h[i + 1], r[j + 1]) <= RESTART_MATCH_D &&
                pauses[i + 1] < (if (ref.words[j].text.any { it in STOPS }) 5000L else 300L)) c -= FIRST
            return c
        }
        if (nH == 0 || m == 0) return emptyList()
        val w = m + 1
        val cost = Array(nH + 1) { DoubleArray(w) { Double.POSITIVE_INFINITY } }
        val bt = Array(nH + 1) { ByteArray(w) }
        val jumpSrc = Array(nH + 1) { IntArray(w) }
        val snap = DoubleArray(w)
        for (j in 0..m) cost[0][j] = 0.0  // start anywhere (the reciter may begin mid-range)
        fun relax(i: Int, j: Int, c: Double, code: Int) { if (c < cost[i][j]) { cost[i][j] = c; bt[i][j] = code.toByte() } }
        for (i in 1..nH) {
            for (j in 0..m) {
                relax(i, j, cost[i - 1][j] + if (skip[i - 1]) 0.0 else INS, 2)
                if (j >= 1) relax(i, j, cost[i - 1][j - 1] + sub(i - 1, j - 1), 1)
                // a merge must fit better than either part alone (Haqqah 69:30: سلطانيا+خذوه at 0.45 swallowed a خذوه)
                if (j >= 1 && i >= 2 && mergeOk(distance(h[i - 2] + h[i - 1], r[j - 1]), distance(h[i - 2], r[j - 1]), distance(h[i - 1], r[j - 1])))
                    relax(i, j, cost[i - 2][j - 1] + SUB * distance(h[i - 2] + h[i - 1], r[j - 1]) + 0.1, 5)
                if (j >= 2 && mergeOk(distance(h[i - 1], r[j - 2] + r[j - 1]), distance(h[i - 1], r[j - 2]), distance(h[i - 1], r[j - 1])))
                    relax(i, j, cost[i - 1][j - 2] + SUB * distance(h[i - 1], r[j - 2] + r[j - 1]) + 0.1, 6)
            }
            var src = 0
            for (j in 0..m) if (cost[i][j] < cost[i][src]) src = j
            cost[i].copyInto(snap)
            val q = if (i < nH) pauses[i] else 0L
            for (j in 0..m) {
                var back = if (q >= Matcher.LONG_PAUSE_MS) JUMP_BACK_PAUSE else JUMP
                if (i < nH && j < m && distance(h[i], r[j]) <= RESTART_MATCH_D) back = minOf(back, if (q >= Matcher.LONG_PAUSE_MS) RESTART_MATCH - STOP else RESTART_MATCH)
                val begins = i + 1 < nH && j + 1 < m && (j == 0 || ref.words[j].ayah != ref.words[j - 1].ayah) && ref.words[j].ayah == ref.words[j + 1].ayah && distance(h[i], r[j]) == 0.0 && distance(h[i + 1], r[j + 1]) <= RESTART_MATCH_D
                var best = snap[src] + if (begins && j < src) JUMP_BEGIN else JUMP_FAR; var from = src
                for (s in maxOf(0, j - NEAR_FWD)..minOf(m, j + NEAR_BACK)) {
                    val c = snap[s] + if (j <= s) back + BACK_STEP * (s - j) else JUMP + FWD_STEP * (j - s)
                    if (c < best) { best = c; from = s }
                }
                if (best < cost[i][j]) { relax(i, j, best, 4); jumpSrc[i][j] = from }
            }
            for (j in 1..m) relax(i, j, cost[i][j - 1] + DEL, 3)
        }
        var j = 0
        for (k in 0..m) if (cost[nH][k] < cost[nH][j]) j = k
        var i = nH
        val passes = ArrayList<MutableList<Pair2>>(); var cur = ArrayList<Pair2>()
        while (i > 0) {
            when (bt[i][j].toInt()) {
                1 -> { cur.add(Pair2(i - 1, i - 1, j - 1, j - 1, distance(h[i - 1], r[j - 1]))); i--; j-- }
                5 -> { cur.add(Pair2(i - 2, i - 1, j - 1, j - 1, distance(h[i - 2] + h[i - 1], r[j - 1]))); i -= 2; j-- }
                6 -> { cur.add(Pair2(i - 1, i - 1, j - 2, j - 1, distance(h[i - 1], r[j - 2] + r[j - 1]))); i--; j -= 2 }
                2 -> i--
                3 -> j--
                4 -> { if (cur.isNotEmpty()) { passes.add(cur); cur = ArrayList() }; j = jumpSrc[i][j] }
                else -> break
            }
        }
        if (cur.isNotEmpty()) passes.add(cur)
        for (p in passes) p.reverse()
        passes.reverse()
        return passes
    }

    /** Passes -> word occurrences (Quran words inside a pass that Nano did not write = estimated ~). */
    fun occurrences(passes: List<List<Pair2>>, hyp: List<NanoWord>, ref: Reference, level: Level?): List<Occurrence> {
        val out = ArrayList<Occurrence>()
        // first heard time of every pass: a pass's last word is never held over the next reading (MFA then timed its
        // letters inside that reading)
        val passStarts = passes.mapNotNull { p -> p.filter { it.d <= BAD }.minOfOrNull { hyp[it.h1].startMs } }
        for (ps0 in passes) {
            val ps = ps0.filter { it.d <= BAD }
            if (ps.isEmpty()) continue
            val times = HashMap<Int, LongArray>()
            for (p in ps) {
                val a = hyp[p.h1].startMs; val b = hyp[p.h2].endMs
                if (p.r1 == p.r2) times[p.r1] = longArrayOf(a, b)
                else {  // one written word = two Quran words: split by letters
                    val l1 = maxOf(1, skeleton(ref.words[p.r1].text).length); val l2 = maxOf(1, skeleton(ref.words[p.r2].text).length)
                    val mid = a + (b - a) * l1 / (l1 + l2)
                    times[p.r1] = longArrayOf(a, mid); times[p.r2] = longArrayOf(mid, b)
                }
            }
            val lo = times.keys.min(); val hi = times.keys.max()
            val row = (lo..hi).map { k -> times[k]?.let { Occurrence(k, it[0], it[1], false) } ?: Occurrence(k, -1, -1, true) }
            for (k in row.indices) if (row[k].startMs < 0) {  // words left out in a row share the gap by their letters
                val from = row[k - 1].endMs
                var z = k; while (row[z].startMs < 0) z++
                val len = (k until z).map { skeleton(ref.words[row[it].word].text).length }
                val gap = maxOf(0L, row[z].startMs - from); val all = maxOf(1, len.sum())
                var done = 0
                for (q in k until z) {
                    row[q].startMs = from + gap * done / all; done += len[q - k]; row[q].endMs = from + gap * done / all
                }
            }
            for (o in row) o.heardEndMs = o.endMs
            // ۞ and ۩ stand as words of their own but nobody recites them: no time, else the next word lit up late
            for (k in row.indices.reversed()) if (skeleton(ref.words[row[k].word].text).isEmpty() && k + 1 < row.size) {
                row[k].startMs = row[k + 1].startMs; row[k].endMs = row[k].startMs
            }
            for (k in row.indices) {  // a held madd keeps the word lit while the voice sounds
                val limit = if (k + 1 < row.size) row[k + 1].startMs
                    else minOf(row[k].endMs + Matcher.HOLD_MAX_MS, passStarts.filter { it >= row[k].endMs }.minOrNull() ?: Long.MAX_VALUE)
                if (level != null) row[k].endMs = level.trimmed(row[k].startMs, maxOf(row[k].endMs, level.voicedUntil(row[k].endMs, limit)))
            }
            for (o in row) {  // no letter times from Nano: spread evenly until MFA times them
                val n = ref.wordGroups[o.word].size
                o.letters = LongArray(n) { o.startMs + (o.endMs - o.startMs) * it / maxOf(1, n) }
            }
            out.addAll(row)
        }
        out.sortBy { it.startMs }
        return out
    }
}
