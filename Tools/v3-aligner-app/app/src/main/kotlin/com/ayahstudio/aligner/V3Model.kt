package com.ayahstudio.aligner

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OnnxValue
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import java.io.File
import java.nio.FloatBuffer
import java.nio.LongBuffer

/**
 * Ayah Studio v3 speech model, streaming CTC (int8 ONNX), run fully on the device (port of
 * Tools/aligner/v3/run_v3.py): fbank -> chunks of T=61 frames, stride 48 -> 97 carried caches ->
 * log_probs, 12 frames of 40 ms per chunk -> greedy CTC with timings.
 */
class V3Model(modelFile: File, threads: Int = 4) : HearingModel() {
    override val label = "ASR-2.0"
    private val env = OrtEnvironment.getEnvironment()
    private val session: OrtSession
    private val t: Int
    private val shift: Int
    private val stateNames: List<String>
    private val stateShapes: Map<String, LongArray>
    private val stateIsLong: Map<String, Boolean>

    companion object {
        const val BLANK = 250
        const val FRAME_MS = 40L
    }

    init {
        val opts = OrtSession.SessionOptions().apply {
            setIntraOpNumThreads(threads)
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
        }
        session = env.createSession(modelFile.absolutePath, opts)
        val meta = session.metadata.customMetadata
        t = meta["T"]!!.toInt()
        shift = meta["decode_chunk_len"]!!.toInt()
        val names = ArrayList<String>()
        val shapes = HashMap<String, LongArray>()
        val isLong = HashMap<String, Boolean>()
        for ((name, node) in session.inputInfo) {
            if (name == "x") continue
            val info = node.info as TensorInfo
            names.add(name)
            shapes[name] = info.shape.map { if (it < 0) 1L else it }.toLongArray()
            isLong[name] = info.type == ai.onnxruntime.OnnxJavaType.INT64
        }
        stateNames = names; stateShapes = shapes; stateIsLong = isLong
    }

    private fun zeroState(name: String): OnnxTensor {
        val shape = stateShapes[name]!!
        val count = shape.fold(1L) { a, b -> a * b }.toInt()
        return if (stateIsLong[name] == true) OnnxTensor.createTensor(env, LongBuffer.allocate(count), shape)
        else OnnxTensor.createTensor(env, FloatBuffer.allocate(count), shape)
    }

    /** wave 16 kHz -> heard units. progress 0..1. */
    override fun recognize(wave: FloatArray, onProgress: (String, Float) -> Unit): List<Heard> {
        val padded = wave.copyOf(wave.size + (0.8 * AudioDecoder.RATE).toInt())  // tail padding, as sherpa
        val feats = Fbank.compute(padded) { onProgress("Features", it) }
        val n = feats.size / Fbank.BINS
        val heard = ArrayList<Heard>()
        var states: Map<String, OnnxValue> = stateNames.associateWith { zeroState(it) }
        var lastResult: OrtSession.Result? = null
        val x = FloatArray(t * Fbank.BINS)
        var pos = 0
        var frame = 0
        var prev = -1
        try {
            while (pos + t <= n || pos == 0) {
                for (r in 0 until t) {
                    val src = pos + r
                    for (b in 0 until Fbank.BINS) {
                        x[r * Fbank.BINS + b] = if (src < n) feats[src * Fbank.BINS + b] else Fbank.LOG_EPS
                    }
                }
                val xt = OnnxTensor.createTensor(env, FloatBuffer.wrap(x), longArrayOf(1, t.toLong(), Fbank.BINS.toLong()))
                val inputs = HashMap<String, OnnxTensor>(states.size + 1)
                inputs["x"] = xt
                for ((k, v) in states) inputs[k] = v as OnnxTensor
                val res = session.run(inputs)
                xt.close()
                // previous step's tensors are no longer needed
                if (lastResult != null) lastResult.close() else states.values.forEach { it.close() }
                lastResult = res
                val next = HashMap<String, OnnxValue>()
                var logProbs: OnnxTensor? = null
                for (entry in res) {
                    if (entry.key == "log_probs") logProbs = entry.value as OnnxTensor
                    else if (entry.key.startsWith("new_")) next[entry.key.substring(4)] = entry.value
                }
                states = next
                val lp = logProbs!!
                val shape = (lp.info as TensorInfo).shape
                val frames = shape[1].toInt(); val vocab = shape[2].toInt()
                val buf = lp.floatBuffer
                for (f in 0 until frames) {
                    var best = 0; var bestV = Float.NEGATIVE_INFINITY
                    val base = f * vocab
                    for (v in 0 until vocab) {
                        val value = buf.get(base + v)
                        if (value > bestV) { bestV = value; best = v }
                    }
                    if (best != BLANK) {
                        if (best != prev) heard.add(Heard(best, frame * FRAME_MS, (frame + 1) * FRAME_MS, kotlin.math.exp(bestV)))
                        else heard.last().endMs = (frame + 1) * FRAME_MS
                    }
                    prev = best
                    frame++
                }
                pos += shift
                onProgress("Listening", (pos.toFloat() / n).coerceAtMost(1f))
            }
        } finally {
            lastResult?.close()
        }
        return heard
    }

    override fun close() { session.close() }
}
