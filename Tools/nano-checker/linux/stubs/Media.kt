// Compile-only, see Android.kt.
package android.media

import android.content.Context
import android.net.Uri
import java.nio.ByteBuffer

object AudioFormat { const val ENCODING_PCM_FLOAT = 4 }
class MediaFormat {
    fun getString(k: String): String? = error("stub")
    fun getInteger(k: String): Int = error("stub")
    fun getLong(k: String): Long = error("stub")
    fun containsKey(k: String): Boolean = error("stub")
    companion object {
        const val KEY_MIME = "mime"; const val KEY_DURATION = "durationUs"; const val KEY_SAMPLE_RATE = "sample-rate"
        const val KEY_CHANNEL_COUNT = "channel-count"; const val KEY_PCM_ENCODING = "pcm-encoding"
    }
}
class MediaExtractor {
    fun setDataSource(c: Context, u: Uri, h: Map<String, String>?): Unit = error("stub")
    val trackCount: Int get() = error("stub")
    val sampleTime: Long get() = error("stub")
    fun getTrackFormat(i: Int): MediaFormat = error("stub")
    fun selectTrack(i: Int): Unit = error("stub")
    fun seekTo(us: Long, mode: Int): Unit = error("stub")
    fun readSampleData(b: ByteBuffer, o: Int): Int = error("stub")
    fun advance(): Boolean = error("stub")
    fun release(): Unit = error("stub")
    companion object { const val SEEK_TO_PREVIOUS_SYNC = 0 }
}
class MediaCodec {
    class BufferInfo { @JvmField var offset = 0; @JvmField var size = 0; @JvmField var flags = 0; @JvmField var presentationTimeUs = 0L }
    fun configure(f: MediaFormat, s: Any?, c: Any?, flags: Int): Unit = error("stub")
    fun start(): Unit = error("stub")
    fun stop(): Unit = error("stub")
    fun release(): Unit = error("stub")
    fun dequeueInputBuffer(us: Long): Int = error("stub")
    fun getInputBuffer(i: Int): ByteBuffer? = error("stub")
    fun queueInputBuffer(i: Int, o: Int, n: Int, us: Long, flags: Int): Unit = error("stub")
    fun dequeueOutputBuffer(b: BufferInfo, us: Long): Int = error("stub")
    fun getOutputBuffer(i: Int): ByteBuffer? = error("stub")
    fun releaseOutputBuffer(i: Int, r: Boolean): Unit = error("stub")
    val outputFormat: MediaFormat get() = error("stub")
    companion object {
        const val BUFFER_FLAG_END_OF_STREAM = 4; const val INFO_OUTPUT_FORMAT_CHANGED = -2
        fun createDecoderByType(m: String): MediaCodec = error("stub")
    }
}
