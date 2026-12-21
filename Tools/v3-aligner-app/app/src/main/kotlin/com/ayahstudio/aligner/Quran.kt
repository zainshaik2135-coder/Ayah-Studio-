package com.ayahstudio.aligner

import android.content.Context
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder

class Surah(val number: Int, val nameArabic: String, val transliteration: String, val ayahs: List<List<String>>)

/** A word slot in the expected sequence. ayah 0 = the Bismillah before a surah. */
class RefWord(val surah: Int, val ayah: Int, val word: Int, val text: String)

/**
 * Expected units: token id, owning word, owning letter group (base letter + its marks) inside that word, flags:
 * OPTIONAL = said only when stopping/restarting there (ibtida hamza, waqf ه / long alif / plain م ن),
 * WASL = said only when reading on (tanween nun, nasal merged into the next word).
 */
class Reference(val ids: IntArray, val unitWord: IntArray, val unitLetter: IntArray, val unitFlags: IntArray,
                val wordStart: BooleanArray, val words: List<RefWord>, val wordGroups: List<IntArray>) {
    companion object { const val OPTIONAL = 0x80; const val WASL = 0x40 }
}

/** Bundled QPC Hafs text (Ayah Studio's verified dataset) + V3 expected units per word (v3_ref.bin). */
class Quran(open: (String) -> java.io.InputStream) {
    constructor(ctx: Context) : this({ name -> ctx.assets.open(name) })

    val surahs: List<Surah>
    private class AyahUnits(val groups: List<IntArray>, val packed: IntArray) // packed: tid<<24 | letter<<16 | word
    private val units = HashMap<Int, AyahUnits>() // key s*1000+a
    val tokens: List<String>

    init {
        val json = JSONObject(open("quran-uthmani.json").bufferedReader(Charsets.UTF_8).readText())
        val arr = json.getJSONArray("surahs")
        surahs = (0 until arr.length()).map { i ->
            val s = arr.getJSONObject(i)
            val ay = s.getJSONArray("ayahs")
            Surah(s.getInt("number"), s.getString("nameArabic"), s.getString("transliteration"),
                (0 until ay.length()).map { k -> ay.getJSONObject(k).getString("text").split(' ').filter { it.isNotEmpty() } })
        }
        val b = ByteBuffer.wrap(open("v3_ref.bin").readBytes()).order(ByteOrder.LITTLE_ENDIAN)
        require(b.get().toInt().toChar() == 'A' && b.get().toInt().toChar() == 'Y' &&
            b.get().toInt().toChar() == 'V' && b.get().toInt().toChar() == '4') { "bad v3_ref.bin" }
        val count = b.short.toInt() and 0xffff
        repeat(count) {
            val s = b.get().toInt() and 0xff
            val a = b.short.toInt() and 0xffff
            val nw = b.short.toInt() and 0xffff
            val groups = List(nw) {
                val ng = b.get().toInt() and 0xff
                IntArray(ng) { b.get().toInt() and 0xff }
            }
            val nu = b.short.toInt() and 0xffff
            val packed = IntArray(nu) {
                val tid = b.get().toInt() and 0xff
                val wi = b.short.toInt() and 0xffff
                val gi = b.get().toInt() and 0xff
                (tid shl 24) or (gi shl 16) or wi
            }
            units[s * 1000 + a] = AyahUnits(groups, packed)
        }
        tokens = open("tokens.txt").bufferedReader(Charsets.UTF_8).readLines()
            .filter { it.isNotBlank() }
            .map { line -> val k = line.lastIndexOf(' '); line.substring(k + 1).toInt() to line.substring(0, k) }
            .sortedBy { it.first }.map { it.second }
    }

    fun ayahCount(surah: Int) = surahs[surah - 1].ayahs.size

    /** Expected units from (s1,a1) to (s2,a2) inclusive, Bismillah before each surah start other than 1 and 9. */
    fun reference(s1: Int, a1: Int, s2: Int, a2: Int): Reference {
        val ids = ArrayList<Int>(); val uw = ArrayList<Int>(); val ul = ArrayList<Int>(); val uf = ArrayList<Int>()
        val words = ArrayList<RefWord>(); val wg = ArrayList<IntArray>()
        var s = s1; var a = a1
        fun add(rs: Int, ra: Int, keyS: Int, keyA: Int) {
            val au = units[keyS * 1000 + keyA]!!
            val text = surahs[keyS - 1].ayahs[keyA - 1]
            val base = words.size
            for (k in au.groups.indices) { words.add(RefWord(rs, ra, k, text[k])); wg.add(au.groups[k]) }
            for (p in au.packed) {
                val lb = (p ushr 16) and 0xff
                ids.add(p ushr 24); ul.add(lb and 0x3f); uf.add(lb and 0xc0); uw.add(base + (p and 0xffff))
            }
        }
        while (s < s2 || (s == s2 && a <= a2)) {
            if (a == 1 && s != 1 && s != 9) add(s, 0, 1, 1)
            add(s, a, s, a)
            a++
            if (a > ayahCount(s)) { s++; a = 1; if (s > 114) break }
        }
        val starts = BooleanArray(uw.size) { it == 0 || uw[it] != uw[it - 1] }
        return Reference(ids.toIntArray(), uw.toIntArray(), ul.toIntArray(), uf.toIntArray(), starts, words, wg)
    }
}
