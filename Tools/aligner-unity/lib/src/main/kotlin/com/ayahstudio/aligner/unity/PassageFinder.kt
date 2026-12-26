package com.ayahstudio.aligner.unity

import com.ayahstudio.aligner.NanoWord
import com.ayahstudio.aligner.Quran
import com.ayahstudio.aligner.RefWord
import com.ayahstudio.aligner.Reference
import com.ayahstudio.aligner.WordMatcher

/** Consecutive ayahs of one surah that the recording recites. */
data class AyahRange(val surah: Int, val from: Int, val to: Int)

/**
 * Which ayahs does this recording recite? The test app was told; here nobody is asked. Runs of 3 (or 2) written words
 * are looked up in the whole Quran; each votes for the surah the rest of the recording votes for, so a phrase shared
 * by many surahs never decides. No clear answer = empty list (the caller asks the user), never a guess.
 */
class PassageFinder(private val quran: Quran) {
    private class Slot(val surah: Int, val ayah: Int)
    private class Hit(val i: Int, val weight: Double, val at: IntArray)

    private val slots = ArrayList<Slot>()
    private val skel = ArrayList<String>()
    private val three = HashMap<String, MutableList<Int>>()
    private val two = HashMap<String, MutableList<Int>>()

    init {
        for (s in quran.surahs) s.ayahs.forEachIndexed { a, words ->
            for (w in words) { slots.add(Slot(s.number, a + 1)); skel.add(WordMatcher.skeleton(w)) }
        }
        for (p in skel.indices) {
            if (p + 1 < skel.size) two.getOrPut(skel[p] + " " + skel[p + 1]) { ArrayList(2) }.add(p)
            if (p + 2 < skel.size) three.getOrPut(skel[p] + " " + skel[p + 1] + " " + skel[p + 2]) { ArrayList(2) }.add(p)
        }
    }

    private val sounds by lazy { SoundFinder(quran) }

    /** Words as they stand in the Quran first; short or misheard clips by their sound (SoundFinder). */
    fun find(words: List<NanoWord>): List<AyahRange> =
        exact(words).ifEmpty { listOfNotNull(sounds.find(spoken(words.map { it.text }))) }

    fun exact(words: List<NanoWord>): List<AyahRange> {
        val h = words.map { WordMatcher.skeleton(it.text) }
        val opener = openers(h); WordMatcher.prayer(words).forEachIndexed { i, p -> if (p) opener[i] = true }
        val hits = ArrayList<Hit>()
        for (i in 0 until h.size - 1) {
            if (opener[i] || opener[i + 1]) continue
            val t = if (i + 2 < h.size && !opener[i + 2]) three[h[i] + " " + h[i + 1] + " " + h[i + 2]] else null
            if (t != null) { hits.add(Hit(i, 1.0, t.toIntArray())); continue }
            val d = two[h[i] + " " + h[i + 1]] ?: continue
            if (d.size <= MAX_PAIR_PLACES) hits.add(Hit(i, 0.5, d.toIntArray()))
        }
        if (hits.isEmpty()) return emptyList()
        // two words that happen to stand in the Quran in a longer clip ("إن شاء الحق هو الأبطال", 108:3) say nothing yet
        val used = BooleanArray(h.size); for (x in hits) for (k in x.i..x.i + if (x.weight < 1) 1 else 2) used[k] = true
        val spoken = opener.count { !it }
        if (hits.sumOf { it.weight } < 2 && (2 * used.count { it } < spoken || spoken >= 4 && hits.none { it.weight == 1.0 })) return emptyList()

        // how much each surah explains; a hit found in k surahs is worth 1/k to each
        val score = DoubleArray(115)
        for (x in hits) { val s = x.at.map { slots[it].surah }.toSet(); for (k in s) score[k] += x.weight / s.size }
        val mine = hits.groupBy { x -> x.at.map { slots[it].surah }.distinct().maxByOrNull { score[it] }!! }
        val total = mine.values.sumOf { v -> v.sumOf { it.weight } }
        val heard = opener.count { !it }
        val found = ArrayList<Pair<Int, AyahRange>>()  // first word index, range
        for ((surah, list) in mine) {
            val w = list.sumOf { it.weight }
            if (solidRun(surah, list) < MIN_RUN) {
                if (w < MIN_VOTES && w < 0.5 * total) continue
                if (w < MIN_SHARE * total || w < maxOf(1.0, MIN_HEARD * heard)) continue
            }
            // the same words stand in another surah too (one short shared ayah): the user must say which
            val rivals = DoubleArray(115)
            for (x in list) for (k in x.at.map { slots[it].surah }.toSet()) rivals[k] += x.weight
            if (rivals.indices.any { it != surah && rivals[it] >= w }) continue
            // extent: places that are the only one in this surah; refrains (55:13) alone never stretch it
            val places = list.mapNotNull { x -> x.at.filter { slots[it].surah == surah }.singleOrNull()?.let { x.i to it } }
                .ifEmpty { list.flatMap { x -> x.at.filter { slots[it].surah == surah }.map { x.i to it } } }
                .sortedBy { it.second }
            var group = ArrayList<Pair<Int, Int>>()
            val groups = arrayListOf(group)
            for (p in places) {
                if (group.isNotEmpty() && p.second - group.last().second > GROUP_GAP) { group = ArrayList(); groups.add(group) }
                group.add(p)
            }
            val biggest = groups.maxOf { g -> g.map { it.first }.toSet().size }
            for (g in groups) {
                val n = g.map { it.first }.toSet().size
                if (n < biggest && n < MIN_GROUP) continue
                found.add(g.minOf { it.first } to grow(surah, g, h.size))
            }
        }
        // recited order; ranges of one surah that touch become one
        val out = ArrayList<AyahRange>()
        for ((_, r) in found.sortedBy { it.first }) {
            val k = out.indexOfFirst { it.surah == r.surah && r.from <= it.to + 1 && it.from <= r.to + 1 }
            if (k >= 0) out[k] = AyahRange(r.surah, minOf(out[k].from, r.from), maxOf(out[k].to, r.to)) else out.add(r)
        }
        return out
    }

    /** Votes of the longest piece read on in order. A short surah inside a long recording (al-Fatihah in a prayer) is a small
     *  share of its words, but 6 or more words in a row that stand in no surah heard more is no accident. */
    private fun solidRun(surah: Int, list: List<Hit>): Double {
        var best = 0.0; var run = 0.0; var last: Hit? = null; var at = emptyList<Int>()
        for (x in list.sortedBy { it.i }) {
            val here = x.at.filter { slots[it].surah == surah }; val l = last
            val on = if (l == null || x.i - l.i > 4) emptyList() else here.filter { p -> at.any { p - it - (x.i - l.i) in -2..2 && p > it } }
            if (on.isEmpty()) { run = x.weight; at = here } else { run += x.weight; at = on }
            best = maxOf(best, run); last = x
        }
        return best
    }

    /** Room for words the model misheard before the first and after the last recognised place. */
    private fun grow(surah: Int, g: List<Pair<Int, Int>>, heard: Int): AyahRange {
        val lo = g.minByOrNull { it.second }!!; val hi = g.maxByOrNull { it.second }!!
        var p = lo.second
        val low = p - minOf(lo.first, MAX_GROW) - 2
        while (p > 0 && p > low && slots[p - 1].surah == surah) p--
        var q = minOf(slots.size - 1, hi.second + 2)
        while (slots[q].surah != surah) q--
        val high = hi.second + 2 + minOf(heard - hi.first, MAX_GROW) + 2
        while (q + 1 < slots.size && q < high && slots[q + 1].surah == surah) q++
        return AyahRange(surah, slots[p].ayah, slots[q].ayah)
    }

    /** How many words at the beginning are A'udhu / Bismillah. */
    fun openersAtStart(words: List<NanoWord>): Int = openers(words.map { WordMatcher.skeleton(it.text) }).takeWhile { it }.size

    /** The words without A'udhu and Bismillah. */
    fun spoken(words: List<String>): List<String> { val o = openers(words.map(WordMatcher::skeleton)); return words.filterIndexed { i, _ -> !o[i] } }

    /** A'udhu and Bismillah are recited before any surah: they never vote for 1:1 or 27:30. */
    private fun openers(h: List<String>): BooleanArray {
        val out = BooleanArray(h.size)
        for (o in listOf(AUDHU.map(WordMatcher::skeleton), quran.surahs[0].ayahs[0].map(WordMatcher::skeleton)))
            for (i in 0..h.size - o.size) {
                var same = 0
                for (k in o.indices) if (WordMatcher.distance(h[i + k], o[k]) <= 0.35) same++
                if (same >= o.size - 1) for (k in o.indices) out[i + k] = true
            }
        return out
    }

    /** [A'udhu][Bismillah] + the ranges in recited order, as the word matcher's reference text. */
    fun reference(ranges: List<AyahRange>): Reference {
        val words = ArrayList<RefWord>(); val groups = ArrayList<IntArray>()
        AUDHU.forEachIndexed { k, t -> words.add(RefWord(0, AUDHU_AYAH, k, t)); groups.add(intArrayOf(t.length)) }
        ranges.forEachIndexed { n, r ->
            if (n == 0 && r.from != 1 && r.surah != 9) {
                val b = quran.reference(1, 1, 1, 1)
                b.words.forEachIndexed { k, w -> words.add(RefWord(r.surah, 0, k, w.text)); groups.add(b.wordGroups[k]) }
            }
            val x = quran.reference(r.surah, r.from, r.surah, r.to)
            words.addAll(x.words); groups.addAll(x.wordGroups)
        }
        // the sound units are only for the two older models; Nano matches words
        return Reference(IntArray(0), IntArray(0), IntArray(0), IntArray(0), BooleanArray(0), words, groups)
    }

    companion object {
        const val AUDHU_AYAH = -1
        val AUDHU = listOf("أَعُوذُ", "بِٱللَّهِ", "مِنَ", "ٱلشَّيۡطَٰنِ", "ٱلرَّجِيمِ")
        private const val MAX_PAIR_PLACES = 12
        private const val MIN_VOTES = 3.0
        private const val MIN_SHARE = 0.08
        private const val MIN_HEARD = 0.1   // of the words written: speech that is not Quran shares a pair here and there
        private const val MIN_RUN = 4.0
        private const val MIN_GROUP = 3
        private const val GROUP_GAP = 120
        private const val MAX_GROW = 12
    }
}
