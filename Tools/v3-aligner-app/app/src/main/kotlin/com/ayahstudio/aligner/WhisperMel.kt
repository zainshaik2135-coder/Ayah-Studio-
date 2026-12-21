package com.ayahstudio.aligner

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sin

/**
 * Whisper's 80-bin log-mel of 16 kHz audio (port of Tools/aligner/v3/tajweed_v2.log_mel, which matches
 * faster-whisper's FeatureExtractor exactly): periodic Hann 400, hop 160, reflect-padded STFT, last frame
 * dropped, Slaney mel filters, log10, floor at max - 8, (x + 4) / 4. No 30 s padding.
 */
object WhisperMel {
    const val N_FFT = 400
    const val HOP = 160
    const val MELS = 80
    private const val BINS = N_FFT / 2 + 1

    private val window = FloatArray(N_FFT) { (0.5 - 0.5 * cos(2 * PI * it / N_FFT)).toFloat() }
    private val twCos = DoubleArray(N_FFT) { cos(-2 * PI * it / N_FFT) }
    private val twSin = DoubleArray(N_FFT) { sin(-2 * PI * it / N_FFT) }

    /** [MELS][BINS] Slaney filters, as librosa / Whisper. */
    private val filters: Array<FloatArray> = run {
        val fftFreqs = DoubleArray(BINS) { it * 16000.0 / N_FFT }
        val fSp = 200.0 / 3
        val minLogMel = 1000.0 / fSp
        val logStep = ln(6.4) / 27.0
        val freqs = DoubleArray(MELS + 2) {
            val mel = 45.245640471924965 * it / (MELS + 1)
            if (mel >= minLogMel) 1000.0 * exp(logStep * (mel - minLogMel)) else fSp * mel
        }
        Array(MELS) { m ->
            val enorm = 2.0 / (freqs[m + 2] - freqs[m])
            FloatArray(BINS) { k ->
                val lower = (fftFreqs[k] - freqs[m]) / (freqs[m + 1] - freqs[m])
                val upper = (freqs[m + 2] - fftFreqs[k]) / (freqs[m + 2] - freqs[m + 1])
                (max(0.0, minOf(lower, upper)) * enorm).toFloat()
            }
        }
    }

    /** Mixed-radix FFT (400 = 2^4 * 5^2), recursive; tw = twiddle step in the 400-point table. */
    private fun fft(re: DoubleArray, im: DoubleArray, tw: Int): Pair<DoubleArray, DoubleArray> {
        val n = re.size
        if (n == 1) return re to im
        val p = intArrayOf(2, 3, 5, 7).firstOrNull { n % it == 0 } ?: n
        val m = n / p
        val subs = Array(p) { r ->
            fft(DoubleArray(m) { re[r + p * it] }, DoubleArray(m) { im[r + p * it] }, tw * p)
        }
        val oRe = DoubleArray(n); val oIm = DoubleArray(n)
        for (k in 0 until m) for (q in 0 until p) {
            val kk = k + m * q
            var sr = 0.0; var si = 0.0
            for (r in 0 until p) {
                val t = ((r.toLong() * kk * tw) % N_FFT).toInt()
                val a = subs[r].first[k]; val b = subs[r].second[k]
                sr += a * twCos[t] - b * twSin[t]
                si += a * twSin[t] + b * twCos[t]
            }
            oRe[kk] = sr; oIm[kk] = si
        }
        return oRe to oIm
    }

    /** wave -> [MELS * frames] (row-major: mel bin, then frame), frames = wave.size / HOP. */
    fun compute(wave: FloatArray): Pair<FloatArray, Int> {
        val pad = N_FFT / 2
        val n = wave.size
        fun at(i: Int): Float {  // reflect padding
            var j = i - pad
            if (j < 0) j = -j
            if (j >= n) j = 2 * (n - 1) - j
            return wave[j.coerceIn(0, n - 1)]
        }
        val frames = (n + 2 * pad - N_FFT) / HOP  // STFT frames minus the dropped last one
        val out = FloatArray(MELS * frames)
        val power = DoubleArray(BINS)
        val re = DoubleArray(N_FFT); val im = DoubleArray(N_FFT)
        var top = Float.NEGATIVE_INFINITY
        for (f in 0 until frames) {
            for (i in 0 until N_FFT) { re[i] = (at(f * HOP + i) * window[i]).toDouble(); im[i] = 0.0 }
            val (r, ii) = fft(re, im, 1)
            for (k in 0 until BINS) power[k] = r[k] * r[k] + ii[k] * ii[k]
            for (m in 0 until MELS) {
                val fl = filters[m]
                var s = 0.0
                for (k in 0 until BINS) if (fl[k] != 0f) s += fl[k] * power[k]
                val v = log10(max(s, 1e-10)).toFloat()
                out[m * frames + f] = v
                if (v > top) top = v
            }
        }
        val floor = top - 8f
        for (i in out.indices) out[i] = (max(out[i], floor) + 4f) / 4f
        return out to frames
    }
}
