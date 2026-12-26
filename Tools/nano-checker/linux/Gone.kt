package com.ayahstudio.aligner.pc

import com.ayahstudio.aligner.*
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Experiment: can MFA tell whether a word Nano left out was read? <assets> <mfa dir>, then lines "<audio.f32> \t <result.json>". For words A B C read in order:
 *  how much better MFA fits A B C than A C, once as it is ("read") and once with B cut out of the sound ("gone"). */
object Gone {
    @JvmStatic fun main(a: Array<String>) {
        val mfa = MfaAligner(File(a[1])); val rnd = java.util.Random(5)
        while (true) {
            val f = (readLine() ?: return).split('\t'); val b = ByteBuffer.wrap(File(f[0]).readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            val wave = Cleaner.clean(FloatArray(b.remaining()).also { b.get(it) }) { }; val (mf, nT) = mfa.mfcc(wave); val cm = mfa.cmvnMean(mf, nT)
            val j = JSONObject(File(f[1]).readText()).getJSONArray("words"); val w = List(j.length()) { j.getJSONObject(it) }
            if (f[2] == "stop") { stops(File(f[1]).name.take(28), w, mfa, mf, nT, cm, Level(wave)); continue }
            if (f[2] == "real") { real(File(f[1]).name.take(28), w, mfa, mf, nT, cm); continue }
            val at = (1 until w.size - 1).filter { i -> (i - 1..i + 1).all { !w[it].getBoolean("estimated") && !w[it].has("why") } && w[i].getInt("ayah") > 0 && (i - 1..i).all { w[it].getInt("ayah") == w[it + 1].getInt("ayah") && w[it].getInt("word") + 1 == w[it + 1].getInt("word") } &&
                w[i + 1].getDouble("start") - w[i].getDouble("end") < 0.25 && w[i].getDouble("start") - w[i - 1].getDouble("end") < 0.25 }.shuffled(rnd).take(f[2].toInt())
            for (i in at) {
                val (mw, wm) = mfa.ayahs[w[i].getInt("surah") * 1000 + w[i].getInt("ayah")] ?: continue; val k = w[i].getInt("word") - 1; if (k + 1 !in wm.indices) continue
                val x = wm[k - 1]; val y = wm[k]; val z = wm[k + 1]; if (y != x + 1 || z != y + 1) continue
                fun s(d: Double) = (d * 16000).toInt().coerceIn(0, wave.size)
                val s0 = s(w[i - 1].getDouble("start")); val s1 = s(w[i].getDouble("start")); val s2 = s(w[i].getDouble("end")); val s3 = s(w[i + 1].getDouble("end")); if (s2 - s1 < 1600 || s3 - s0 > 16000 * 20) continue
                fun gain(p: FloatArray): String { val (m, n) = mfa.mfcc(p); val full = mfa.align(m, 0, n, cm, listOf(mw[x], mw[y], mw[z])); val less = mfa.align(m, 0, n, cm, listOf(mw[x], mw[z])); if (full == null || less == null) return "-"
                    val ys = full.segs.filter { it.word == 1 }; return "%.1f %d".format(java.util.Locale.ROOT, (full.llPerFrame - less.llPerFrame) * n, if (ys.isEmpty()) 0 else ys.last().end - ys.first().start) }
                println("${File(f[1]).name.take(10)}\t${w[i - 1].getString("text")} ${w[i].getString("text")} ${w[i + 1].getString("text")}\t${WordMatcher.skeleton(w[i].getString("text")).length}\t${gain(wave.copyOfRange(s0, s3))}\t${gain(wave.copyOfRange(s0, s1) + wave.copyOfRange(s2, s3))}"); System.out.flush()
            }
        }
    }

    /** The words that are missing in the captions between two that follow each other closely. */
    fun real(id: String, w: List<JSONObject>, mfa: MfaAligner, mf: FloatArray, nT: Int, cm: DoubleArray) {
        for ((p, q) in w.zipWithNext()) {
            if (p.getInt("surah") != q.getInt("surah") || p.getInt("ayah") != q.getInt("ayah") || p.getInt("ayah") < 1) continue
            val a = p.getInt("word"); val c = q.getInt("word"); if (c - a !in 2..4) continue
            val (mw, wm) = mfa.ayahs[p.getInt("surah") * 1000 + p.getInt("ayah")] ?: continue; if (c - 1 !in wm.indices) continue
            val f0 = (p.getDouble("start") * 100).toInt(); val f1 = minOf(nT, (q.getDouble("end") * 100).toInt()); val x = wm[a - 1]; val z = wm[c - 1]
            val full = mfa.align(mf, f0, f1, cm, mw.subList(x, z + 1)); val less = mfa.align(mf, f0, f1, cm, listOf(mw[x], mw[z])); if (full == null || less == null) { println("$id\tnull"); continue }
            val ys = full.segs.filter { it.word in 1 until z - x }
            println("$id\t${p.getInt("surah")}:${p.getInt("ayah")}:${a + 1}\t${mw.subList(x, z + 1).joinToString(" ")}\t%.1f\t%d\t%.2f".format(java.util.Locale.ROOT, (full.llPerFrame - less.llPerFrame) * (f1 - f0), if (ys.isEmpty()) 0 else ys.last().end - ys.first().start, p.getDouble("start")))
        }
        System.out.flush()
    }

    /** At a stop: does MFA find the word B after A when it was read (A B |), and not when it was not (B | laid over with B C)? */
    fun stops(id: String, w: List<JSONObject>, mfa: MfaAligner, mf: FloatArray, nT: Int, cm: DoubleArray, level: Level) {
        for (i in 1 until w.size) {
            val b = w[i]; val end = (b.getDouble("end") * 1000).toLong(); val next = if (i + 1 < w.size) (w[i + 1].getDouble("start") * 1000).toLong() else nT * 10L
            if (next - end < 500 || b.getBoolean("estimated") || b.has("why") || b.getInt("ayah") < 1) continue
            val a = w[i - 1]; val (mw, wm) = mfa.ayahs[b.getInt("surah") * 1000 + b.getInt("ayah")] ?: continue; val k = b.getInt("word") - 1; if (k !in wm.indices) continue
            fun gain(from: Double, x: Int, y: Int): String { val f0 = (from * 100).toInt(); val f1 = minOf(nT, ((end + 100) / 10).toInt()); if (f1 - f0 !in 20..1200) return "-"
                val two = mfa.align(mf, f0, f1, cm, listOf(mw[x], mw[y])) ?: return "-"; val one = mfa.align(mf, f0, f1, cm, listOf(mw[x])) ?: return "-"; val ys = two.segs.filter { it.word == 1 }
                return "%.1f %d".format(java.util.Locale.ROOT, (two.llPerFrame - one.llPerFrame) * (f1 - f0), if (ys.isEmpty()) 0 else ys.last().end - ys.first().start) }
            val was = if (a.getInt("ayah") == b.getInt("ayah") && a.getInt("word") + 1 == b.getInt("word") && k > 0 && wm[k] == wm[k - 1] + 1 && b.getDouble("start") - a.getDouble("end") < 0.25) gain(a.getDouble("start"), wm[k - 1], wm[k]) else "-"
            val not = if (wm[k] + 1 < mw.size) gain(b.getDouble("start"), wm[k], wm[k] + 1) else "-"
            println("$id\t${b.getString("text")} (${if (wm[k] + 1 < mw.size) mw[wm[k] + 1] else ""})\t%.2f\t$was\t$not".format(java.util.Locale.ROOT, b.getDouble("start")))
        }
        System.out.flush()
    }
}

/** Experiment: the border between two words, Nano's against MFA's. Lines "<audio.f32> \t <result.json>". */
object Edge {
    @JvmStatic fun main(a: Array<String>) {
        val mfa = MfaAligner(File(a[1]))
        while (true) {
            val f = (readLine() ?: return).split('\t'); val b = ByteBuffer.wrap(File(f[0]).readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            val wave = Cleaner.clean(FloatArray(b.remaining()).also { b.get(it) }) { }; val (mf, nT) = mfa.mfcc(wave); val cm = mfa.cmvnMean(mf, nT); val level = Level(wave)
            val r = JSONObject(File(f[1]).readText()); val w = r.getJSONArray("words").let { j -> List(j.length()) { j.getJSONObject(it) } }; val n = r.getJSONArray("nanoWords").let { j -> List(j.length()) { j.getJSONObject(it) } }.associateBy { Math.round(it.getDouble("start") * 100) }
            for ((p, q) in w.zipWithNext()) {
                val x = n[Math.round(p.getDouble("start") * 100)] ?: continue; val y = n[Math.round(q.getDouble("start") * 100)] ?: continue
                if (p.getInt("ayah") < 1 || p.getInt("ayah") != q.getInt("ayah") || p.getInt("word") + 1 != q.getInt("word") || p.has("why") || q.has("why")) continue
                val (mw, wm) = mfa.ayahs[p.getInt("surah") * 1000 + p.getInt("ayah")] ?: continue; val k = p.getInt("word") - 1; if (k + 1 !in wm.indices || wm[k + 1] != wm[k] + 1) continue
                val f0 = (p.getDouble("start") * 100).toInt(); val f1 = minOf(nT, (q.getDouble("end") * 100).toInt()); if (f1 - f0 !in 20..1200) continue
                val e = mfa.align(mf, f0, f1, cm, listOf(mw[wm[k]], mw[wm[k + 1]])) ?: continue; val s = e.segs.firstOrNull { it.word == 1 } ?: continue; val z = e.segs.last { it.word == 0 }
                val quiet = level.quietMs((x.getDouble("end") * 1000).toLong(), (y.getDouble("start") * 1000).toLong())
                println("${File(f[1]).name.take(12)}\t${p.getString("text")} | ${q.getString("text")}\t%.2f\t%.2f\t%.2f\t%.2f\t%.2f\t%.2f\t$quiet".format(java.util.Locale.ROOT, x.getDouble("start"), x.getDouble("end"), y.getDouble("start"), y.getDouble("end"), (f0 + z.end) / 100.0, (f0 + s.start) / 100.0))
            }
            System.out.flush()
        }
    }
}
