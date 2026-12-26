package com.ayahstudio.aligner

/**
 * One recited occurrence of a word. estimated = passed over but not heard (time shared with neighbours).
 * letters: start ms of each letter group (base letter + marks); a silent letter (alif wasl, sun-letter lam, the
 * alif after waw al-jama'a) starts with the letter after it, so it lights together with its neighbour.
 */
class Occurrence(val word: Int, var startMs: Long, var endMs: Long, val estimated: Boolean) {
    /** Where the hearing model ended the word, before a held voice was added to it. */
    var heardEndMs = endMs
    var letters: LongArray = LongArray(0)
    /** Set by MfaRefine: phones the MFA acoustic model placed in this word, and its madds measured. */
    var phones: List<Triple<String, Long, Long>> = emptyList()
    var madds: List<Madd> = emptyList()
    var mfa = false
}

/** A madd the MFA model timed: rule, prescribed length (harakat), measured ms and harakat (recording's unit). */
class Madd(val rule: String, val golden: Int, val startMs: Long, val endMs: Long) {
    var harakat = 0.0
    val shortName get() = rule.removeSuffix("Rule").removeSuffix("MaddRule").replace("Madd", "")
}

/**
 * Heard units matched to the expected units (port of Tools/aligner/v3/align_v3.py): dynamic programming with
 * substitution / insertion / deletion and a jump to any word start (repeat, skip, restart) for a fixed price.
 * Every pass over a word becomes one occurrence with the first..last heard unit's time.
 */
class Matcher(private val tokens: List<String>) {
    companion object {
        var INS = 2f; const val DEL = 1f; const val DEL_VOWEL = 0.6f
        const val SUB_NEAR = 0.4f; const val JUMP = 4f
        var SUB_FAR = 1.6f              // truly different sound: drifting into the next word with wrong sounds
                                        // must cost more than restarting a word (single-word repeats were lost)
        const val SUB_CONFUSABLE = 0.6f // letters a recogniser mixes up (د/ذ, س/ص, ق/ك, ه/ح ...)
        var JUMP_PAUSE = 2f             // restart (back) after a stop >= LONG_PAUSE_MS: any word, any number of times
        var JUMP_SHORT = 2f             // restart after a short stop, only NEAR_WORDS back (crowd noise dips too)
        const val LONG_PAUSE_MS = 500L
        const val NEAR_WORDS = 3
        var REPEAT_MIN = 0.6f           // a re-reading of words already shown must match this well, else noise
        const val EDGE_MIN = 0.5f       // last word of a reading needs this share of its sounds, else it was
                                        // guessed from what usually follows (the next word) and is dropped
        const val EDGE_ALONE = 0.25f    // a word STARTED after a stop is no habit guess: kept at this share (خُذُوهُ read alone)
        const val EDGE_NEAR = 0.75f     // ...where a sound matched only through a confusable letter counts this
        const val HOLD_MAX_MS = 8000L   // a word's time runs on while the voice sounds (madd), at most this
        private val CONFUSABLE = listOf("دذضظز", "ذزظ", "سصثز", "تط", "قكغخ", "هحخ", "ءعا", "بم", "نں۾م", "لر", "ضل", "سش", "وۥ", "يۦ") // ض is lateral: heard as ل/لل
        const val SUB_LEN = 0.15f       // same sound held longer/shorter (madd 2/4/6, ghunna): reciters differ
        const val DEL_OPTIONAL = 0.05f  // stop/start-only sound not said (reading on)
        const val DEL_WASL = 0.3f       // read-on-only sound not said (the reciter stopped)
        const val MAX_CELLS = 200_000_000L
        private const val HARAKAT = "ًٌٍَُِّْ"
        private const val IDGHAM_RELEASE_MS = 120L // idgham ghunna (وووَ on the next word): the next word starts this long before it ends
        /** A word-initial doubled letter carrying a ghunna merged from the previous word (وووَ, ممم, ييي, ننن). */
        fun idghamUnit(sym: String): Boolean { val b = sym.filter { it !in HARAKAT }; return b.length >= 3 && b.toSet().size == 1 && b[0] in "ينمو" }
        private const val VOWELS = "اوۥۦي"
    }

    private val n = tokens.size
    private val cost = FloatArray(n * n)
    private val delCost = FloatArray(n)

    init {
        val bases = tokens.map { base(it) }
        val marks = tokens.map { t -> t.filter { it in HARAKAT } }
        fun near(a: String, b: String) = a.isNotEmpty() && b.isNotEmpty() &&
            CONFUSABLE.any { g -> a[0] in g && b[0] in g }
        for (i in 0 until n) for (j in 0 until n) {
            cost[i * n + j] = when {
                i == j -> 0f
                bases[i].isNotEmpty() && bases[i] == bases[j] -> if (marks[i] == marks[j]) SUB_LEN else SUB_NEAR
                near(bases[i], bases[j]) -> SUB_CONFUSABLE
                else -> SUB_FAR
            }
        }
        for (i in 0 until n) delCost[i] = if (bases[i].isNotEmpty() && bases[i].all { it in VOWELS }) DEL_VOWEL else DEL
    }

    private fun base(sym: String): String {
        val sb = StringBuilder()
        for (ch in sym) {
            if (ch in HARAKAT) continue
            if (sb.isEmpty() || sb.last() != ch) sb.append(ch)
        }
        return sb.toString()
    }

    fun cells(hyp: Int, ref: Int) = (hyp + 1L) * (ref + 1L)

    /** Returns matched (hyp, ref) pairs in order; (-1, -1) marks a jump. */
    /** pauses[i] = ms the reciter was quiet right before heard unit i (a restart there is cheap). */
    fun run(hyp: IntArray, ref: Reference, pauses: LongArray?, onProgress: (Float) -> Unit): List<Pair<Int, Int>> {
        val nH = hyp.size; val m = ref.ids.size
        require(cells(nH, m) <= MAX_CELLS) { "Too long for the phone: choose fewer ayahs." }
        val w = m + 1
        val bt = ByteArray((nH + 1) * w) // 0 start, 1 diag, 2 ins, 3 del, 4 jump
        val jumpSrc = IntArray(nH + 1)
        val dcost = FloatArray(m) {
            val f = ref.unitFlags[it]
            when {
                f and Reference.OPTIONAL != 0 -> DEL_OPTIONAL
                f and Reference.WASL != 0 -> minOf(DEL_WASL, delCost[ref.ids[it]])
                else -> delCost[ref.ids[it]]
            }
        }
        val ws = BooleanArray(w) { it < m && ref.wordStart[it] }
        val widx = IntArray(m)  // word number of each reference unit
        run { var c = -1; for (k in 0 until m) { if (ref.wordStart[k]) c++; widx[k] = c } }
        val ayahWord = ayahStarts(ref)  // first word of each unit's ayah: a restart there after a stop is usual
        var prev = FloatArray(w) { if (ws[it]) 0f else Float.POSITIVE_INFINITY }
        for (j in 1..m) {
            val c = prev[j - 1] + dcost[j - 1]
            if (c < prev[j]) { prev[j] = c; bt[j] = 3 }
        }
        var cur = FloatArray(w)
        for (i in 1..nH) {
            val h = hyp[i - 1]
            val row = i * w
            cur[0] = prev[0] + INS; bt[row] = 2
            for (j in 1..m) {
                val d = prev[j - 1] + cost[h * n + ref.ids[j - 1]]
                val u = prev[j] + INS
                if (u < d) { cur[j] = u; bt[row + j] = 2 } else { cur[j] = d; bt[row + j] = 1 }
            }
            var src = 0
            for (j in 1..m) if (cur[j] < cur[src]) src = j
            // after a stop a RESTART (back to this or an earlier word) is cheap; skipping ahead never is
            val q = if (pauses != null && i < nH) pauses[i] else 0L
            val nearLo = minOf(widx[minOf(src, m - 1)] - NEAR_WORDS, ayahWord[minOf(src, m - 1)])
            for (j in 0..m) if (ws[j]) {
                val c = when {
                    j > src -> JUMP
                    q >= LONG_PAUSE_MS -> JUMP_PAUSE
                    q >= Level.PAUSE_MIN_MS && widx[minOf(j, m - 1)] >= nearLo -> JUMP_SHORT
                    else -> JUMP
                }
                val jumped = cur[src] + c
                if (jumped < cur[j]) { cur[j] = jumped; bt[row + j] = 4 }
            }
            jumpSrc[i] = src
            for (j in 1..m) {
                val c = cur[j - 1] + dcost[j - 1]
                if (c < cur[j]) { cur[j] = c; bt[row + j] = 3 }
            }
            val t = prev; prev = cur; cur = t
            if (i % 200 == 0) onProgress(i.toFloat() / nH)
        }
        var j = 0
        for (k in 1..m) if (prev[k] < prev[j]) j = k
        var i = nH
        val path = ArrayList<Pair<Int, Int>>()
        while (i > 0 || bt[i * w + j].toInt() == 3) {
            when (bt[i * w + j].toInt()) {
                1 -> { path.add((i - 1) to (j - 1)); i--; j-- }
                2 -> i--
                3 -> j--
                4 -> { path.add(-1 to -1); j = jumpSrc[i] }
                else -> break
            }
        }
        path.reverse()
        return path
    }

    /** Per reference unit: word number of the first word of its ayah (Bismillah = its own ayah). */
    private fun ayahStarts(ref: Reference): IntArray {
        val first = HashMap<Long, Int>()
        return IntArray(ref.ids.size) {
            val w = ref.unitWord[it]; val rw = ref.words[w]
            first.getOrPut(rw.surah * 1000L + rw.ayah) { w }
        }
    }

    /**
     * A restart after words whose text also stands just before the restart target is labelled as that restart:
     * reading on into the identical next word then jumping back ties with jumping back at once (one jump each).
     * Those words move into the restart: same sounds, same times, only the word lit. (align_v3.shift_repeats)
     */
    private fun shiftRepeats(passes: MutableList<MutableList<Pair<Int, Int>>>, ref: Reference) {
        val m = ref.ids.size
        val first = HashMap<Int, Int>()
        for (j in 0 until m) first.putIfAbsent(ref.unitWord[j], j)
        fun firstOf(w: Int) = first[w] ?: m
        for (k in 0 until passes.size - 1) {
            val a = passes[k]; val b = passes[k + 1]
            if (a.isEmpty() || b.isEmpty()) continue
            val last = ref.unitWord[a.last().second]; val target = ref.unitWord[b.first().second]
            if (target > last) continue
            var n = 0
            while (target - 1 - n >= 0 && ref.words[last - n].text == ref.words[target - 1 - n].text &&
                firstOf(last - n + 1) - firstOf(last - n) == firstOf(target - n) - firstOf(target - 1 - n)) n++
            if (n == 0) continue
            val moved = a.filter { ref.unitWord[it.second] > last - n }.map { (hi, rj) ->
                val w = ref.unitWord[rj]
                hi to (firstOf(target - 1 - (last - w)) + rj - firstOf(w))
            }
            if (moved.size == a.size) continue
            passes[k] = a.filter { ref.unitWord[it.second] <= last - n }.toMutableList()
            passes[k + 1] = (moved + b).toMutableList()
        }
    }

    fun occurrences(path: List<Pair<Int, Int>>, heard: List<Heard>, ref: Reference, level: Level?): List<Occurrence> {
        val rawPasses = ArrayList<MutableList<Pair<Int, Int>>>()
        var curPass = ArrayList<Pair<Int, Int>>()
        for (p in path) {
            if (p.first < 0) { if (curPass.isNotEmpty()) rawPasses.add(curPass); curPass = ArrayList() } else curPass.add(p)
        }
        if (curPass.isNotEmpty()) rawPasses.add(curPass)
        shiftRepeats(rawPasses, ref)
        // evidence: drop noise re-readings, and a guessed word at the end of a reading
        val need = HashMap<Int, Int>()
        for (j in ref.ids.indices) if (ref.unitFlags[j] and Reference.OPTIONAL == 0) need[ref.unitWord[j]] = (need[ref.unitWord[j]] ?: 0) + 1
        val passes = ArrayList<List<Pair<Int, Int>>>()
        val shown = HashSet<Int>()
        val pauses = level?.pauseBefore(heard)
        for (ps in rawPasses) {
            val good = HashMap<Int, Int>(); val edge = HashMap<Int, Float>()
            for ((hi, rj) in ps) {
                val c = cost[heard[hi].id * n + ref.ids[rj]]
                if (c <= SUB_CONFUSABLE) {
                    val w = ref.unitWord[rj]
                    good[w] = (good[w] ?: 0) + 1
                    edge[w] = (edge[w] ?: 0f) + if (c <= SUB_NEAR) 1f else EDGE_NEAR
                }
            }
            val wordsIn = ps.map { ref.unitWord[it.second] }.toSortedSet()
            if (wordsIn.any { it in shown } && good.values.sum() < REPEAT_MIN * ps.size) continue
            val ws = wordsIn.toMutableList()
            val first = HashMap<Int, Int>()
            for ((hi, rj) in ps) first.putIfAbsent(ref.unitWord[rj], hi)
            fun ok(w: Int): Boolean {
                val e = edge[w] ?: 0f; val nd = maxOf(1, need[w] ?: 1)
                if (e >= EDGE_MIN * nd) return true
                val f = first[w] ?: return false
                return pauses != null && pauses[f] >= Level.PAUSE_MIN_MS && e >= EDGE_ALONE * nd
            }
            while (ws.size > 1 && !ok(ws.last())) ws.removeAt(ws.size - 1)
            if (ws.isEmpty()) continue
            val lo = ws.first(); val hi = ws.last()
            passes.add(ps.filter { ref.unitWord[it.second] in lo..hi })
            for (w in lo..hi) shown.add(w)
        }
        val heardStarts = passes.flatMap { ps -> ps.map { heard[it.first].startMs } }.sorted() // only MATCHED sounds end a held word (stray madd piece cut تُوبُوٓا۟)
        val out = ArrayList<Occurrence>()
        for (ps in passes) {
            val spans = HashMap<Int, LongArray>()
            val letterStart = HashMap<Int, LongArray>() // word -> start per letter group (-1 = no sound heard)
            for ((hi, rj) in ps) {
                val wIdx = ref.unitWord[rj]
                val h = heard[hi]
                val s = spans[wIdx]
                if (s == null) spans[wIdx] = longArrayOf(h.startMs, h.endMs)
                else { s[0] = minOf(s[0], h.startMs); s[1] = maxOf(s[1], h.endMs) }
                val ls = letterStart.getOrPut(wIdx) { LongArray(ref.wordGroups[wIdx].size) { -1L } }
                val g = ref.unitLetter[rj]
                if (g < ls.size && (ls[g] < 0 || h.startMs < ls[g])) ls[g] = h.startMs
            }
            if (spans.isEmpty()) continue
            for ((hi, rj) in ps) { // idgham ghunna: the held merged sound belongs to the previous word's nun
                val w = ref.unitWord[rj]; val h = heard[hi]
                val prev = spans[w - 1]; val cur = spans[w]
                if (rj > 0 && ref.unitWord[rj - 1] == w - 1 && prev != null && cur != null && cur[0] == h.startMs &&
                    idghamUnit(tokens[ref.ids[rj]])) {
                    val b = maxOf(h.startMs, h.endMs - IDGHAM_RELEASE_MS)
                    prev[1] = maxOf(prev[1], b); cur[0] = b
                }
            }
            val lo = spans.keys.min(); val hi = spans.keys.max()
            val row = ArrayList<Occurrence>()
            for (wIdx in lo..hi) {
                val s = spans[wIdx]
                row.add(if (s != null) Occurrence(wIdx, s[0], s[1], false) else Occurrence(wIdx, -1, -1, true))
            }
            for (k in row.indices) {
                val r = row[k]
                if (r.startMs < 0) {
                    val prevEnd = if (k > 0) row[k - 1].endMs else -1L
                    val next = row.subList(k + 1, row.size).firstOrNull { it.startMs >= 0 }?.startMs ?: prevEnd
                    r.startMs = if (prevEnd >= 0) prevEnd else next
                    r.endMs = if (next >= 0) next else r.startMs
                }
            }
            for (k in row.indices) {
                var limit = if (k + 1 < row.size) row[k + 1].startMs else row[k].endMs + HOLD_MAX_MS
                val e = row[k].endMs
                // never past the next heard sound
                var lo2 = 0; var hi2 = heardStarts.size
                while (lo2 < hi2) { val mid = (lo2 + hi2) / 2; if (heardStarts[mid] < e) lo2 = mid + 1 else hi2 = mid }
                if (lo2 < heardStarts.size) limit = minOf(limit, maxOf(e, heardStarts[lo2]))
                limit = minOf(limit, e + HOLD_MAX_MS)
                row[k].endMs = if (level != null) maxOf(e, level.voicedUntil(e, limit))
                               else if (k + 1 < row.size) maxOf(e, minOf(limit, e + 600)) else e
            }
            for (r in row) {
                val n = ref.wordGroups[r.word].size
                val ls = letterStart[r.word]?.copyOf() ?: LongArray(n) { -1L }
                // CTC marks a sound late, at its peak: start each heard letter half way back to the one before
                var prevPeak = r.startMs
                for (g in 0 until n) if (ls[g] >= 0) { val p = ls[g]; ls[g] = maxOf(r.startMs, (prevPeak + p) / 2); prevPeak = p }
                if (n > 0 && ls[0] >= 0) ls[0] = r.startMs
                // silent letters light with the next heard letter (or the word end)
                var next = r.endMs
                for (g in n - 1 downTo 0) { if (ls[g] < 0) ls[g] = next else next = ls[g] }
                for (g in 1 until n) if (ls[g] < ls[g - 1]) ls[g] = ls[g - 1]
                r.letters = ls
            }
            out.addAll(row)
        }
        out.sortBy { it.startMs }
        return out
    }
}
