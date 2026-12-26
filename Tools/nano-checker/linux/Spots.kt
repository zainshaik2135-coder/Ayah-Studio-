package com.ayahstudio.aligner.pc

import com.ayahstudio.aligner.*
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Experiments on spots. <nano dir> <threads>, then lines "<audio.f32> \t <from s> \t <to s> \t <key>" -> what Nano writes for that spot alone;
 *  or "<audio.f32> \t gaps \t <ms> \t <result.json>" -> words NanoModel.relisten adds with this much voice in a gap. */
object Spots {
    @JvmStatic fun main(a: Array<String>) {
        var name = ""; var wave = FloatArray(0)
        fun show(w: List<NanoWord>, off: Double) = w.joinToString(" ") { "${it.text}@%.2f-%.2f".format(java.util.Locale.ROOT, off + it.startMs / 1000.0, off + it.endMs / 1000.0) }
        NanoModel(File(a[0]), a[1].toInt()).use { nano ->
            while (true) {
                val f = (readLine() ?: return).split('\t')
                if (f[0] != name) { val b = ByteBuffer.wrap(File(f[0]).readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer(); wave = Cleaner.clean(FloatArray(b.remaining()).also { b.get(it) }) { }; name = f[0] }
                if (f[1] == "gaps") {
                    val n = JSONObject(File(f[3]).readText()).getJSONArray("nanoWords"); val w = List(n.length()) { n.getJSONObject(it).let { x -> NanoWord(x.getString("w"), Math.round(x.getDouble("start") * 1000), Math.round(x.getDouble("end") * 1000)) } }
                    val t = System.currentTimeMillis(); val r = nano.relisten(wave, Level(wave), w, f[2].toLong()) { }
                    println("${File(f[3]).name}\t" + show(r.filter { it !in w }, 0.0) + "\t${System.currentTimeMillis() - t} ms"); System.out.flush(); continue
                }
                val i0 = (f[1].toDouble() * 16000).toInt().coerceIn(0, wave.size); val i1 = (f[2].toDouble() * 16000).toInt().coerceIn(i0, wave.size)
                println("${f[3]}\t" + show(nano.piece(wave.copyOfRange(i0, i1)).second, f[1].toDouble())); System.out.flush()
            }
        }
    }
}
