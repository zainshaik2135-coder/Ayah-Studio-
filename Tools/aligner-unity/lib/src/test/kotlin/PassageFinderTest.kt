import com.ayahstudio.aligner.NanoWord
import com.ayahstudio.aligner.Quran
import com.ayahstudio.aligner.WordMatcher
import com.ayahstudio.aligner.unity.AyahRange
import com.ayahstudio.aligner.unity.PassageFinder
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Real words Nano wrote for the user's recordings (nano.json), and short made-up ones. */
class PassageFinderTest {
    companion object {
        val quran = Quran { n: String -> File("src/synced/assets/$n").inputStream() }
        val finder = PassageFinder(quran)
        fun said(s: Int, a: Int) = quran.surahs[s - 1].ayahs[a - 1]
        fun nano(words: List<String>) = words.mapIndexed { i, w -> NanoWord(w, i * 600L, i * 600L + 500) }
    }

    private fun match(words: List<NanoWord>, ranges: List<AyahRange>): List<String> {
        val ref = finder.reference(ranges); val m = WordMatcher()
        val q = LongArray(words.size) { if (it > 0) words[it].startMs - words[it - 1].endMs else 0L }
        return m.occurrences(m.run(words, ref, q), words, ref, null).map { ref.words[it.word].let { w -> "${w.surah}:${w.ayah}:${w.word}" } + "@${it.startMs}" }
    }

    @Test fun recordings_find_their_surah_and_match_like_a_given_one() {
        val all = JSONArray(javaClass.getResource("/nano.json")!!.readText())
        var bad = 0
        for (k in 0 until all.length()) {
            val o = all.getJSONObject(k); val wa = o.getJSONArray("words"); val s = o.getInt("surah")
            val words = (0 until wa.length()).map { wa.getJSONArray(it).let { w -> NanoWord(w.getString(0), w.getLong(1), w.getLong(2)) } }
            val t = System.nanoTime(); val got = finder.find(words); val ms = (System.nanoTime() - t) / 1000000
            val auto = match(words, got); val given = match(words, listOf(AyahRange(s, 1, quran.ayahCount(s))))
            println("${o.getString("file")} want $s got $got ${ms} ms | words given ${given.size} auto ${auto.size}" +
                " lost ${given - auto.toSet()} new ${auto - given.toSet()}")
            if (got.map { it.surah } != listOf(s)) bad++
        }
        assertEquals(0, bad)
    }

    @Test fun short_clips() {
        assertEquals(listOf(AyahRange(112, 1, 4)), finder.find(nano(said(112, 1) + said(112, 2) + said(112, 3) + said(112, 4))))
        assertEquals(listOf(112), finder.find(nano(said(112, 1))).map { it.surah })
        assertEquals(listOf(108), finder.find(nano(PassageFinder.AUDHU + said(1, 1) + said(108, 1) + said(108, 2))).map { it.surah })
        assertEquals(listOf(2), finder.find(nano(said(2, 255))).map { it.surah })
        assertEquals(listOf(55), finder.find(nano(said(55, 12) + said(55, 13) + said(55, 14) + said(55, 13))).map { it.surah })
    }

    @Test fun two_surahs_in_one_recording_stay_in_recited_order() {
        val w = (1..7).flatMap { said(1, it) } + said(1, 1) + (1..5).flatMap { said(97, it) }
        assertEquals(listOf(1, 97), finder.find(nano(w)).map { it.surah })
    }

    @Test fun every_ayah_of_four_words_or_more_alone_never_gives_a_wrong_surah() {
        var none = 0; var n = 0; val wrong = ArrayList<String>()
        for (s in quran.surahs) s.ayahs.forEachIndexed { a, words ->
            if (words.size >= 4) {
                n++
                val got = finder.find(nano(words))
                if (got.isEmpty()) none++ else if (got.none { it.surah == s.number } && !(s.number == 3 && a == 1))  // 3:2 = the beginning of 2:255
                     wrong.add("${s.number}:${a + 1}->$got")
            }
        }
        println("single ayahs $n, no answer $none, wrong ${wrong.size} ${wrong.take(12)}")
        assertEquals(emptyList<String>(), wrong)
        assertTrue(none < n / 20)
    }

    @Test fun not_quran_gives_nothing() {
        assertTrue(finder.find(nano("مرحبا بكم في هذا الفيديو الجديد اليوم سوف نتحدث عن السيارات".split(' '))).isEmpty())
        assertTrue(finder.find(nano(PassageFinder.AUDHU + said(1, 1))).isEmpty())
        assertTrue(finder.find(emptyList()).isEmpty())
    }

    private fun text(t: String) = finder.find(nano(t.split(' ')))

    @Test fun misheard_short_clips_are_found_by_their_sound() {
        assertEquals(listOf(AyahRange(108, 3, 3)), text("إن شعريك هو الأبطار"))
        assertEquals(listOf(AyahRange(112, 4, 4)), text("ولم يكن الله كفوا أخذ"))
        assertEquals(listOf(AyahRange(1, 2, 2)), text("الحمد لله رب العالمين"))
        assertEquals(listOf(AyahRange(2, 255, 255)), text("الله لا إله إلا هو الحي القيوم"))
        assertTrue(text("كل الله أعلم").isEmpty())
        assertTrue(text("أعوذ بالله من الشيطان الرحيم").isEmpty())
    }

    @Test fun opening_letters_spelled_by_name_are_one_word() {
        fun joined(t: String) = WordMatcher.joinLetters(nano(t.split(' '))).map { it.text }
        assertEquals(listOf("كهيعص"), joined("كاف ها يا عين صاد")); assertEquals(listOf("المص"), joined("ألف لام ميم صاد"))
        assertEquals(listOf("الرحمن", "الرحيم", "حم", "عسق", "كذلك"), joined("الرحمن الرحيم حا ميم عين سين قاف كذلك"))
        assertEquals(listOf("ص", "والقرآن"), joined("صاد والقرآن")); assertEquals(listOf("ولي", "حميم"), joined("ولي حميم"))
        for ((t, s) in listOf("كاف ها يا عين صاد" to 19, "ألف لام ميم صاد" to 7, "حا ميم عين سين قاف" to 42)) assertEquals(t, listOf(s), finder.find(WordMatcher.joinLetters(nano(t.split(' ')))).map { it.surah })
        for (s in 1..114) for (a in 1..quran.ayahCount(s)) { val w = said(s, a); if (w.size > 1) assertEquals("$s:$a", w, WordMatcher.joinLetters(nano(w)).map { it.text }) }
    }

    @Test fun words_of_the_prayer_are_no_quran() {
        val f = (2..7).flatMap { said(1, it) }; val p = "الله أكبر سمع الله لمن حمده الله أكبر الله أكبر".split(' ')
        val w = nano(f + p + f + "السلام عليكم ورحمة الله السلام عليكم ورحمة الله".split(' '))
        assertEquals((2..7).flatMap { a -> said(1, a).indices.map { "1:$a:$it" } }.let { it + it }, match(w, finder.find(w)).map { it.substringBefore('@') })
        for ((s, a) in listOf(29 to 45, 9 to 72, 40 to 10, 33 to 35, 6 to 54)) {
            val v = nano(said(s, a)); assertEquals("$s:$a", said(s, a).indices.map { "$s:$a:$it" }, match(v, listOf(AyahRange(s, a, a))).map { it.substringBefore('@') }) }
    }

    @Test fun fatihah_in_a_long_prayer_is_kept() {
        val f = (2..7).flatMap { said(1, it) }
        val w = f + (30..60).flatMap { said(2, it) } + listOf("سمع", "الله", "لمن", "حمده", "الله", "أكبر") + f + (61..85).flatMap { said(2, it) }
        assertEquals(listOf(1, 2), finder.find(nano(w)).map { it.surah })
        for ((s, a, b) in listOf(Triple(2, 1, 286), Triple(7, 1, 206), Triple(26, 1, 227), Triple(37, 1, 182), Triple(11, 1, 123)))
            assertEquals("surah $s alone", listOf(s), finder.find(nano((a..b).flatMap { said(s, it) })).map { it.surah })
    }

    @Test fun opener_is_matched_as_its_own_words() {
        val w = nano(PassageFinder.AUDHU + said(1, 1) + said(69, 30) + said(69, 31))
        val got = match(w, finder.find(w)).map { it.substringBefore('@') }
        assertEquals((0..4).map { "0:-1:$it" } + (0..3).map { "69:0:$it" }, got.take(9))
        assertEquals("69:30:0", got[9])
    }
}
