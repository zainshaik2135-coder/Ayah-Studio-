package ai.onnxruntime;
public class OrtEnvironment implements AutoCloseable {
    private static final OrtEnvironment ONE = new OrtEnvironment();
    public static OrtEnvironment getEnvironment() { return ONE; }
    public OrtSession createSession(String path, OrtSession.SessionOptions o) throws OrtException { return new OrtSession(path.substring(path.lastIndexOf('/') + 1)); }
    public void close() { }
}
