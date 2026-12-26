package com.ayahstudio.aligner.pc

import com.ayahstudio.aligner.*
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Experiment: which ayah does Nano write when only the Quran is allowed? <nano dir> <"s:a \t text" file> <threads>, stdin "<audio.f32> \t <from s> \t <id>" -> id, cost of free writing, ms, best "s:a=cost=text" */
object Sound {
    @JvmStatic fun main(a: Array<String>) {
        NanoModel(File(a[0]), a[2].toInt()).use { nano ->
            val t = File(a[1]).readLines().map { l -> l.split('\t').let { it[0] to it[1] } }; val texts = t.map { it.second }
            while (true) {
                val f = (readLine() ?: return).split('\t'); val b = ByteBuffer.wrap(File(f[0]).readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer(); val wave = Cleaner.clean(FloatArray(b.remaining()).also { b.get(it) }) { }
                val i0 = (f[1].toDouble() * 16000).toInt().coerceIn(0, wave.size); val t0 = System.currentTimeMillis()
                val (r, free) = nano.quranOnly(wave.copyOfRange(i0, wave.size), texts)
                println("${f[2]}\t%.3f\t${System.currentTimeMillis() - t0}\t".format(java.util.Locale.ROOT, free) + r.take(4).joinToString("|") { "${t[it.start].first}=%.3f=${it.text}".format(java.util.Locale.ROOT, it.cost) }); System.out.flush()
            }
        }
    }
}
