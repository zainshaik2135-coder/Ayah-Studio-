package com.ayahstudio.aligner.pc

/**
 * PcNano's own main() for many recordings in one Java (a fresh start costs several seconds). One line on stdin = its arguments,
 * tab separated; answers "DONE" or "FAIL <why>" after each. Nothing of Nano is changed or remembered between recordings.
 */
object Batch {
    @JvmStatic fun main(a: Array<String>) {
        while (true) {
            val line = readLine() ?: return
            try { com.ayahstudio.aligner.pc.main(line.split('\t').toTypedArray()); println("DONE") }
            catch (e: Throwable) { println("FAIL " + e.toString().replace('\n', ' ')) }
            System.out.flush()
        }
    }
}
