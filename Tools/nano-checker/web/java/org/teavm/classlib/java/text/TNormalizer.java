package org.teavm.classlib.java.text;

import org.teavm.jso.JSBody;

/** java.text.Normalizer for TeaVM: the browser's own. */
public final class TNormalizer {
    public enum Form { NFD, NFC, NFKD, NFKC }
    @JSBody(params = {"s", "f"}, script = "return s.normalize(f);") private static native String js(String s, String f);
    public static String normalize(CharSequence s, Form f) { return js(s.toString(), f.name()); }
}
