package ai.onnxruntime;
public class TensorInfo implements ValueInfo { private final long[] shape; TensorInfo(long[] s) { shape = s; } public long[] getShape() { return shape; } }
