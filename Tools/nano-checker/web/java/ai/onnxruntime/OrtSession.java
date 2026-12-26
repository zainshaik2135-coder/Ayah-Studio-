package ai.onnxruntime;

import java.util.Map;
import java.util.Optional;
import org.teavm.interop.Async;
import org.teavm.interop.AsyncCallback;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSFunctor;
import org.teavm.jso.JSObject;

public class OrtSession implements AutoCloseable {
    @JSFunctor interface Ok extends JSObject { void go(JSObject r); }
    @JSFunctor interface Bad extends JSObject { void go(String why); }
    private final String name;
    OrtSession(String name) { this.name = name; }
    @JSBody(script = "return {};") private static native JSObject map();
    @JSBody(params = {"m", "k", "v"}, script = "m[k]=v;") private static native void put(JSObject m, String k, JSObject v);
    @JSBody(params = {"m", "k"}, script = "return m[k]||null;") static native JSObject get(JSObject m, String k);
    @JSBody(params = {"n", "feeds", "ok", "bad"}, script = "ortRun(n,feeds).then(ok,function(e){bad(String(e&&e.message||e))});") private static native void start(String n, JSObject feeds, Ok ok, Bad bad);
    @Async private static native JSObject await(String n, JSObject feeds);
    private static void await(String n, JSObject feeds, AsyncCallback<JSObject> cb) { start(n, feeds, cb::complete, w -> cb.error(new IllegalStateException(w))); }
    public Result run(Map<String, ? extends OnnxTensor> in) throws OrtException { JSObject m = map(); for (Map.Entry<String, ? extends OnnxTensor> e : in.entrySet()) put(m, e.getKey(), e.getValue().js); return new Result(await(name, m)); }
    public void close() { }

    public static class SessionOptions {
        public enum OptLevel { NO_OPT, BASIC_OPT, EXTENDED_OPT, ALL_OPT }
        public void setIntraOpNumThreads(int n) { }
        public void setOptimizationLevel(OptLevel l) { }
    }
    public static class Result implements AutoCloseable {
        private final JSObject js; Result(JSObject js) { this.js = js; }
        public Optional<OnnxValue> get(String k) { JSObject t = OrtSession.get(js, k); return t == null ? Optional.empty() : Optional.of(new OnnxTensor(t)); }
        public void close() { }
    }
}
