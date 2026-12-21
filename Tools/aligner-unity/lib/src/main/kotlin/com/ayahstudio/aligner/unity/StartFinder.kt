package com.ayahstudio.aligner.unity

import android.content.Context
import android.net.Uri
import com.ayahstudio.aligner.AudioDecoder
import com.ayahstudio.aligner.Quran
import com.ayahstudio.aligner.TajweedModel
import org.json.JSONObject
import java.io.File

/**
 * Which word does a recitation start with? Port of Tools/tap-captions/find_passage.py (keep in step): Tajweed-v2
 * hears the first seconds, its consonants are aligned (Smith-Waterman) with those of all 114 surahs in one pass; the
 * best place wins only when it is clearly better than every other one, else no answer (the user picks the surah).
 */
class StartFinder(private val quran: Quran) {
    /** A word of the Quran; ayah 0 = the Bismillah before a surah. */
    data class Tag(val surah: Int, val ayah: Int, val word: Int)
    class Start(val ok: Boolean, val tag: Tag?, val auzubillah: Boolean, val timeMs: Long, val score: Float, val lead: Float,
                val listenedMs: Long, val heard: String)

    private class Letters(val codes: IntArray, val source: IntArray)
    private class Hit(val score: Float, val lead: Float, val first: Int, val start: Tag)
    /** Best local alignment ending at every reference position: score, heard start, reference start. */
    private class Local(n: Int) { val best = FloatArray(n + 1); val heardFrom = IntArray(n + 1); val refFrom = IntArray(n + 1) }

    private val ref: IntArray
    private val tags: Array<Tag>
    private val surahAt = IntArray(115) { -1 }
    private val wordAt: IntArray
    private val opener = OPENER.mapNotNull { CODE[it] }.toIntArray()

    init {
        val symbols = ArrayList<String>(); val owner = ArrayList<Tag>()
        for (s in 1..114) {
            val r = quran.reference(s, 1, s, quran.ayahCount(s))
            val words = r.words.map { Tag(s, it.ayah, it.word) }
            for (u in r.ids.indices) {
                val w = words[r.unitWord[u]]
                if (w.ayah != 0 && r.unitFlags[u] and com.ayahstudio.aligner.Reference.OPTIONAL != 0) continue
                symbols.add(quran.tokens[r.ids[u]]); owner.add(w)
            }
        }
        val l = consonants(symbols)
        ref = l.codes
        tags = Array(l.source.size) { owner[l.source[it]] }
        wordAt = IntArray(tags.size)
        for (k in tags.indices) {
            if (surahAt[tags[k].surah] < 0) surahAt[tags[k].surah] = k
            wordAt[k] = if (k > 0 && tags[k - 1] == tags[k]) wordAt[k - 1] else k
        }
    }

    /** A held letter counts once; source = index of the symbol each code came from. */
    private fun consonants(symbols: List<String>): Letters {
        val codes = ArrayList<Int>(); val source = ArrayList<Int>()
        var last = '\u0000'
        symbols.forEachIndexed { i, text ->
            for (c in text) {
                val ch = SAME[c] ?: c
                if (ch == last) continue
                last = ch
                CODE[ch]?.let { codes.add(it); source.add(i) }
            }
        }
        return Letters(codes.toIntArray(), source.toIntArray())
    }

    private fun align(heard: IntArray, count: Int, text: IntArray, from: Int, to: Int): Local {
        val n = to - from
        val out = Local(n)
        val h = FloatArray(n + 1); val hs = IntArray(n + 1); val rs = IntArray(n + 1) { it }
        for (i in 0 until count) {
            val row = SCORE[heard[i]]
            var diag = h[0]; var diagHs = hs[0]; var diagRs = rs[0]
            h[0] = 0f; hs[0] = i + 1; rs[0] = 0
            for (j in 1..n) {
                val oldH = h[j]; val oldHs = hs[j]; val oldRs = rs[j]
                var v = oldH + GAP; var a = oldHs; var b = oldRs
                val d = diag + row[text[from + j - 1]]
                if (d > v) { v = d; a = diagHs; b = diagRs }
                val left = h[j - 1] + GAP                      // a letter of the text that was not heard
                if (left > v) { v = left; a = hs[j - 1]; b = rs[j - 1] }
                if (v <= 0f) { v = 0f; a = i + 1; b = j }
                h[j] = v; hs[j] = a; rs[j] = b
                if (v > out.best[j]) { out.best[j] = v; out.heardFrom[j] = a; out.refFrom[j] = b }
                diag = oldH; diagHs = oldHs; diagRs = oldRs
            }
        }
        return out
    }

    private fun top(v: FloatArray): Int { var k = 0; for (i in v.indices) if (v[i] > v[k]) k = i; return k }

    private fun search(heard: IntArray): Hit? {
        if (heard.size < 6) return null
        val all = align(heard, heard.size, ref, 0, ref.size)
        val e = top(all.best)
        val j0 = all.refFrom[e]
        var rival = 0f
        for (k in all.best.indices) {
            if (k in maxOf(0, j0 - 40) until e + 60) continue
            // the tail of the same alignment decays after its end; anything starting inside it is not a rival
            if (all.refFrom[k] >= j0 - 5 && all.refFrom[k] < e) continue
            rival = maxOf(rival, all.best[k])
        }
        // a reciter repeats phrases: what was heard before the best stretch may be an earlier reading nearby
        val lo = maxOf(surahAt[tags[minOf(j0, tags.size - 1)].surah], j0 - 500); val hi = minOf(ref.size, e + 20)
        var first = all.heardFrom[e]; var start = j0
        while (first >= 5) {
            val near = align(heard, first, ref, lo, hi)
            val k = top(near.best)
            if (near.best[k] < 4.5f) break
            first = near.heardFrom[k]; start = lo + near.refFrom[k]
        }
        // only the tail of a word matched: the recitation starts with the word after it
        start = minOf(start, tags.size - 1)
        var stop = start
        while (stop < tags.size && tags[stop] == tags[start]) stop++
        if (start > wordAt[start] && stop - start < (stop - wordAt[start]) / 2.0 && stop < tags.size) start = stop
        return Hit(all.best[e], all.best[e] - rival, first, tags[start])
    }

    fun find(wave: FloatArray, model: TajweedModel, report: (String, Float) -> Unit = { _, _ -> }): Start {
        var out = Start(false, null, false, 0, 0f, 0f, 0, "")
        for ((n, seconds) in LISTEN.withIndex()) {
            val cut = if (wave.size > seconds * RATE) wave.copyOf(seconds * RATE) else wave
            report("Listening", n / LISTEN.size.toFloat())
            val chars = model.chars(cut)
            val heard = consonants(chars.map { it.s })
            val hit = search(heard.codes)
            val text = chars.joinToString("") { it.s }; val ms = cut.size * 1000L / RATE
            out = Start(false, null, false, 0, 0f, 0f, ms, text)
            if (hit != null) {
                val auz = hit.first >= 5 && align(heard.codes, hit.first, opener, 0, opener.size).best.max() >= 6f
                val at = chars[heard.source[minOf(hit.first, heard.source.size - 1)]].startMs
                out = Start(hit.score >= MIN_SCORE && hit.lead >= MIN_LEAD, hit.start, auz, at, hit.score, hit.lead, ms, text)
            }
            if (out.ok || cut.size == wave.size) break
        }
        return out
    }

    companion object {
        private const val RATE = 16000
        private val LISTEN = intArrayOf(12, 20, 30, 45)       // hear this much; a clear answer stops early
        private const val MATCH = 1f; private const val MISS = -0.9f; private const val GAP = -0.7f; private const val NEAR = 0.2f
        private const val MIN_SCORE = 10f; private const val MIN_LEAD = 3f
        private const val CONSONANTS = "ءبتثجحخدذرزسشصضطظعغفقكلمنهوي"
        private val SAME = mapOf('ں' to 'ن', '۾' to 'م')
        private val CONFUSED = listOf("ءعه", "ذدزظض", "سصث", "تطد", "كقغخ", "حهخ", "نم")
        private const val OPENER = "ءعذبللهمنششيطنررجم"
        private val CODE = CONSONANTS.withIndex().associate { it.value to it.index }
        private val SCORE = Array(CONSONANTS.length) { FloatArray(CONSONANTS.length) { MISS } }.also { m ->
            for (g in CONFUSED) for (a in g) for (b in g) m[CODE[a]!!][CODE[b]!!] = NEAR
            for (k in m.indices) m[k][k] = MATCH
        }

        private const val MODEL = "tajweed_v2.onnx"

        /** The model travels inside the app; ONNX Runtime wants it as a file. */
        private fun model(ctx: Context): File {
            val version = ctx.packageManager.getPackageInfo(ctx.packageName, 0).lastUpdateTime
            val file = File(ctx.noBackupFilesDir, "tajweed_v2-$version.onnx")
            if (file.length() > 0) return file
            ctx.noBackupFilesDir.listFiles { f -> f.name.startsWith("tajweed_v2") }?.forEach { it.delete() }
            val part = File(ctx.noBackupFilesDir, "tajweed_v2.part")
            ctx.assets.open(MODEL).use { i -> part.outputStream().use { i.copyTo(it) } }
            if (!part.renameTo(file)) throw AlignFailure("error", "The speech model could not be unpacked.")
            return file
        }

        fun run(ctx: Context, media: File, fromMs: Long, toMs: Long, out: File, report: (String, Float) -> Unit) {
            val t0 = System.currentTimeMillis()
            val length = minOf(toMs - fromMs, LISTEN.last() * 1000L)
            if (length < 500) throw AlignFailure("silent", "This part of the media is too short.")
            val wave = AudioDecoder.decode(ctx, Uri.fromFile(media), fromMs, length) { report("Reading audio", it) }
            if (wave.size < RATE / 2) throw AlignFailure("silent", "There is no sound in this part of the media.")
            val quran = Quran(ctx)
            val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
            val t1 = System.currentTimeMillis()
            val r = TajweedModel(model(ctx), quran.tokens, threads).use { StartFinder(quran).find(wave, it, report) }
            out.writeText(JSONObject().put("ok", r.ok).put("surah", r.tag?.surah ?: 0).put("ayah", r.tag?.ayah ?: 0)
                .put("word", r.tag?.word ?: 0).put("auzubillah", r.auzubillah).put("time", (fromMs + r.timeMs) / 1000.0)
                .put("score", r.score.toDouble()).put("lead", r.lead.toDouble()).put("listened", r.listenedMs / 1000.0)
                .put("heard", r.heard).put("readMs", t1 - t0).put("totalMs", System.currentTimeMillis() - t0).toString())
        }
    }
}
