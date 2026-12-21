package com.ayahstudio.aligner

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sign
import kotlin.math.tanh

/**
 * Audio clean-up before the models hear it (port of Tools/aligner/qalign/clean.py "voice" = web/aligner/clean.js):
 * WPE dereverberation (echo and room reverb out, plain maths, no model) -> level: boost the loud speech to
 * TARGET_DB (at most +MAX_GAIN_DB) and soft-limit peaks above KNEE (compression, never a hard clip).
 * Time never shifts; the video keeps playing its own sound. Long audio is dereverbed in BLOCK_S blocks that overlap
 * by OVERLAP_S and are cross-faded, so memory stays small on the phone.
 */
object Cleaner {
    const val TARGET_DB = -16.0
    const val MAX_GAIN_DB = 30.0
    const val KNEE = 0.9
    private const val RATE = 16000
    private const val BLOCK_S = 60
    private const val OVERLAP_S = 2

    fun clean(wave: FloatArray, onProgress: (Float) -> Unit): FloatArray = normalizeLevel(dereverbBlocks(wave, onProgress))

    /** Loud-speech level: 90th percentile of 10 ms frame RMS, dBFS. */
    fun levelDb(wave: FloatArray): Double {
        val n = wave.size / 160
        if (n == 0) return -120.0
        val db = DoubleArray(n) { f ->
            var s = 0.0
            for (i in f * 160 until f * 160 + 160) s += wave[i].toDouble() * wave[i]
            10 * log10(s / 160 + 1e-12)
        }
        db.sort()
        val pos = (n - 1) * 0.9; val lo = pos.toInt(); val hi = min(n - 1, lo + 1)
        return db[lo] + (db[hi] - db[lo]) * (pos - lo)
    }

    fun normalizeLevel(wave: FloatArray): FloatArray {
        val gain = min(MAX_GAIN_DB, TARGET_DB - levelDb(wave))
        val g = 10.0.pow(gain / 20)
        return FloatArray(wave.size) {
            val v = wave[it] * g; val a = abs(v)
            (if (a > KNEE) sign(v) * (KNEE + (1 - KNEE) * tanh((a - KNEE) / (1 - KNEE))) else v).toFloat()
        }
    }

    private fun dereverbBlocks(wave: FloatArray, onProgress: (Float) -> Unit): FloatArray {
        val block = BLOCK_S * RATE; val ov = OVERLAP_S * RATE
        if (wave.size <= block + ov) return dereverb(wave) { onProgress(it) }
        val out = FloatArray(wave.size)
        val starts = ArrayList<Int>()
        var s = 0
        while (s < wave.size) { starts.add(s); s += block }
        starts.forEachIndexed { b, st ->
            val a = max(0, st - ov); val e = min(wave.size, st + block + ov)
            val y = dereverb(wave.copyOfRange(a, e)) { onProgress((b + it) / starts.size) }
            for (i in a until e) {
                // weight: ramps over the overlaps, so neighbouring blocks cross-fade
                val wIn = if (st > 0) ((i - a).toDouble() / (2 * ov)).coerceIn(0.0, 1.0) else 1.0
                val wOut = if (e < wave.size) ((e - i).toDouble() / (2 * ov)).coerceIn(0.0, 1.0) else 1.0
                out[i] += (y[i - a] * min(wIn, wOut)).toFloat()
            }
        }
        return out
    }

    /** Single-channel WPE (taps 10, delay 3, 3 iterations, 512-point STFT, hop 128): same maths as clean.py. */
    fun dereverb(wave: FloatArray, taps: Int = 10, delay: Int = 3, iters: Int = 3, nfft: Int = 512, hop: Int = 128,
                 onProgress: (Float) -> Unit = {}): FloatArray {
        val n = wave.size
        if (n < nfft * 4) return wave
        val nF = nfft / 2 + 1; val padLen = n + 2 * nfft; val nT = (padLen - nfft) / hop + 1
        val win = DoubleArray(nfft) { 0.5 - 0.5 * cos(2 * PI * it / nfft) }
        fun at(i: Int) = if (i < nfft || i >= nfft + n) 0.0 else wave[i - nfft].toDouble()
        val fft = Fft(nfft); val re = DoubleArray(nfft); val im = DoubleArray(nfft)
        val yR = FloatArray(nF * nT); val yI = FloatArray(nF * nT)
        for (t in 0 until nT) {
            for (i in 0 until nfft) { re[i] = at(t * hop + i) * win[i]; im[i] = 0.0 }
            fft.transform(re, im)
            for (f in 0 until nF) { yR[f * nT + t] = re[f].toFloat(); yI[f * nT + t] = im[f].toFloat() }
        }
        val k = taps
        val yr = DoubleArray(nT); val yi = DoubleArray(nT); val xr = DoubleArray(nT); val xi = DoubleArray(nT)
        val lam = DoubleArray(nT); val rR = DoubleArray(k * k); val rI = DoubleArray(k * k)
        val br = DoubleArray(k); val bi = DoubleArray(k)
        for (f in 0 until nF) {
            for (t in 0 until nT) { yr[t] = yR[f * nT + t].toDouble(); xr[t] = yr[t]; yi[t] = yI[f * nT + t].toDouble(); xi[t] = yi[t] }
            repeat(iters) {
                var mean = 0.0
                for (t in 0 until nT) { lam[t] = xr[t] * xr[t] + xi[t] * xi[t]; mean += lam[t] }
                val floor = 1e-4 * mean / nT + 1e-12
                for (t in 0 until nT) if (lam[t] < floor) lam[t] = floor
                java.util.Arrays.fill(rR, 0.0); java.util.Arrays.fill(rI, 0.0)
                java.util.Arrays.fill(br, 0.0); java.util.Arrays.fill(bi, 0.0)
                for (t in delay until nT) {
                    val il = 1 / lam[t]; val kmax = min(k, t - delay + 1)
                    for (a in 0 until kmax) {
                        val s = t - delay - a
                        val ar = yr[s] * il; val ai = -yi[s] * il
                        br[a] += ar * yr[t] - ai * yi[t]; bi[a] += ar * yi[t] + ai * yr[t]
                        for (j in a until kmax) {
                            val q = t - delay - j
                            rR[a * k + j] += ar * yr[q] - ai * yi[q]; rI[a * k + j] += ar * yi[q] + ai * yr[q]
                        }
                    }
                }
                var tr = 0.0
                for (a in 0 until k) {
                    tr += rR[a * k + a]
                    for (j in 0 until a) { rR[a * k + j] = rR[j * k + a]; rI[a * k + j] = -rI[j * k + a] }
                }
                val reg = 1e-6 * tr / k + 1e-12
                for (a in 0 until k) rR[a * k + a] += reg
                solve(rR, rI, br, bi, k)
                for (t in 0 until nT) {
                    var sr = 0.0; var si = 0.0
                    for (a in 0 until k) {
                        val s = t - delay - a
                        if (s < 0) break
                        sr += yr[s] * br[a] - yi[s] * bi[a]; si += yr[s] * bi[a] + yi[s] * br[a]
                    }
                    xr[t] = yr[t] - sr; xi[t] = yi[t] - si
                }
            }
            for (t in 0 until nT) { yR[f * nT + t] = xr[t].toFloat(); yI[f * nT + t] = xi[t].toFloat() }
            if (f and 15 == 0) onProgress(f.toFloat() / nF)
        }
        val out = DoubleArray(padLen); val norm = DoubleArray(padLen)
        for (t in 0 until nT) {
            for (f in 0 until nF) { re[f] = yR[f * nT + t].toDouble(); im[f] = yI[f * nT + t].toDouble() }
            for (f in 1 until nfft / 2) { re[nfft - f] = re[f]; im[nfft - f] = -im[f] }
            im[0] = 0.0; im[nfft / 2] = 0.0
            fft.transform(re, im, inverse = true)
            for (i in 0 until nfft) { out[t * hop + i] += re[i] / nfft * win[i]; norm[t * hop + i] += win[i] * win[i] }
        }
        return FloatArray(n) { (out[nfft + it] / max(norm[nfft + it], 1e-3)).toFloat() }
    }

    /** Solve A g = b (complex K x K, partial pivoting); b receives g. */
    private fun solve(aR: DoubleArray, aI: DoubleArray, bR: DoubleArray, bI: DoubleArray, k: Int) {
        for (c in 0 until k) {
            var p = c; var best = -1.0
            for (r in c until k) { val m = aR[r * k + c] * aR[r * k + c] + aI[r * k + c] * aI[r * k + c]; if (m > best) { best = m; p = r } }
            if (p != c) {
                for (j in 0 until k) {
                    var t = aR[c * k + j]; aR[c * k + j] = aR[p * k + j]; aR[p * k + j] = t
                    t = aI[c * k + j]; aI[c * k + j] = aI[p * k + j]; aI[p * k + j] = t
                }
                var t = bR[c]; bR[c] = bR[p]; bR[p] = t; t = bI[c]; bI[c] = bI[p]; bI[p] = t
            }
            val pr = aR[c * k + c]; val pi = aI[c * k + c]; val d = (pr * pr + pi * pi).let { if (it == 0.0) 1e-300 else it }
            for (r in c + 1 until k) {
                val xr = aR[r * k + c]; val xi = aI[r * k + c]
                val fr = (xr * pr + xi * pi) / d; val fi = (xi * pr - xr * pi) / d
                for (j in c until k) {
                    val ar = aR[c * k + j]; val ai = aI[c * k + j]
                    aR[r * k + j] -= fr * ar - fi * ai; aI[r * k + j] -= fr * ai + fi * ar
                }
                bR[r] -= fr * bR[c] - fi * bI[c]; bI[r] -= fr * bI[c] + fi * bR[c]
            }
        }
        for (r in k - 1 downTo 0) {
            var sr = bR[r]; var si = bI[r]
            for (j in r + 1 until k) { val ar = aR[r * k + j]; val ai = aI[r * k + j]; sr -= ar * bR[j] - ai * bI[j]; si -= ar * bI[j] + ai * bR[j] }
            val pr = aR[r * k + r]; val pi = aI[r * k + r]; val d = (pr * pr + pi * pi).let { if (it == 0.0) 1e-300 else it }
            bR[r] = (sr * pr + si * pi) / d; bI[r] = (si * pr - sr * pi) / d
        }
    }
}
