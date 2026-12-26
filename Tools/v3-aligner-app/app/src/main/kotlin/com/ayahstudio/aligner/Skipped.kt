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
