package com.ayahstudio.aligner

/** One heard sound unit (a v3 token id, whichever model heard it), times in ms. */
data class Heard(val id: Int, val startMs: Long, var endMs: Long, val prob: Float)

/**
 * A speech model that hears v3 tokens with times. Both ASR-2.0 (V3Model) and Tajweed-v2 (TajweedModel) give
 * the same token ids, so the word map, the matcher and the display do not care which one ran.
 */
abstract class HearingModel : AutoCloseable {
    abstract val label: String

    /** wave 16 kHz -> heard units, one pass. */
    abstract fun recognize(wave: FloatArray, onProgress: (String, Float) -> Unit): List<Heard>

    /**
     * Full pass, then every gap >= HOLE_MS between heard units is played to the model again on its own (fresh
     * state) and what it hears inside the gap is added: after a long held note a model can stay silent through
     * the next words (port of run_v3.recover_holes).
     */
    fun hear(wave: FloatArray, onProgress: (String, Float) -> Unit): List<Heard> {
        val heard = recognize(wave, onProgress)
        val rate = AudioDecoder.RATE
        val durMs = wave.size * 1000L / rate
        val starts = ArrayList<Long>(); val ends = ArrayList<Long>()
        starts.add(-1000); ends.add(0)
        for (h in heard) { starts.add(h.startMs); ends.add(h.endMs) }
        starts.add(durMs); ends.add(durMs)
        val gaps = (0 until starts.size - 1).filter { starts[it + 1] - ends[it] >= HOLE_MS }
        val added = ArrayList<Heard>()
        gaps.forEachIndexed { n, k ->
            val gapLo = ends[k]; val gapHi = starts[k + 1]
            val b = minOf(durMs, gapHi + WINDOW_AFTER_MS)
            // several lead-ins, the one hearing the most inside the gap wins: a long lead gives a fresh start
            // context, but when it holds the first reading of a repeat the model skips the second one
            var best = emptyList<Heard>()
            for (lead in LEADS_MS) {
                val a = maxOf(0L, gapLo - lead)
                if (b - a < 1000) continue
                val piece = wave.copyOfRange((a * rate / 1000).toInt(), (b * rate / 1000).toInt().coerceAtMost(wave.size))
                val got = recognize(piece) { _, _ -> }.mapNotNull { h ->
                    val st = h.startMs + a
                    if (st in gapLo until gapHi) Heard(h.id, st, h.endMs + a, h.prob) else null
                }
                if (got.size > best.size) best = got
            }
            added.addAll(best)
            onProgress("Re-hearing quiet stretches", (n + 1f) / gaps.size)
        }
        val merged = (heard + added).sortedBy { it.startMs }
        val out = ArrayList<Heard>()
        for (h in merged) {
            val last = out.lastOrNull()
            if (last != null && last.id == h.id && h.startMs - last.endMs < DEDUPE_MS) {
                last.endMs = maxOf(last.endMs, h.endMs); continue
            }
            out.add(h)
        }
        return out
    }

    // 0.8 s: on some 40 ms frame offsets ASR-2.0 hears only one stray sound a second through a whole repeated
    // word (Furqan 25:28 on the phone), so no gap reached 1.2 s and the repeat was never heard again
    private val HOLE_MS = 800L
    private val LEADS_MS = longArrayOf(3000L, 1000L, 300L)
    private val WINDOW_AFTER_MS = 300L
    private val DEDUPE_MS = 300L
}
