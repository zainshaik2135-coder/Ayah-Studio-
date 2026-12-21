package com.ayahstudio.aligner

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.sin

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import java.nio.ByteOrder

/** Growable float buffer (no boxing). */
class FloatList(initial: Int = 1 shl 16) {
    var data = FloatArray(initial); private set
    var size = 0; private set
    fun add(v: Float) {
        if (size == data.size) data = data.copyOf(data.size * 2)
        data[size++] = v
    }
    fun toArray(): FloatArray = data.copyOf(size)
}

/** Audio track of a local video/audio file -> 16 kHz mono floats in [-1, 1], on the device. */
object AudioDecoder {
    const val RATE = 16000

    /** [lengthMs] 0 = to the end. Only the part asked for is decoded. */
    fun decode(ctx: Context, uri: Uri, fromMs: Long = 0, lengthMs: Long = 0, onProgress: (Float) -> Unit): FloatArray {
        val ex = MediaExtractor()
        ex.setDataSource(ctx, uri, null)
        val track = (0 until ex.trackCount).firstOrNull {
            ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
        } ?: run { ex.release(); error("This file has no audio track") }
        ex.selectTrack(track)
        if (fromMs > 0) ex.seekTo(fromMs * 1000, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
        var firstUs = -1L                     // time of the first decoded sample: a seek lands a little early
        fun skip() = if (fromMs > 0 && firstUs >= 0) ((fromMs * 1000 - firstUs).coerceAtLeast(0) * RATE / 1_000_000).toInt() else 0
        val wanted = if (lengthMs > 0) (lengthMs * RATE / 1000).toInt() else Int.MAX_VALUE
        val fmt = ex.getTrackFormat(track)
        val mime = fmt.getString(MediaFormat.KEY_MIME)!!
        val durUs = if (fmt.containsKey(MediaFormat.KEY_DURATION)) fmt.getLong(MediaFormat.KEY_DURATION) else 0L

        val codec = MediaCodec.createDecoderByType(mime)
        codec.configure(fmt, null, null, 0)
        codec.start()

        var rate = fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        var channels = fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        var isFloat = false
        var resampler: Resampler? = null
        val out = FloatList()
        var mono = FloatArray(8192)
        val info = MediaCodec.BufferInfo()
        var inDone = false
        var outDone = false
        try {
            while (!outDone && (wanted == Int.MAX_VALUE || out.size < skip() + wanted)) {
                if (!inDone) {
                    val i = codec.dequeueInputBuffer(10_000)
                    if (i >= 0) {
                        val buf = codec.getInputBuffer(i)!!
                        val n = ex.readSampleData(buf, 0)
                        if (n < 0) {
                            codec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            inDone = true
                        } else {
                            codec.queueInputBuffer(i, 0, n, ex.sampleTime, 0)
                            if (durUs > 0) onProgress((ex.sampleTime.toFloat() / durUs).coerceIn(0f, 1f))
                            ex.advance()
                        }
                    }
                }
                val o = codec.dequeueOutputBuffer(info, 10_000)
                if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    val f = codec.outputFormat
                    rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                    channels = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                    isFloat = f.containsKey(MediaFormat.KEY_PCM_ENCODING) &&
                        f.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
                } else if (o >= 0) {
                    if (info.size > 0) {
                        if (firstUs < 0) firstUs = info.presentationTimeUs
                        val buf = codec.getOutputBuffer(o)!!
                        buf.position(info.offset); buf.limit(info.offset + info.size)
                        val bb = buf.slice().order(ByteOrder.LITTLE_ENDIAN)
                        val frames: Int
                        if (isFloat) {
                            val fb = bb.asFloatBuffer()
                            frames = fb.remaining() / channels
                            if (mono.size < frames) mono = FloatArray(frames)
                            for (k in 0 until frames) {
                                var s = 0f
                                for (c in 0 until channels) s += fb.get()
                                mono[k] = s / channels
                            }
                        } else {
                            val sb = bb.asShortBuffer()
                            frames = sb.remaining() / channels
                            if (mono.size < frames) mono = FloatArray(frames)
                            for (k in 0 until frames) {
                                var s = 0f
                                for (c in 0 until channels) s += sb.get() / 32768f
                                mono[k] = s / channels
                            }
                        }
                        val r = resampler ?: Resampler(rate).also { resampler = it }
                        r.feed(mono, frames, out)
                    }
                    codec.releaseOutputBuffer(o, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outDone = true
                }
            }
        } finally {
            codec.stop(); codec.release(); ex.release()
        }
        resampler?.finish(out)
        onProgress(1f)
        val from = minOf(skip(), out.size)
        if (from == 0 && out.size <= wanted) return out.toArray()
        return out.data.copyOfRange(from, if (wanted < out.size - from) from + wanted else out.size)
    }

    /**
     * Streaming windowed-sinc resampler to 16 kHz (Hann window, 32 input samples each side, cut-off 7.6 kHz:
     * the model's mel bank stops there). The earlier 2-sample average let hiss above 8 kHz fold into the speech
     * band and the model heard less on the phone than on the PC (ffmpeg); this matches ffmpeg's hearing.
     */
    private class Resampler(private val src: Int) {
        private val step = src.toDouble() / RATE
        private val fc = minOf(7600.0, 0.45 * src) / src
        private val half = 32
        private val phases = 512
        private val table = Array(phases) { ph ->
            val frac = ph.toDouble() / phases
            DoubleArray(2 * half) { k ->
                val d = frac - (k - half + 1)  // t - tap, tap = base + (k - half + 1)
                val x = 2 * fc * d
                val sinc = if (abs(x) < 1e-12) 1.0 else sin(PI * x) / (PI * x)
                2 * fc * sinc * (0.5 + 0.5 * cos(PI * d / half))
            }
        }
        private var buf = FloatArray(1 shl 16)
        private var bufStart = 0L   // input index of buf[0]
        private var count = 0L      // input samples received
        private var nOut = 0L

        fun feed(x: FloatArray, n: Int, out: FloatList) {
            if (src == RATE) { for (i in 0 until n) out.add(x[i]); return }
            val used = (count - bufStart).toInt()
            if (used + n > buf.size) {
                // drop what no future output needs, then grow if still short
                val keepFrom = maxOf(bufStart, floor(nOut * step).toLong() - half)
                val drop = (keepFrom - bufStart).toInt()
                System.arraycopy(buf, drop, buf, 0, used - drop)
                bufStart = keepFrom
                val nowUsed = used - drop
                if (nowUsed + n > buf.size) buf = buf.copyOf(maxOf(buf.size * 2, nowUsed + n))
            }
            System.arraycopy(x, 0, buf, (count - bufStart).toInt(), n)
            count += n
            emit(out, false)
        }

        fun finish(out: FloatList) { if (src != RATE) emit(out, true) }

        private fun emit(out: FloatList, last: Boolean) {
            while (true) {
                val t = nOut * step
                val base = floor(t).toLong()
                if (last) { if (t > count - 1) break } else if (base + half >= count) break
                val w = table[((t - base) * phases).toInt().coerceIn(0, phases - 1)]
                var acc = 0.0
                for (k in 0 until 2 * half) {
                    val idx = base + (k - half + 1)
                    if (idx < 0 || idx >= count) continue
                    acc += buf[(idx - bufStart).toInt()] * w[k]
                }
                out.add(acc.toFloat())
                nOut++
            }
        }
    }
}
