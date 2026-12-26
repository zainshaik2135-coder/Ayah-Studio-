package web;

import java.io.*;
import org.teavm.jso.*;

/** The phone app's chain (PcNano.kt, unchanged) in the browser. Page side: nanoFile(name) -> Uint8Array, nanoSay(line). */
public class Main {
    @JSFunctor interface Hear extends JSObject { void go(JSObject pcm, Done ok, Done bad); }
    @JSFunctor interface Done extends JSObject { void go(String s); }
    @JSBody(params = "f", script = "globalThis.nanoHear=f;") private static native void export(Hear f);
    @JSBody(params = "s", script = "nanoSay(s);") private static native void say(String s);
    @JSBody(params = "n", script = "return nanoFile(n);") private static native JSObject file(String n);
    @JSBody(params = "b", script = "return b.length;") private static native int size(JSObject b);
    @JSBody(params = {"b", "to"}, script = "to.set(new Int8Array(b.buffer,b.byteOffset,b.length));") private static native void copy(JSObject b, @JSByRef byte[] to);
    /** The website only: what was heard before ("heard") or the ayahs the user chose ("range": surah, from, to with tabs). */
    @JSBody(params = "k", script = "return globalThis.nanoAsk&&nanoAsk(k)||null;") private static native String ask(String k);
    @JSBody(params = "s", script = "if(globalThis.nanoKeep)nanoKeep(s);") private static native void keep(String s);
    private static byte[] bytes(JSObject b) { byte[] a = new byte[size(b)]; copy(b, a); return a; }
    private static void write(String p, byte[] b) throws IOException { try (FileOutputStream o = new FileOutputStream(p)) { o.write(b); } }
    private static boolean ready;
    static final String[] FILES = {"nano/nano_config.json", "nano/nano_mel.f32", "nano/nano_vocab.txt", "nano/ctc_vocab.txt", "nano/ctc_merges.txt",
        "mfa/mfa_model.bin", "mfa/mfa_dict.txt", "mfa/mfa_ayahs.txt", "mfa/mfa_rules.txt", "assets/quran-plain.txt", "assets/quran-uthmani.json", "assets/tokens.txt", "assets/v3_ref.bin"};

    public static void main(String[] x) {
        System.setOut(new PrintStream(new OutputStream() {
            private final ByteArrayOutputStream line = new ByteArrayOutputStream();
            @Override public void write(int b) { if (b == '\n') { say(line.toString()); line.reset(); } else line.write(b); }
        }, true));
        export((pcm, ok, bad) -> new Thread(() -> {
            try {
                if (!ready) { for (String d : new String[] {"nano", "mfa", "assets"}) new File("/" + d).mkdirs(); for (String f : FILES) write("/" + f, bytes(file(f))); ready = true; }
                write("/a.f32", bytes(pcm)); new File("/heard").delete();
                String heard = ask("heard"), range = ask("range"); if (heard != null) write("/heard", heard.getBytes("UTF-8"));
                String[] a = {"/a.f32", "/a.json", "/nano", "/mfa", "/assets", "/heard"};
                if (range != null) { String[] r = range.split("\t"); a = new String[] {a[0], a[1], a[2], a[3], a[4], a[5], r[0], r[1], r[2]}; }
                com.ayahstudio.aligner.pc.PcNanoKt.main(a);
                try (FileInputStream i = new FileInputStream("/heard")) { keep(new String(i.readAllBytes(), "UTF-8")); }
                byte[] r; try (FileInputStream i = new FileInputStream("/a.json")) { r = i.readAllBytes(); }
                ok.go(new String(r, "UTF-8"));
            } catch (Throwable e) { e.printStackTrace(); bad.go(e.toString()); }
        }).start());
    }
}
