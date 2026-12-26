package com.ayahstudio.aligner.pc

import com.ayahstudio.aligner.unity.SoundFinder

/** "<id> \t what Nano wrote \t what it wrote with only the Quran allowed" -> id, letters wrong per letter (QuranWriter.MAX_OTHER) */
object TryAgain { @JvmStatic fun main(a: Array<String>) { while (true) { val f = (readLine() ?: return).split('\t'); val (x, y) = f.drop(1).map { t -> t.split(' ').joinToString("") { SoundFinder.sound(it) } }
    println("${f[0]}\t${x.length}\t${y.length}\t%.2f".format(java.util.Locale.ROOT, SoundFinder.plain(x, y) / maxOf(1, x.length, y.length))) } } }
