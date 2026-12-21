// AAC audio out of an MP4 the browser's decodeAudioData refuses (fragmented MP4: moof/mdat pieces, common in
// downloaded and screen-recorded videos). Returns the first AAC track as an ADTS stream, which every browser
// decodes, or null when the file holds no AAC track we can read. Time is kept: ADTS frames follow in order.

const BOX_HEADER = 8;

function* boxes(v, start, end) {
  let i = start;
  while (i + BOX_HEADER <= end) {
    let size = v.getUint32(i), head = BOX_HEADER;
    const type = String.fromCharCode(v.getUint8(i + 4), v.getUint8(i + 5), v.getUint8(i + 6), v.getUint8(i + 7));
    if (size === 1) { size = Number(v.getBigUint64(i + 8)); head = 16; }
    else if (size === 0) size = end - i;
    if (size < head || i + size > end) return;
    yield { type, start: i, body: i + head, end: i + size };
    i += size;
  }
}
const child = (v, box, type) => { for (const b of boxes(v, box.body, box.end)) if (b.type === type) return b; return null; };
const children = (v, box, type) => [...boxes(v, box.body, box.end)].filter(b => b.type === type);

/** AudioSpecificConfig out of an esds box: { objectType, freqIndex, channels } or null. */
function readEsds(v, esds) {
  let i = esds.body + 4;  // version + flags
  const end = esds.end;
  const descLen = () => { let n = 0; for (let k = 0; k < 4 && i < end; k++) { const b = v.getUint8(i++); n = (n << 7) | (b & 0x7f); if (!(b & 0x80)) break; } return n; };
  while (i < end) {
    const tag = v.getUint8(i++), len = descLen(), body = i;
    if (tag === 0x03) { const flags = v.getUint8(i + 2); i += 3; if (flags & 0x80) i += 2; if (flags & 0x40) i += 1 + v.getUint8(i); if (flags & 0x20) i += 2; continue; }
    if (tag === 0x04) { i += 13; continue; }  // DecoderConfigDescriptor header, then its DecoderSpecificInfo
    if (tag === 0x05 && len >= 2) {
      const b0 = v.getUint8(body), b1 = v.getUint8(body + 1);
      let objectType = b0 >> 3;
      const freqIndex = ((b0 & 7) << 1) | (b1 >> 7), channels = (b1 >> 3) & 15;
      if (freqIndex === 15) return null;  // explicit 24-bit rate: not in ADTS
      // HE-AAC: ADTS carries the AAC-LC core at the core rate (freqIndex above); the decoder finds SBR itself.
      if (objectType === 5 || objectType === 29) objectType = 2;
      return objectType >= 1 && objectType <= 4 ? { objectType, freqIndex, channels } : null;
    }
    i = body + len;
  }
  return null;
}

/** Audio track: { id, asc, defaultSize, samples (from moov, non-fragmented part) }. */
function findAacTrack(v, moov) {
  const trex = {};
  const mvex = child(v, moov, "mvex");
  if (mvex) for (const t of children(v, mvex, "trex")) trex[v.getUint32(t.body + 4)] = v.getUint32(t.body + 16);
  for (const trak of children(v, moov, "trak")) {
    const tkhd = child(v, trak, "tkhd"), mdia = child(v, trak, "mdia");
    if (!tkhd || !mdia) continue;
    const hdlr = child(v, mdia, "hdlr");
    if (!hdlr || v.getUint32(hdlr.body + 8) !== 0x736f756e) continue;  // 'soun'
    const stbl = (() => { const minf = child(v, mdia, "minf"); return minf && child(v, minf, "stbl"); })();
    const stsd = stbl && child(v, stbl, "stsd");
    if (!stsd) continue;
    const entry = boxes(v, stsd.body + 8, stsd.end).next().value;
    if (!entry || entry.type !== "mp4a") continue;
    const ver = v.getUint16(entry.body + 8), first = entry.body + 28 + (ver === 1 ? 16 : ver === 2 ? 36 : 0);  // QuickTime v1/v2 entries are longer
    let esds = null;
    for (const b of boxes(v, first, entry.end)) if (b.type === "esds") esds = b;
    if (!esds) { const wave = [...boxes(v, first, entry.end)].find(b => b.type === "wave"); esds = wave && child(v, wave, "esds"); }
    const asc = esds && readEsds(v, esds);
    if (!asc) continue;
    const id = v.getUint32(tkhd.body + (v.getUint8(tkhd.body) === 1 ? 20 : 12));
    return { id, asc, defaultSize: trex[id] || 0, samples: moovSamples(v, stbl), shift: editShift(v, moov, trak, mdia) };
  }
  return null;
}

/**
 * Seconds the edit list moves the track's audio: positive = drop that much from the start (encoder priming the
 * player skips), negative = that much silence first (an empty edit). ADTS has no edit list, so the caller applies it.
 */
function editShift(v, moov, trak, mdia) {
  const edts = child(v, trak, "edts"), elst = edts && child(v, edts, "elst"), mvhd = child(v, moov, "mvhd"), mdhd = child(v, mdia, "mdhd");
  if (!elst || !mvhd || !mdhd) return 0;
  const scale = box => v.getUint32(box.body + (v.getUint8(box.body) === 1 ? 20 : 12));
  const movieScale = scale(mvhd), mediaScale = scale(mdhd);
  if (!movieScale || !mediaScale) return 0;
  const wide = v.getUint8(elst.body) === 1, n = v.getUint32(elst.body + 4);
  let p = elst.body + 8, delay = 0;
  for (let k = 0; k < n; k++) {
    const dur = wide ? Number(v.getBigUint64(p)) : v.getUint32(p);
    const time = wide ? Number(v.getBigInt64(p + 8)) : v.getInt32(p + 4);
    p += wide ? 20 : 12;
    if (time === -1) { delay += dur / movieScale; continue; }  // empty edit: silence before the media
    return time / mediaScale - delay;
  }
  return -delay;
}

/** [offset, size] of samples listed in the sample tables (the part of the file that is not fragmented). */
function moovSamples(v, stbl) {
  const stsz = child(v, stbl, "stsz"), stsc = child(v, stbl, "stsc"), stco = child(v, stbl, "stco") || child(v, stbl, "co64");
  if (!stsz || !stsc || !stco) return [];
  const fixed = v.getUint32(stsz.body + 4), count = v.getUint32(stsz.body + 8);
  const size = k => fixed || v.getUint32(stsz.body + 12 + 4 * k);
  const nChunks = v.getUint32(stco.body + 4), wide = stco.type === "co64";
  const chunkOff = c => wide ? Number(v.getBigUint64(stco.body + 8 + 8 * c)) : v.getUint32(stco.body + 8 + 4 * c);
  const nRuns = v.getUint32(stsc.body + 4), runs = [];
  for (let r = 0; r < nRuns; r++) { const o = stsc.body + 8 + 12 * r; runs.push([v.getUint32(o) - 1, v.getUint32(o + 4)]); }
  const out = [];
  let k = 0;
  for (let r = 0; r < runs.length && k < count; r++) {
    const last = r + 1 < runs.length ? runs[r + 1][0] : nChunks;
    for (let c = runs[r][0]; c < last && k < count; c++) {
      let off = chunkOff(c);
      for (let s = 0; s < runs[r][1] && k < count; s++, k++) { out.push([off, size(k)]); off += size(k); }
    }
  }
  return out;
}

/** [offset, size] of the track's samples in every moof/traf/trun. */
function fragmentSamples(v, track, len) {
  const out = [];
  for (const moof of boxes(v, 0, len)) {
    if (moof.type !== "moof") continue;
    for (const traf of children(v, moof, "traf")) {
      const tfhd = child(v, traf, "tfhd");
      if (!tfhd || v.getUint32(tfhd.body + 4) !== track.id) continue;
      const tf = v.getUint32(tfhd.body) & 0xffffff;
      let p = tfhd.body + 8, base = moof.start, defSize = track.defaultSize;
      if (tf & 0x01) { base = Number(v.getBigUint64(p)); p += 8; }
      if (tf & 0x02) p += 4;
      if (tf & 0x08) p += 4;
      if (tf & 0x10) { defSize = v.getUint32(p); p += 4; }
      let next = null;  // a second trun without a data offset continues after the first
      for (const trun of children(v, traf, "trun")) {
        const fl = v.getUint32(trun.body) & 0xffffff, n = v.getUint32(trun.body + 4);
        let q = trun.body + 8, off = next ?? base;
        if (fl & 0x01) { off = base + v.getInt32(q); q += 4; }
        if (fl & 0x04) q += 4;
        for (let s = 0; s < n; s++) {
          if (fl & 0x100) q += 4;
          let size = defSize;
          if (fl & 0x200) { size = v.getUint32(q); q += 4; }
          if (fl & 0x400) q += 4;
          if (fl & 0x800) q += 4;
          out.push([off, size]);
          off += size;
        }
        next = off;
      }
    }
  }
  return out;
}

/** { adts: Uint8Array, shift: seconds to drop from the decoded start (negative: silence to add) } or null. */
export function mp4ToAdts(buffer) {
  const v = new DataView(buffer), len = buffer.byteLength;
  let moov = null;
  for (const b of boxes(v, 0, len)) if (b.type === "moov") moov = b;
  if (!moov) return null;
  const track = findAacTrack(v, moov);
  if (!track) return null;
  const samples = track.samples.concat(fragmentSamples(v, track, len)).filter(([o, s]) => s > 0 && s < 8192 && o + s <= len);
  if (!samples.length) return null;
  const { objectType, freqIndex, channels } = track.asc;
  const out = new Uint8Array(samples.reduce((n, [, s]) => n + s + 7, 0)), src = new Uint8Array(buffer);
  let w = 0;
  for (const [o, s] of samples) {
    const fl = s + 7;
    out[w] = 0xff; out[w + 1] = 0xf1;  // sync, MPEG-4, layer 0, no CRC
    out[w + 2] = ((objectType - 1) << 6) | (freqIndex << 2) | (channels >> 2);
    out[w + 3] = ((channels & 3) << 6) | (fl >> 11);
    out[w + 4] = (fl >> 3) & 0xff;
    out[w + 5] = ((fl & 7) << 5) | 0x1f;
    out[w + 6] = 0xfc;
    out.set(src.subarray(o, o + s), w + 7);
    w += fl;
  }
  return { adts: out, shift: track.shift };
}
