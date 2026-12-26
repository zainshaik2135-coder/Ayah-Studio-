package com.ayahstudio.aligner.pc

import com.ayahstudio.aligner.*
import com.ayahstudio.aligner.unity.*
import java.io.File

/** Finder alone on words Nano wrote before: "<id> \t <word> <word>..." on stdin -> id, the old finder's answer, the sound finder's place. For tuning (try_finder.py). */
object TryFinder {
    @JvmStatic fun main(a: Array<String>) {
        val q = Quran { File(a[0], it).inputStream() }; val old = PassageFinder(q); val snd = SoundFinder(q)
        while (true) {
            val (id, t) = (readLine() ?: return).split('\t'); val w = t.split(' ').filter { it.isNotEmpty() }
            val r = old.find(w.mapIndexed { i, x -> NanoWord(x, i * 600L, i * 600L + 500) })
            val p = snd.place(old.spoken(w))
            println("$id\t${r.joinToString(",") { "${it.surah}:${it.from}-${it.to}" }}\t" + (p?.let { "${it.range.surah}:${it.range.from}-${it.range.to}\t${it.letters}\t${it.cost}\t${it.next}\t${SoundFinder.sure(it)}" } ?: "\t0\t0\t0\tfalse"))
        }
    }
}
