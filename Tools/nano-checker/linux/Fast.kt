package com.ayahstudio.aligner.pc

import com.ayahstudio.aligner.*
import com.ayahstudio.aligner.unity.*
import org.json.*
import java.io.File

/** Finder + matcher only, on saved results (no sound: pauses = gaps between Nano's words, no MFA): <assets> <in folder> <out folder> <id>... Seconds instead of minutes, for tuning. */
object Fast {
    @JvmStatic fun main(a: Array<String>) {
        val q = Quran { File(a[0], it).inputStream() }; val finder = PassageFinder(q); val m = WordMatcher(); File(a[2]).mkdirs()
        a.drop(3).parallelStream().forEach { id ->
            val old = JSONObject(File(a[1], "$id.json").readText()); val n = old.optJSONArray("nanoWords") ?: return@forEach
            val words = WordMatcher.joinLetters(List(n.length()) { n.getJSONObject(it).let { w -> NanoWord(w.getString("w"), Math.round(w.getDouble("start") * 1000), Math.round(w.getDouble("end") * 1000)) } })
            val ranges = finder.find(words); val ref = finder.reference(ranges)
            val occ = if (ranges.isEmpty()) emptyList() else m.occurrences(m.run(words, ref, LongArray(words.size) { if (it > 0) maxOf(0, words[it].startMs - words[it - 1].endMs) else 0L }), words, ref, null)
            val out = JSONArray(); for (o in occ) { val w = ref.words[o.word]; out.put(JSONObject().put("surah", w.surah).put("ayah", w.ayah).put("word", w.word + 1).put("text", w.text).put("start", o.startMs / 1000.0).put("end", o.endMs / 1000.0).put("estimated", o.estimated).put("stopWord", false).put("madds", JSONArray())) }
            File(a[2], "$id.json").writeText(JSONObject().put("words", out).put("nanoWords", JSONArray().also { j -> for (w in words) j.put(JSONObject().put("w", w.text).put("start", w.startMs / 1000.0).put("end", w.endMs / 1000.0)) })
                .put("ranges", JSONArray().also { r -> for (x in ranges) r.put(JSONObject().put("surah", x.surah).put("from", x.from).put("to", x.to)) }).toString())
        }
    }
}
