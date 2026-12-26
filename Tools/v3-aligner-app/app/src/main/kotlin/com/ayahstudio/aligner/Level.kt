package com.ayahstudio.aligner

import kotlin.math.log10

/**
 * Where the reciter stops, from the audio level alone (port of run_v3.quiet_mask / merge_held / pause_before /
 * voiced_until). Reverb and background music never go silent, so "quiet" is judged against the recitation
 * around each moment as well as against the whole file.
 */
class Level(wave: FloatArray) {
    companion object {
        const val FRAME_MS = 20L
        private const val TAIL_MS = 60L
        var PAUSE_DB = 22.0        // below the file's loud-speech level
        var DIP_DB = 5.0           // below the loud level of the surrounding +-1.5 s
        const val DIP_CONTEXT_FRAMES = 75
        var PAUSE_MIN_MS = 200L    // this much quiet between two heard sounds = a stop (restarting is normal)
        private const val HELD_DB = 24.0           // 20 cut the hum of a final ن or م (102:6 ٱلۡجَحِيمۡ): ends > 0.3 s early 12.5 -> 4.6%. A fading held vowel counts as voice down to here below the loud level
        private const val HELD_RANGE = 0.35        // or to this part of the way up from the background, whichever is higher
        private const val CLEAR_DB = 26.0          // loud level this far above the background = silence can be told from voice
        private const val HELD_GAP_FRAMES = 6      // a dip up to 120 ms (a stop letter) does not end the voice
        private const val VOWEL_CHARS = "اوۥۦيَُِ"
    }

    val quiet: BooleanArray
    /** Voice still sounding, for word ends. [quiet] calls a fading held vowel silent (5 dB dip): captions left up to 1 s too early. */
    private val held: BooleanArray

    init {
        val hop = (FRAME_MS * AudioDecoder.RATE / 1000).toInt()
        val n = wave.size / hop
        val raw = DoubleArray(n) { f ->
            var s = 0.0
            for (k in f * hop until (f + 1) * hop) s += wave[k].toDouble() * wave[k]
            10 * log10(s / hop + 1e-12)
        }
        val db = DoubleArray(n) { f ->
            var s = 0.0; var c = 0
            for (k in maxOf(0, f - 2)..minOf(n - 1, f + 2)) { s += raw[k]; c++ }
            s / c
        }
        val p90 = percentile(db.copyOf(), 90.0)
        val step = 5
        val grid = DoubleArray((n + step - 1) / step) { g ->
            val i = g * step
            percentile(db.copyOfRange(maxOf(0, i - DIP_CONTEXT_FRAMES), minOf(n, i + DIP_CONTEXT_FRAMES + 1)), 80.0)
        }
        val floor = percentile(db.copyOf(), 5.0)
        val hold = maxOf(p90 - HELD_DB, floor + HELD_RANGE * (p90 - floor))
        quiet = BooleanArray(n) { f -> db[f] < p90 - PAUSE_DB || db[f] < grid[f / step] - DIP_DB }
        held = BooleanArray(n) { f -> if (p90 - floor >= CLEAR_DB) db[f] >= hold else !quiet[f] }
    }

    /** numpy's default (linear) percentile. Sorts [v]. */
    private fun percentile(v: DoubleArray, q: Double): Double {
        if (v.isEmpty()) return 0.0
        v.sort()
        val pos = q / 100.0 * (v.size - 1)
        val lo = pos.toInt(); val hi = minOf(lo + 1, v.size - 1)
        return v[lo] + (v[hi] - v[lo]) * (pos - lo)
    }

    fun quietMs(a: Long, b: Long): Long {
        val i = maxOf(0L, a / FRAME_MS).toInt(); val j = minOf(quiet.size.toLong(), b / FRAME_MS).toInt()
        var c = 0
        for (k in i until j) if (quiet[k]) c++
        return c * FRAME_MS
    }

    /** From time t, when the voice stops (first quiet frame), at most limit: a held madd keeps sounding. */
    fun voicedUntil(t: Long, limit: Long): Long {
        var i = maxOf(0L, t / FRAME_MS).toInt(); val j = minOf(quiet.size.toLong(), limit / FRAME_MS).toInt()
        var last = i
        while (i < j && i - last <= HELD_GAP_FRAMES) { if (held[i]) last = i + 1; i++ }
        return maxOf(t, minOf(limit, last * FRAME_MS))
    }

    /** The end of a word that runs on into silence, moved back to where the voice went; a word in soft voice keeps its end. */
    fun trimmed(start: Long, end: Long): Long {
        val a = (start / FRAME_MS).toInt(); var i = minOf(held.size, (end / FRAME_MS).toInt())
        while (i > a && !held[i - 1]) i--
        val e = i * FRAME_MS + TAIL_MS
        return if (end - e >= PAUSE_MIN_MS && e - start >= 200) e else end
    }

    /** A long madd is marked twice by CTC (start and end): two same-vowel units with no stop between = one. */
    fun mergeHeld(heard: List<Heard>, tokens: List<String>): List<Heard> {
        fun vowel(t: String) = t.isNotEmpty() && t.all { it in VOWEL_CHARS }
        fun letter(t: String) = t.trim('َ', 'ُ', 'ِ').take(1)
        val out = ArrayList<Heard>()
        for (h in heard) {
            val p = out.lastOrNull()
            if (p != null && vowel(tokens[p.id]) && vowel(tokens[h.id]) && letter(tokens[p.id]) == letter(tokens[h.id]) &&
                quietMs(p.endMs, h.startMs) < PAUSE_MIN_MS) {
                p.endMs = maxOf(p.endMs, h.endMs); continue
            }
            out.add(h.copy())
        }
        return mergeGhunna(out, tokens, pauseBefore(out))
    }

    /** A mushaddad nun/meem (ghunna) is heard as a held nasal with no vowel (ننن) then its release (نَ): with no
     *  stop between they are one sound, the reference's ننننَ (port of run_v3.merge_ghunna; phone: إِنَّ lost). */
    fun mergeGhunna(heard: List<Heard>, tokens: List<String>, gapsMs: LongArray): List<Heard> {
        val ids = HashMap<String, Int>().also { m -> tokens.forEachIndexed { i, t -> m.putIfAbsent(t, i) } }
        val out = ArrayList<Heard>()
        for ((k, h) in heard.withIndex()) {
            val p = out.lastOrNull()
            if (p != null && gapsMs[k] < PAUSE_MIN_MS) {
                val a = tokens[p.id]; val b = tokens[h.id]
                val hb = b.filter { it !in "َُِ" }
                if (a.length >= 2 && a.toSet().size == 1 && a[0] in "نم" && hb.isNotEmpty() && hb.toSet() == setOf(a[0]) &&
                    hb.length < b.length) {
                    val m = listOf(4, 3, 2).firstNotNullOfOrNull { n -> ids[a[0].toString().repeat(n) + b.substring(hb.length)] }
                    if (m != null) { out[out.size - 1] = p.copy(id = m, endMs = maxOf(p.endMs, h.endMs)); continue }
                }
            }
            out.add(h.copy())
        }
        return out
    }

    /** Per heard unit: ms the reciter was quiet right before it (a stop: restarting is normal). */
    fun pauseBefore(heard: List<Heard>) = LongArray(heard.size) { i ->
        if (i > 0) quietMs(heard[i - 1].endMs, heard[i].startMs) else 0L
    }
}
