package com.ayahstudio.aligner

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.pow

/**
 * 80-bin Kaldi log-mel fbank, the sherpa-onnx defaults V3 was trained with (port of Tools/aligner/qalign/fbank.py):
 * 25 ms povey window, 10 ms shift, DC removal, pre-emphasis 0.97, 512-point FFT power spectrum,
 * mel 20..7600 Hz, log floored at float32 eps, no dither, edges reflected (snip_edges false).
 */
object Fbank {
    const val BINS = 80
    private const val SHIFT = 160
    private const val LENGTH = 400
    private const val FFT = 512
    val LOG_EPS = ln(1.1920929e-07f)

    private val window = FloatArray(LENGTH) {
        (0.5 - 0.5 * cos(2 * PI * it / (LENGTH - 1))).pow(0.85).toFloat()
    }

    private fun mel(f: Double) = 1127.0 * ln(1.0 + f / 700.0)

    /** Sparse mel banks: for bank b, weights over FFT bins [start[b], start[b]+w[b].size). */
    private val bankStart = IntArray(BINS)
    private val bankW = arrayOfNulls<FloatArray>(BINS)

    init {
        val bins = FFT / 2
        val width = 16000.0 / FFT
        val lo = mel(20.0); val hi = mel(8000.0 - 400.0)
        val delta = (hi - lo) / (BINS + 1)
        for (b in 0 until BINS) {
            val left = lo + b * delta; val center = lo + (b + 1) * delta; val right = lo + (b + 2) * delta
            val w = FloatArray(bins)
            var first = -1; var last = -1
            for (i in 0 until bins) {
                val m = mel(width * i)
                if (m > left && m < right) {
                    w[i] = (if (m <= center) (m - left) / (center - left) else (right - m) / (right - center)).toFloat()
                    if (first < 0) first = i
                    last = i
                }
            }
            if (first < 0) { first = 0; last = -1 }
            bankStart[b] = first
            bankW[b] = w.copyOfRange(first, last + 1)
        }
    }

    fun numFrames(n: Int) = (n + SHIFT / 2) / SHIFT

    /** wave 16 kHz mono -> [frames * 80] row major. */
    fun compute(wave: FloatArray, onProgress: ((Float) -> Unit)? = null): FloatArray {
        val n = wave.size
        val t = numFrames(n)
        val out = FloatArray(t * BINS)
        val re = DoubleArray(FFT); val im = DoubleArray(FFT)
        val frame = FloatArray(LENGTH)
        val power = FloatArray(FFT / 2)
        for (f in 0 until t) {
            val start = f * SHIFT + SHIFT / 2 - LENGTH / 2
            var mean = 0.0
            for (k in 0 until LENGTH) {
                var idx = start + k
                if (idx < 0) idx = -idx - 1
                if (idx >= n) idx = 2 * n - 1 - idx
                idx = idx.coerceIn(0, n - 1)
                frame[k] = wave[idx]; mean += wave[idx]
            }
            val m = (mean / LENGTH).toFloat()
            for (k in 0 until LENGTH) frame[k] -= m
            // pre-emphasis (backwards so frame[k-1] is still the original)
            for (k in LENGTH - 1 downTo 1) frame[k] = frame[k] - 0.97f * frame[k - 1]
            frame[0] = frame[0] * (1 - 0.97f)
            for (k in 0 until FFT) { re[k] = if (k < LENGTH) (frame[k] * window[k]).toDouble() else 0.0; im[k] = 0.0 }
            fft(re, im)
            for (k in 0 until FFT / 2) power[k] = (re[k] * re[k] + im[k] * im[k]).toFloat()
            val base = f * BINS
            for (b in 0 until BINS) {
                val w = bankW[b]!!; val s = bankStart[b]
                var acc = 0f
                for (k in w.indices) acc += w[k] * power[s + k]
                out[base + b] = ln(max(acc, 1.1920929e-07f))
            }
            if (onProgress != null && f % 2000 == 0) onProgress(f.toFloat() / t)
        }
        return out
    }

    private fun fft(re: DoubleArray, im: DoubleArray) {
        val n = re.size
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }
            j = j xor bit
            if (i < j) {
                val tr = re[i]; re[i] = re[j]; re[j] = tr
                val ti = im[i]; im[i] = im[j]; im[j] = ti
            }
        }
        var len = 2
        while (len <= n) {
            val ang = -2 * PI / len
            val wr = cos(ang); val wi = kotlin.math.sin(ang)
            var i = 0
            while (i < n) {
                var cr = 1.0; var ci = 0.0
                for (k in 0 until len / 2) {
                    val ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci
                    val ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr
                    re[i + k + len / 2] = re[i + k] - ar; im[i + k + len / 2] = im[i + k] - ai
                    re[i + k] += ar; im[i + k] += ai
                    val nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr
                }
                i += len
            }
            len = len shl 1
        }
    }
}
