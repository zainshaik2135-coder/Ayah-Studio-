package ai.onnxruntime;

import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSByRef;
import org.teavm.jso.JSObject;

/** The part of ONNX Runtime's Java face that NanoModel uses, over onnxruntime-web (page side: ortRun, ortTensor). */
public class OnnxTensor implements OnnxValue {
    final JSObject js; private final long[] shape;
    OnnxTensor(JSObject js) { this.js = js; int n = rank(js); shape = new long[n]; for (int i = 0; i < n; i++) shape[i] = dim(js, i); }
    @JSBody(params = "t", script = "return t.dims.length;") private static native int rank(JSObject t);
    @JSBody(params = {"t", "i"}, script = "return t.dims[i];") private static native int dim(JSObject t, int i);
    @JSBody(params = "t", script = "return t.data.length;") private static native int size(JSObject t);
    @JSBody(params = {"t", "to"}, script = "to.set(t.data);") private static native void copy(JSObject t, @JSByRef float[] to);
    @JSBody(params = {"a", "d"}, script = "return ortTensor('float32',a.slice(),d);") private static native JSObject floats(@JSByRef float[] a, @JSByRef int[] d);
    @JSBody(params = {"a", "d"}, script = "return ortTensor('int64',BigInt64Array.from(a,BigInt),d);") private static native JSObject longs(@JSByRef int[] a, @JSByRef int[] d);
    private static int[] ints(long[] s) { int[] r = new int[s.length]; for (int i = 0; i < r.length; i++) r[i] = (int) s[i]; return r; }
    public static OnnxTensor createTensor(OrtEnvironment e, FloatBuffer b, long[] shape) throws OrtException { float[] a = new float[b.remaining()]; b.get(a); return new OnnxTensor(floats(a, ints(shape))); }
    public static OnnxTensor createTensor(OrtEnvironment e, LongBuffer b, long[] shape) throws OrtException { int[] a = new int[b.remaining()]; for (int i = 0; i < a.length; i++) a[i] = (int) b.get(); return new OnnxTensor(longs(a, ints(shape))); }
    public TensorInfo getInfo() { return new TensorInfo(shape); }
    public FloatBuffer getFloatBuffer() { float[] a = new float[size(js)]; copy(js, a); return FloatBuffer.wrap(a); }
    public void close() { }
}
