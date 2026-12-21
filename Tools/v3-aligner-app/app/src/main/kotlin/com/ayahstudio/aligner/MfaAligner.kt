package com.ayahstudio.aligner

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/** One aligned phone: MFA word index in the ayah (-1 = silence), phone symbol ("ا+" = long), frames [start, end). */
class PhoneSeg(val word: Int, val sym: String, val start: Int, val end: Int)

/**
 * The MFA Quran Hafs acoustic model (Quran-Lab/mfa-quran-hafs, Kaldi GMM-HMM, speaker-independent final.alimdl)
 * forced-aligning known words on the phone: port of Tools/aligner/mfa/mfa_ref.py (exact Viterbi instead of
 * `mfa align --beam 40 --retry_beam 160`). Files in <external files>/models/mfa: mfa_model.bin (build_assets.py),
 * mfa_dict.txt, mfa_ayahs.txt (MFA words + QPC->MFA word map per ayah), mfa_rules.txt (tajweed rules per word).
 */
class MfaAligner(dir: File) {
    companion object {
        const val AC_SCALE = 0.1; const val SELF_SCALE = 0.1
        const val MAX_CELLS = 60_000_000L
        val FILES = listOf("mfa_model.bin", "mfa_dict.txt", "mfa_ayahs.txt", "mfa_rules.txt")
        private const val NEG = Double.NEGATIVE_INFINITY

        // Kaldi MFCC constants
        private val WINDOW = DoubleArray(400) { (0.5 - 0.5 * cos(2 * PI * it / 399)).pow(0.85) }
        private val BANKS: Array<DoubleArray> = run {
            fun mel(f: Double) = 1127.0 * ln(1.0 + f / 700.0)
            val mlo = mel(20.0); val mhi = mel(7800.0); val delta = (mhi - mlo) / 24
            Array(23) { b ->
                val left = mlo + b * delta; val center = mlo + (b + 1) * delta; val right = mlo + (b + 2) * delta
                DoubleArray(256) { i ->
                    val m = mel(16000.0 / 512 * i)
                    if (m > left && m < right) { if (m <= center) (m - left) / (center - left) else (right - m) / (right - center) } else 0.0
                }
            }
        }
        private val DCT = Array(13) { k -> DoubleArray(23) { j ->
            cos(PI / 23 * (j + 0.5) * k) * (if (k > 0) sqrt(2.0 / 23) else sqrt(1.0 / 23)) } }
        private val LIFTER = DoubleArray(13) { 1.0 + 0.5 * 22 * sin(PI * it / 22) }
        private const val FLT_EPS = 1.1920928955078125E-7
    }

    // ---------------------------------------------------------------- model
    private sealed class Node
    private class CE(val v: Int) : Node()
    private class SE(val key: Int, val set: HashSet<Int>, val yes: Node?, val no: Node?) : Node()
    private class TE(val key: Int, val kids: Array<Node?>) : Node()
    private class Entry(val pdfClass: IntArray, val dst: Array<IntArray>, val prob: Array<FloatArray>)

    private val dim: Int; private val splice: Int
    private val ldaR: Int; private val ldaC: Int; private val lda: FloatArray
    private val phones: List<String>
    val phoneId = HashMap<String, Int>()
    private val phone2idx: IntArray
    private val entries: List<Entry>
    private val trans = HashMap<Long, FloatArray>()
    private val tree: Node?
    private val gStart: IntArray; private val gCount: IntArray
    private val gc: FloatArray; private val mi: FloatArray; private val iv: FloatArray
    private val silProb: Double

    val dict = HashMap<String, MutableList<IntArray>>()
    /** (s*1000+a) -> MFA words of the ayah, and per QPC word its MFA word index. */
    val ayahs = HashMap<Int, Pair<List<String>, IntArray>>()
    /** (s*1000+a)*1000+mfa word -> (symbol, golden harakat, rule) in reading order. */
    val rules = HashMap<Long, MutableList<Triple<String, Int, String>>>()

    init {
        val b = ByteBuffer.wrap(File(dir, "mfa_model.bin").readBytes()).order(ByteOrder.LITTLE_ENDIAN)
        val magic = ByteArray(4).also { b.get(it) }
        require(String(magic) == "AYMF" && b.int == 1) { "bad mfa_model.bin" }
        dim = b.int; b.int; splice = b.int
        ldaR = b.int; ldaC = b.int
        lda = FloatArray(ldaR * ldaC) { b.float }
        fun str(): String { val n = b.int; val a = ByteArray(n); b.get(a); return String(a, Charsets.UTF_8) }
        phones = List(b.int) { str() }
        phones.forEachIndexed { i, p -> if (p.isNotEmpty()) phoneId[p] = i }
        phone2idx = IntArray(b.int) { b.int }
        entries = List(b.int) {
            val ns = b.int
            val pc = IntArray(ns); val d = arrayOfNulls<IntArray>(ns); val p = arrayOfNulls<FloatArray>(ns)
            for (s in 0 until ns) {
                pc[s] = b.int; val nt = b.int
                val dd = IntArray(nt); val pp = FloatArray(nt)
                for (k in 0 until nt) { dd[k] = b.int; pp[k] = b.float }
                d[s] = dd; p[s] = pp
            }
            Entry(pc, Array(ns) { d[it]!! }, Array(ns) { p[it]!! })
        }
        repeat(b.int) {
            val ph = b.int; val hs = b.int; val pdf = b.int; val n = b.int
            trans[tkey(ph, hs, pdf)] = FloatArray(n) { b.float }
        }
        b.int; b.int  // N, P (3, 1)
        fun emap(): Node? = when (b.int) {
            0 -> null
            1 -> CE(b.int)
            2 -> { val key = b.int; val set = HashSet<Int>(); repeat(b.int) { set.add(b.int) }; SE(key, set, emap(), emap()) }
            else -> { val key = b.int; val n = b.int; TE(key, Array(n) { emap() }) }
        }
        tree = emap()
        val nPdf = b.int
        gStart = IntArray(nPdf); gCount = IntArray(nPdf)
        val gcL = ArrayList<FloatArray>(); val miL = ArrayList<FloatArray>(); val ivL = ArrayList<FloatArray>()
        var total = 0
        for (p in 0 until nPdf) {
            val g = b.int
            gStart[p] = total; gCount[p] = g; total += g
            gcL.add(FloatArray(g) { b.float }); miL.add(FloatArray(g * dim) { b.float }); ivL.add(FloatArray(g * dim) { b.float })
        }
        gc = FloatArray(total); mi = FloatArray(total * dim); iv = FloatArray(total * dim)
        for (p in 0 until nPdf) {
            System.arraycopy(gcL[p], 0, gc, gStart[p], gCount[p])
            System.arraycopy(miL[p], 0, mi, gStart[p] * dim, gCount[p] * dim)
            System.arraycopy(ivL[p], 0, iv, gStart[p] * dim, gCount[p] * dim)
        }
        require(b.int == 1) { "bad mfa_model.bin tail" }
        silProb = b.float.toDouble()

        File(dir, "mfa_dict.txt").forEachLine(Charsets.UTF_8) { line ->
            val k = line.indexOf('\t'); if (k <= 0) return@forEachLine
            val ids = line.substring(k + 1).split(' ').filter { it.isNotEmpty() }.map { phoneId[it] ?: return@forEachLine }
            dict.getOrPut(line.substring(0, k)) { ArrayList() }.add(ids.toIntArray())
        }
        File(dir, "mfa_ayahs.txt").forEachLine(Charsets.UTF_8) { line ->
            val a = line.split('\t'); if (a.size < 3) return@forEachLine
            val (s, ay) = a[0].split(' ').map { it.toInt() }
            ayahs[s * 1000 + ay] = a[1].split(' ').filter { it.isNotEmpty() } to
                a[2].split(' ').filter { it.isNotEmpty() }.map { it.toInt() }.toIntArray()
        }
        File(dir, "mfa_rules.txt").forEachLine(Charsets.UTF_8) { line ->
            val a = line.split(' '); if (a.size < 6) return@forEachLine
            val key = (a[0].toInt() * 1000L + a[1].toInt()) * 1000L + a[2].toInt()
            rules.getOrPut(key) { ArrayList() }.add(Triple(a[3], a[4].toInt(), a[5]))
        }
    }

    private fun tkey(ph: Int, hs: Int, pdf: Int) = (ph.toLong() shl 40) or (hs.toLong() shl 24) or pdf.toLong()

    private fun pdfOf(left: Int, phone: Int, right: Int, pdfClass: Int): Int {
        var node = tree
        while (node != null) {
            node = when (node) {
                is CE -> return node.v
                is SE -> { val v = ev(node.key, left, phone, right, pdfClass); if (v in node.set) node.yes else node.no }
                is TE -> { val v = ev(node.key, left, phone, right, pdfClass); if (v in node.kids.indices) node.kids[v] else null }
            }
        }
        error("no pdf for $left $phone $right $pdfClass")
    }

    private fun ev(key: Int, l: Int, p: Int, r: Int, pc: Int) = when (key) { 0 -> l; 1 -> p; 2 -> r; else -> pc }

    // ---------------------------------------------------------------- features

    /** Kaldi MFCC [T][13] (row-major) of 16 kHz samples in [-1, 1], as MFA computes it on int16 audio. */
    fun mfcc(wave: FloatArray): Pair<FloatArray, Int> {
        val n = wave.size
        val nT = (n + 80) / 160
        val out = FloatArray(nT * 13)
        val fft = Fft(512)
        val fr = DoubleArray(400); val re = DoubleArray(512); val im = DoubleArray(512); val pw = DoubleArray(257)
        val melE = DoubleArray(23)
        for (t in 0 until nT) {
            var mean = 0.0
            for (i in 0 until 400) {
                var idx = t * 160 - 120 + i
                if (idx < 0) idx = -idx - 1
                if (idx >= n) idx = 2 * n - 1 - idx
                fr[i] = wave[idx.coerceIn(0, n - 1)] * 32768.0; mean += fr[i]
            }
            mean /= 400
            for (i in 0 until 400) fr[i] -= mean
            java.util.Arrays.fill(re, 0.0)
            re[0] = (fr[0] - 0.97 * fr[0]) * WINDOW[0]
            for (i in 1 until 400) re[i] = (fr[i] - 0.97 * fr[i - 1]) * WINDOW[i]
            fft.power(re, im, pw)
            for (b in 0 until 23) {
                var s = 0.0; val bank = BANKS[b]
                for (i in 0 until 256) if (bank[i] != 0.0) s += bank[i] * pw[i]
                melE[b] = ln(max(s, FLT_EPS))
            }
            for (k in 0 until 13) {
                var s = 0.0
                for (j in 0 until 23) s += DCT[k][j] * melE[j]
                out[t * 13 + k] = (s * LIFTER[k]).toFloat()
            }
        }
        return out to nT
    }

    fun cmvnMean(mf: FloatArray, nT: Int) = DoubleArray(13) { k -> var s = 0.0; for (t in 0 until nT) s += mf[t * 13 + k]; s / max(1, nT) }

    /** CMVN (means) -> splice +-3 (edges repeated) -> LDA: [T][dim] for frames f0 until f1 of mf. */
    private fun ldaFeats(mf: FloatArray, f0: Int, f1: Int, cmvn: DoubleArray): Array<DoubleArray> {
        val nT = f1 - f0; val c = splice; val sd = 13 * (2 * c + 1)
        val sp = DoubleArray(ldaC)
        return Array(nT) { t ->
            for (k in -c..c) {
                val src = f0 + (t + k).coerceIn(0, nT - 1)
                for (j in 0 until 13) sp[(k + c) * 13 + j] = mf[src * 13 + j] - cmvn[j]
            }
            if (ldaC > sd) sp[sd] = 1.0  // affine LDA
            DoubleArray(ldaR) { r -> var s = 0.0; val o = r * ldaC; for (j in 0 until ldaC) s += lda[o + j] * sp[j]; s }
        }
    }

    private fun loglik(pdf: Int, x: Array<DoubleArray>): DoubleArray {
        val g0 = gStart[pdf]; val ng = gCount[pdf]
        val a = DoubleArray(ng)
        return DoubleArray(x.size) { t ->
            val xt = x[t]
            var m = NEG
            for (g in 0 until ng) {
                val o = (g0 + g) * dim
                var s = gc[g0 + g].toDouble()
                for (d in 0 until dim) { val v = xt[d]; s += v * mi[o + d] - 0.5 * v * v * iv[o + d] }
                a[g] = s; if (s > m) m = s
            }
            var e = 0.0
            for (g in 0 until ng) e += exp(a[g] - m)
            m + ln(e)
        }
    }

    // ---------------------------------------------------------------- graph + Viterbi

    class Result(val segs: List<PhoneSeg>, val llPerFrame: Double)

    /**
     * Align MFA words (all their dictionary variants, optional silence around each) to frames f0 until f1 of mf.
     * Returns null when a word is not in the dictionary, the span is too long for the phone, or nothing fits.
     */
    fun align(mf: FloatArray, f0: Int, f1: Int, cmvn: DoubleArray, words: List<String>): Result? {
        val wv = words.map { dict[it] ?: return null }
        val nTf = f1 - f0
        if (nTf < 3 || wv.isEmpty()) return null
        val sil = phoneId["sil"] ?: return null
        val lp = ln(silProb); val lq = ln(1 - silProb)
        // phone nodes
        val nPhone = ArrayList<Int>(); val nWord = ArrayList<Int>()
        val edges = LinkedHashMap<Long, Double>()
        fun ek(a: Int, b: Int) = (a.toLong() shl 32) or b.toLong()
        val starts = HashMap<Int, Double>(); val ends = HashMap<Int, Double>()
        val firsts = ArrayList<List<Int>>(); val lasts = ArrayList<List<Int>>()
        wv.forEachIndexed { wi, vars ->
            val f = ArrayList<Int>(); val l = ArrayList<Int>()
            for (v in vars) {
                var prev = -1
                for (ph in v) {
                    nPhone.add(ph); nWord.add(wi)
                    val cur = nPhone.size - 1
                    if (prev >= 0) edges[ek(prev, cur)] = 0.0 else f.add(cur)
                    prev = cur
                }
                if (prev >= 0) l.add(prev)
            }
            firsts.add(f); lasts.add(l)
        }
        val nW = wv.size
        for (j in 0..nW) {
            nPhone.add(sil); nWord.add(-1)
            val s = nPhone.size - 1
            val left = if (j > 0) lasts[j - 1] else null
            val right = if (j < nW) firsts[j] else null
            if (left == null) starts[s] = lp else for (a in left) edges[ek(a, s)] = lp
            if (right == null) ends[s] = 0.0 else for (b in right) edges[ek(s, b)] = 0.0
            if (left == null && right != null) for (b in right) starts[b] = lq
            else if (right == null && left != null) for (a in left) ends[a] = lq
            else if (left != null && right != null) for (a in left) for (b in right) edges[ek(a, b)] = lq
        }
        val nN = nPhone.size
        val preds = Array(nN) { ArrayList<Pair<Int, Double>>() }
        val succs = Array(nN) { ArrayList<Pair<Int, Double>>() }
        for ((k, w) in edges) { val a = (k ushr 32).toInt(); val b = (k and 0xffffffffL).toInt(); preds[b].add(a to w); succs[a].add(b to w) }
        val START = -1; val END = -2
        // triphones (pred node or START, node, succ node or END)
        val triP = ArrayList<Int>(); val triA = ArrayList<Int>(); val triN = ArrayList<Int>()
        val triId = HashMap<Long, Int>()
        fun tk(p: Int, a: Int, n: Int) = ((p + 2).toLong() shl 42) or (a.toLong() shl 21) or (n + 2).toLong()
        for (a in 0 until nN) {
            val ps = preds[a].map { it.first } + (if (a in starts) listOf(START) else emptyList())
            val ns = succs[a].map { it.first } + (if (a in ends) listOf(END) else emptyList())
            for (p in ps) for (n in ns) { triId[tk(p, a, n)] = triP.size; triP.add(p); triA.add(a); triN.add(n) }
        }
        fun ph(k: Int) = if (k < 0) 0 else nPhone[k]
        // HMM states
        val stTri = ArrayList<Int>(); val stK = ArrayList<Int>(); val stPdf = ArrayList<Int>()
        val stSelf = ArrayList<Double>(); val stExit = ArrayList<Double>()
        val firstState = IntArray(triP.size)
        val intraS = ArrayList<Int>(); val intraD = ArrayList<Int>(); val intraW = ArrayList<Double>()
        for (t in triP.indices) {
            val phone = nPhone[triA[t]]
            val entry = entries[phone2idx[phone]]
            val nK = entry.pdfClass.count { it >= 0 }
            val base = stTri.size
            firstState[t] = base
            for (k in 0 until nK) {
                val pdf = pdfOf(ph(triP[t]), phone, ph(triN[t]), entry.pdfClass[k])
                val lps = trans[tkey(phone, k, pdf)] ?: return null
                val dsts = entry.dst[k]
                val selfIdx = dsts.indexOf(k)
                val pSelf = if (selfIdx >= 0) exp(lps[selfIdx].toDouble()) else 0.0
                var ex = NEG; var selfW = NEG
                for (j in dsts.indices) {
                    val d = dsts[j]
                    var w = lps[j].toDouble()
                    if (d == k) w *= SELF_SCALE
                    else if (pSelf > 0) w = w - ln(1 - pSelf) + SELF_SCALE * ln(1 - pSelf)
                    when (d) {
                        nK -> ex = w
                        k -> selfW = w
                        else -> { intraS.add(base + k); intraD.add(base + d); intraW.add(w) }
                    }
                }
                stTri.add(t); stK.add(k); stPdf.add(pdf); stSelf.add(selfW); stExit.add(ex)
            }
        }
        val nS = stTri.size
        if (nS.toLong() * nTf > MAX_CELLS) return null
        val lastState = IntArray(triP.size) { if (it + 1 < triP.size) firstState[it + 1] else nS }
        val arcs = Array(nS) { ArrayList<Pair<Int, Double>>(2) }
        for (i in intraS.indices) arcs[intraD[i]].add(intraS[i] to intraW[i])
        for (s in 0 until nS) if (stSelf[s] > NEG) arcs[s].add(s to stSelf[s])
        for (t1 in triP.indices) {
            val a = triA[t1]; val n = triN[t1]
            if (n < 0) continue
            val wEdge = succs[a].first { it.first == n }.second
            val nexts = succs[n].map { it.first } + (if (n in ends) listOf(END) else emptyList())
            for (m in nexts) {
                val t2 = triId[tk(a, n, m)] ?: continue
                for (k in firstState[t1] until lastState[t1]) if (stExit[k] > NEG) arcs[firstState[t2]].add(k to stExit[k] + wEdge)
            }
        }
        val startW = DoubleArray(nS) { NEG }
        for (t in triP.indices) if (triP[t] == START) startW[firstState[t]] = starts[triA[t]]!!
        val endW = DoubleArray(nS) { NEG }
        for (t in triP.indices) if (triN[t] == END)
            for (k in firstState[t] until lastState[t]) if (stExit[k] > NEG) endW[k] = stExit[k] + ends[triA[t]]!!
        // acoustic scores of the pdfs this graph uses
        val feats = ldaFeats(mf, f0, f1, cmvn)
        val pdfIdx = HashMap<Int, Int>(); val pdfLl = ArrayList<DoubleArray>()
        val stP = IntArray(nS) { s -> pdfIdx.getOrPut(stPdf[s]) { pdfLl.add(loglik(stPdf[s], feats)); pdfLl.size - 1 } }
        // CSR arcs
        val inStart = IntArray(nS + 1)
        for (d in 0 until nS) inStart[d + 1] = inStart[d] + arcs[d].size
        val inSrc = IntArray(inStart[nS]); val inW = DoubleArray(inStart[nS])
        for (d in 0 until nS) arcs[d].forEachIndexed { i, (s, w) -> inSrc[inStart[d] + i] = s; inW[inStart[d] + i] = w }
        val maxDeg = (0 until nS).maxOf { inStart[it + 1] - inStart[it] }
        val back = if (maxDeg < Short.MAX_VALUE) ShortArray(nTf * nS) else return null
        var delta = DoubleArray(nS) { startW[it] + AC_SCALE * pdfLl[stP[it]][0] }
        var nd = DoubleArray(nS)
        for (t in 1 until nTf) {
            val row = t * nS
            for (d in 0 until nS) {
                var best = NEG; var bi = 0
                for (q in inStart[d] until inStart[d + 1]) {
                    val c = delta[inSrc[q]] + inW[q]
                    if (c > best) { best = c; bi = q - inStart[d] }
                }
                nd[d] = best + AC_SCALE * pdfLl[stP[d]][t]
                back[row + d] = bi.toShort()
            }
            val tmp = delta; delta = nd; nd = tmp
        }
        var s = 0; var bestF = NEG
        for (k in 0 until nS) { val f = delta[k] + endW[k]; if (f > bestF) { bestF = f; s = k } }
        if (bestF == NEG || bestF.isNaN()) return null
        val path = IntArray(nTf)
        for (t in nTf - 1 downTo 0) {
            path[t] = s
            if (t > 0) s = inSrc[inStart[s] + back[t * nS + s]]
        }
        // segments: a new phone where the triphone changes or the state returns to 0 after an exit
        val segs = ArrayList<IntArray>()  // word, phone, start, end
        var prevTri = -1; var prevK = -1
        var total = 0.0
        for (t in 0 until nTf) {
            val st = path[t]; val tr = stTri[st]; val k = stK[st]
            total += pdfLl[stP[st]][t]
            val newPhone = tr != prevTri || (k <= prevK && !(k == prevK && stSelf[st] > NEG))
            if (newPhone) { val a = triA[tr]; segs.add(intArrayOf(nWord[a], nPhone[a], t, t + 1)) } else segs.last()[3] = t + 1
            prevTri = tr; prevK = k
        }
        return Result(segs.map { PhoneSeg(it[0], phones[it[1]], it[2], it[3]) }, total / nTf)
    }
}
