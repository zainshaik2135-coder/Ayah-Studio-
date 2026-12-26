package com.ayahstudio.aligner.pc

import com.ayahstudio.aligner.*
import com.ayahstudio.aligner.unity.AyahRange
import com.ayahstudio.aligner.unity.PassageFinder
import com.ayahstudio.aligner.unity.QuranWriter
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * The phone app's Nano chain on the PC: the SAME Kotlin files (build.sh compiles them from Tools/v3-aligner-app), the same
 * steps as MainActivity.align (Nano + Clean audio + MFA). Only reading the media differs (ffmpeg, in serve.py).
 *   <audio.f32 16 kHz mono> <out.json> <nano dir> <mfa dir> <assets dir> <heard cache.json> [surah from to]
 * No range = the ayahs are found (PassageFinder of the Unity app). Prints "P <stage>|<0..1>" for the page.
 */
fun main(a: Array<String>) {
    var last = ""
    fun report(stage: String, f: Float) { val s = "P $stage|${"%.2f".format(java.util.Locale.ROOT, f)}"; if (s != last) { last = s; println(s); System.out.flush() } }
    val bytes = ByteBuffer.wrap(File(a[0]).readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
    val raw = FloatArray(bytes.remaining()).also { bytes.get(it) }
    val wave = Cleaner.clean(raw) { report("Cleaning audio", it) }
    val level = Level(wave)
    val quran = Quran { name -> File(a[4], name).inputStream() }
    val cache = File(a[5])
    val mfa = lazy { MfaAligner(File(a[3])) }
    val t1 = System.currentTimeMillis()
    val model = lazy { NanoModel(File(a[2]), Runtime.getRuntime().availableProcessors().coerceIn(2, 4)) }
    try {
    var words: List<NanoWord>
    if (cache.exists()) {
        val c = JSONArray(cache.readText())
        words = WordMatcher.joinLetters(List(c.length()) { c.getJSONArray(it).let { w -> NanoWord(w.getString(0), w.getLong(1), w.getLong(2)) } })
    } else {
        report("Listening (Nano)", 0f)
        words = model.value.transcribe(wave, level) { f -> report("Listening (Nano)", f) }.second
        cache.writeText(JSONArray().also { c -> for (w in words) c.put(JSONArray().put(w.text).put(w.startMs).put(w.endMs)) }.toString())
    }
    val modelMs = System.currentTimeMillis() - t1
    report("Matching", 0f)
    val finder = PassageFinder(quran)
    var ranges = if (a.size > 8) listOf(AyahRange(a[6].toInt(), a[7].toInt(), a[8].toInt())) else finder.find(words)
    var again = false; var said = words  // what the matcher gets; Nano's first writing stays in the result
    if (ranges.isEmpty()) QuranWriter(quran, File(a[4], "quran-plain.txt").readLines()).find(model.value, wave, words, finder)?.let { ranges = listOf(it.range); said = it.words; again = true }
    var occ: List<Occurrence> = emptyList()
    val ref = if (a.size > 8) quran.reference(a[6].toInt(), a[7].toInt(), a[6].toInt(), a[8].toInt()) else finder.reference(ranges)
    if (ranges.isNotEmpty()) {
        fun pauses() = LongArray(said.size) { if (it > 0) level.quietMs(said[it - 1].endMs, said[it].startMs) else 0L }
        val m = WordMatcher()
        var passes = m.run(said, ref, pauses())
        if (!again) Skipped.fill(words, passes, ref) { x, y -> model.value.spot(wave, x, y) }.let { if (it !== words) { words = it; said = it; passes = m.run(said, ref, pauses()) } }
        if (!again) ByEar.fill(words, passes, ref, wave, level) { mfa.value }.let { if (it !== words) { said = it; passes = m.run(said, ref, pauses()) } }
        occ = m.occurrences(passes, said, ref, level)
        if (occ.isNotEmpty()) MfaRefine.run(mfa.value, wave, occ, ref, level) { report("MFA letters + madd", it) }
    }
    val out = JSONArray()
    for (o in occ) {
        val w = ref.words[o.word]
        out.put(JSONObject().put("surah", w.surah).put("ayah", w.ayah).put("word", w.word + 1).put("text", w.text)
            .put("start", o.startMs / 1000.0).put("end", o.endMs / 1000.0).put("estimated", o.estimated).put("stopWord", false)
            .put("letters", JSONArray().also { l -> ref.wordGroups[o.word].forEachIndexed { g, n -> l.put(n).put((o.letters.getOrNull(g) ?: o.startMs) / 1000.0) } })  // per letter: characters, start
            .put("madds", JSONArray().also { ma -> for (d in o.madds) ma.put(JSONObject().put("rule", d.shortName).put("golden", d.golden)
                .put("harakat", Math.round(d.harakat * 100) / 100.0)) }))
    }
    File(a[1]).writeText(JSONObject().put("words", out).put("audioMs", raw.size / 16L).put("modelMs", modelMs)
        .put("ranges", JSONArray().also { r -> for (x in ranges) r.put(JSONObject().put("surah", x.surah).put("from", x.from).put("to", x.to)) })
        .put("again", again).put("nanoWords", JSONArray().also { n -> for (w in words) n.put(JSONObject().put("w", w.text).put("start", w.startMs / 1000.0).put("end", w.endMs / 1000.0)) }).toString())
    } finally { if (model.isInitialized()) model.value.close() }
}
