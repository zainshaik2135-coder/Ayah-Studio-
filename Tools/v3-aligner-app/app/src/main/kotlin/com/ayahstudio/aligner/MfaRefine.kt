package com.ayahstudio.aligner

/**
 * After any hearing model + matcher: the MFA acoustic model re-times every recited stretch of an ayah letter by
 * letter (forced alignment of the known words) and measures its madds. Each stretch = consecutive words of one ayah
 * read in order; it is cut from the recording between its neighbours (0.3 s margin) and aligned alone. A stretch
 * that MFA cannot fit (word missing from its dictionary, too long, poor fit) keeps the matcher's times.
 * Madd length in harakat: one harakah = median short vowel of the whole recording (vowels at the 3-frame floor
 * of a 3-state phone left out: clipped, not timed); the vowel before a long letter belongs to its madd.
 */
object MfaRefine {
    private const val MARGIN_MS = 300L
    private const val MIN_LL = -80.0       // per-frame log-likelihood below this = MFA did not fit (noise, wrong words)
    private const val MIN_FRAMES = 3
    private const val SHORT = "َُِ"
    // QPC letter -> MFA phone bases it may sound as
    private val SOUNDS = mapOf(
        'ٱ' to "اء", 'ا' to "اء", 'آ' to "ءا", 'أ' to "ء", 'إ' to "ء", 'ؤ' to "ء", 'ئ' to "ء", 'ء' to "ء",
        'ى' to "اي", 'ة' to "ته", 'ٰ' to "اـ", 'ـ' to "ـا", 'ۥ' to "ۥو", 'ۦ' to "ۦي", 'ن' to "نں", 'م' to "م۾")

    /** [added] = stop words recovered inside long held words (new occurrences; the caller merges them). */
    class Stats(val stretches: Int, val aligned: Int, val harakahMs: Long, val ms: Long, val added: List<Occurrence> = emptyList())
    private const val STOP_LONG_MS = 2500L  // a word this long may hide the word the reciter stopped on
    // Nano heard the next word straight after this one: no unheard word can hide inside it. (Furqan 25:25 Malaika:
    // MFA squeezed the held lam to 0.8 s, put Tanzila inside it, and a second Tanzila was added.)
    private const val STOP_MIN_GAP_MS = 300L

    fun run(mfa: MfaAligner, wave: FloatArray, occ: List<Occurrence>, ref: Reference, onProgress: (Float) -> Unit): Stats {
        val t0 = System.currentTimeMillis()
        val (mf, nT) = mfa.mfcc(wave)
        val cmvn = mfa.cmvnMean(mf, nT)
        // stretches: consecutive occurrences of one ayah, word numbers rising by one
        val runs = ArrayList<IntRange>()
        var i = 0
        while (i < occ.size) {
            var j = i
            while (j + 1 < occ.size) {
                val a = ref.words[occ[j].word]; val b = ref.words[occ[j + 1].word]
                if (a.surah == b.surah && a.ayah == b.ayah && b.word == a.word + 1) j++ else break
            }
            runs.add(i..j); i = j + 1
        }
        val shortFrames = ArrayList<Int>()
        val pending = ArrayList<Pair<Madd, Int>>()  // madd, frames
        val added = ArrayList<Occurrence>()
        var aligned = 0
        runs.forEachIndexed { ri, r ->
            onProgress(ri.toFloat() / runs.size)
            val first = occ[r.first]; val last = occ[r.last]
            val rw = ref.words[first.word]
            val key = if (rw.ayah == 0) 1001 else rw.surah * 1000 + rw.ayah
            val (mWords, wm) = mfa.ayahs[key] ?: return@forEachIndexed
            val qpc = r.map { ref.words[occ[it].word].word }
            if (qpc.any { it !in wm.indices }) return@forEachIndexed
            val mLo = qpc.minOf { wm[it] }; val mHi = qpc.maxOf { wm[it] }
            val prevEnd = if (r.first > 0) occ[r.first - 1].endMs else 0L
            val nextStart = if (r.last + 1 < occ.size) occ[r.last + 1].startMs else wave.size / 16L
            val a = maxOf(first.startMs - MARGIN_MS, minOf(prevEnd, first.startMs), 0L)
            val b = minOf(last.endMs + MARGIN_MS, maxOf(nextStart, last.endMs), wave.size / 16L)
            val f0 = (a / 10).toInt(); val f1 = minOf(nT, (b / 10).toInt())
            val res = mfa.align(mf, f0, f1, cmvn, mWords.subList(mLo, mHi + 1)) ?: return@forEachIndexed
            if (res.llPerFrame < MIN_LL) return@forEachIndexed
            aligned++
            fun ms(f: Int) = (f0 + f) * 10L
            for (s in res.segs) if (s.sym in SHORT && s.end - s.start > MIN_FRAMES) shortFrames.add(s.end - s.start)
            // MFA may widen a word, never shrink it: a held madd and the matcher's start (Nano) outlast MFA's
            // phones (Tahrim: جنات cut at 39.9 s, held to 43; عنكم started 1.4 s late). A word ends where the next starts.
            val before = r.map { occ[it].startMs to occ[it].endMs }
            for (k in r) {
                val o = occ[k]; val w = ref.words[o.word]
                val m = wm[w.word] - mLo
                val ps = res.segs.filter { it.word == m }
                if (ps.isEmpty()) continue
                val idx = k - r.first
                val (pre0, pre1) = before[idx]
                val nextPre = if (idx + 1 < before.size) before[idx + 1].first else Long.MAX_VALUE
                // a word the hearing model did NOT hear has only an estimate (the whole gap after the previous word):
                // it takes MFA's own times. Keeping the estimate's start lit the word while the reciter was still on the stop word.
                if (o.estimated) {
                    o.startMs = ms(ps.first().start)
                    o.endMs = maxOf(o.startMs, minOf(ms(ps.last().end), nextPre))
                } else {
                    // never earlier than the previous word's end in this stretch (Tanzila started inside Malaika's held lam)
                    val floor = if (k > r.first) occ[k - 1].endMs else 0L
                    o.startMs = maxOf(floor, minOf(pre0, ms(ps.first().start)))
                    o.endMs = maxOf(o.startMs, minOf(maxOf(pre1, ms(ps.last().end)), nextPre))
                }
                o.phones = ps.map { Triple(it.sym, ms(it.start), ms(it.end)) }
                o.letters = letters(w.text, ref.wordGroups[o.word], ps, o.startMs, o.endMs) { ms(it) }
                o.mfa = true
                // madds of this word (rules in reading order, each matched to the next phone with its symbol)
                val madds = ArrayList<Madd>()
                var q = 0
                for ((sym, golden, rule) in mfa.rules[(key.toLong()) * 1000L + wm[w.word]] ?: emptyList()) {
                    if ("Madd" !in rule || !sym.endsWith("+")) continue
                    while (q < ps.size && ps[q].sym != sym) q++
                    if (q == ps.size) break
                    var st = ps[q].start
                    if (q > 0 && ps[q - 1].sym in SHORT) st = ps[q - 1].start
                    // a madd that ends the word is held as long as the voice (the matcher's word end, already
                    // extended over the held sound): MFA's phones cannot stretch past their trained lengths
                    val mEnd = if (q == ps.size - 1) maxOf(ms(ps[q].end), o.endMs) else ms(ps[q].end)
                    val md = Madd(rule, golden, ms(st), mEnd)
                    madds.add(md); pending.add(md to ((mEnd - ms(st)) / 10).toInt())
                    q++
                }
                o.madds = madds
            }
            // stop-word recovery: a long held word may hide the word the reciter stopped on before a restart.
            // MFA the pair (held word + next word) over the held span; accept the next word's start only when it
            // sits clearly before its existing match, and cut the held word there.
            for (k in r) {
                if (k + 1 > r.last) break
                val o = occ[k]; val nx = occ[k + 1]
                val wa = ref.words[o.word]; val wb = ref.words[nx.word]
                if (wb.surah != wa.surah || wb.ayah != wa.ayah || wb.word != wa.word + 1) continue
                if (o.endMs - o.startMs < STOP_LONG_MS) continue
                // the matcher's own times: MFA may already have moved nx's start earlier (Malaika: Tanzila 68.76 -> 66.77),
                // which made the gap look like an overlap and let the recovery add a second Tanzila
                val gap = before[k + 1 - r.first].first - before[k - r.first].second
                if (gap in 0L until STOP_MIN_GAP_MS) continue
                val ia = wm[wa.word]; val ib = wm[wb.word]
                if (ib <= ia) continue
                val pair = mWords.subList(ia, ib + 1)
                val f0p = (o.startMs / 10).toInt(); val f1p = minOf(nT, (o.endMs / 10).toInt())
                val pr = mfa.align(mf, f0p, f1p, cmvn, pair) ?: continue
                if (pr.llPerFrame < MIN_LL) continue
                val segB = pr.segs.filter { it.word == pair.size - 1 }
                if (segB.isEmpty()) continue
                val splitMs = (f0p + segB.first().start) * 10L
                val bEnd = minOf((f0p + segB.last().end) * 10L, nx.startMs)
                if (splitMs - o.startMs < 600L || bEnd - splitMs < 150L) continue
                if (splitMs + 300L > nx.startMs) continue  // not clearly before the existing match
                o.endMs = splitMs
                val stop = Occurrence(nx.word, splitMs, bEnd, false)
                val n = ref.wordGroups[nx.word].size
                stop.letters = LongArray(n) { splitMs + (bEnd - splitMs) * it / maxOf(1, n) }
                stop.mfa = true
                added.add(stop)
            }
        }
        val unit =if (shortFrames.isEmpty()) 10.0 else shortFrames.sorted().let {
            if (it.size % 2 == 1) it[it.size / 2].toDouble() else (it[it.size / 2 - 1] + it[it.size / 2]) / 2.0 }
        for ((m, f) in pending) m.harakat = f / unit
        onProgress(1f)
        return Stats(runs.size, aligned, (unit * 10).toLong(), System.currentTimeMillis() - t0, added)
    }

    /** Start of each letter group of the QPC word from the MFA phones (silent letters light with the next one). */
    private fun letters(text: String, groups: IntArray, ps: List<PhoneSeg>, start: Long, end: Long, ms: (Int) -> Long): LongArray {
        val cons = ps.filter { it.sym.trimEnd('+') !in listOf("َ", "ُ", "ِ", "ۜ", "۪", "ڇ") }
        val out = LongArray(groups.size) { -1L }
        var c = 0; var p = 0
        for (g in groups.indices) {
            val part = text.substring(c, minOf(text.length, c + groups[g])); c += groups[g]
            val base = part.firstOrNull { !WordMatcher.isMark(it) } ?: part.firstOrNull() ?: continue
            val want = SOUNDS[base] ?: base.toString()
            for (q in p until minOf(cons.size, p + 3)) {
                if (cons[q].sym.trimEnd('+').firstOrNull()?.let { it in want } == true) { out[g] = ms(cons[q].start); p = q + 1; break }
            }
        }
        var next = end
        for (g in groups.indices.reversed()) if (out[g] < 0) out[g] = next else next = out[g]
        if (groups.isNotEmpty()) out[0] = start
        for (g in 1 until out.size) if (out[g] < out[g - 1]) out[g] = out[g - 1]
        return out
    }
}
