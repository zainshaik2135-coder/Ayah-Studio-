package com.ayahstudio.aligner.unity

import android.content.Context
import android.net.Uri
import com.ayahstudio.aligner.AudioDecoder
import com.ayahstudio.aligner.ByEar
import com.ayahstudio.aligner.Cleaner
import com.ayahstudio.aligner.Level
import com.ayahstudio.aligner.MfaAligner
import com.ayahstudio.aligner.MfaRefine
import com.ayahstudio.aligner.NanoModel
import com.ayahstudio.aligner.NanoWord
import com.ayahstudio.aligner.Occurrence
import com.ayahstudio.aligner.Quran
import com.ayahstudio.aligner.Reference
import com.ayahstudio.aligner.Skipped
import com.ayahstudio.aligner.WordMatcher
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** A failure the user can act on; [code] tells the app which one. */
class AlignFailure(val code: String, message: String) : Exception(message)

/**
 * One recording -> timed Quran words. The steps and settings are the aligner app's (MainActivity.align with Nano,
 * Clean audio and MFA letters on); new here: only the clip's trimmed part is heard, and the ayahs are found, not asked.
 */
object AlignPipeline {
    fun run(ctx: Context, media: File, fromMs: Long, toMs: Long, models: File, only: AyahRange?, out: File,
            report: (String, Float) -> Unit) {
        val t0 = System.currentTimeMillis()
        val rate = AudioDecoder.RATE
        val all = AudioDecoder.decode(ctx, Uri.fromFile(media)) { report("Reading audio", it) }
        val i0 = (fromMs * rate / 1000).coerceIn(0, all.size.toLong()).toInt()
        val i1 = (toMs * rate / 1000).coerceIn(i0.toLong(), all.size.toLong()).toInt()
        val raw = if (i0 == 0 && i1 == all.size) all else all.copyOfRange(i0, i1)
        if (raw.size < rate / 2) throw AlignFailure("silent", "There is no sound in this part of the media.")
        val wave = Cleaner.clean(raw) { report("Cleaning audio", it) }
        val level = Level(wave)
        val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
        val t1 = System.currentTimeMillis()
        report("Listening", 0f)
        // the surah picked by hand after "not recognised": the words heard a moment ago are used again
        val memo = File(ctx.cacheDir, "ai-heard.json"); val key = "${media.path}|${media.length()}|$fromMs|$toMs"
        val quran = Quran(ctx)
        val finder = PassageFinder(quran)
        var ranges = if (only != null) listOf(only) else emptyList()
        var again: QuranWriter.Found? = null
        val m = WordMatcher()
        fun match(w: List<NanoWord>, ref: Reference) = m.run(w, ref, LongArray(w.size) { if (it > 0) level.quietMs(w[it - 1].endMs, w[it].startMs) else 0L })
        var filled: List<NanoWord>? = null
        val (text, words) = (if (only != null) remembered(memo, key) else null)
            ?: NanoModel(File(models, "nano"), threads).use { nano ->
                nano.transcribe(wave, level) { f -> report("Listening", f) }.also { heard ->
                    remember(memo, key, heard)
                    if (only == null) {
                        ranges = finder.find(heard.second)
                        if (ranges.isEmpty()) again = QuranWriter(quran, ctx.assets.open("quran-plain.txt").bufferedReader(Charsets.UTF_8).readLines()).find(nano, wave, heard.second, finder)
                    }
                    if (ranges.isNotEmpty() && again == null) finder.reference(ranges).let { r -> filled = Skipped.fill(heard.second, match(heard.second, r), r) { a, b -> nano.spot(wave, a, b) } }
                }
            }
        var said = again?.words ?: filled ?: words
        again?.let { ranges = listOf(it.range) }
        val t2 = System.currentTimeMillis()
        report("Matching", 0f)
        val ref = finder.reference(ranges)
        var occ: List<Occurrence> = emptyList()
        if (ranges.isNotEmpty()) {
            val mfa = MfaAligner(File(models, "mfa"))
            var passes = match(said, ref)
            if (again == null) ByEar.fill(said, passes, ref, wave, level) { mfa }.let { if (it !== said) { said = it; passes = match(it, ref) } }
            occ = m.occurrences(passes, said, ref, level)
            if (occ.isNotEmpty()) {
                MfaRefine.run(mfa, wave, occ, ref, level) { report("Timing letters", it) }
            }
        }
        // written even when nothing was found: what the model heard explains a failure
        out.writeText(json(occ, ref, ranges, fromMs, text, words.map { Triple(it.text, it.startMs, it.endMs) },
            raw.size * 1000L / rate, t2 - t1, System.currentTimeMillis() - t0).toString())
        if (ranges.isEmpty()) throw AlignFailure("unknown", "The surah could not be recognised.")
        if (occ.isEmpty()) throw AlignFailure("nomatch", "No words of this surah were recognised.")
    }

    private fun remember(f: File, key: String, r: Pair<String, List<NanoWord>>) {
        val a = JSONArray()
        for (w in r.second) a.put(JSONArray().put(w.text).put(w.startMs).put(w.endMs))
        try { f.writeText(JSONObject().put("key", key).put("text", r.first).put("words", a).toString()) } catch (_: Throwable) { }
    }

    private fun remembered(f: File, key: String): Pair<String, List<NanoWord>>? = try {
        val o = JSONObject(f.readText()); val a = o.getJSONArray("words")
        if (o.getString("key") != key) null
        else o.getString("text") to List(a.length()) { a.getJSONArray(it).let { w -> NanoWord(w.getString(0), w.getLong(1), w.getLong(2)) } }
    } catch (_: Throwable) { null }

    /** Times in seconds of the MEDIA (the clip's trimmed start added back). */
    private fun json(occ: List<Occurrence>, ref: Reference, ranges: List<AyahRange>, offset: Long, text: String,
                     heard: List<Triple<String, Long, Long>>, audioMs: Long, modelMs: Long, totalMs: Long): JSONObject {
        fun sec(ms: Long) = (ms + offset) / 1000.0
        val words = JSONArray()
        for (o in occ) {
            val w = ref.words[o.word]
            words.put(JSONObject().put("surah", w.surah).put("ayah", w.ayah).put("word", w.word).put("text", w.text)
                .put("start", sec(o.startMs)).put("end", sec(o.endMs)).put("estimated", o.estimated)
                .put("letters", JSONArray().also { a -> for (l in o.letters) a.put(sec(l)) })
                .put("madds", JSONArray().also { a ->
                    for (m in o.madds) a.put(JSONObject().put("rule", m.rule).put("golden", m.golden)
                        .put("harakat", Math.round(m.harakat * 100) / 100.0).put("start", sec(m.startMs)).put("end", sec(m.endMs)))
                }))
        }
        return JSONObject().put("words", words)
            .put("ranges", JSONArray().also { a -> for (r in ranges) a.put(JSONObject().put("surah", r.surah).put("from", r.from).put("to", r.to)) })
            .put("audioMs", audioMs).put("modelMs", modelMs).put("totalMs", totalMs).put("heardText", text)
            .put("heard", JSONArray().also { a -> for ((t, s, e) in heard) a.put(JSONObject().put("w", t).put("start", sec(s)).put("end", sec(e))) })
    }
}
