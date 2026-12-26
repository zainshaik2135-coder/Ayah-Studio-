package com.ayahstudio.aligner

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Offline Quran aligner test: pick a video, choose the ayah range, and V3 times every word on the phone.
 * The video plays with the current ayah shown and the current word in green. Nothing leaves the device.
 */
class MainActivity : Activity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val ui = Handler(Looper.getMainLooper())
    private val bg = Color.parseColor("#0D0D0F")
    private val panel = Color.parseColor("#19191D")
    private val fg = Color.parseColor("#F4F4F5")
    private val muted = Color.parseColor("#A1A1AA")
    private val accent = Color.parseColor("#65A887")

    private lateinit var quran: Quran
    private lateinit var hafs: Typeface
    private var media: Uri? = null
    private var occ: List<Occurrence> = emptyList()
    private var ref: Reference? = null
    private var rows: List<TextView> = emptyList()
    private var currentRow = -1
    private var busy = false
    // Tajweed-v2 (HisnLabs, Apache-2.0: fine for the paid app) is the default; ASR-2.0 (v3.1) stays for
    // side-by-side tests on the phone. Both hear v3 tokens, so word map and matcher are shared.
    // Nano = Cohere Transcribe 2 Nano (Apache-2.0, weight-only quantized), pushed with adb (too big for the APK).
    private var model = 0  // 0 Tajweed-v2, 1 ASR-2.0, 2 Nano
    private val modelName get() = listOf("tajweed_v2", "asr2", "nano")[model]
    private val modelLabel get() = listOf("Tajweed-v2", "ASR-2.0", "Nano")[model]
    private var useClean = true   // WPE dereverb + level boost before the models hear (time never shifts)
    private var useMfa = true     // MFA acoustic model re-times letters and measures madds
    private var mfaCache: MfaAligner? = null
    private val modelsDir get() = File(getExternalFilesDir(null), "models")
    private var wordMode = false  // display only: word by word or letter by letter (timings stay per letter)

    private lateinit var status: TextView
    private lateinit var progress: ProgressBar
    // Media3 ExoPlayer: plays fragmented MP4 (YouTube downloads) and Opus/WebM, which the system player
    // refuses on this phone ("Can't play this video": no duration). Local files only, no network.
    private lateinit var playerView: PlayerView
    private lateinit var video: ExoPlayer
    private lateinit var caption: TextView
    private lateinit var list: LinearLayout
    private lateinit var listScroll: ScrollView
    private lateinit var fromSurah: Spinner
    private lateinit var toSurah: Spinner
    private lateinit var fromAyah: EditText
    private lateinit var toAyah: EditText
    private lateinit var pickBtn: Button
    private lateinit var alignBtn: Button
    private lateinit var modeBtn: Button
    private lateinit var modelBtn: Button
    private lateinit var cleanBtn: Button
    private lateinit var mfaBtn: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = bg
        quran = Quran(this)
        hafs = Typeface.createFromAsset(assets, "hafs.ttf")
        setContentView(buildUi())
        ui.post(ticker)
    }

    override fun onDestroy() {
        scope.cancel()
        ui.removeCallbacksAndMessages(null)
        video.release()
        super.onDestroy()
    }

    // ---------------------------------------------------------------- UI

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun button(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label; isAllCaps = false; setTextColor(fg); textSize = 14f
        background = GradientDrawable().apply { setColor(Color.parseColor("#222228")); cornerRadius = dp(10).toFloat() }
        setPadding(dp(12), 0, dp(12), 0)
        setOnClickListener { onClick() }
    }

    private fun label(s: String, size: Float = 13f, color: Int = muted) = TextView(this).apply {
        text = s; textSize = size; setTextColor(color)
    }

    private fun surahSpinner(): Spinner = Spinner(this).apply {
        adapter = object : ArrayAdapter<String>(this@MainActivity, android.R.layout.simple_spinner_item,
            quran.surahs.map { "${it.number}. ${it.transliteration}" }) {
            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View =
                (super.getView(position, convertView, parent) as TextView).apply { setTextColor(fg) }
        }.also { it.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item) }
    }

    private fun ayahField(): EditText = EditText(this).apply {
        inputType = InputType.TYPE_CLASS_NUMBER; setTextColor(fg); textSize = 14f
        setSingleLine(); minEms = 2; gravity = Gravity.CENTER
    }

    private fun buildUi(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setBackgroundColor(bg)
            setPadding(dp(12), dp(28), dp(12), dp(8))
        }
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        head.addView(label("Aligner · offline", 17f, fg), LinearLayout.LayoutParams(0, -2, 1f))
        modelBtn = button(modelLabel) {
            model = (model + 1) % 3
            modelBtn.text = modelLabel
        }
        head.addView(modelBtn, LinearLayout.LayoutParams(-2, dp(40)).apply { marginEnd = dp(6) })
        modeBtn = button("Letters") {
            wordMode = !wordMode
            modeBtn.text = if (wordMode) "Words" else "Letters"
            updateCaption()
        }
        head.addView(modeBtn, LinearLayout.LayoutParams(-2, dp(40)).apply { marginEnd = dp(6) })
        root.addView(head)
        val opts = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        cleanBtn = button("") { useClean = !useClean; syncToggles() }
        mfaBtn = button("") { useMfa = !useMfa; syncToggles() }
        opts.addView(cleanBtn, LinearLayout.LayoutParams(0, dp(36), 1f).apply { marginEnd = dp(6) })
        opts.addView(mfaBtn, LinearLayout.LayoutParams(0, dp(36), 1f))
        root.addView(opts, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(6) })
        syncToggles()

        pickBtn = button("Pick video") { pick() }
        root.addView(pickBtn, LinearLayout.LayoutParams(-1, dp(44)).apply { topMargin = dp(8) })

        fromSurah = surahSpinner(); toSurah = surahSpinner()
        fromAyah = ayahField(); toAyah = ayahField()
        fromAyah.setText("1"); toAyah.setText("7")
        fromSurah.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(p: AdapterView<*>?, v: View?, pos: Int, id: Long) {
                toSurah.setSelection(pos)
                toAyah.setText(quran.ayahCount(pos + 1).toString())
                fromAyah.setText("1")
            }
            override fun onNothingSelected(p: AdapterView<*>?) {}
        }
        toSurah.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(p: AdapterView<*>?, v: View?, pos: Int, id: Long) {
                toAyah.setText(quran.ayahCount(pos + 1).toString())
            }
            override fun onNothingSelected(p: AdapterView<*>?) {}
        }
        fun rangeRow(name: String, sp: Spinner, ay: EditText) = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            addView(label(name), LinearLayout.LayoutParams(dp(44), -2))
            addView(sp, LinearLayout.LayoutParams(0, dp(44), 1f))
            addView(label("ayah"), LinearLayout.LayoutParams(-2, -2))
            addView(ay, LinearLayout.LayoutParams(dp(64), -2))
        }
        root.addView(rangeRow("From", fromSurah, fromAyah))
        root.addView(rangeRow("To", toSurah, toAyah))

        alignBtn = button("Align") { align() }
        alignBtn.setTextColor(accent)
        root.addView(alignBtn, LinearLayout.LayoutParams(-1, dp(44)).apply { topMargin = dp(4) })

        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 1000; visibility = View.GONE }
        root.addView(progress, LinearLayout.LayoutParams(-1, dp(8)).apply { topMargin = dp(6) })
        status = label("Pick a video (or audio), choose the ayahs it recites, then Align. Runs on this phone only.")
        root.addView(status, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(4) })

        val stage = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        video = ExoPlayer.Builder(this).build()
        video.addListener(object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                status.text = "This file can't be played here (${error.errorCodeName}); aligning still works."
            }
        })
        playerView = PlayerView(this).apply { player = video; setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER) }
        stage.addView(playerView, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
        caption = TextView(this).apply {
            typeface = hafs; textSize = 24f; setTextColor(Color.WHITE); gravity = Gravity.CENTER
            textDirection = View.TEXT_DIRECTION_RTL
            setShadowLayer(6f, 0f, 2f, Color.BLACK)
            setBackgroundColor(Color.parseColor("#66000000")); setPadding(dp(10), dp(6), dp(10), dp(8))
            visibility = View.GONE
        }
        stage.addView(caption, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))  // player controls sit at the bottom
        root.addView(stage, LinearLayout.LayoutParams(-1, dp(250)).apply { topMargin = dp(8) })

        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        listScroll = ScrollView(this).apply { setBackgroundColor(panel); addView(list) }
        root.addView(listScroll, LinearLayout.LayoutParams(-1, 0, 1f).apply { topMargin = dp(8) })
        return root
    }

    private fun syncToggles() {
        cleanBtn.text = if (useClean) "Clean audio: on" else "Clean audio: off"
        mfaBtn.text = if (useMfa) "MFA letters + madd: on" else "MFA letters + madd: off"
        cleanBtn.setTextColor(if (useClean) accent else muted); mfaBtn.setTextColor(if (useMfa) accent else muted)
    }

    /** Model files pushed with adb (Tools/v3-aligner-app/push_models.ps1); null = all there, else what is missing. */
    private fun missing(sub: String, files: List<String>): String? {
        val gone = files.filter { !File(File(modelsDir, sub), it).isFile }
        return if (gone.isEmpty()) null else "models/$sub: ${gone.joinToString()}"
    }

    private fun setBusy(b: Boolean) {
        busy = b
        alignBtn.isEnabled = !b; pickBtn.isEnabled = !b; modelBtn.isEnabled = !b
        cleanBtn.isEnabled = !b; mfaBtn.isEnabled = !b
        progress.visibility = if (b) View.VISIBLE else View.GONE
    }

    // ---------------------------------------------------------------- pick

    private fun pick() {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE); type = "*/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("video/*", "audio/*"))
        }
        startActivityForResult(i, 1)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val uri = data?.data ?: return
        if (requestCode != 1 || resultCode != RESULT_OK) return
        media = uri
        occ = emptyList(); list.removeAllViews(); rows = emptyList(); caption.visibility = View.GONE
        video.setMediaItem(MediaItem.fromUri(uri))
        video.prepare()
        video.seekTo(0)
        status.text = "Picked. Choose the ayahs it recites, then Align."
    }

    // ---------------------------------------------------------------- align

    private fun align() {
        val uri = media ?: run { status.text = "Pick a video first."; return }
        val s1 = fromSurah.selectedItemPosition + 1; val s2 = toSurah.selectedItemPosition + 1
        val a1 = fromAyah.text.toString().toIntOrNull() ?: 1
        val a2 = toAyah.text.toString().toIntOrNull() ?: quran.ayahCount(s2)
        if (a1 !in 1..quran.ayahCount(s1) || a2 !in 1..quran.ayahCount(s2) || s2 < s1 || (s1 == s2 && a2 < a1)) {
            status.text = "Check the range: $s1:$a1 to $s2:$a2 is not valid."
            return
        }
        video.pause()
        setBusy(true)
        scope.launch {
            try {
                val t0 = System.currentTimeMillis()
                fun report(stage: String, f: Float) = ui.post {
                    status.text = "$stage… ${(f * 100).toInt()}%"; progress.progress = (f * 1000).toInt()
                }
                val label = modelLabel; val clean = useClean; val withMfa = useMfa
                if (label == "Nano") missing("nano", NanoModel.FILES)?.let { throw IllegalStateException("Push the Nano model first ($it)") }
                if (withMfa) missing("mfa", MfaAligner.FILES)?.let { throw IllegalStateException("Push the MFA model first ($it), or turn MFA off") }
                val raw = withContext(Dispatchers.IO) { AudioDecoder.decode(this@MainActivity, uri) { report("Reading audio", it) } }
                val seconds = raw.size / AudioDecoder.RATE.toFloat()
                val tc = System.currentTimeMillis()
                val wave = if (clean) withContext(Dispatchers.Default) { Cleaner.clean(raw) { report("Cleaning audio", it) } } else raw
                val cleanSec = (System.currentTimeMillis() - tc) / 1000f
                val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
                val r = quran.reference(s1, a1, s2, a2)
                val level = withContext(Dispatchers.Default) { Level(wave) }
                val t1 = System.currentTimeMillis()
                var heard: List<Heard> = emptyList(); var pauses = LongArray(0); var path: List<Pair<Int, Int>> = emptyList()
                var nanoText = ""; var nanoWords: List<NanoWord> = emptyList()
                val o: List<Occurrence>
                if (label == "Nano") {
                    o = withContext(Dispatchers.Default) {
                        NanoModel(File(modelsDir, "nano"), threads).use { nano ->
                            val (text, words) = nano.transcribe(wave, level) { f -> report("Listening (Nano)", f) }
                            val m = WordMatcher()
                            fun match(w: List<NanoWord>) = m.run(w, r, LongArray(w.size) { if (it > 0) level.quietMs(w[it - 1].endMs, w[it].startMs) else 0L })
                            val first = match(words); val all = Skipped.fill(words, first, r) { a, b -> nano.spot(wave, a, b) }
                            nanoText = text; nanoWords = all
                            val second = if (all === words) first else match(all)
                            val said = if (withMfa) ByEar.fill(all, second, r, wave, level) { mfaCache ?: MfaAligner(File(modelsDir, "mfa")).also { mfaCache = it } } else all
                            m.occurrences(if (said === all) second else match(said), said, r, level)
                        }
                    }
                } else {
                    val modelFile = withContext(Dispatchers.IO) { modelFile(modelName) { report("Preparing model", it) } }
                    heard = withContext(Dispatchers.Default) {
                        val m: HearingModel = if (label == "Tajweed-v2") TajweedModel(modelFile, quran.tokens, threads)
                        else V3Model(modelFile, threads)
                        m.use { level.mergeHeld(it.hear(wave) { st, f -> report(st, f) }, quran.tokens) }
                    }
                    pauses = level.pauseBefore(heard)
                    val matcher = Matcher(quran.tokens)
                    path = withContext(Dispatchers.Default) {
                        matcher.run(heard.map { it.id }.toIntArray(), r, pauses) { report("Matching", it) }
                    }
                    o = matcher.occurrences(path, heard, r, level)
                }
                val t2 = System.currentTimeMillis()
                var mfaNote = ""
                if (withMfa && o.isNotEmpty()) {
                    val st = withContext(Dispatchers.Default) {
                        val m = mfaCache ?: MfaAligner(File(modelsDir, "mfa")).also { mfaCache = it }
                        MfaRefine.run(m, wave, o, r, level) { report("MFA letters + madd", it) }
                    }
                    mfaNote = " · MFA %d/%d stretches, harakah %d ms, %.1f s".format(st.aligned, st.stretches, st.harakahMs, st.ms / 1000f)
                }
                ref = r; occ = o
                showResults()
                val est = o.count { it.estimated }
                val modelSec = (t2 - t1) / 1000f
                status.text = ("$label${if (clean) " · clean %.1f s".format(cleanSec) else ""} · %.0f s audio · model %.1f s (%.1f× real time) · total %.1f s\n" +
                    "%d ${if (label == "Nano") "words written" else "sounds heard"} · %d word captions (%d estimated ~)$mfaNote")
                    .format(seconds, modelSec, seconds / modelSec, (System.currentTimeMillis() - t0) / 1000f,
                        if (label == "Nano") nanoWords.size else heard.size, o.size, est)
                saveJson(occ, r, s1, a1, s2, a2, heard, pauses, path, uri, label, clean, withMfa, nanoText, nanoWords)
                video.seekTo(0); video.play()
            } catch (e: Throwable) {
                status.text = "Failed: ${e.message ?: e.javaClass.simpleName}"
            } finally {
                setBusy(false)
            }
        }
    }

    /** The bundled model, copied once out of the APK so ONNX Runtime can map it from disk. */
    private fun modelFile(name: String, onProgress: (Float) -> Unit): File {
        // copies of models no longer shipped (v3, v3.1 = ASR-2.0 under its old name): 72 MB each
        for (old in listOf("v3", "v3_1")) File(filesDir, "$old.onnx").delete()
        val f = File(filesDir, "$name.onnx")
        val size = assets.openFd("$name.onnx").use { it.length }
        if (f.exists() && f.length() == size) return f
        val tmp = File(filesDir, "$name.onnx.tmp")
        assets.open("$name.onnx").use { input ->
            tmp.outputStream().use { out ->
                val buf = ByteArray(1 shl 20); var done = 0L
                while (true) {
                    val n = input.read(buf); if (n < 0) break
                    out.write(buf, 0, n); done += n; onProgress(done.toFloat() / size)
                }
            }
        }
        tmp.renameTo(f)
        return f
    }

    private fun fmt(ms: Long): String = "%d:%05.2f".format(ms / 60000, (ms % 60000) / 1000f)

    private fun showResults() {
        val r = ref ?: return
        list.removeAllViews()
        rows = occ.mapIndexed { idx, o ->
            val w = r.words[o.word]
            TextView(this).apply {
                val where = if (w.ayah == 0) "${w.surah}:bism" else "${w.surah}:${w.ayah}:${w.word + 1}"
                text = SpannableStringBuilder().apply {
                    append("${fmt(o.startMs)}  $where${if (o.estimated) " ~" else ""}   ")
                    setSpan(ForegroundColorSpan(muted), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                    append(w.text)
                    for (m in o.madds) {
                        val ok = when {
                            m.rule.startsWith("Aared") -> listOf(2, 4, 6).any { kotlin.math.abs(m.harakat - it) <= 0.75 }
                            m.rule.startsWith("Monfasel") || m.rule.startsWith("Mottasel") -> m.harakat in 3.25..5.75
                            else -> kotlin.math.abs(m.harakat - m.golden) <= 0.75
                        }
                        val st = length
                        append("  ${m.shortName} ${m.golden}→%.1f".format(m.harakat))
                        setSpan(ForegroundColorSpan(if (ok) accent else Color.parseColor("#E0A458")), st, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                        setSpan(android.text.style.RelativeSizeSpan(0.75f), st, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                    }
                }
                textSize = 17f; setTextColor(fg); setPadding(dp(10), dp(6), dp(10), dp(6))
                setOnClickListener { video.seekTo(occ[idx].startMs); video.play() }
            }.also { list.addView(it) }
        }
        currentRow = -1
    }

    /** Saved for diagnosis (on this phone only): words with letters, plus what the model heard, the stops found
     *  and the matcher's path, as last-alignment.json and alignment-<file name>.json. */
    private fun saveJson(o: List<Occurrence>, r: Reference, s1: Int, a1: Int, s2: Int, a2: Int,
                         heard: List<Heard>, pauses: LongArray, path: List<Pair<Int, Int>>, uri: Uri, model: String,
                         clean: Boolean, mfa: Boolean, nanoText: String, nanoWords: List<NanoWord>) {
        try {
            val arr = JSONArray()
            for (x in o) {
                val w = r.words[x.word]
                arr.put(JSONObject().put("surah", w.surah).put("ayah", w.ayah).put("word", w.word + 1)
                    .put("text", w.text).put("start", x.startMs / 1000.0).put("end", x.endMs / 1000.0)
                    .put("estimated", x.estimated).put("letters", JSONArray().also { la ->
                        var c = 0
                        val g = r.wordGroups[x.word]
                        for (k in g.indices) {
                            val end = minOf(w.text.length, c + g[k])
                            la.put(JSONObject().put("text", w.text.substring(c, end))
                                .put("start", (x.letters.getOrNull(k) ?: x.startMs) / 1000.0))
                            c = end
                        }
                    }).put("mfa", x.mfa).put("phones", JSONArray().also { pa ->
                        for ((sym, a, b) in x.phones) pa.put(JSONObject().put("ph", sym).put("start", a / 1000.0).put("end", b / 1000.0))
                    }).put("madds", JSONArray().also { ma ->
                        for (m in x.madds) ma.put(JSONObject().put("rule", m.rule).put("golden", m.golden)
                            .put("harakat", Math.round(m.harakat * 100) / 100.0).put("start", m.startMs / 1000.0).put("end", m.endMs / 1000.0))
                    }))
            }
            val ha = JSONArray()
            heard.forEachIndexed { k, h ->
                ha.put(JSONObject().put("ph", quran.tokens[h.id]).put("start", h.startMs / 1000.0)
                    .put("end", h.endMs / 1000.0).put("quietBefore", pauses[k] / 1000.0))
            }
            val pa = JSONArray()
            for ((hi, rj) in path) pa.put(if (hi < 0) "J" else "$hi:${quran.tokens[r.ids[rj]]}:${r.unitWord[rj]}")
            val name = try {
                contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                }
            } catch (_: Throwable) { null } ?: "media"
            val doc = JSONObject().put("file", name).put("model", model).put("range", "$s1:$a1-$s2:$a2")
                .put("clean", clean).put("mfa", mfa).put("words", arr).put("heard", ha).put("path", pa)
            if (nanoWords.isNotEmpty()) doc.put("nanoText", nanoText).put("nanoWords", JSONArray().also { na ->
                for (w in nanoWords) na.put(JSONObject().put("w", w.text).put("start", w.startMs / 1000.0).put("end", w.endMs / 1000.0))
            })
            val dir = getExternalFilesDir(null)
            File(dir, "last-alignment.json").writeText(doc.toString(1))
            File(dir, "alignment-" + name.replace(Regex("[^A-Za-z0-9._-]"), "_") + ".json").writeText(doc.toString(1))
        } catch (_: Throwable) { }
    }

    // ---------------------------------------------------------------- playback captions

    private val ticker = object : Runnable {
        override fun run() {
            updateCaption()
            ui.postDelayed(this, 50)
        }
    }

    private fun updateCaption() {
        val r = ref ?: return
        if (occ.isEmpty()) return
        val pos = video.currentPosition
        // last occurrence starting at or before pos
        var lo = 0; var hi = occ.size - 1; var k = -1
        while (lo <= hi) { val mid = (lo + hi) / 2; if (occ[mid].startMs <= pos) { k = mid; lo = mid + 1 } else hi = mid - 1 }
        val active = k >= 0 && pos < occ[k].endMs + 400
        if (!active) { caption.visibility = View.GONE; highlight(-1); return }
        val o = occ[k]
        val w = r.words[o.word]
        val ayahWords = if (w.ayah == 0) quran.surahs[0].ayahs[0] else quran.surahs[w.surah - 1].ayahs[w.ayah - 1]
        // karaoke: words already recited in this pass green, the current word green letter by letter
        val sb = SpannableStringBuilder()
        val groups = r.wordGroups[o.word]
        ayahWords.forEachIndexed { i, word ->
            if (i > 0) sb.append(' ')
            val st = sb.length
            sb.append(word)
            when {
                i < w.word -> sb.setSpan(ForegroundColorSpan(accent), st, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                i == w.word -> {
                    var c = st; var lit = st
                    for (g in groups.indices) {
                        c += groups[g]
                        if (g < o.letters.size && o.letters[g] <= pos) lit = c
                    }
                    if (pos >= o.endMs || wordMode) lit = sb.length
                    if (lit > st) sb.setSpan(ForegroundColorSpan(accent), st, minOf(lit, sb.length), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                }
            }
        }
        caption.text = sb
        caption.visibility = View.VISIBLE
        highlight(k)
    }

    private fun highlight(k: Int) {
        if (k == currentRow) return
        if (currentRow in rows.indices) rows[currentRow].setBackgroundColor(Color.TRANSPARENT)
        currentRow = k
        if (k in rows.indices) {
            rows[k].setBackgroundColor(Color.parseColor("#2A3B33"))
            if (video.isPlaying) listScroll.smoothScrollTo(0, (rows[k].top - dp(80)).coerceAtLeast(0))
        }
    }
}
