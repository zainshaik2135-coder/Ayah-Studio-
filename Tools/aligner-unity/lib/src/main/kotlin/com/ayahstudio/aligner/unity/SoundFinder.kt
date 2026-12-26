package com.ayahstudio.aligner.unity

import com.ayahstudio.aligner.Quran
import com.ayahstudio.aligner.WordMatcher

/**
 * Second look for PassageFinder when no two or three written words stand in the Quran as they are: short clips and
 * reciters with an accent (Nano: "إن شعريك هو الأبطار" = 108:3). All letters written are laid over all letters of the Quran
 * at the lowest cost, letters that sound alike costing less. An answer needs a close fit AND a clear lead over the
 * next best place that reads differently; otherwise none, never a guess.
 */
class SoundFinder(quran: Quran) {
    /** cost = letters wrong; next = cost of the best place with other words; whole = exactly complete ayahs. */
    class Place(val range: AyahRange, val letters: Int, val cost: Double, val next: Double, val whole: Boolean)

    private class Ayah(val surah: Int, val number: Int, val start: Int)
    private val ayahs = ArrayList<Ayah>()
    private val text: ByteArray
    private val ayahAt: IntArray

    init {
        val b = StringBuilder(); val at = ArrayList<Int>()
        for (s in quran.surahs) s.ayahs.forEachIndexed { a, words ->
            ayahs.add(Ayah(s.number, a + 1, b.length))
            for (w in words) for (c in sound(w)) { b.append(c); at.add(ayahs.size - 1) }
        }
        text = ByteArray(b.length) { code(b[it]) }; ayahAt = at.toIntArray()
    }

    fun place(written: List<String>): Place? {
        val h = written.joinToString("") { sound(it) }.take(MAX_LETTERS)
        if (h.length < 3) return null
        val n = text.size
        var prev = FloatArray(n + 1); var cur = FloatArray(n + 1)
        var ps = IntArray(n + 1) { it }; var cs = IntArray(n + 1)
        for (x in h) {
            val row = SUB[code(x).toInt()]
            cur[0] = prev[0] + GAP; cs[0] = 0
            for (j in 1..n) {
                var c = prev[j - 1] + row[text[j - 1].toInt()]; var s = ps[j - 1]
                if (prev[j] + GAP < c) { c = prev[j] + GAP; s = ps[j] }
                if (cur[j - 1] + GAP < c) { c = cur[j - 1] + GAP; s = cs[j - 1] }
                cur[j] = c; cs[j] = s
            }
            val t = prev; prev = cur; cur = t
            val u = ps; ps = cs; cs = u
        }
        // letters of a begun or unfinished ayah cost a little: of places that fit alike, the complete ayah is the one meant
        fun edge(s: Int, e: Int): Double {
            val a = ayahs[ayahAt[s]].start; val z = ayahAt[e - 1].let { if (it + 1 < ayahs.size) ayahs[it + 1].start else n }
            return (if (s == a) 0.0 else EDGE) + (if (e == z) 0.0 else EDGE)
        }
        var best = -1; var bc = Double.MAX_VALUE
        for (e in 1..n) if (prev[e] < bc + 1 && ps[e] < e) { val c = prev[e] + edge(ps[e], e); if (c < bc) { bc = c; best = e } }
        if (best < 0) return null
        val a = ps[best]; val len = best - a; val whole = edge(a, best) == 0.0
        var next = openers.minOf { plain(h, it) }  // a misheard A'udhu is no 16:98
        // the same words elsewhere are no rival, nor is what overlaps them
        val twins = arrayListOf(a to best)
        for (e in len..n) if (e != best && ps[e] == e - len && prev[e] == prev[best] && (0 until len).all { text[e - len + it] == text[a + it] }) twins.add(e - len to e)
        val taken = BooleanArray(n + 1); for ((x, y) in twins) for (k in x until y) taken[k] = true
        val before = IntArray(n + 1); for (k in 0 until n) before[k + 1] = before[k] + if (taken[k]) 1 else 0
        for (e in 1..n) if (prev[e] < next && ps[e] < e && before[e] == before[ps[e]]) next = minOf(next, prev[e] + edge(ps[e], e))
        val f = ayahs[ayahAt[a]]; val l = ayahs[ayahAt[best - 1]]
        if (f.surah != l.surah) return null
        if (twins.size > 1 && !whole) return null  // part of an ayah that stands in others too
        if (twins.any { (x, y) -> ayahs[ayahAt[x]].surah != f.surah && edge(x, y) == 0.0 }) return null  // a whole ayah of two surahs: the user must say which
        // "Allahu la ilaha illa huwa alhayyu alqayyum" is all of 3:2 and the beginning of 2:255: nobody recites 3:2 alone
        val range = if (f.surah == 3 && f.number == 2 && l.number == 2) AyahRange(2, 255, 255) else AyahRange(f.surah, f.number, l.number)
        return Place(range, h.length, prev[best].toDouble(), next, whole)
    }

    private val openers = listOf(PassageFinder.AUDHU, quran.surahs[0].ayahs[0], PassageFinder.AUDHU + quran.surahs[0].ayahs[0]).map { o -> o.joinToString("") { sound(it) } }


    fun find(written: List<String>): AyahRange? = place(written)?.takeIf { sure(it) }?.range

    companion object {
        /** Letters wrong between two texts, letters that sound alike costing less. */
        fun plain(a: String, b: String): Double {
        var p = DoubleArray(b.length + 1) { it.toDouble() * GAP }
        for (x in a) {
            val c = DoubleArray(b.length + 1); c[0] = p[0] + GAP
            for (j in 1..b.length) c[j] = minOf(p[j - 1] + SUB[code(x).toInt()][code(b[j - 1]).toInt()], p[j] + GAP, c[j - 1] + GAP)
            p = c
        }
        return p[b.length]
        }

        private const val MAX_LETTERS = 240
        private const val GAP = 1f
        private const val EDGE = 0.4
        /** The worse the fit, the clearer the lead must be. Tuned on 243 clips the exact finder left (holdout never looked at) and on
         *  random Quran words: of short, badly heard clips a thin lead was wrong as often as right. */
        fun sure(p: Place): Boolean {
            if (p.cost == 0.0 && p.whole) return true
            val bad = p.cost / p.letters; val lead = p.next - p.cost
            return bad <= 0.55 && lead >= maxOf(0.08 * p.letters, 1 + 4 * bad + (if (p.letters < 12) 0.4 else 0.0) + (if (bad > 0.4) 1.4 else 0.0))
        }

        private const val LETTERS = "ءبتثجحخدذرزسشصضطظعغفقكلمنهوي"
        /** Letters as they sound: every hamza seat one letter, ta marbuta = ه, alifs and marks dropped. */
        fun sound(w: String): String = WordMatcher.skeleton(w).filter { it in LETTERS }
        private fun code(c: Char) = LETTERS.indexOf(c).toByte()
        private val LIKE = listOf("تطد" to 0.5f, "سصثز" to 0.5f, "حهخ" to 0.5f, "قكغخ" to 0.5f, "ذظضزد" to 0.5f, "ءعه" to 0.5f, "نم" to 0.7f, "شسج" to 0.7f, "وي" to 0.7f, "بف" to 0.7f, "لرن" to 0.8f)
        private val SUB = Array(LETTERS.length) { a -> FloatArray(LETTERS.length) { b ->
            if (a == b) 0f else LIKE.filter { LETTERS[a] in it.first && LETTERS[b] in it.first }.minOfOrNull { it.second } ?: 1f } }
    }
}
