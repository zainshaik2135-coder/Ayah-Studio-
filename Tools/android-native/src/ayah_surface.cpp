// Unity render-thread plugin: SurfaceTexture (MediaCodec output) -> external OES
// texture -> fullscreen-quad draw into a caller-chosen RenderTexture. ATTACH/DRAW/
// DETACH requests are posted from the main thread as pinned AyahRequest structs.
#include <jni.h>
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <android/log.h>
#include <android/native_window.h>
#include <android/native_window_jni.h>
#include <pthread.h>
#include <stdint.h>
#include <string.h>

#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "AyahSurface", __VA_ARGS__)
#define LOGW(...) __android_log_print(ANDROID_LOG_WARN, "AyahSurface", __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, "AyahSurface", __VA_ARGS__)

// Request struct shared with C#. Keep field order/padding identical to AyahSurfaceNative.cs.
struct AyahRequest {
    int32_t op;             // 1=ATTACH 2=DRAW 3=DETACH 4=ENC_ATTACH 5=ENC_FRAME 6=ENC_DETACH
    int32_t pad0;
    int64_t token;
    int64_t targetTexId;
    int32_t width;
    int32_t height;
    int32_t colorMode;
    int32_t update;         // DRAW: n=consume n new frames (updateTexImage), draw the last, 0=redraw cached image
    float scaleX;           // DRAW: 1.0 fills the canvas; <1 letterboxes/pillarboxes
    float scaleY;
    int64_t ptsUs;          // S2 prefetch frame tag (0 in S1)
    volatile int32_t done;  // render thread writes; main thread polls before reuse
    volatile int32_t status;// 0 = ok, <0 = failure
};

static const int32_t kOpAttach = 1;
static const int32_t kOpDraw   = 2;
static const int32_t kOpDetach = 3;
// Export: the encoder's input Surface becomes an EGL window surface on Unity's context; each frame the
// composed RenderTexture is drawn into it and swapped with its presentation time (no CPU readback).
static const int32_t kOpEncAttach = 4;
static const int32_t kOpEncFrame  = 5;
static const int32_t kOpEncDetach = 6;

static JavaVM* g_vm = nullptr;
static pthread_mutex_t g_queueMutex = PTHREAD_MUTEX_INITIALIZER;
static const int kQueueCapacity = 256;
static AyahRequest* g_queue[kQueueCapacity];
static int g_queueHead = 0;
static int g_queueCount = 0;
static volatile int g_colorMode = 0;
// Export requests wait in their own queue and ONE is handled per event (kEventExport). An event that emptied the
// queue drew every waiting frame with the picture of the first: exports froze for up to 8 frames, then jumped.
static const int kEventExport = 1;
static AyahRequest* g_encQueue[kQueueCapacity];
static int g_encHead = 0;
static int g_encCount = 0;

// Surface registry: touched on the render thread only.
struct Entry {
    int64_t token;
    jobject surface;
    GLuint tex;
    jfloat matrix[16];
    bool haveFrame;
};
static const int kMaxEntries = 8;
static Entry g_entries[kMaxEntries] = {};

static bool g_jniReady = false;
static jmethodID g_attachMethod = nullptr;
static jmethodID g_detachMethod = nullptr;
static jmethodID g_updateMethod = nullptr;
static jmethodID g_getTransformMethod = nullptr;
static jmethodID g_releaseMethod = nullptr;
static jclass g_bridgeClass = nullptr;
static jmethodID g_takeSurfaceMethod = nullptr;
static jfloatArray g_transformArray = nullptr;

static jmethodID g_takeEncoderSurfaceMethod = nullptr;

static bool g_glReady = false;
static GLuint g_copyProgram = 0;   // plain 2D texture copy (export)

struct Encoder {
    EGLDisplay display = EGL_NO_DISPLAY;
    EGLSurface surface = EGL_NO_SURFACE;
    ANativeWindow* window = nullptr;
    int width = 0, height = 0;
};
static Encoder g_enc;
typedef EGLBoolean (*PresentationTimeFn)(EGLDisplay, EGLSurface, EGLnsecsANDROID);
static PresentationTimeFn g_presentationTime = nullptr;
static GLuint g_shaderProgram = 0;
static GLuint g_vao = 0;
static GLuint g_vbo = 0;
static GLuint g_fbo = 0;

static int init_jni() {
    if (g_jniReady) return 1;
    if (g_vm == nullptr) return 0;
    JNIEnv* env = nullptr;
    if (g_vm->GetEnv((void**) &env, JNI_VERSION_1_6) != JNI_OK) return 0;
    if (env == nullptr) return 0;

    // SurfaceTexture methods (android.graphics.SurfaceTexture is public API).
    jclass st = env->FindClass("android/graphics/SurfaceTexture");
    if (st == nullptr) return 0;
    g_attachMethod = env->GetMethodID(st, "attachToGLContext", "(I)V");
    g_detachMethod = env->GetMethodID(st, "detachFromGLContext", "()V");
    g_updateMethod = env->GetMethodID(st, "updateTexImage", "()V");
    g_getTransformMethod = env->GetMethodID(st, "getTransformMatrix", "([F)V");
    g_releaseMethod = env->GetMethodID(st, "release", "()V");
    if (env->ExceptionCheck()) env->ExceptionClear();
    if (g_attachMethod == nullptr || g_detachMethod == nullptr ||
        g_updateMethod == nullptr || g_getTransformMethod == nullptr ||
        g_releaseMethod == nullptr) {
        LOGE("failed to resolve SurfaceTexture methods");
        return 0;
    }

    // MediaBridge.takeSurface(token) static.
    g_bridgeClass = env->FindClass("com/ayahstudio/decoder/MediaBridge");
    if (g_bridgeClass == nullptr) { LOGE("MediaBridge class not found"); return 0; }
    g_takeSurfaceMethod = env->GetStaticMethodID(g_bridgeClass, "takeSurface",
        "(J)Landroid/graphics/SurfaceTexture;");
    if (g_takeSurfaceMethod == nullptr) { LOGE("takeSurface not found"); return 0; }

    g_takeEncoderSurfaceMethod = env->GetStaticMethodID(g_bridgeClass, "takeEncoderSurface",
        "(J)Landroid/view/Surface;");
    if (env->ExceptionCheck()) { env->ExceptionClear(); g_takeEncoderSurfaceMethod = nullptr; }

    g_transformArray = (jfloatArray) env->NewGlobalRef(env->NewFloatArray(16));
    if (g_transformArray == nullptr) return 0;
    g_jniReady = true;
    return 1;
}

// u_scale: (1,1) fills the canvas; a smaller value on one axis letterboxes/pillarboxes so
// the whole source frame stays visible and is never stretched.
static const char* kVertexSrc =
    "#version 300 es\n"
    "layout(location=0) in vec2 a_pos;\n"
    "layout(location=1) in vec2 a_uv;\n"
    "uniform vec2 u_scale;\n"
    "out vec2 v_uv;\n"
    "void main() {\n"
    "    gl_Position = vec4(a_pos * u_scale, 0.0, 1.0);\n"
    "    v_uv = a_uv;\n"
    "}\n";

static const char* kFragmentSrc =
    "#version 300 es\n"
    "#extension GL_OES_EGL_image_external_essl3 : require\n"
    "precision mediump float;\n"
    "in vec2 v_uv;\n"
    "uniform samplerExternalOES s_texture;\n"
    "uniform mat4 u_transform;\n"
    "uniform int u_mode;\n"
    "out vec4 frag_color;\n"
    "void main() {\n"
    "    vec2 uv = (u_transform * vec4(v_uv, 0.0, 1.0)).xy;\n"
    "    vec3 c = texture(s_texture, uv).rgb;\n"
    // Device dial: sampler is hardwired to one range on some HiSilicon parts.
    "    if (u_mode == 1) c = c * 0.8588 + vec3(0.0627);\n"
    "    else if (u_mode == 2) c = (c - vec3(0.0627)) * 1.1644;\n"
    "    frag_color = vec4(clamp(c, 0.0, 1.0), 1.0);\n"
    "}\n";

static const char* kCopyVertexSrc =
    "#version 300 es\n"
    "layout(location=0) in vec2 a_pos;\n"
    "layout(location=1) in vec2 a_uv;\n"
    "uniform float u_flip;\n"
    "out vec2 v_uv;\n"
    "void main() {\n"
    "    gl_Position = vec4(a_pos, 0.0, 1.0);\n"
    "    v_uv = vec2(a_uv.x, u_flip > 0.5 ? 1.0 - a_uv.y : a_uv.y);\n"
    "}\n";

static const char* kCopyFragmentSrc =
    "#version 300 es\n"
    "precision mediump float;\n"
    "in vec2 v_uv;\n"
    "uniform sampler2D s_texture;\n"
    "out vec4 frag_color;\n"
    "void main() { frag_color = vec4(texture(s_texture, v_uv).rgb, 1.0); }\n";

static GLuint compile_shader(GLenum type, const char* src) {
    GLuint shader = glCreateShader(type);
    glShaderSource(shader, 1, &src, nullptr);
    glCompileShader(shader);
    GLint ok = GL_FALSE;
    glGetShaderiv(shader, GL_COMPILE_STATUS, &ok);
    if (!ok) {
        char buf[1024];
        glGetShaderInfoLog(shader, sizeof buf, nullptr, buf);
        LOGE("shader compile failed: %s", buf);
        glDeleteShader(shader);
        return 0;
    }
    return shader;
}

static GLuint link_program(const char* vsSrc, const char* fsSrc) {
    GLuint vs = compile_shader(GL_VERTEX_SHADER, vsSrc);
    GLuint fs = compile_shader(GL_FRAGMENT_SHADER, fsSrc);
    if (vs == 0 || fs == 0) return 0;
    GLuint prog = glCreateProgram();
    glAttachShader(prog, vs);
    glAttachShader(prog, fs);
    glLinkProgram(prog);
    GLint ok = GL_FALSE;
    glGetProgramiv(prog, GL_LINK_STATUS, &ok);
    glDeleteShader(vs);
    glDeleteShader(fs);
    if (!ok) { LOGE("copy program link failed"); glDeleteProgram(prog); return 0; }
    return prog;
}

static void init_gl() {
    if (g_glReady) return;
    GLuint vs = compile_shader(GL_VERTEX_SHADER, kVertexSrc);
    GLuint fs = compile_shader(GL_FRAGMENT_SHADER, kFragmentSrc);
    if (vs == 0 || fs == 0) return;

    GLuint prog = glCreateProgram();
    glAttachShader(prog, vs);
    glAttachShader(prog, fs);
    glLinkProgram(prog);
    GLint ok = GL_FALSE;
    glGetProgramiv(prog, GL_LINK_STATUS, &ok);
    glDeleteShader(vs);
    glDeleteShader(fs);
    if (!ok) {
        char buf[1024];
        glGetProgramInfoLog(prog, sizeof buf, nullptr, buf);
        LOGE("program link failed: %s", buf);
        glDeleteProgram(prog);
        return;
    }
    g_shaderProgram = prog;

    // 6 vertices, 2 explicit triangles: [x, y, u, v]. UV origin top-left (GL standard),
    // SurfaceTexture transform fixes up the vertical flip for video buffers.
    // Explicit pairs instead of a 4-vertex strip: the tablet's GLES driver left part of
    // the strip uncovered (diagnosed via a green RT clear showing a wedge).
    const GLfloat quad[] = {
        -1.0f, -1.0f, 0.0f, 0.0f,
        +1.0f, -1.0f, 1.0f, 0.0f,
        +1.0f, +1.0f, 1.0f, 1.0f,
        -1.0f, -1.0f, 0.0f, 0.0f,
        +1.0f, +1.0f, 1.0f, 1.0f,
        -1.0f, +1.0f, 0.0f, 1.0f,
    };
    glGenVertexArrays(1, &g_vao);
    glBindVertexArray(g_vao);
    glGenBuffers(1, &g_vbo);
    glBindBuffer(GL_ARRAY_BUFFER, g_vbo);
    glBufferData(GL_ARRAY_BUFFER, sizeof quad, quad, GL_STATIC_DRAW);
    glVertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, 4 * sizeof(GLfloat), (void*) 0);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(1, 2, GL_FLOAT, GL_FALSE, 4 * sizeof(GLfloat), (void*) (2 * sizeof(GLfloat)));
    glEnableVertexAttribArray(1);
    glBindBuffer(GL_ARRAY_BUFFER, 0);

    glGenFramebuffers(1, &g_fbo);
    g_glReady = true;
}

static JNIEnv* render_thread_env() {
    if (g_vm == nullptr) return nullptr;
    JNIEnv* env = nullptr;
    int st = g_vm->GetEnv((void**) &env, JNI_VERSION_1_6);
    if (st == JNI_EDETACHED) {
        if (g_vm->AttachCurrentThread(&env, nullptr) != JNI_OK) return nullptr;
    }
    return env;
}

static Entry* find_entry(int64_t token) {
    for (int i = 0; i < kMaxEntries; i++)
        if (g_entries[i].surface != nullptr && g_entries[i].token == token) return &g_entries[i];
    return nullptr;
}

static Entry* free_entry() {
    for (int i = 0; i < kMaxEntries; i++)
        if (g_entries[i].surface == nullptr) return &g_entries[i];
    return nullptr;
}

static int handle_attach(AyahRequest* req) {
    JNIEnv* env = render_thread_env();
    if (env == nullptr) { LOGE("attach: no env"); return -1; }
    if (!init_jni()) { LOGE("attach: jni not ready"); return -2; }
    if (!g_glReady) init_gl();
    if (g_shaderProgram == 0) { LOGE("attach: GL not ready"); return -3; }

    jobject local = env->CallStaticObjectMethod(g_bridgeClass, g_takeSurfaceMethod,
        (jlong) req->token);
    if (env->ExceptionCheck()) {
        env->ExceptionDescribe();
        env->ExceptionClear();
        LOGE("attach: takeSurface threw");
        return -4;
    }
    if (local == nullptr) { LOGE("attach: no surface for token %lld", (long long) req->token); return -5; }

    jobject global = env->NewGlobalRef(local);
    env->DeleteLocalRef(local);

    GLuint tex = 0;
    GLint prevActive = GL_TEXTURE0;
    GLint prevExt = 0;
    glGetIntegerv(GL_ACTIVE_TEXTURE, &prevActive);
    glActiveTexture(GL_TEXTURE0);
    glGetIntegerv(GL_TEXTURE_BINDING_EXTERNAL_OES, &prevExt);
    glGenTextures(1, &tex);
    glBindTexture(GL_TEXTURE_EXTERNAL_OES, tex);
    glTexParameteri(GL_TEXTURE_EXTERNAL_OES, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_EXTERNAL_OES, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_EXTERNAL_OES, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_EXTERNAL_OES, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    env->CallVoidMethod(global, g_attachMethod, (jint) tex);
    glBindTexture(GL_TEXTURE_EXTERNAL_OES, (GLuint) prevExt);
    glActiveTexture(prevActive);
    if (env->ExceptionCheck()) {
        env->ExceptionDescribe();
        env->ExceptionClear();
        LOGE("attach: attachToGLContext threw");
        glDeleteTextures(1, &tex);
        env->DeleteGlobalRef(global);
        return -6;
    }
    Entry* entry = free_entry();
    if (entry == nullptr) {
        LOGE("attach: entry table full");
        env->CallVoidMethod(global, g_detachMethod);
        if (env->ExceptionCheck()) env->ExceptionClear();
        glDeleteTextures(1, &tex);
        env->DeleteGlobalRef(global);
        return -7;
    }
    entry->token = req->token;
    entry->surface = global;
    entry->tex = tex;
    LOGI("surface attached token=%lld tex=%u", (long long) req->token, tex);
    return 0;
}

static int handle_detach(AyahRequest* req) {
    Entry* entry = find_entry(req->token);
    if (entry == nullptr) return 0; // already gone, idempotent
    JNIEnv* env = render_thread_env();
    if (env != nullptr && init_jni()) {
        env->CallVoidMethod(entry->surface, g_detachMethod);
        if (env->ExceptionCheck()) env->ExceptionClear();
    }
    if (entry->tex != 0) glDeleteTextures(1, &entry->tex);
    if (env != nullptr) {
        if (init_jni()) {
            env->CallVoidMethod(entry->surface, g_releaseMethod);
            if (env->ExceptionCheck()) env->ExceptionClear();
        }
        env->DeleteGlobalRef(entry->surface);
    }
    entry->surface = nullptr;
    entry->tex = 0;
    entry->token = 0;
    entry->haveFrame = false;
    LOGI("surface detached token=%lld", (long long) req->token);
    return 0;
}

static int handle_draw(AyahRequest* req) {
    Entry* entry = find_entry(req->token);
    if (entry == nullptr) return -1;

    JNIEnv* env = render_thread_env();
    if (env == nullptr) return -2;

    // updateTexImage blocks when nothing is queued; only call it when the caller
    // says a frame has arrived (C# gates this on the Java frame-availability serial).
    if (req->update) {
        // One call takes ONE queued frame: after a slow screen frame several wait. Take them all and
        // draw the newest, or the queue stays full and the decoder cannot hand over another frame.
        for (int32_t i = 0; i < req->update && i < 8 && !env->ExceptionCheck(); i++)
            env->CallVoidMethod(entry->surface, g_updateMethod);
        if (env->ExceptionCheck()) {
            env->ExceptionDescribe();
            env->ExceptionClear();
            LOGE("draw: updateTexImage threw");
            return -3;
        }
        env->CallVoidMethod(entry->surface, g_getTransformMethod, g_transformArray);
        if (env->ExceptionCheck()) { env->ExceptionClear(); }
        jfloat* mat = env->GetFloatArrayElements(g_transformArray, nullptr);
        memcpy(entry->matrix, mat, sizeof entry->matrix);
        env->ReleaseFloatArrayElements(g_transformArray, mat, JNI_ABORT);
        entry->haveFrame = true;
    } else if (!entry->haveFrame) {
        return 1; // redraw requested before any frame arrived; nothing to do
    }

    if (!g_glReady) init_gl();
    if (g_shaderProgram == 0) return -4;

    GLint prevFbo = 0, prevViewport[4], prevScissor[4];
    GLint prevActiveTex = 0, prevProgram = 0, prevTex = 0, prevArrayBuffer = 0;
    glGetIntegerv(GL_FRAMEBUFFER_BINDING, &prevFbo);
    glGetIntegerv(GL_VIEWPORT, prevViewport);
    glGetIntegerv(GL_SCISSOR_BOX, prevScissor);
    glGetIntegerv(GL_ACTIVE_TEXTURE, &prevActiveTex);
    glGetIntegerv(GL_CURRENT_PROGRAM, &prevProgram);
    glGetIntegerv(GL_TEXTURE_BINDING_2D, &prevTex);
    glGetIntegerv(GL_ARRAY_BUFFER_BINDING, &prevArrayBuffer);
    GLboolean depthWas = glIsEnabled(GL_DEPTH_TEST);
    GLboolean cullWas = glIsEnabled(GL_CULL_FACE);
    GLboolean blendWas = glIsEnabled(GL_BLEND);
    GLboolean scissorWas = glIsEnabled(GL_SCISSOR_TEST);

    if (scissorWas) glDisable(GL_SCISSOR_TEST);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_CULL_FACE);
    glDisable(GL_BLEND);

    glBindFramebuffer(GL_FRAMEBUFFER, g_fbo);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D,
        (GLuint) req->targetTexId, 0);
    if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) {
        glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, 0, 0);
        glBindFramebuffer(GL_FRAMEBUFFER, prevFbo);
        glViewport(prevViewport[0], prevViewport[1], prevViewport[2], prevViewport[3]);
        glActiveTexture(prevActiveTex);
        glUseProgram(prevProgram);
        glBindTexture(GL_TEXTURE_2D, (GLuint) prevTex);
        glBindBuffer(GL_ARRAY_BUFFER, prevArrayBuffer);
        if (depthWas) glEnable(GL_DEPTH_TEST);
        if (cullWas) glEnable(GL_CULL_FACE);
        if (blendWas) glEnable(GL_BLEND);
        if (scissorWas) glEnable(GL_SCISSOR_TEST);
        LOGE("draw: FBO incomplete for tex %u", (GLuint) req->targetTexId);
        return -5;
    }
    glViewport(0, 0, req->width, req->height);

    glUseProgram(g_shaderProgram);
    glUniform1i(glGetUniformLocation(g_shaderProgram, "s_texture"), 0);
    glUniformMatrix4fv(glGetUniformLocation(g_shaderProgram, "u_transform"), 1, GL_FALSE, entry->matrix);
    glUniform1i(glGetUniformLocation(g_shaderProgram, "u_mode"), g_colorMode);
    float sx = req->scaleX > 0.0f ? req->scaleX : 1.0f;
    float sy = req->scaleY > 0.0f ? req->scaleY : 1.0f;
    // A frame that does not fill the canvas is letterboxed/pillarboxed: the bars must be black,
    // not whatever the RT held before (a previous image or a differently shaped clip).
    if (sx < 1.0f || sy < 1.0f) {
        glClearColor(0.0f, 0.0f, 0.0f, 1.0f);
        glClear(GL_COLOR_BUFFER_BIT);
    }
    glUniform2f(glGetUniformLocation(g_shaderProgram, "u_scale"), sx, sy);

    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_EXTERNAL_OES, entry->tex);
    glBindVertexArray(g_vao);
    glDrawArrays(GL_TRIANGLES, 0, 6);

    // Detach to avoid a feedback loop when the caller's RT is later sampled.
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, 0, 0);

    glBindVertexArray(0);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_EXTERNAL_OES, 0);
    glBindTexture(GL_TEXTURE_2D, (GLuint) prevTex);
    glActiveTexture(prevActiveTex);
    glUseProgram(prevProgram);
    glBindBuffer(GL_ARRAY_BUFFER, prevArrayBuffer);
    glBindFramebuffer(GL_FRAMEBUFFER, prevFbo);
    glViewport(prevViewport[0], prevViewport[1], prevViewport[2], prevViewport[3]);
    if (depthWas) glEnable(GL_DEPTH_TEST);
    if (cullWas) glEnable(GL_CULL_FACE);
    if (blendWas) glEnable(GL_BLEND);
    if (scissorWas) glEnable(GL_SCISSOR_TEST);
    return 0;
}

// ---------------------------------------------------------------- export encoder surface
static void enc_release() {
    if (g_enc.surface != EGL_NO_SURFACE) eglDestroySurface(g_enc.display, g_enc.surface);
    if (g_enc.window != nullptr) ANativeWindow_release(g_enc.window);
    g_enc = Encoder();
}

static EGLSurface try_window(EGLDisplay dpy, EGLConfig config, ANativeWindow* window) {
    const EGLint attrs[] = { EGL_NONE };
    return eglCreateWindowSurface(dpy, config, window, attrs);
}

static int handle_enc_attach(AyahRequest* req) {
    enc_release();
    JNIEnv* env = render_thread_env();
    if (env == nullptr || !init_jni() || g_takeEncoderSurfaceMethod == nullptr) { LOGE("enc attach: no jni"); return -1; }
    if (!g_glReady) init_gl();
    if (g_copyProgram == 0) g_copyProgram = link_program(kCopyVertexSrc, kCopyFragmentSrc);
    if (g_copyProgram == 0 || g_vao == 0) { LOGE("enc attach: GL not ready"); return -2; }
    jobject surface = env->CallStaticObjectMethod(g_bridgeClass, g_takeEncoderSurfaceMethod, (jlong) req->token);
    if (env->ExceptionCheck()) { env->ExceptionDescribe(); env->ExceptionClear(); return -3; }
    if (surface == nullptr) { LOGE("enc attach: no surface for token %lld", (long long) req->token); return -4; }
    ANativeWindow* window = ANativeWindow_fromSurface(env, surface);
    env->DeleteLocalRef(surface);
    if (window == nullptr) return -5;

    EGLDisplay dpy = eglGetCurrentDisplay();
    EGLContext ctx = eglGetCurrentContext();
    EGLSurface prevDraw = eglGetCurrentSurface(EGL_DRAW), prevRead = eglGetCurrentSurface(EGL_READ);
    if (dpy == EGL_NO_DISPLAY || ctx == EGL_NO_CONTEXT) { ANativeWindow_release(window); return -6; }

    // Unity's own config first, as a recordable twin (same colour depths): the encoder needs a
    // recordable surface on some phones; then Unity's config itself.
    EGLint configId = 0;
    eglQueryContext(dpy, ctx, EGL_CONFIG_ID, &configId);
    EGLint idAttrs[] = { EGL_CONFIG_ID, configId, EGL_NONE };
    EGLConfig unityConfig = nullptr;
    EGLint n = 0;
    eglChooseConfig(dpy, idAttrs, &unityConfig, 1, &n);
    EGLint r = 8, g = 8, b = 8, a = 0;
    if (n > 0) {
        eglGetConfigAttrib(dpy, unityConfig, EGL_RED_SIZE, &r);
        eglGetConfigAttrib(dpy, unityConfig, EGL_GREEN_SIZE, &g);
        eglGetConfigAttrib(dpy, unityConfig, EGL_BLUE_SIZE, &b);
        eglGetConfigAttrib(dpy, unityConfig, EGL_ALPHA_SIZE, &a);
    }
    const EGLint recordAttrs[] = {
        EGL_RED_SIZE, r, EGL_GREEN_SIZE, g, EGL_BLUE_SIZE, b, EGL_ALPHA_SIZE, a,
        EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT_KHR, EGL_SURFACE_TYPE, EGL_WINDOW_BIT,
        0x3142 /* EGL_RECORDABLE_ANDROID */, 1, EGL_NONE };
    EGLConfig recordable = nullptr;
    EGLint m = 0;
    eglChooseConfig(dpy, recordAttrs, &recordable, 1, &m);

    EGLSurface surf = EGL_NO_SURFACE;
    const char* used = "none";
    EGLConfig candidates[2] = { m > 0 ? recordable : nullptr, n > 0 ? unityConfig : nullptr };
    const char* names[2] = { "recordable", "unity" };
    for (int i = 0; i < 2 && surf == EGL_NO_SURFACE; i++) {
        if (candidates[i] == nullptr) continue;
        EGLSurface s = try_window(dpy, candidates[i], window);
        if (s == EGL_NO_SURFACE) { LOGW("enc attach: %s window surface failed 0x%x", names[i], eglGetError()); continue; }
        if (!eglMakeCurrent(dpy, s, s, ctx)) {
            LOGW("enc attach: %s config cannot share Unity's context 0x%x", names[i], eglGetError());
            eglDestroySurface(dpy, s);
            eglMakeCurrent(dpy, prevDraw, prevRead, ctx);
            continue;
        }
        eglMakeCurrent(dpy, prevDraw, prevRead, ctx);
        surf = s;
        used = names[i];
    }
    if (surf == EGL_NO_SURFACE) { ANativeWindow_release(window); return -7; }
    if (g_presentationTime == nullptr)
        g_presentationTime = (PresentationTimeFn) eglGetProcAddress("eglPresentationTimeANDROID");
    g_enc.display = dpy;
    g_enc.surface = surf;
    g_enc.window = window;
    g_enc.width = req->width;
    g_enc.height = req->height;
    LOGI("encoder surface attached (%s config, %dx%d, pts %s)", used, req->width, req->height,
         g_presentationTime != nullptr ? "yes" : "no");
    return 0;
}

static int handle_enc_frame(AyahRequest* req) {
    if (g_enc.surface == EGL_NO_SURFACE) return -1;
    EGLDisplay dpy = g_enc.display;
    EGLContext ctx = eglGetCurrentContext();
    EGLSurface prevDraw = eglGetCurrentSurface(EGL_DRAW), prevRead = eglGetCurrentSurface(EGL_READ);

    GLint prevFbo = 0, prevViewport[4], prevActiveTex = 0, prevProgram = 0, prevTex = 0, prevVao = 0;
    glGetIntegerv(GL_FRAMEBUFFER_BINDING, &prevFbo);
    glGetIntegerv(GL_VIEWPORT, prevViewport);
    glGetIntegerv(GL_ACTIVE_TEXTURE, &prevActiveTex);
    glGetIntegerv(GL_CURRENT_PROGRAM, &prevProgram);
    glGetIntegerv(GL_VERTEX_ARRAY_BINDING, &prevVao);
    GLboolean depthWas = glIsEnabled(GL_DEPTH_TEST), cullWas = glIsEnabled(GL_CULL_FACE);
    GLboolean blendWas = glIsEnabled(GL_BLEND), scissorWas = glIsEnabled(GL_SCISSOR_TEST);

    if (!eglMakeCurrent(dpy, g_enc.surface, g_enc.surface, ctx)) {
        LOGE("enc frame: make current failed 0x%x", eglGetError());
        return -2;
    }
    glBindFramebuffer(GL_FRAMEBUFFER, 0);
    glViewport(0, 0, g_enc.width, g_enc.height);
    glDisable(GL_DEPTH_TEST); glDisable(GL_CULL_FACE); glDisable(GL_BLEND); glDisable(GL_SCISSOR_TEST);
    glUseProgram(g_copyProgram);
    glActiveTexture(GL_TEXTURE0);
    glGetIntegerv(GL_TEXTURE_BINDING_2D, &prevTex);
    glBindTexture(GL_TEXTURE_2D, (GLuint) req->targetTexId);
    glUniform1i(glGetUniformLocation(g_copyProgram, "s_texture"), 0);
    glUniform1f(glGetUniformLocation(g_copyProgram, "u_flip"), req->scaleY < 0.0f ? 1.0f : 0.0f);
    glBindVertexArray(g_vao);
    glDrawArrays(GL_TRIANGLES, 0, 6);
    if (g_presentationTime != nullptr) g_presentationTime(dpy, g_enc.surface, (EGLnsecsANDROID) req->ptsUs * 1000);
    EGLBoolean swapped = eglSwapBuffers(dpy, g_enc.surface);
    EGLint swapError = swapped ? EGL_SUCCESS : eglGetError();

    eglMakeCurrent(dpy, prevDraw, prevRead, ctx);
    glBindVertexArray((GLuint) prevVao);
    glBindTexture(GL_TEXTURE_2D, (GLuint) prevTex);
    glActiveTexture(prevActiveTex);
    glUseProgram(prevProgram);
    glBindFramebuffer(GL_FRAMEBUFFER, prevFbo);
    glViewport(prevViewport[0], prevViewport[1], prevViewport[2], prevViewport[3]);
    if (depthWas) glEnable(GL_DEPTH_TEST);
    if (cullWas) glEnable(GL_CULL_FACE);
    if (blendWas) glEnable(GL_BLEND);
    if (scissorWas) glEnable(GL_SCISSOR_TEST);
    if (!swapped) { LOGE("enc frame: swap failed 0x%x", swapError); return -3; }
    return 0;
}

static int handle_enc_detach(AyahRequest*) {
    enc_release();
    LOGI("encoder surface detached");
    return 0;
}

static void process_request(AyahRequest* req) {
    int status = -9;
    switch (req->op) {
    case kOpAttach: status = handle_attach(req); break;
    case kOpDraw: status = handle_draw(req); break;
    case kOpDetach: status = handle_detach(req); break;
    case kOpEncAttach: status = handle_enc_attach(req); break;
    case kOpEncFrame: status = handle_enc_frame(req); break;
    case kOpEncDetach: status = handle_enc_detach(req); break;
    default: status = -9;
    }
    req->status = status;
    req->done = 1;
}

extern "C" void ayah_render_event(int eventId) {
    if (eventId == kEventExport) {
        AyahRequest* req = nullptr;
        pthread_mutex_lock(&g_queueMutex);
        if (g_encCount > 0) {
            req = g_encQueue[g_encHead];
            g_encHead = (g_encHead + 1) % kQueueCapacity;
            g_encCount--;
        }
        pthread_mutex_unlock(&g_queueMutex);
        if (req != nullptr) process_request(req);
        return;
    }
    AyahRequest* local[kQueueCapacity];
    int count;
    pthread_mutex_lock(&g_queueMutex);
    count = g_queueCount;
    for (int i = 0; i < count; i++) {
        local[i] = g_queue[g_queueHead];
        g_queueHead = (g_queueHead + 1) % kQueueCapacity;
    }
    g_queueCount = 0;
    pthread_mutex_unlock(&g_queueMutex);
    for (int i = 0; i < count; i++) process_request(local[i]);
}

extern "C" void Ayah_PostRequest(AyahRequest* req) {
    bool enc = req->op >= kOpEncAttach;
    AyahRequest** queue = enc ? g_encQueue : g_queue;
    int& head = enc ? g_encHead : g_queueHead;
    int& waiting = enc ? g_encCount : g_queueCount;
    pthread_mutex_lock(&g_queueMutex);
    if (waiting < kQueueCapacity) {
        queue[(head + waiting) % kQueueCapacity] = req;
        waiting++;
        pthread_mutex_unlock(&g_queueMutex);
    } else {
        pthread_mutex_unlock(&g_queueMutex);
        req->status = -8; // dropped: the render thread never saw this event
        req->done = 1;
    }
}

extern "C" void* Ayah_GetRenderEventFunc() {
    return (void*) ayah_render_event;
}

extern "C" void Ayah_SetColorCorrection(int mode) {
    g_colorMode = mode;
}

jint JNI_OnLoad(JavaVM* vm, void*) {
    g_vm = vm;
    init_jni();
    LOGI("libAyahSurface loaded, JNI %d.%d", (JNI_VERSION_1_6 >> 16) & 0xFF, JNI_VERSION_1_6 & 0xFFFF);
    return JNI_VERSION_1_6;
}

extern "C" void JNI_OnUnload(JavaVM*, void*) {
    pthread_mutex_lock(&g_queueMutex);
    g_queueHead = 0;
    g_queueCount = 0;
    g_encHead = 0;
    g_encCount = 0;
    pthread_mutex_unlock(&g_queueMutex);
    g_jniReady = false;
    // GL objects are cleaned up by the render thread on context teardown.
}
