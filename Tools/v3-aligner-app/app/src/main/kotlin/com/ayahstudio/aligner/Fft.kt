package com.ayahstudio.aligner

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** In-place radix-2 complex FFT of a fixed power-of-two size (Nano mel, MFA MFCC, the WPE clean-up). */
class Fft(val n: Int) {
    private val cosT = DoubleArray(n / 2) { cos(2 * PI * it / n) }
    private val sinT = DoubleArray(n / 2) { sin(2 * PI * it / n) }
    private val rev = IntArray(n)

    init {
        require(n > 1 && n and (n - 1) == 0) { "FFT size must be a power of two" }
        var bits = 0
        while (1 shl bits < n) bits++
        for (i in 0 until n) {
            var r = 0
            for (b in 0 until bits) r = r or (((i shr b) and 1) shl (bits - 1 - b))
            rev[i] = r
        }
    }

    /** Forward (e^-i) or inverse (e^+i, unscaled) transform of re/im in place. */
    fun transform(re: DoubleArray, im: DoubleArray, inverse: Boolean = false) {
        for (i in 0 until n) {
            val j = rev[i]
            if (j > i) {
                var t = re[i]; re[i] = re[j]; re[j] = t
                t = im[i]; im[i] = im[j]; im[j] = t
            }
        }
        val sg = if (inverse) 1.0 else -1.0
        var size = 2
        while (size <= n) {
            val half = size shr 1; val step = n / size
            var s = 0
            while (s < n) {
                for (k in 0 until half) {
                    val wr = cosT[k * step]; val wi = sg * sinT[k * step]
                    val a = s + k; val b = a + half
                    val xr = re[b] * wr - im[b] * wi; val xi = re[b] * wi + im[b] * wr
                    re[b] = re[a] - xr; im[b] = im[a] - xi
                    re[a] += xr; im[a] += xi
                }
                s += size
            }
            size = size shl 1
        }
    }

    /** |X[k]|^2 for k in 0..n/2 of a real frame (frame is overwritten). */
    fun power(frame: DoubleArray, scratchIm: DoubleArray, out: DoubleArray) {
        java.util.Arrays.fill(scratchIm, 0.0)
        transform(frame, scratchIm)
        for (k in 0..n / 2) out[k] = frame[k] * frame[k] + scratchIm[k] * scratchIm[k]
    }
}
