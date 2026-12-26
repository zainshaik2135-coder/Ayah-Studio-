package com.ayahstudio.aligner

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.LongBuffer
import java.text.Normalizer
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** One word Cohere Transcribe 2 Nano wrote, timed by its alignment heads. */
class NanoWord(val text: String, val startMs: Long, val endMs: Long)

/**
 * Cohere Transcribe 2 Nano (Apache-2.0) on the phone: our ONNX export (Tools/aligner/cohere/export_nano.py), weight-only
 * quantized (activations stay float: dynamic int8 garbled its output), port of Tools/aligner/cohere/nano_ref.py.
 * Arabic, verbatim. Audio is cut into <= MAX_PIECE_S pieces at the quietest 0.1 s (as the processor does), each is
 * transcribed greedily, and its words are timed: CTC forced alignment of the transcript on the 80 ms head, then the
 * word-boundary head places every start/end within 0.48 s (10 ms steps).
 * Files (pushed with adb into <external files>/models/nano): encoder.onnx, decoder.onnx, nano_config.json,
 * nano_mel.f32, nano_vocab.txt, ctc_vocab.txt, ctc_merges.txt.
 */
class NanoModel(dir: File, threads: Int = 4) : AutoCloseable {
    companion object {
        private const val RATE = 16000
        private const val HOP = 160; private const val NFFT = 512; private const val WIN = 400; private const val MELS = 128
        private const val LOG_GUARD = 5.9604644775390625E-8  // 2^-24
        private const val EPS = 1e-5
        private const val SUB = 8
        private const val WB_WINDOW = 48; private const val WB_PENALTY = 0.05; private const val WB_MIN = 6
        // the processor's own 35 s. Never shorter: 20 s cut Haqqah just before a repeated خذوه فغلوه and Nano, hearing it
        // without context, wrote هدوء فظلوه. 15 recordings: wrong words 64 -> 41, 23% less time. Overlap / text prefix: no better.
        const val MAX_PIECE_S = 35.0
        private const val CTX_S = 5.0
        private const val GAP_VOICE_MS = 2500L  // this much voice with no word = maybe a swallowed repeat
        val FILES = listOf("encoder.onnx", "decoder.onnx", "nano_config.json", "nano_mel.f32", "nano_vocab.txt",
            "ctc_vocab.txt", "ctc_merges.txt")
    }

    private val env = OrtEnvironment.getEnvironment()
    private val enc: OrtSession
    private val dec: OrtSession
    private val promptIds: LongArray
    private val eos: Int
    private val maxTokens: Int
    private val blank: Int
    private val layers: Int; private val kvHeads: Int; private val headDim: Int
    private val mel: FloatArray  // [MELS][257]
    private val pieces = HashMap<Int, String>()
    private val special = HashSet<Int>()
    private val ctcVocab = HashMap<String, Int>()
    private val mergeRank = HashMap<String, Int>()
    private val fft = Fft(NFFT)
    private val window = DoubleArray(NFFT).also { w ->
        val off = (NFFT - WIN) / 2
        for (i in 0 until WIN) w[off + i] = 0.5 - 0.5 * cos(2 * PI * i / (WIN - 1))  // hann, periodic=False
    }

    init {
        val opts = OrtSession.SessionOptions().apply {
            setIntraOpNumThreads(threads)
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
        }
        enc = env.createSession(File(dir, "encoder.onnx").absolutePath, opts)
        dec = env.createSession(File(dir, "decoder.onnx").absolutePath, opts)
        val cfg = JSONObject(File(dir, "nano_config.json").readText())
        val p = cfg.getJSONArray("prompt_ids")
        promptIds = LongArray(p.length()) { p.getLong(it) }
        eos = cfg.getInt("eos_id"); maxTokens = cfg.getInt("max_tokens"); blank = cfg.getInt("ctc_blank")
        layers = cfg.getInt("layers"); kvHeads = cfg.getInt("kv_heads"); headDim = cfg.getInt("head_dim")
        val mb = ByteBuffer.wrap(File(dir, "nano_mel.f32").readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
        mel = FloatArray(mb.remaining()).also { mb.get(it) }
        File(dir, "nano_vocab.txt").forEachLine(Charsets.UTF_8) { line ->
            val a = line.split('\t', limit = 3)
            if (a.size == 3) { val id = a[0].toInt(); pieces[id] = unesc(a[2]); if (a[1] == "1") special.add(id) }
        }
        File(dir, "ctc_vocab.txt").forEachLine(Charsets.UTF_8) { line ->
            val k = line.lastIndexOf('\t'); if (k > 0) ctcVocab[unesc(line.substring(0, k))] = line.substring(k + 1).toInt()
        }
        var r = 0
        File(dir, "ctc_merges.txt").forEachLine(Charsets.UTF_8) { line ->
            val k = line.indexOf('\t'); if (k > 0) mergeRank[unesc(line.substring(0, k)) + "\u0000" + unesc(line.substring(k + 1))] = r++
        }
    }

    private fun unesc(s: String): String {
        if ('\\' !in s) return s
        val sb = StringBuilder(); var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c == '\\' && i + 1 < s.length) {
                sb.append(when (s[i + 1]) { 't' -> '\t'; 'n' -> '\n'; 'r' -> '\r'; else -> s[i + 1] }); i += 2
            } else { sb.append(c); i++ }
        }
        return sb.toString()
    }

    // ------------------------------------------------------------------ features

    /** Normalized log-mel [T][128] (row-major), T = valid frames = samples / 160. */
    fun features(wave: FloatArray): Pair<FloatArray, Int> {
        val n = wave.size
        val x = DoubleArray(n) { if (it == 0) wave[0].toDouble() else wave[it] - 0.97 * wave[it - 1] }
        val nT = n / HOP
        val bins = NFFT / 2 + 1
        val out = FloatArray(nT * MELS)
        val frame = DoubleArray(NFFT); val im = DoubleArray(NFFT); val pw = DoubleArray(bins)
        val m = DoubleArray(nT * MELS)
        for (t in 0 until nT) {
            for (i in 0 until NFFT) {
                val s = t * HOP + i - NFFT / 2  // centered, zero padded
                frame[i] = if (s in 0 until n) x[s] * window[i] else 0.0
            }
            fft.power(frame, im, pw)
            for (b in 0 until MELS) {
                var s = 0.0
                val base = b * bins
                for (k in 0 until bins) { val f = mel[base + k]; if (f != 0f) s += f * pw[k] }
                m[t * MELS + b] = ln(s + LOG_GUARD)
            }
        }
        for (b in 0 until MELS) {
            var mean = 0.0
            for (t in 0 until nT) mean += m[t * MELS + b]
            mean /= max(1, nT)
            var v = 0.0
            for (t in 0 until nT) { val d = m[t * MELS + b] - mean; v += d * d }
            val std = sqrt(v / max(1, nT - 1))
            for (t in 0 until nT) out[t * MELS + b] = ((m[t * MELS + b] - mean) / (std + EPS)).toFloat()
        }
        return out to nT
    }

    /** <= MAX_PIECE_S pieces, cut at the quietest 0.1 s of the last CTX_S seconds (processor._split_audio_chunks_energy). */
    fun splitChunks(wave: FloatArray): List<IntArray> {
        val size = (MAX_PIECE_S * RATE).toInt(); val ctx = (CTX_S * RATE).toInt(); val total = wave.size; val win = 1600
        if (total <= size - ctx) return listOf(intArrayOf(0, total))
        val out = ArrayList<IntArray>()
        var i = 0
        while (i < total) {
            if (i + size >= total) { out.add(intArrayOf(i, total)); break }
            val a = max(i, i + size - ctx); val b = min(i + size, total)
            var cut = (a + b) / 2
            if (b - a > win) {
                var best = Double.MAX_VALUE
                var k = 0
                while (k < b - a - win) {
                    var s = 0.0
                    for (q in a + k until a + k + win) s += wave[q].toDouble() * wave[q]
                    val e = sqrt(s / win)
                    if (e < best) { best = e; cut = a + k }
                    k += win
                }
            }
            cut = max(i + 1, min(cut, total))
            out.add(intArrayOf(i, cut)); i = cut
        }
        return out.filter { it[1] > it[0] }
    }

    // ------------------------------------------------------------------ decoding

    private fun decodeIds(ids: List<Int>): String {
        val sb = StringBuilder(); val bytes = java.io.ByteArrayOutputStream()
        fun flush() { if (bytes.size() > 0) { sb.append(String(bytes.toByteArray(), Charsets.UTF_8)); bytes.reset() } }
        val byteRe = Regex("<0x([0-9A-F]{2})>")
        for (i in ids) {
            if (i in special) continue
            val p = pieces[i] ?: continue
            val m = byteRe.matchEntire(p)
            if (m != null) { bytes.write(m.groupValues[1].toInt(16)); continue }
            flush(); sb.append(p)
        }
        flush()
        return sb.toString().replace('▁', ' ').trim()
    }

    private fun tensor(a: FloatArray, shape: LongArray) = OnnxTensor.createTensor(env, FloatBuffer.wrap(a), shape)

    /** A text of the Quran read into Nano's writing: [cost] = -log probability per written piece, [start] = the ayah it begins with. */
    class Reading(val start: Int, val text: String, val cost: Double)

    private class Beam(val sum: Double, val n: Int, val at: IntArray, val off: Int, val text: String, val next: FloatArray, val run: OrtSession.Result?)

    /** The words of a known text with their times, as [piece] times what it wrote itself. */
    fun timed(wave: FloatArray, text: String): List<NanoWord> {
        val (feats, nT) = features(wave); if (nT < 16) return emptyList()
        return tensor(feats, longArrayOf(1, nT.toLong(), MELS.toLong())).use { fin -> enc.run(mapOf("feats" to fin)).use { er ->
            val c = er.get("ctc_logp").get() as OnnxTensor; val b = er.get("bound_logp").get() as OnnxTensor
            val cs = (c.info as TensorInfo).shape; val bs = (b.info as TensorInfo).shape
            timeWords(text, c.floatBuffer, cs[1].toInt(), cs[2].toInt(), b.floatBuffer, bs[1].toInt(), nT) } }
    }

    /**
     * Nano writes again, but only what stands in the Quran, from the beginning of an ayah: a beam search that keeps the pieces
     * which go on with one of [ayahs] (plain spelling, one after the other as in the Quran). Returns the best reading of every ayah
     * still in the beam, best first, and the cost of what Nano writes when it is free.
     */
    fun quranOnly(wave: FloatArray, ayahs: List<String>, width: Int = 6): Pair<List<Reading>, Double> {
        val (feats, nT) = features(wave); if (nT < 16) return emptyList<Reading>() to 0.0
        val whole = StringBuilder(); val starts = IntArray(ayahs.size); for ((i, t) in ayahs.withIndex()) { starts[i] = whole.length; whole.append(t).append(' ') }
        val fin = tensor(feats, longArrayOf(1, nT.toLong(), MELS.toLong()))
        return fin.use { enc.run(mapOf("feats" to fin)).use { er ->
            val ck = er.get("cross_k").get() as OnnxTensor; val cv = er.get("cross_v").get() as OnnxTensor
            fun logp(r: OrtSession.Result): FloatArray {
                val lb = (r.get("logits").get() as OnnxTensor).floatBuffer; val a = FloatArray(lb.remaining()); lb.get(a)
                val m = a.max(); var s = 0.0; for (x in a) s += Math.exp((x - m).toDouble()); val z = (m + ln(s)).toFloat(); for (i in a.indices) a[i] -= z; return a
            }
            fun step(ids: LongArray, from: OrtSession.Result?): OrtSession.Result {
                val e = longArrayOf(layers.toLong(), 1, kvHeads.toLong(), 0, headDim.toLong())
                val pk = from?.get("present_k")?.get() as OnnxTensor? ?: tensor(FloatArray(0), e); val pv = from?.get("present_v")?.get() as OnnxTensor? ?: tensor(FloatArray(0), e)
                return OnnxTensor.createTensor(env, LongBuffer.wrap(ids), longArrayOf(1, ids.size.toLong())).use { t ->
                    dec.run(mapOf("ids" to t, "past_k" to pk, "past_v" to pv, "cross_k" to ck, "cross_v" to cv)) }.also { if (from == null) { pk.close(); pv.close() } }
            }
            val first = step(promptIds, null)
            var free = 0.0; var freeN = 0
            run { var r = first; var p = logp(r)
                for (k in 0 until maxTokens) { var b = 0; for (v in p.indices) if (p[v] > p[b]) b = v; free -= p[b]; freeN++; if (b == eos) break
                    val q = step(longArrayOf(b.toLong()), r); if (r !== first) r.close(); r = q; p = logp(r) }
                if (r !== first) r.close() }
            var beams = listOf(Beam(0.0, 0, starts, 0, "", logp(first), first)); val done = ArrayList<Reading>()
            for (k in 0 until maxTokens) {
                class Next(val b: Beam, val id: Int, val piece: String, val at: IntArray, val sum: Double)
                val all = ArrayList<Next>()
                for (b in beams) {
                    if (b.n > 0) { val e = b.at.filter { it + b.off < whole.length && whole[it + b.off] == ' ' }; if (e.isNotEmpty()) done.add(Reading(starts.indexOf(e[0]), b.text, (b.sum - b.next[eos]) / (b.n + 1))) }
                    var left = width
                    val top = b.next.max() - 25f  // far less likely than this: never worth a place
                    for (id in b.next.indices.filter { b.next[it] > top }.sortedByDescending { b.next[it] }) {
                        if (left == 0) break
                        if (id in special) continue
                        var p = (pieces[id] ?: continue).replace('▁', ' '); if (b.n == 0) p = p.trimStart(); if (p.isEmpty()) continue
                        val at = b.at.filter { s -> s + b.off + p.length <= whole.length && whole.regionMatches(s + b.off, p, 0, p.length) }
                        if (at.isEmpty()) continue
                        all.add(Next(b, id, p, at.toIntArray(), b.sum - b.next[id])); left--
                    }
                }
                val keep = all.sortedBy { it.sum }.take(width)
                val new = keep.map { x -> val r = step(longArrayOf(x.id.toLong()), x.b.run); Beam(x.sum, x.b.n + 1, x.at, x.b.off + x.piece.length, x.b.text + x.piece, logp(r), r) }
                for (b in beams) if (b.run !== first || k > 0) b.run?.close()
                beams = new
                if (beams.isEmpty() || done.size >= 4 && beams.minOf { it.sum / (it.n + 1) } > done.minOf { it.cost } + 0.5 || k > 90) break
            }
            for (b in beams) b.run?.close()
            done.sortedBy { it.cost }.distinctBy { it.start } to free / maxOf(1, freeN)
        } }
    }

    /** What Nano writes for fromMs..toMs heard alone, in ms of the recording. */
    fun spot(wave: FloatArray, fromMs: Long, toMs: Long): List<NanoWord> {
        val a = (fromMs * RATE / 1000).toInt().coerceIn(0, wave.size); val b = (toMs * RATE / 1000).toInt().coerceIn(a, wave.size)
        return piece(wave.copyOfRange(a, b)).second.map { NanoWord(it.text, fromMs + it.startMs, fromMs + it.endMs) }
    }

    /** One piece -> (text, words with times in ms relative to the piece). */
    fun piece(wave: FloatArray): Pair<String, List<NanoWord>> {
        val (feats, nT) = features(wave)
        if (nT < 16) return "" to emptyList()
        val fin = tensor(feats, longArrayOf(1, nT.toLong(), MELS.toLong()))
        enc.run(mapOf("feats" to fin)).use { er ->
            fin.close()
            val ck = er.get("cross_k").get() as OnnxTensor
            val cv = er.get("cross_v").get() as OnnxTensor
            val ctcT = er.get("ctc_logp").get() as OnnxTensor
            val bT = er.get("bound_logp").get() as OnnxTensor
            val ids = greedy(ck, cv)
            val text = decodeIds(ids)
            val cShape = (ctcT.info as TensorInfo).shape
            val nF = cShape[1].toInt(); val voc = cShape[2].toInt()
            val bShape = (bT.info as TensorInfo).shape
            val words = timeWords(text, ctcT.floatBuffer, nF, voc, bT.floatBuffer, bShape[1].toInt(), nT)
            return text to words
        }
    }

    private fun greedy(ck: OnnxTensor, cv: OnnxTensor): List<Int> {
        var pk = tensor(FloatArray(0), longArrayOf(layers.toLong(), 1, kvHeads.toLong(), 0, headDim.toLong()))
        var pv = tensor(FloatArray(0), longArrayOf(layers.toLong(), 1, kvHeads.toLong(), 0, headDim.toLong()))
        var step = OnnxTensor.createTensor(env, LongBuffer.wrap(promptIds), longArrayOf(1, promptIds.size.toLong()))
        var held: OrtSession.Result? = null
        val out = ArrayList<Int>()
        try {
            for (s in 0 until maxTokens) {
                val r = dec.run(mapOf("ids" to step, "past_k" to pk, "past_v" to pv, "cross_k" to ck, "cross_v" to cv))
                step.close()
                if (held == null) { pk.close(); pv.close() }
                held?.close()
                held = r
                val lb = (r.get("logits").get() as OnnxTensor).floatBuffer
                var best = 0; var bv = Float.NEGATIVE_INFINITY
                for (v in 0 until lb.remaining()) { val x = lb.get(v); if (x > bv) { bv = x; best = v } }
                if (best == eos) break
                out.add(best)
                pk = r.get("present_k").get() as OnnxTensor
                pv = r.get("present_v").get() as OnnxTensor
                step = OnnxTensor.createTensor(env, LongBuffer.wrap(longArrayOf(best.toLong())), longArrayOf(1, 1))
            }
        } finally {
            held?.close()
        }
        return out
    }

    // ------------------------------------------------------------------ word times

    /** CTC labels of one word (alignment tokenizer: NFKC, case fold, no punctuation/symbols, BPE with byte fallback). */
    fun ctcLabels(word: String): List<Int> {
        var s = Normalizer.normalize(word, Normalizer.Form.NFKC).lowercase()
        s = s.filter { c ->
            when (Character.getType(c).toByte()) {
                Character.CONTROL, Character.FORMAT, Character.PRIVATE_USE, Character.SURROGATE, Character.UNASSIGNED,
                Character.CONNECTOR_PUNCTUATION, Character.DASH_PUNCTUATION, Character.START_PUNCTUATION,
                Character.END_PUNCTUATION, Character.INITIAL_QUOTE_PUNCTUATION, Character.FINAL_QUOTE_PUNCTUATION,
                Character.OTHER_PUNCTUATION, Character.MATH_SYMBOL, Character.CURRENCY_SYMBOL,
                Character.MODIFIER_SYMBOL, Character.OTHER_SYMBOL -> false
                else -> true
            }
        }
        s = "▁" + Normalizer.normalize(s.trim(), Normalizer.Form.NFKC).replace(' ', '▁')
        val parts = ArrayList<String>()
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i); val ch = String(Character.toChars(cp)); i += ch.length
            if (ctcVocab.containsKey(ch)) parts.add(ch)
            else for (b in ch.toByteArray(Charsets.UTF_8)) parts.add("<0x%02X>".format(b.toInt() and 0xff))
        }
        while (parts.size > 1) {
            var best = Int.MAX_VALUE; var bi = -1
            for (k in 0 until parts.size - 1) {
                val r = mergeRank[parts[k] + "\u0000" + parts[k + 1]] ?: continue
                if (r < best) { best = r; bi = k }
            }
            if (bi < 0) break
            parts[bi] = parts[bi] + parts[bi + 1]; parts.removeAt(bi + 1)
        }
        return parts.map { ctcVocab[it] ?: 0 }.filter { it != blank }
    }

    private fun timeWords(text: String, ctc: FloatBuffer, nF: Int, voc: Int, bound: FloatBuffer, nB: Int, nSpec: Int): List<NanoWord> {
        val words = Normalizer.normalize(text, Normalizer.Form.NFKC).split(' ').filter { it.isNotEmpty() }
            .map { it to ctcLabels(it) }
        val labels = words.flatMap { it.second }
        if (labels.isEmpty()) return emptyList()
        var repeats = 0
        for (k in 1 until labels.size) if (labels[k] == labels[k - 1]) repeats++
        val split = when { nF >= labels.size + repeats -> 1; nF * 2 >= labels.size + repeats -> 2; else -> return emptyList() }
        val nT = nF * split
        // CTC Viterbi forced alignment (torchaudio.functional.forced_align)
        val ext = IntArray(2 * labels.size + 1) { if (it % 2 == 1) labels[it / 2] else blank }
        val nS = ext.size
        val neg = -1e30
        var dp = DoubleArray(nS) { neg }
        fun lp(t: Int, c: Int) = ctc.get((t / split) * voc + c).toDouble()
        dp[0] = lp(0, ext[0]); if (nS > 1) dp[1] = lp(0, ext[1])
        val bp = ByteArray(nT * nS)
        var nd = DoubleArray(nS)
        for (t in 1 until nT) {
            for (s in 0 until nS) {
                var best = dp[s]; var arg = 0
                if (s >= 1 && dp[s - 1] > best) { best = dp[s - 1]; arg = 1 }
                if (s >= 2 && ext[s] != blank && ext[s] != ext[s - 2] && dp[s - 2] > best) { best = dp[s - 2]; arg = 2 }
                nd[s] = if (best > neg / 2) best + lp(t, ext[s]) else neg
                bp[t * nS + s] = arg.toByte()
            }
            val tmp = dp; dp = nd; nd = tmp
        }
        var s = if (nS == 1 || dp[nS - 1] >= dp[nS - 2]) nS - 1 else nS - 2
        val path = IntArray(nT)
        for (t in nT - 1 downTo 0) { path[t] = ext[s]; if (t > 0) s -= bp[t * nS + s] }
        // merge_tokens: one span per run of the same non-blank label, on spectrogram frames
        val step = SUB / split
        val spans = ArrayList<IntArray>()
        var t = 0
        while (t < nT) {
            if (path[t] == blank) { t++; continue }
            val st = t
            while (t + 1 < nT && path[t + 1] == path[st]) t++
            spans.add(intArrayOf(st * step, (t + 1) * step)); t++
        }
        val wspans = ArrayList<Triple<String, Int, Int>>()
        var k = 0
        for ((w, ls) in words) {
            if (ls.isEmpty()) continue
            if (k + ls.size > spans.size) break
            wspans.add(Triple(w, spans[k][0], spans[k + ls.size - 1][1])); k += ls.size
        }
        // boundary scores + their last row repeated (one position past the end)
        val st = DoubleArray(nB + 1) { bound.get(min(it, nB - 1) * 2).toDouble() }
        val en = DoubleArray(nB + 1) { bound.get(min(it, nB - 1) * 2 + 1).toDouble() }
        val placed = placeBoundaries(st, en, wspans.map { it.second.toDouble() to it.third.toDouble() })
        return wspans.mapIndexed { i, (w, a, b) ->
            if (placed != null) NanoWord(w, placed[i].first * 10L, placed[i].second * 10L)
            else NanoWord(w, a * 10L, min(b, nSpec) * 10L)
        }
    }

    /** processor._place_word_boundaries: start_1 < end_1 <= start_2 < ..., each word >= WB_MIN frames, each boundary
     *  within WB_WINDOW frames of its anchor, maximizing boundary scores minus WB_PENALTY per frame moved. */
    private fun placeBoundaries(startS: DoubleArray, endS: DoubleArray, anchors: List<Pair<Double, Double>>): List<Pair<Int, Int>>? {
        if (anchors.isEmpty()) return emptyList()
        val nPos = startS.size
        val unreachable = -1e18
        var prevStart = 0; var prevValues: DoubleArray? = null
        var prevBest = DoubleArray(0); var prevBestIdx = IntArray(0)
        val backStart = IntArray(2 * anchors.size); val backIdx = arrayOfNulls<IntArray>(2 * anchors.size)
        for (bd in 0 until 2 * anchors.size) {
            val anchor = if (bd % 2 == 0) anchors[bd / 2].first else anchors[bd / 2].second
            val low = max(0.0, floor(anchor - WB_WINDOW)).toInt()
            val high = min((nPos - 1).toDouble(), ceil(anchor + WB_WINDOW)).toInt()
            if (low > high) return null
            val len = high - low + 1
            val sc = if (bd % 2 == 0) startS else endS
            val values = DoubleArray(len)
            val bi = IntArray(len)
            val pv = prevValues
            for (q in 0 until len) {
                val score = sc[low + q] - WB_PENALTY * abs(low + q - anchor)
                if (pv == null) { values[q] = score; continue }
                val gap = if (bd % 2 == 1) WB_MIN else 0
                val latest = min(low + q - gap, prevStart + pv.size - 1) - prevStart
                if (latest < 0) { values[q] = unreachable; continue }
                val best = prevBest[latest]
                values[q] = if (best > unreachable / 2) score + best else unreachable
                bi[q] = prevBestIdx[latest]
            }
            if (pv != null) { backStart[bd] = prevStart; backIdx[bd] = bi }
            if (values.max() < unreachable / 2) return null
            prevStart = low; prevValues = values
            prevBest = DoubleArray(len); prevBestIdx = IntArray(len)
            var run = Double.NEGATIVE_INFINITY; var runIdx = 0
            for (q in 0 until len) {
                if (values[q] >= run) { run = values[q]; runIdx = q }  // among equal maxima, the latest
                prevBest[q] = run; prevBestIdx[q] = runIdx
            }
        }
        val pv = prevValues!!
        var arg = 0
        for (q in pv.indices) if (pv[q] > pv[arg]) arg = q
        var position = prevStart + arg
        val path = IntArray(2 * anchors.size)
        path[2 * anchors.size - 1] = position
        var windowStart = prevStart
        for (bd in 2 * anchors.size - 1 downTo 1) {
            val start = backStart[bd]
            position = start + backIdx[bd]!![position - windowStart]
            windowStart = start
            path[bd - 1] = position
        }
        return List(anchors.size) { path[2 * it] to path[2 * it + 1] }
    }

    /** Whole recording -> words with times (ms). onProgress(fraction). */
    fun transcribe(wave: FloatArray, level: Level, onProgress: (Float) -> Unit): Pair<String, List<NanoWord>> {
        val words = ArrayList<NanoWord>()
        val chunks = splitChunks(wave)
        chunks.forEachIndexed { i, (a, b) ->
            val off = a * 1000L / RATE
            for (w in piece(wave.copyOfRange(a, b)).second) words.add(NanoWord(w.text, w.startMs + off, w.endMs + off))
            onProgress(0.7f * (i + 1f) / chunks.size)
        }
        val all = WordMatcher.joinLetters(relisten(wave, level, words) { onProgress(0.7f + 0.3f * it) })
        return all.joinToString(" ") { it.text } to all
    }

    /**
     * Nano writes a word recited twice in a row only once when it hears what follows (Furqan 25:23 فجعلناه, Luqman 31:33
     * الحياة before going back): the first reading stays as seconds of voice with no word. Such a gap is heard again
     * with the audio ENDING where the gap ends, and a word found in it is kept only if the same word is written nearby
     * (a real repeat; a held madd gives nothing). 15 recordings: 7 words recovered, none wrong. Python: nano_chain.relisten.
     */
    internal fun relisten(wave: FloatArray, level: Level, words: List<NanoWord>, gapMs: Long = GAP_VOICE_MS, onProgress: (Float) -> Unit): List<NanoWord> {
        val gaps = (0 until words.size - 1).filter { i ->
            val a = words[i].endMs; val b = words[i + 1].startMs
            b - a - level.quietMs(a, b) >= gapMs
        }
        val found = ArrayList<NanoWord>()
        gaps.forEachIndexed { n, i ->
            val a = words[i].endMs; val b = words[i + 1].startMs
            // lead-in: from the word after the longest pause, 3..10 s before the gap
            val from = (0..i).filter { words[it].startMs in (a - 10000)..(a - 3000) }
                .maxByOrNull { words[it].startMs - (if (it > 0) words[it - 1].endMs else 0L) } ?: max(0, i - 1)
            val s = max(0L, words[from].startMs - 150)
            val i0 = (s * RATE / 1000).toInt(); val i1 = min(wave.size.toLong(), (b - 50) * RATE / 1000).toInt()
            if (i1 - i0 > RATE / 2) {
                val near = words.subList(max(0, i - 7), min(words.size, i + 9)).map { WordMatcher.skeleton(it.text) }
                for (w in piece(wave.copyOfRange(i0, i1)).second) {
                    val st = w.startMs + s
                    if (st < a - 100 || st >= b - 300) continue
                    val k = WordMatcher.skeleton(w.text)
                    // the same word right at its own end = still being held, not a repeat (Nisa 4:76 الله)
                    if (st < a + 400 && WordMatcher.distance(k, WordMatcher.skeleton(words[i].text)) <= 0.2) continue
                    if (k.length >= 2 && near.any { WordMatcher.distance(k, it) <= 0.2 }) found.add(NanoWord(w.text, st, w.endMs + s))
                }
            }
            onProgress((n + 1f) / gaps.size)
        }
        return (words + found).sortedBy { it.startMs }
    }

    override fun close() { enc.close(); dec.close() }
}
