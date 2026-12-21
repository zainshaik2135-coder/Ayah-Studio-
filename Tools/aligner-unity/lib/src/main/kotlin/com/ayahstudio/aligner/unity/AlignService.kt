package com.ayahstudio.aligner.unity

import android.app.Service
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.Process
import android.util.Log
import java.io.File

/** Runs one alignment in its own process (":aligner"); QUIT ends the process, which frees the model's memory at once. */
class AlignService : Service() {
    companion object {
        const val START = 1; const val QUIT = 2          // app -> service
        const val STARTED = 10; const val PROGRESS = 11; const val DONE = 12; const val FAILED = 13  // service -> app
        const val TAG = "AyahAlign"
    }

    private var running = false

    private val inbox = Messenger(object : Handler(Looper.getMainLooper()) {
        override fun handleMessage(m: Message) {
            when (m.what) {
                START -> if (!running) { running = true; begin(Bundle(m.data), m.replyTo) }
                QUIT -> Process.killProcess(Process.myPid())
            }
        }
    })

    override fun onCreate() {
        super.onCreate()
        // ONNX Runtime's usage telemetry off, before the library loads (its starter is also cut from the manifest)
        android.system.Os.setenv("ORT_DISABLE_TELEMETRY", "1", true)
    }

    override fun onBind(intent: Intent?): IBinder = inbox.binder

    private fun begin(job: Bundle, reply: Messenger) {
        fun send(what: Int, fill: Bundle.() -> Unit = {}) {
            try { reply.send(Message.obtain(null, what).apply { data = Bundle().apply(fill) }) }
            catch (_: Throwable) { Process.killProcess(Process.myPid()) }  // the app is gone: nobody wants the result
        }
        send(STARTED)
        Thread({
            var last = 0L; var stage = ""
            try {
                val report = { s: String, f: Float ->
                    val now = System.currentTimeMillis()
                    if (s != stage || now - last >= 150 || f >= 1f) {
                        if (s != stage) Log.i(TAG, "stage $s")
                        stage = s; last = now
                        send(PROGRESS) { putString("stage", s); putFloat("f", f) }
                    }
                }
                val media = File(job.getString("media")!!); val out = File(job.getString("out")!!)
                val surah = job.getInt("surah")
                if (job.getBoolean("find")) StartFinder.run(this, media, job.getLong("fromMs"), job.getLong("toMs"), out, report)
                else AlignPipeline.run(this, media, job.getLong("fromMs"), job.getLong("toMs"), File(job.getString("models")!!),
                    if (surah > 0) AyahRange(surah, job.getInt("from"), job.getInt("to")) else null, out, report)
                send(DONE)
            } catch (e: AlignFailure) {
                Log.w(TAG, "failed ${e.code}: ${e.message}")
                send(FAILED) { putString("code", e.code); putString("message", e.message) }
            } catch (e: Throwable) {
                Log.e(TAG, "failed", e)
                send(FAILED) {
                    putString("code", if (e is OutOfMemoryError) "memory" else "error")
                    putString("message", e.message ?: e.javaClass.simpleName)
                }
            }
        }, "align").start()
    }
}
