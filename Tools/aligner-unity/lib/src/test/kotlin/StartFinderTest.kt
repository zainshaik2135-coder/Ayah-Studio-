import com.ayahstudio.aligner.TajweedModel
import com.ayahstudio.aligner.unity.StartFinder
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Same audio, same answer as Tools/tap-captions/find_passage.py (data: dump_parity.py; skipped without it). */
class StartFinderTest {
    @Test fun same_answers_as_the_python_finder() {
        val dir = File(System.getProperty("java.io.tmpdir"), "AyahTapParity")
        val list = File(dir, "cases.json")
        assumeTrue(list.exists())
        val finder = StartFinder(PassageFinderTest.quran)
        val cases = JSONArray(list.readText())
        var bad = 0
        TajweedModel(File("src/synced/assets/tajweed_v2.onnx"), PassageFinderTest.quran.tokens, 3).use { model ->
            for (k in 0 until cases.length()) {
                val c = cases.getJSONObject(k)
                val b = ByteBuffer.wrap(File(dir, c.getString("file")).readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
                val wave = FloatArray(b.remaining()).also { b.get(it) }
                val t = System.nanoTime(); val r = finder.find(wave, model); val ms = (System.nanoTime() - t) / 1000000
                val op = c.optString("opener")
                val want = "${c.getBoolean("ok")} ${c.optInt("surah")}:${if ("bismillah" in op) 0 else c.optInt("ayah")}:${c.optInt("word")} ${"auzubillah" in op}"
                val got = "${r.ok} ${r.tag?.surah ?: 0}:${r.tag?.ayah ?: 0}:${if (r.tag?.ayah == 0) 0 else r.tag?.word ?: 0} ${r.auzubillah}"
                val late = Math.abs(r.timeMs / 1000.0 - c.optDouble("time", 0.0))
                val good = if (c.getBoolean("ok")) want == got && (late < 0.3 || r.heard != c.getString("heard")) else !r.ok
                if (!good) bad++
                println("${if (good) "ok  " else "DIFF"} ${c.getString("name")} want $want ${c.optDouble("time")} score ${c.optDouble("score")} | got $got ${r.timeMs / 1000.0} score ${r.score} lead ${r.lead}, ${r.listenedMs} ms heard, $ms ms ${if (good) "" else r.heard}")
            }
        }
        assertEquals(0, bad)
    }
}
