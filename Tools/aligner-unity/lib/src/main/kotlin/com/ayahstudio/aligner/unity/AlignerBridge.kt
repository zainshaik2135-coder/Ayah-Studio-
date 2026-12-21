package com.ayahstudio.aligner.unity

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import com.ayahstudio.aligner.MfaAligner
import com.ayahstudio.aligner.NanoModel
import java.io.File

/**
 * What Unity calls (static, JNI by name: AndroidAligner.cs; never rename). One job at a time; Unity polls [state].
 * States: idle, running, done, failed.
 */
object AlignerBridge {
    @Volatile private var state = "idle"
    @Volatile private var stage = ""
    @Volatile private var fraction = 0f
    @Volatile private var code = ""
    @Volatile private var message = ""
    private var link: Link? = null

    @JvmStatic fun state() = state
    @JvmStatic fun stage() = stage
    @JvmStatic fun fraction() = fraction
    @JvmStatic fun code() = code
    @JvmStatic fun message() = message

    @JvmStatic fun modelsDir(ctx: Context): String = File(ctx.getExternalFilesDir(null), "models").absolutePath

    /** First model file that is not on the phone, or "" when all are there. */
    @JvmStatic fun missingModel(ctx: Context): String {
        val dir = File(modelsDir(ctx))
        for ((sub, files) in listOf("nano" to NanoModel.FILES, "mfa" to MfaAligner.FILES))
            for (f in files) if (File(File(dir, sub), f).length() <= 0L) return "$sub/$f"
        return ""
    }

    /** surah 0 = find the ayahs from the recitation. Result JSON is written to [out]. */
    @JvmStatic fun start(ctx: Context, media: String, fromMs: Long, toMs: Long, surah: Int, from: Int, to: Int, out: String): Boolean {
        return begin(ctx, Bundle().apply {
            putString("media", media); putLong("fromMs", fromMs); putLong("toMs", toMs)
            putInt("surah", surah); putInt("from", from); putInt("to", to)
            putString("models", modelsDir(ctx)); putString("out", out)
        })
    }

    /** Tap captioning: which word does this part of the media start with? Its small model is inside the app. */
    @JvmStatic fun find(ctx: Context, media: String, fromMs: Long, toMs: Long, out: String): Boolean =
        begin(ctx, Bundle().apply {
            putBoolean("find", true)
            putString("media", media); putLong("fromMs", fromMs); putLong("toMs", toMs); putString("out", out)
        })

    private fun begin(ctx: Context, job: Bundle): Boolean {
        cancel()
        File(job.getString("out")!!).delete()
        stage = "Starting"; fraction = 0f; code = ""; message = ""; state = "running"
        val l = Link(ctx.applicationContext, job)
        link = l
        val ok = l.app.bindService(Intent(l.app, AlignService::class.java), l, Context.BIND_AUTO_CREATE or Context.BIND_IMPORTANT)
        if (!ok) l.fail("error", "The alignment service could not start.")
        return ok
    }

    @JvmStatic fun cancel() {
        link?.close()
        link = null
        state = "idle"
    }

    private class Link(val app: Context, val job: Bundle) : ServiceConnection {
        private var service: Messenger? = null
        private var started = false
        private var closed = false

        private val inbox = Messenger(object : Handler(Looper.getMainLooper()) {
            override fun handleMessage(m: Message) {
                if (closed) return
                when (m.what) {
                    AlignService.STARTED -> started = true
                    AlignService.PROGRESS -> { stage = m.data.getString("stage") ?: ""; fraction = m.data.getFloat("f") }
                    AlignService.DONE -> { fraction = 1f; close(); state = "done" }
                    AlignService.FAILED -> fail(m.data.getString("code") ?: "error", m.data.getString("message") ?: "")
                }
            }
        })

        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            if (closed) return
            service = Messenger(binder)
            try { service!!.send(Message.obtain(null, AlignService.START).apply { data = job; replyTo = inbox }) }
            catch (_: Throwable) { }  // died at once: onServiceDisconnected follows, then a fresh process connects
        }

        override fun onServiceDisconnected(name: ComponentName) {
            service = null
            // before STARTED it was the previous job's process going down; Android connects a new one by itself
            if (!closed && started) fail("memory", "The phone stopped the alignment, most likely because memory ran out.")
        }

        fun fail(c: String, text: String) { code = c; message = text; close(); state = "failed" }

        /** Unbind first (Android then does not restart it), then end the process. */
        fun close() {
            if (closed) return
            closed = true
            try { app.unbindService(this) } catch (_: Throwable) { }
            try { service?.send(Message.obtain(null, AlignService.QUIT)) } catch (_: Throwable) { }
            service = null
        }
    }
}
