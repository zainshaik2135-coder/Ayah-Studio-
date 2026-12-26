package com.ayahstudio.aligner

/**
 * Words Nano left out while the reciter went straight on ("... وما [تهوى] الأنفس"): in 22 hours of whole surahs 1 word in 1,000. Heard
 * again alone, with two words on each side, it writes 39 of 47. A word is added only when Nano itself writes it now, between or
 * beside the same neighbours; a word the reciter really skipped stays out (practice recordings).
 */
object Skipped {
    private const val MOST = 3         // more missing words = the reciter jumped
    private const val AROUND = 2; private const val EDGE_MS = 200L; private const val LONGEST_MS = 30000L
    private const val SPOTS = 40       // per recording; each costs about a second on a PC
    private const val NEAR = 0.34      // letter distance of a missing word; neighbours WordMatcher.BAD

    /** [hear] = what Nano writes for from..to ms, in ms of the recording. Returns [words] itself when nothing was added. */
    fun fill(words: List<NanoWord>, passes: List<List<WordMatcher.Pair2>>, ref: Reference, hear: (Long, Long) -> List<NanoWord>): List<NanoWord> {
        val r = { k: Int -> WordMatcher.skeleton(ref.words[k].text) }
        val ps = passes.flatten().filter { it.d <= WordMatcher.BAD }
        val out = words.toMutableList(); var spots = 0; var moved = 0; var added = false
        for ((p, q) in ps.zipWithNext()) {
            if (q.h1 <= p.h2) continue
            val gone = (p.r2 + 1 until q.r1).filter { r(it).isNotEmpty() }  // ۞ and ۩ are not recited
            if (gone.isEmpty() || gone.size > MOST || spots == SPOTS) continue
            val from = maxOf(0L, words[maxOf(0, p.h1 - AROUND)].startMs - EDGE_MS); val to = minOf(from + LONGEST_MS, words[minOf(words.lastIndex, q.h2 + AROUND)].endMs + EDGE_MS)
            if (words[q.h1].endMs > to) continue
            spots++
            val h = WordMatcher.joinLetters(hear(from, to)); val s = h.map { WordMatcher.skeleton(it.text).filter { c -> c.isLetter() } }
            val a = words[p.h2]; val b = words[q.h1]
            fun fits(i: Int): Boolean {
                if (gone.indices.any { k -> WordMatcher.distance(s[i + k], r(gone[k])) > (if (r(gone[k]).length <= 2) 0.0 else NEAR) }) return false
                val before = i > 0 && WordMatcher.distance(s[i - 1], r(p.r2)) <= WordMatcher.BAD
                val after = i + gone.size < s.size && WordMatcher.distance(s[i + gone.size], r(q.r1)) <= WordMatcher.BAD
                if (if (gone.all { r(it).length <= 2 }) !(before && after) else !(before || after)) return false
                return h[i].startMs > a.startMs && h[i + gone.size - 1].endMs < b.endMs && h[i].startMs < b.startMs + LONGEST_MS
            }
            val i = (0..h.size - gone.size).firstOrNull(::fits) ?: continue
            val new = h.subList(i, i + gone.size); val ia = p.h2 + moved; val ib = q.h1 + moved
            // what stood between them was Nano's failed try at these words
            val left = NanoWord(a.text, out[ia].startMs, minOf(a.endMs, new.first().startMs)); val right = NanoWord(b.text, maxOf(b.startMs, new.last().endMs), b.endMs)
            for (k in ib downTo ia) out.removeAt(k)
            out.addAll(ia, listOf(left) + new + right); moved += new.size + 1 - (ib - ia); added = true
        }
        return if (added) out else words
    }
}

/**
 * Words Nano does not write even when it hears the spot again, because they melt into their neighbour ("أن منّ" = ammanna, "أطعنا الله"
 * written أطعناه): MFA decides from the sound. It is laid over the spot with and without the word; the word counts only when it makes the
 * sound far more likely. Measured (Tools/nano-checker/linux/Gone.kt): between two words 15 of 17 that professional reciters read, none
 * that learners left out; at a stop 197 of 276 read, 0 of 69 not read. (Without that comparison MFA found a "stop word" every time.)
 */
object ByEar {
    private const val GAP_GAIN = 200.0; private const val STOP_GAIN = 300.0  // log-likelihood over the whole spot
    private const val MOST = 3; private const val LONGEST_MS = 12000L; private const val STOP_MS = 300L

    /** Returns [words] itself when nothing was added. */
    fun fill(words: List<NanoWord>, passes: List<List<WordMatcher.Pair2>>, ref: Reference, wave: FloatArray, level: Level, model: () -> MfaAligner): List<NanoWord> {
        val ps = passes.map { p -> p.filter { it.d <= WordMatcher.BAD } }.filter { it.isNotEmpty() }
        var mfa: MfaAligner? = null; var mf = FloatArray(0); var nT = 0; var cm = DoubleArray(0)
        class New(val h1: Int, val h2: Int, val words: List<NanoWord>)
        val new = ArrayList<New>()

        /** Quran words of [ks] (the ones in [gone] are in doubt) over fromMs..toMs -> the times of the doubtful ones. */
        fun read(ks: List<Int>, gone: List<Int>, fromMs: Long, toMs: Long, least: Double): List<NanoWord>? {
            if (toMs - fromMs !in 200L..LONGEST_MS || ks.any { ref.words[it].ayah < 1 }) return null
            val a = mfa ?: model().also { mfa = it; val (x, n) = it.mfcc(wave); mf = x; nT = n; cm = it.cmvnMean(x, n) }
            var last = -1 to -1
            val said = ks.map { k ->
                val w = ref.words[k]; val key = w.surah * 1000 + w.ayah; val (mw, map) = a.ayahs[key] ?: return null; val i = map.getOrNull(w.word) ?: return null
                if (last == key to i) return null  // two Quran words, one word of MFA: not told apart
                last = key to i; mw[i]
            }
            val f0 = (fromMs / 10).toInt(); val f1 = minOf(nT, (toMs / 10).toInt())
            val less = a.align(mf, f0, f1, cm, ks.indices.filter { ks[it] !in gone }.map { said[it] }) ?: return null
            val full = a.align(mf, f0, f1, cm, said) ?: return null
            if ((full.llPerFrame - less.llPerFrame) * (f1 - f0) < least) return null
            return gone.map { k -> val s = full.segs.filter { it.word == ks.indexOf(k) }; if (s.isEmpty()) return null; NanoWord(ref.words[k].text, fromMs + s.first().start * 10L, fromMs + s.last().end * 10L) }
        }

        fun spoken(k: Int) = WordMatcher.skeleton(ref.words[k].text).isNotEmpty()  // not ۞ ۩
        val all = ps.flatten()
        for ((p, q) in all.zipWithNext()) {
            if (q.h1 <= p.h2) continue
            val gone = (p.r2 + 1 until q.r1).filter(::spoken)
            if (gone.size in 1..MOST) read(listOf(p.r2) + gone + q.r1, gone, words[p.h2].startMs, words[q.h1].endMs, GAP_GAIN)?.let { new.add(New(p.h2, q.h1, it)) }
        }
        for ((n, pass) in ps.withIndex()) {  // the word a reciter stopped on, before going back
            val p = pass.last(); val q = ps.getOrNull(n + 1)?.first()
            if (q != null && (q.h1 <= p.h2 || q.r1 > p.r2 + 1)) continue
            val b = (p.r2 + 1..minOf(p.r2 + 2, ref.words.lastIndex)).firstOrNull(::spoken) ?: continue
            if (ref.words[b].ayah != ref.words[p.r2].ayah || q?.r1 == b) continue
            val from = words[p.h2].startMs; val next = if (q != null) words[q.h1].startMs else wave.size / 16L
            val end = level.voicedUntil(words[p.h2].endMs, minOf(next, from + LONGEST_MS - 200))
            if (next - words[p.h2].endMs < STOP_MS) continue
            read(listOf(p.r2, b), listOf(b), from, minOf(next, end + 100), STOP_GAIN)?.let { new.add(New(p.h2, q?.h1 ?: words.size, it)) }
        }
        if (new.isEmpty()) return words
        val out = words.toMutableList()
        for (x in new.sortedByDescending { it.h1 }) {  // what Nano wrote between the two was its failed try at these words
            val a = out[x.h1]; if (x.h2 < words.size) { val c = out[x.h2]; out[x.h2] = NanoWord(c.text, maxOf(c.startMs, minOf(x.words.last().endMs, c.endMs - 50)), c.endMs) }
            for (k in x.h2 - 1 downTo x.h1 + 1) out.removeAt(k)
            val f = x.words.first(); val cut = maxOf(f.startMs, minOf(a.startMs + 150, (a.startMs + f.endMs) / 2))  // Nano starts a word late now and then: it keeps some time
            out[x.h1] = NanoWord(a.text, a.startMs, cut); out.addAll(x.h1 + 1, listOf(NanoWord(f.text, cut, f.endMs)) + x.words.drop(1))
        }
        return out
    }
}
