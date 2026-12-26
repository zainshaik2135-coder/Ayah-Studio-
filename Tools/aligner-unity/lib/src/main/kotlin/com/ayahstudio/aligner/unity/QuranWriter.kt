package com.ayahstudio.aligner.unity

import com.ayahstudio.aligner.NanoModel
import com.ayahstudio.aligner.NanoWord
import com.ayahstudio.aligner.Quran

/**
 * The last try for a short recording whose ayahs PassageFinder could not tell (an accent: "سراجل الدين أن أمتى أليهم" for
 * صراط الذين أنعمت عليهم): Nano writes it again with only the Quran allowed. The right ayah costs far less than any other;
 * when it does not, there is no answer. [plain] = quran-plain.txt, one ayah a line.
 */
class QuranWriter(private val quran: Quran, private val plain: List<String>) {
    /** [words] replace what Nano wrote for the matcher (openers + the words of the Quran, timed). */
    class Found(val range: AyahRange, val words: List<NanoWord>)

    fun find(nano: NanoModel, wave: FloatArray, heard: List<NanoWord>, finder: PassageFinder): Found? {
        if (wave.size > MAX_S * RATE) return null
        val n = finder.openersAtStart(heard)
        if (n > 0 && n == heard.size) return null  // nothing after A'udhu / Bismillah
        val from = if (n > 0) maxOf(0L, heard[n - 1].endMs - 50) else 0L
        val part = wave.copyOfRange((from * RATE / 1000).toInt().coerceAtMost(wave.size), wave.size)
        val (all, _) = nano.quranOnly(part, plain)
        val best = all.firstOrNull() ?: return null
        val next = all.drop(1).firstOrNull { plain[it.start] != plain[best.start] }?.cost ?: Double.MAX_VALUE
        if (best.cost > MAX_COST || next - best.cost < MIN_LEAD || ' ' !in best.text) return null
        // two words of a longer clip are no answer (a talk with "salamun alaykum" in it)
        val first = heard.drop(n).joinToString("") { SoundFinder.sound(it.text) }; val now = best.text.split(' ').joinToString("") { SoundFinder.sound(it) }
        if (first.isEmpty() || now.length < first.length / 2 || SoundFinder.plain(first, now) > MAX_OTHER * maxOf(first.length, now.length)) return null
        var a = best.start; var left = best.text.length
        while (left > plain[a].length + 1 && a + 1 < plain.size) { left -= plain[a].length + 1; a++ }
        val (s, f) = place(best.start); val (t, l) = place(a)
        // the few words many ayahs begin with ("Allahu la ilaha illa") say nothing
        val unfinished = left != plain[a].length; val kursi = s == 2 && f == 255
        if (unfinished && (best.text.count { it == ' ' } < 5 || !kursi && plain.indices.any { it !in best.start..a && best.text in plain[it] })) return null
        val words = nano.timed(part, best.text).map { NanoWord(it.text, it.startMs + from, it.endMs + from) }
        if (words.isEmpty()) return null
        return Found(AyahRange(s, f, if (t == s) l else quran.ayahCount(s)), heard.take(n) + words)
    }

    private fun place(line: Int): Pair<Int, Int> { var k = line; for (s in quran.surahs) { if (k < s.ayahs.size) return s.number to k + 1; k -= s.ayahs.size }; error("line $line") }

    companion object {
        private const val RATE = 16000
        private const val MAX_S = 35
        // 146 short clips: 64 answers under these limits, 63 right
        private const val MAX_OTHER = 0.64  // it must still sound like what Nano wrote by itself: right up to 0.62, wrong from 0.67
        private const val MAX_COST = 1.6; private const val MIN_LEAD = 0.8
    }
}
