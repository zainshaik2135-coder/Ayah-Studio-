package com.ayahstudio.aligner

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import java.io.File
import java.nio.FloatBuffer
import java.nio.LongBuffer
import kotlin.math.exp
import kotlin.math.log10

/**
 * Tajweed-v2 (HisnLabs, Apache-2.0, int8 ONNX 23 MB) as the hearing model (port of
 * Tools/aligner/v3/tajweed_v2.py). It writes the same phonetic script as v3, one symbol per CTC unit, 20 ms
 * frames, at most 30 s per call: long audio is heard in pause-pieces, each with 0.4 s of silence either side
 * like its training clips. The symbols are regrouped into v3's token pieces (greedy longest match, never across
 * a gap > 0.3 s), so the word map and the matcher stay exactly as for ASR-2.0.
 */
class TajweedModel(modelFile: File, tokens: List<String>, threads: Int = 4) : HearingModel() {
    override val label = "Tajweed-v2"
    private val env = OrtEnvironment.getEnvironment()
    private val session: OrtSession
    private val tokId = HashMap<String, Int>()
    private val maxLen: Int

    companion object {
        const val FRAME_MS = 20L
        private const val RATE = 16000
        private const val LEAD = 6400            // 0.4 s of silence either side
        private const val MAX_CALL_MS = 28000L   // Whisper encoder: <= 3000 mel frames per call
        private const val TOKEN_GAP_MS = 300L
        private const val PAD_MS = 250L          // run_v3.PAD_SEC
        private const val PAUSE_DB = 22.0
        private const val PAUSE_FRAMES = 15      // 0.30 s
        private const val MAX_PIECE_MS = 14000L
        // config.json "phonemes": CTC id k (1..42) = PHONEMES[k - 1]; 0 = blank
        val PHONEMES = listOf("ء", "ب", "ت", "ث", "ج", "ح", "خ", "د", "ذ", "ر", "ز", "س", "ش", "ص", "ض", "ط", "ظ",
            "ع", "غ", "ف", "ق", "ك", "ل", "م", "ن", "ه", "و", "ي", "ا", "ۦ", "ۥ", "َ", "ُ", "ِ", "۪", "ـ", "ٲ", "ڇ",
            "ں", "۾", "ۜ", "ؙ")
    }

    /** One heard symbol of the phonetic script. */
    class Sym(val s: String, val startMs: Long, var endMs: Long, val p: Float)

    init {
        val opts = OrtSession.SessionOptions().apply {
            setIntraOpNumThreads(threads)
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
        }
        session = env.createSession(modelFile.absolutePath, opts)
        tokens.forEachIndexed { i, t -> if (t != "<blank>" && t.isNotEmpty()) tokId[t] = i }
        maxLen = tokId.keys.maxOf { it.length }
    }

    /** One call (<= 28 s): greedy symbols of piece, times relative to the piece. */
    private fun symbols(piece: FloatArray): List<Sym> {
        val x = FloatArray(piece.size + 2 * LEAD)
        System.arraycopy(piece, 0, x, LEAD, piece.size)
        val (mel, frames0) = WhisperMel.compute(x)
        val frames = minOf(3000, frames0 / 2 * 2)
        if (frames < 2) return emptyList()
        val input = FloatArray(WhisperMel.MELS * frames)
        for (m in 0 until WhisperMel.MELS) System.arraycopy(mel, m * frames0, input, m * frames, frames)
        val melT = OnnxTensor.createTensor(env, FloatBuffer.wrap(input), longArrayOf(1, WhisperMel.MELS.toLong(), frames.toLong()))
        val riwaya = OnnxTensor.createTensor(env, LongBuffer.wrap(longArrayOf(0)), longArrayOf(1))
        val out = ArrayList<Sym>()
        try {
            session.run(mapOf("mel" to melT, "riwaya" to riwaya)).use { res ->
                val lp = res.get(0) as OnnxTensor
                val shape = (lp.info as TensorInfo).shape
                val n = shape[1].toInt(); val vocab = shape[2].toInt()
                val buf = lp.floatBuffer
                val skip = (LEAD * 1000L / RATE / FRAME_MS).toInt()
                val keep = (piece.size * 1000L / RATE / FRAME_MS).toInt()
                var prev = 0
                for (f in skip until minOf(n, skip + keep)) {
                    var best = 0; var bestV = Float.NEGATIVE_INFINITY
                    val base = f * vocab
                    for (v in 0 until vocab) { val value = buf.get(base + v); if (value > bestV) { bestV = value; best = v } }
                    val t = (f - skip) * FRAME_MS
                    if (best != 0) {
                        if (best != prev) out.add(Sym(PHONEMES[best - 1], t, t + FRAME_MS, exp(bestV)))
                        else out.last().endMs = t + FRAME_MS
                    }
                    prev = best
                }
            }
        } finally {
            melT.close(); riwaya.close()
        }
        return out
    }

    /** Pieces [startMs, endMs) cut at the reciter's pauses (port of run_v3.pauses). */
    private fun pauses(wave: FloatArray): List<LongArray> {
        val hop = 320
        val n = wave.size / hop
        val durMs = wave.size * 1000L / RATE
        if (n == 0) return listOf(longArrayOf(0, durMs))
        val db = DoubleArray(n) { f ->
            var s = 0.0
            for (k in f * hop until (f + 1) * hop) s += wave[k].toDouble() * wave[k]
            10 * log10(s / hop + 1e-12)
        }
        val sorted = db.sortedArray()
        val p90 = run {  // numpy percentile, linear
            val pos = 0.9 * (n - 1); val lo = pos.toInt(); val hi = minOf(n - 1, lo + 1)
            sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
        }
        val quiet = BooleanArray(n) { db[it] < p90 - PAUSE_DB }
        val cuts = ArrayList<Long>()
        var k = 0
        while (k < n) {
            if (quiet[k]) {
                var j = k
                while (j < n && quiet[j]) j++
                if (j - k >= PAUSE_FRAMES && k > 0 && j < n) cuts.add((k + j) * 10L)  // (k+j)/2 * 20 ms
                k = j
            } else k++
        }
        val edges = listOf(0L) + cuts + listOf(durMs)
        val pieces = ArrayList<LongArray>()
        for (e in 0 until edges.size - 1) {
            val stack = ArrayList<LongArray>()
            stack.add(longArrayOf(edges[e], edges[e + 1]))
            while (stack.isNotEmpty()) {
                val (x, y) = stack.removeAt(stack.size - 1)
                if (y - x <= MAX_PIECE_MS) { pieces.add(longArrayOf(x, y)); continue }
                val lo = ((x + 2000) / 20).toInt(); val hi = ((y - 2000) / 20).toInt()
                // quietest 0.2 s (10-frame moving average, numpy "same" alignment)
                var bestI = lo; var bestV = Double.POSITIVE_INFINITY
                for (i in lo until hi) {
                    var s = 0.0
                    for (d in -5 until 5) { val q = i + d; if (q in lo until hi) s += db[q] }
                    val v = s / 10
                    if (v < bestV) { bestV = v; bestI = i }
                }
                val c = bestI * 20L
                stack.add(longArrayOf(c, y)); stack.add(longArrayOf(x, c))
            }
        }
        return pieces.sortedBy { it[0] }
    }

    /** Greedy symbols of audio of any length (tajweed_v2.chars). */
    fun chars(wave: FloatArray, onProgress: (String, Float) -> Unit = { _, _ -> }): List<Sym> {
        val durMs = wave.size * 1000L / RATE
        // (window start, window end, keep from, keep to) in ms
        val spans = if (durMs <= MAX_CALL_MS) listOf(longArrayOf(0, durMs, 0, durMs))
        else pauses(wave).map { (a, b) -> longArrayOf(maxOf(0, a - PAD_MS), minOf(durMs, b + PAD_MS), a, b) }
        val syms = ArrayList<Sym>()
        spans.forEachIndexed { i, (x0, x1, k0, k1) ->
            val piece = wave.copyOfRange((x0 * RATE / 1000).toInt(), (x1 * RATE / 1000).toInt().coerceAtMost(wave.size))
            for (s in symbols(piece)) {
                val st = s.startMs + x0
                if (st in k0 until k1) syms.add(Sym(s.s, st, s.endMs + x0, s.p))
            }
            onProgress("Listening", (i + 1f) / spans.size)
        }
        return syms
    }

    override fun recognize(wave: FloatArray, onProgress: (String, Float) -> Unit): List<Heard> {
        val syms = chars(wave, onProgress)
        // regroup into v3 tokens
        val out = ArrayList<Heard>()
        var i = 0
        while (i < syms.size) {
            var done = false
            for (len in minOf(maxLen, syms.size - i) downTo 1) {
                var joined = true
                for (q in i until i + len - 1) if (syms[q + 1].startMs - syms[q].endMs > TOKEN_GAP_MS) { joined = false; break }
                if (!joined) continue
                val sb = StringBuilder()
                for (q in i until i + len) sb.append(syms[q].s)
                val id = tokId[sb.toString()] ?: continue
                var p = 0f
                for (q in i until i + len) p += syms[q].p
                out.add(Heard(id, syms[i].startMs, syms[i + len - 1].endMs, p / len))
                i += len; done = true
                break
            }
            if (!done) i++  // a symbol v3 has no token for (none expected: same alphabet)
        }
        return out
    }

    override fun close() { session.close() }
}
