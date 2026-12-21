// libAyahMedia.so: our FFmpeg (LGPL build, Tools/ffmpeg) behind a small JNI surface for
// com.ayahstudio.decoder.AyahMedia. Own code. Opens any container/codec FFmpeg knows:
//   probe     - duration, streams, size, rotation, codec names
//   mixAudio  - decode one clip's sound, resample to 48 kHz stereo float, ADD it into the export mix
//   toWav     - decode a file's sound into a 48 kHz stereo PCM16 WAV (playback copy for Unity)
#include <jni.h>
#include <android/log.h>
#include <stdint.h>
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <libavformat/avformat.h>
#include <libavcodec/avcodec.h>
#include <libavutil/display.h>
#include <libavutil/opt.h>
#include <libavutil/channel_layout.h>
#include <libswresample/swresample.h>

#define TAG "AyahMedia"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, TAG, __VA_ARGS__)
#define LOGW(...) __android_log_print(ANDROID_LOG_WARN, TAG, __VA_ARGS__)
#define OUT_RATE 48000

static char g_error[256];
static volatile float g_progress;
static volatile int g_cancel;

static void set_error(const char *what, int err) {
    char buf[128] = {0};
    if (err) av_strerror(err, buf, sizeof buf);
    snprintf(g_error, sizeof g_error, "%s%s%s", what, err ? ": " : "", buf);
    LOGW("%s", g_error);
}

// ---------------------------------------------------------------- probe
JNIEXPORT jstring JNICALL Java_com_ayahstudio_decoder_AyahMedia_probe(JNIEnv *env, jclass cls, jstring jpath) {
    const char *path = (*env)->GetStringUTFChars(env, jpath, NULL);
    AVFormatContext *fmt = NULL;
    char out[512];
    int err = avformat_open_input(&fmt, path, NULL, NULL);
    if (err < 0) { set_error("open", err); (*env)->ReleaseStringUTFChars(env, jpath, path); return NULL; }
    if ((err = avformat_find_stream_info(fmt, NULL)) < 0) {
        set_error("stream info", err);
        avformat_close_input(&fmt);
        (*env)->ReleaseStringUTFChars(env, jpath, path);
        return NULL;
    }
    int v = av_find_best_stream(fmt, AVMEDIA_TYPE_VIDEO, -1, -1, NULL, 0);
    int a = av_find_best_stream(fmt, AVMEDIA_TYPE_AUDIO, -1, -1, NULL, 0);
    // A cover picture in an audio file is not a video.
    if (v >= 0 && (fmt->streams[v]->disposition & AV_DISPOSITION_ATTACHED_PIC)) v = -1;
    int64_t dur = fmt->duration != AV_NOPTS_VALUE ? fmt->duration : 0; // microseconds
    int w = 0, h = 0, rot = 0;
    const char *vc = "-", *ac = "-";
    if (v >= 0) {
        AVStream *s = fmt->streams[v];
        w = s->codecpar->width; h = s->codecpar->height;
        vc = avcodec_get_name(s->codecpar->codec_id);
        const AVPacketSideData *sd = av_packet_side_data_get(s->codecpar->coded_side_data,
            s->codecpar->nb_coded_side_data, AV_PKT_DATA_DISPLAYMATRIX);
        if (sd) {
            double r = -av_display_rotation_get((const int32_t *) sd->data);
            int ri = (int) (r < 0 ? r - 0.5 : r + 0.5);
            rot = ((ri % 360) + 360) % 360;
        }
    }
    if (a >= 0) ac = avcodec_get_name(fmt->streams[a]->codecpar->codec_id);
    // durationUs|hasVideo|hasAudio|width|height|rotation|videoCodec|audioCodec|container
    snprintf(out, sizeof out, "%lld|%d|%d|%d|%d|%d|%s|%s|%s", (long long) dur, v >= 0, a >= 0, w, h, rot, vc, ac,
             fmt->iformat ? fmt->iformat->name : "-");
    avformat_close_input(&fmt);
    (*env)->ReleaseStringUTFChars(env, jpath, path);
    return (*env)->NewStringUTF(env, out);
}

// ---------------------------------------------------------------- audio decode core
typedef struct {
    AVFormatContext *fmt;
    AVCodecContext *dec;
    SwrContext *swr;
    int stream;
    AVPacket *pkt;
    AVFrame *frame;
} Decoder;

static void dec_close(Decoder *d) {
    if (d->swr) swr_free(&d->swr);
    if (d->dec) avcodec_free_context(&d->dec);
    if (d->fmt) avformat_close_input(&d->fmt);
    if (d->pkt) av_packet_free(&d->pkt);
    if (d->frame) av_frame_free(&d->frame);
}

static int dec_open(Decoder *d, const char *path) {
    memset(d, 0, sizeof *d);
    int err;
    if ((err = avformat_open_input(&d->fmt, path, NULL, NULL)) < 0) { set_error("open", err); return err; }
    if ((err = avformat_find_stream_info(d->fmt, NULL)) < 0) { set_error("stream info", err); return err; }
    const AVCodec *codec = NULL;
    d->stream = av_find_best_stream(d->fmt, AVMEDIA_TYPE_AUDIO, -1, -1, &codec, 0);
    if (d->stream < 0 || !codec) { set_error("no sound", 0); return -1; }
    for (unsigned i = 0; i < d->fmt->nb_streams; i++)
        if ((int) i != d->stream) d->fmt->streams[i]->discard = AVDISCARD_ALL; // never read the video
    d->dec = avcodec_alloc_context3(codec);
    avcodec_parameters_to_context(d->dec, d->fmt->streams[d->stream]->codecpar);
    d->dec->thread_count = 0;
    if ((err = avcodec_open2(d->dec, codec, NULL)) < 0) { set_error("decoder", err); return err; }
    AVChannelLayout stereo = AV_CHANNEL_LAYOUT_STEREO;
    AVChannelLayout in = d->dec->ch_layout;
    if (in.order == AV_CHANNEL_ORDER_UNSPEC) av_channel_layout_default(&in, in.nb_channels > 0 ? in.nb_channels : 2);
    if ((err = swr_alloc_set_opts2(&d->swr, &stereo, AV_SAMPLE_FMT_FLT, OUT_RATE,
                                   &in, d->dec->sample_fmt, d->dec->sample_rate, 0, NULL)) < 0 ||
        (err = swr_init(d->swr)) < 0) { set_error("resampler", err); return err < 0 ? err : -1; }
    d->pkt = av_packet_alloc();
    d->frame = av_frame_alloc();
    return 0;
}

// Calls sink(samples, frames, firstFrameTimeUs) for each decoded block (48 kHz stereo float).
typedef int (*Sink)(void *user, const float *samples, int frames, int64_t startUs);

static int dec_run(Decoder *d, int64_t fromUs, int64_t toUs, Sink sink, void *user, int64_t totalUs) {
    AVStream *st = d->fmt->streams[d->stream];
    if (fromUs > 0) {
        int64_t ts = av_rescale_q(fromUs, AV_TIME_BASE_Q, st->time_base);
        av_seek_frame(d->fmt, d->stream, ts, AVSEEK_FLAG_BACKWARD);
    }
    int cap = 0;
    float *buf = NULL;
    int64_t outUs = -1; // time of the next resampled frame
    int err = 0, eof = 0;
    while (!g_cancel) {
        if (!eof) {
            err = av_read_frame(d->fmt, d->pkt);
            if (err < 0) { eof = 1; avcodec_send_packet(d->dec, NULL); }
            else {
                if (d->pkt->stream_index == d->stream) avcodec_send_packet(d->dec, d->pkt);
                av_packet_unref(d->pkt);
            }
        }
        int got = 0;
        while ((err = avcodec_receive_frame(d->dec, d->frame)) >= 0) {
            got = 1;
            int64_t pts = d->frame->best_effort_timestamp;
            int64_t frameUs = pts != AV_NOPTS_VALUE ? av_rescale_q(pts, st->time_base, AV_TIME_BASE_Q) : outUs;
            if (st->start_time != AV_NOPTS_VALUE) frameUs -= av_rescale_q(st->start_time, st->time_base, AV_TIME_BASE_Q);
            if (outUs < 0) outUs = frameUs;
            int want = swr_get_out_samples(d->swr, d->frame->nb_samples);
            if (want > cap) { cap = want + 4096; av_free(buf); buf = av_malloc((size_t) cap * 2 * sizeof(float)); }
            uint8_t *outp[1] = { (uint8_t *) buf };
            int n = swr_convert(d->swr, outp, cap, (const uint8_t **) d->frame->extended_data, d->frame->nb_samples);
            av_frame_unref(d->frame);
            if (n > 0) {
                if (outUs + (int64_t) n * 1000000 / OUT_RATE >= fromUs) sink(user, buf, n, outUs);
                outUs += (int64_t) n * 1000000 / OUT_RATE;
                if (totalUs > 0) g_progress = (float) (outUs - fromUs) / (float) totalUs;
            }
            if (outUs > toUs) { eof = 2; break; }
        }
        if (eof == 2) break;
        if (eof && err == AVERROR_EOF) break;
        if (eof && !got && err == AVERROR(EAGAIN)) break;
    }
    av_free(buf);
    return g_cancel ? -2 : 0;
}

// ---------------------------------------------------------------- mixAudio
typedef struct {
    float *mix;
    int64_t mixFrames;
    int64_t srcIn, srcOut, timelineStart;
    float gain;
} MixTarget;

static pthread_mutex_t g_mix_lock = PTHREAD_MUTEX_INITIALIZER; // clips may overlap; two threads mix

static int mix_sink(void *user, const float *s, int frames, int64_t startUs) {
    MixTarget *t = user;
    pthread_mutex_lock(&g_mix_lock);
    for (int k = 0; k < frames; k++) {
        int64_t srcUs = startUs + (int64_t) k * 1000000 / OUT_RATE;
        if (srcUs < t->srcIn || srcUs >= t->srcOut) continue;
        int64_t at = (t->timelineStart + (srcUs - t->srcIn)) * OUT_RATE / 1000000;
        if (at < 0 || at >= t->mixFrames) continue;
        t->mix[at * 2] += s[k * 2] * t->gain;
        t->mix[at * 2 + 1] += s[k * 2 + 1] * t->gain;
    }
    pthread_mutex_unlock(&g_mix_lock);
    return 0;
}

/** Adds [srcIn, srcOut) of the file's sound into the mix (direct float buffer, 48 kHz stereo). 0 ok, 1 no sound, <0 error. */
JNIEXPORT jint JNICALL Java_com_ayahstudio_decoder_AyahMedia_mixAudio(JNIEnv *env, jclass cls, jstring jpath,
        jlong srcIn, jlong srcOut, jlong timelineStart, jobject mixBuffer, jfloat gain) {
    MixTarget t;
    t.mix = (*env)->GetDirectBufferAddress(env, mixBuffer);
    t.srcIn = srcIn; t.srcOut = srcOut; t.timelineStart = timelineStart; t.gain = gain;
    if (!t.mix) { set_error("mix buffer is not direct", 0); return -1; }
    t.mixFrames = (*env)->GetDirectBufferCapacity(env, mixBuffer) / (2 * (jlong) sizeof(float)); // ByteBuffer bytes
    const char *path = (*env)->GetStringUTFChars(env, jpath, NULL);
    Decoder d;
    int r = dec_open(&d, path);
    (*env)->ReleaseStringUTFChars(env, jpath, path);
    if (r < 0) { dec_close(&d); return d.stream < 0 ? 1 : -1; }
    r = dec_run(&d, srcIn, srcOut, mix_sink, &t, 0);
    dec_close(&d);
    return r;
}

// ---------------------------------------------------------------- toWav
typedef struct { FILE *f; int64_t frames; int16_t *pcm; int cap; } WavOut;

static int wav_sink(void *user, const float *s, int frames, int64_t startUs) {
    WavOut *w = user;
    if (frames * 2 > w->cap) { w->cap = frames * 2 + 8192; free(w->pcm); w->pcm = malloc((size_t) w->cap * 2); }
    for (int k = 0; k < frames * 2; k++) {
        float v = s[k];
        if (v > 1.f) v = 1.f; else if (v < -1.f) v = -1.f;
        w->pcm[k] = (int16_t) (v * 32767.f);
    }
    fwrite(w->pcm, 2, (size_t) frames * 2, w->f);
    w->frames += frames;
    return 0;
}

static void put32(uint8_t *p, uint32_t v) { p[0] = v; p[1] = v >> 8; p[2] = v >> 16; p[3] = v >> 24; }

static void wav_header(FILE *f, int64_t frames) {
    uint8_t h[44];
    uint32_t data = (uint32_t) (frames * 4);
    memcpy(h, "RIFF", 4); put32(h + 4, 36 + data); memcpy(h + 8, "WAVEfmt ", 8);
    put32(h + 16, 16); h[20] = 1; h[21] = 0; h[22] = 2; h[23] = 0;
    put32(h + 24, OUT_RATE); put32(h + 28, OUT_RATE * 4); h[32] = 4; h[33] = 0; h[34] = 16; h[35] = 0;
    memcpy(h + 36, "data", 4); put32(h + 40, data);
    fseek(f, 0, SEEK_SET);
    fwrite(h, 1, 44, f);
}

/** Whole sound of a file into a 48 kHz stereo PCM16 WAV. Returns duration us, <0 error. Progress via progress(). */
JNIEXPORT jlong JNICALL Java_com_ayahstudio_decoder_AyahMedia_toWav(JNIEnv *env, jclass cls, jstring jpath, jstring jout) {
    const char *path = (*env)->GetStringUTFChars(env, jpath, NULL);
    const char *outp = (*env)->GetStringUTFChars(env, jout, NULL);
    g_cancel = 0; g_progress = 0;
    Decoder d;
    WavOut w = {0};
    jlong result = -1;
    if (dec_open(&d, path) == 0 && (w.f = fopen(outp, "wb"))) {
        wav_header(w.f, 0);
        int64_t total = d.fmt->duration > 0 ? d.fmt->duration : 0;
        if (dec_run(&d, 0, INT64_MAX, wav_sink, &w, total) == 0 && w.frames > 0) {
            wav_header(w.f, w.frames);
            result = w.frames * 1000000 / OUT_RATE;
        } else if (!g_cancel) set_error("no sound decoded", 0);
        fclose(w.f);
        if (result < 0) remove(outp);
    } else if (!g_error[0]) set_error("cannot write", 0);
    free(w.pcm);
    dec_close(&d);
    g_progress = 1;
    (*env)->ReleaseStringUTFChars(env, jpath, path);
    (*env)->ReleaseStringUTFChars(env, jout, outp);
    return result;
}

JNIEXPORT jfloat JNICALL Java_com_ayahstudio_decoder_AyahMedia_progress(JNIEnv *env, jclass cls) { return g_progress; }
JNIEXPORT void JNICALL Java_com_ayahstudio_decoder_AyahMedia_cancel(JNIEnv *env, jclass cls) { g_cancel = 1; }
JNIEXPORT void JNICALL Java_com_ayahstudio_decoder_AyahMedia_resetCancel(JNIEnv *env, jclass cls) { g_cancel = 0; }
JNIEXPORT jstring JNICALL Java_com_ayahstudio_decoder_AyahMedia_error(JNIEnv *env, jclass cls) { return (*env)->NewStringUTF(env, g_error); }
JNIEXPORT jstring JNICALL Java_com_ayahstudio_decoder_AyahMedia_version(JNIEnv *env, jclass cls) {
    return (*env)->NewStringUTF(env, av_version_info());
}

JNIEXPORT jint JNI_OnLoad(JavaVM *vm, void *reserved) {
    av_log_set_level(AV_LOG_ERROR);
    return JNI_VERSION_1_6;
}

// ---------------------------------------------------------------- MP4 muxer (export)
// The hardware encoder's H.264 + our AAC into an MP4 with the index at the FRONT ("faststart": players
// and messengers start it at once; Android's MediaMuxer always puts it at the end).
typedef struct {
    AVFormatContext *oc;
    int video, audio;
    int started;
    int64_t lastVideoDts, lastAudioDts;
} Muxer;

static int add_stream(Muxer *m, enum AVCodecID id, int w, int h, int rate, int channels,
                      const uint8_t *csd0, int n0, const uint8_t *csd1, int n1, int64_t bitRate) {
    AVStream *st = avformat_new_stream(m->oc, NULL);
    if (!st) return -1;
    AVCodecParameters *p = st->codecpar;
    p->codec_id = id;
    p->bit_rate = bitRate;
    if (id == AV_CODEC_ID_AAC) {
        p->codec_type = AVMEDIA_TYPE_AUDIO;
        p->sample_rate = rate;
        av_channel_layout_default(&p->ch_layout, channels);
        p->frame_size = 1024;
        st->time_base = (AVRational) { 1, rate };
    } else {
        p->codec_type = AVMEDIA_TYPE_VIDEO;
        p->width = w; p->height = h;
        st->time_base = (AVRational) { 1, 90000 };
        p->color_primaries = AVCOL_PRI_BT709; p->color_trc = AVCOL_TRC_BT709;
        p->color_space = AVCOL_SPC_BT709; p->color_range = AVCOL_RANGE_MPEG;
    }
    // MediaCodec's codec-config: H.264 = Annex-B SPS (+ PPS), AAC = AudioSpecificConfig. The mp4 muxer
    // turns Annex-B extradata into avcC itself.
    int n = n0 + n1;
    if (n > 0) {
        p->extradata = av_mallocz(n + AV_INPUT_BUFFER_PADDING_SIZE);
        memcpy(p->extradata, csd0, n0);
        if (n1) memcpy(p->extradata + n0, csd1, n1);
        p->extradata_size = n;
    }
    return st->index;
}

JNIEXPORT jlong JNICALL Java_com_ayahstudio_decoder_AyahMedia_muxOpen(JNIEnv *env, jclass cls, jstring jpath) {
    const char *path = (*env)->GetStringUTFChars(env, jpath, NULL);
    Muxer *m = av_mallocz(sizeof *m);
    m->video = m->audio = -1;
    m->lastVideoDts = m->lastAudioDts = AV_NOPTS_VALUE;
    int err = avformat_alloc_output_context2(&m->oc, NULL, "mp4", path);
    if (err >= 0) err = avio_open(&m->oc->pb, path, AVIO_FLAG_WRITE);
    (*env)->ReleaseStringUTFChars(env, jpath, path);
    if (err < 0) {
        set_error("mux open", err);
        if (m->oc) avformat_free_context(m->oc);
        av_free(m);
        return 0;
    }
    return (jlong) (intptr_t) m;
}

static int bytes_of(JNIEnv *env, jobject buf, int n, const uint8_t **out) {
    *out = buf ? (*env)->GetDirectBufferAddress(env, buf) : NULL;
    return *out ? n : 0;
}

/** kind 0 = H.264 video, 1 = AAC audio. csd buffers: direct ByteBuffers (position 0) or null. Returns track or -1. */
JNIEXPORT jint JNICALL Java_com_ayahstudio_decoder_AyahMedia_muxAddTrack(JNIEnv *env, jclass cls, jlong handle, jint kind,
        jint w, jint h, jint rate, jint channels, jobject csd0, jint n0, jobject csd1, jint n1, jlong bitRate) {
    Muxer *m = (Muxer *) (intptr_t) handle;
    const uint8_t *a, *b;
    n0 = bytes_of(env, csd0, n0, &a);
    n1 = bytes_of(env, csd1, n1, &b);
    int t = add_stream(m, kind == 1 ? AV_CODEC_ID_AAC : AV_CODEC_ID_H264, w, h, rate, channels, a, n0, b, n1, bitRate);
    if (kind == 1) m->audio = t; else m->video = t;
    return t;
}

JNIEXPORT jboolean JNICALL Java_com_ayahstudio_decoder_AyahMedia_muxStart(JNIEnv *env, jclass cls, jlong handle) {
    Muxer *m = (Muxer *) (intptr_t) handle;
    AVDictionary *opts = NULL;
    av_dict_set(&opts, "movflags", "+faststart", 0);
    int err = avformat_write_header(m->oc, &opts);
    av_dict_free(&opts);
    if (err < 0) { set_error("mux header", err); return JNI_FALSE; }
    m->started = 1;
    return JNI_TRUE;
}

/** One encoded sample (direct buffer [offset, offset+size)), pts in microseconds, key = sync frame. */
JNIEXPORT jboolean JNICALL Java_com_ayahstudio_decoder_AyahMedia_muxWrite(JNIEnv *env, jclass cls, jlong handle, jint track,
        jobject buf, jint offset, jint size, jlong ptsUs, jboolean key) {
    Muxer *m = (Muxer *) (intptr_t) handle;
    uint8_t *data = (*env)->GetDirectBufferAddress(env, buf);
    if (!m->started || !data || size <= 0) return JNI_FALSE;
    AVPacket *pkt = av_packet_alloc();
    if (av_new_packet(pkt, size) < 0) { av_packet_free(&pkt); return JNI_FALSE; }
    memcpy(pkt->data, data + offset, size);
    AVStream *st = m->oc->streams[track];
    pkt->stream_index = track;
    pkt->pts = pkt->dts = av_rescale_q(ptsUs, AV_TIME_BASE_Q, st->time_base);
    // Never let a track's dts step back (an encoder that still emits B-frames): keep it rising by one tick.
    int64_t *last = track == m->video ? &m->lastVideoDts : &m->lastAudioDts;
    if (*last != AV_NOPTS_VALUE && pkt->dts <= *last) pkt->dts = *last + 1;
    if (pkt->pts < pkt->dts) pkt->pts = pkt->dts;
    *last = pkt->dts;
    if (key) pkt->flags |= AV_PKT_FLAG_KEY;
    int err = av_interleaved_write_frame(m->oc, pkt);
    av_packet_free(&pkt);
    if (err < 0) { set_error("mux write", err); return JNI_FALSE; }
    return JNI_TRUE;
}

/** Writes the index (moved to the front) and closes; frees the handle either way. */
JNIEXPORT jboolean JNICALL Java_com_ayahstudio_decoder_AyahMedia_muxClose(JNIEnv *env, jclass cls, jlong handle, jboolean finish) {
    Muxer *m = (Muxer *) (intptr_t) handle;
    if (!m) return JNI_FALSE;
    int err = 0;
    if (m->started && finish) err = av_write_trailer(m->oc);
    avio_closep(&m->oc->pb);
    avformat_free_context(m->oc);
    av_free(m);
    if (err < 0) { set_error("mux trailer", err); return JNI_FALSE; }
    return JNI_TRUE;
}

// ---------------------------------------------------------------- AAC encode (export sound)
/** Encodes the export mix (interleaved float32 frames in a file) to AAC-LC with FFmpeg's encoder. Output file
 *  (little-endian, read by ExportAudioMix): "AYA1", int32 configSize, config (AudioSpecificConfig), then per
 *  packet: int64 ptsUs, int32 keyFlag, int32 size, bytes. Returns false (error set) when anything fails. */
static void put_le(uint8_t *p, uint64_t v, int n) { for (int i = 0; i < n; i++) p[i] = (uint8_t) (v >> (8 * i)); }

static int write_packets(AVCodecContext *c, AVPacket *pkt, FILE *out) {
    int err;
    for (;;) {
        err = avcodec_receive_packet(c, pkt);
        if (err == AVERROR(EAGAIN) || err == AVERROR_EOF) return 0; // more input needed, or flushed
        if (err < 0) return err;
        uint8_t head[16];
        put_le(head, (uint64_t) av_rescale_q(pkt->pts, c->time_base, AV_TIME_BASE_Q), 8);
        put_le(head + 8, (pkt->flags & AV_PKT_FLAG_KEY) ? 1 : 0, 4);
        put_le(head + 12, (uint64_t) pkt->size, 4);
        if (fwrite(head, 1, 16, out) != 16 || fwrite(pkt->data, 1, pkt->size, out) != (size_t) pkt->size) return -1;
        av_packet_unref(pkt);
    }
}

JNIEXPORT jboolean JNICALL Java_com_ayahstudio_decoder_AyahMedia_aacEncode(JNIEnv *env, jclass cls, jstring jmix,
        jlong frames, jint rate, jint channels, jint bitRate, jstring jout) {
    const char *mixPath = (*env)->GetStringUTFChars(env, jmix, NULL);
    const char *outPath = (*env)->GetStringUTFChars(env, jout, NULL);
    FILE *in = fopen(mixPath, "rb");
    FILE *out = fopen(outPath, "wb");
    const AVCodec *codec = avcodec_find_encoder(AV_CODEC_ID_AAC);
    AVCodecContext *c = codec ? avcodec_alloc_context3(codec) : NULL;
    AVFrame *frame = NULL;
    AVPacket *pkt = av_packet_alloc();
    float *buf = NULL;
    int ok = 0, err = 0;
    (*env)->ReleaseStringUTFChars(env, jmix, mixPath);
    (*env)->ReleaseStringUTFChars(env, jout, outPath);
    if (!in || !out || !c || !pkt || channels < 1 || channels > 2) {
        set_error("aac encoder unavailable", 0);
        goto done;
    }
    c->sample_rate = rate;
    c->bit_rate = bitRate;
    c->time_base = (AVRational) { 1, rate };
    c->sample_fmt = AV_SAMPLE_FMT_FLTP;
    av_channel_layout_default(&c->ch_layout, channels);
    if ((err = avcodec_open2(c, codec, NULL)) < 0) { set_error("aac open", err); goto done; }

    const uint8_t head[4] = { 'A', 'Y', 'A', '1' };
    uint8_t n[4];
    put_le(n, (uint64_t) c->extradata_size, 4);
    if (fwrite(head, 1, 4, out) != 4 || fwrite(n, 1, 4, out) != 4 ||
        (c->extradata_size && fwrite(c->extradata, 1, c->extradata_size, out) != (size_t) c->extradata_size)) {
        set_error("aac write", 0);
        goto done;
    }

    frame = av_frame_alloc();
    int size = c->frame_size > 0 ? c->frame_size : 1024;
    frame->nb_samples = size;
    frame->format = c->sample_fmt;
    frame->sample_rate = rate;
    av_channel_layout_copy(&frame->ch_layout, &c->ch_layout);
    if ((err = av_frame_get_buffer(frame, 0)) < 0) { set_error("aac frame", err); goto done; }
    buf = malloc((size_t) size * channels * sizeof(float));
    if (!buf) { set_error("aac buffer", 0); goto done; }

    int64_t left = frames, pts = 0;
    while (left > 0) {
        int64_t take = left < size ? left : size;
        if (fread(buf, sizeof(float) * channels, (size_t) take, in) != (size_t) take) { set_error("aac read", 0); goto done; }
        for (int k = 0; k < size; k++) {
            for (int ch = 0; ch < channels; ch++)
                ((float *) frame->data[ch])[k] = k < take ? buf[k * channels + ch] : 0.0f;
        }
        frame->pts = pts;
        pts += size;
        left -= take;
        if ((err = avcodec_send_frame(c, frame)) < 0) { set_error("aac send", err); goto done; }
        if (write_packets(c, pkt, out) < 0) { set_error("aac write", 0); goto done; }
        if (g_cancel) { set_error("aac cancelled", 0); goto done; }
        g_progress = (float) ((double) (frames - left) / (double) frames);
    }
    if ((err = avcodec_send_frame(c, NULL)) < 0) { set_error("aac flush", err); goto done; }
    if (write_packets(c, pkt, out) < 0) { set_error("aac write", 0); goto done; }
    ok = 1;

done:
    if (buf) free(buf);
    if (frame) av_frame_free(&frame);
    if (pkt) av_packet_free(&pkt);
    if (c) avcodec_free_context(&c);
    if (in) fclose(in);
    if (out) fclose(out);
    return ok ? JNI_TRUE : JNI_FALSE;
}
