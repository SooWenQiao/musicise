/** 16-bit PCM WAV encode/decode. Used for exports and for tests without a browser. */

export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array {
  const numCh = Math.max(1, channels.length);
  const len = channels[0]?.length ?? 0;
  const dataSize = len * numCh * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataSize, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, numCh, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * numCh * 2, true);
  v.setUint16(32, numCh * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, dataSize, true);
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c]?.[i] ?? 0));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Uint8Array(buf);
}

export class AudioFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AudioFormatError';
  }
}

/** Decodes PCM 8/16/24/32-bit and float32 WAV. Throws AudioFormatError for anything else. */
export function decodeWav(bytes: Uint8Array): { channels: Float32Array[]; sampleRate: number } {
  if (bytes.length < 12) throw new AudioFormatError('File is too small to be audio.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new AudioFormatError('Not a WAV file.');
  let o = 12;
  let fmt: { format: number; numCh: number; sampleRate: number; bits: number } | null = null;
  while (o + 8 <= bytes.length) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ') {
      fmt = { format: v.getUint16(body, true), numCh: v.getUint16(body + 2, true), sampleRate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
      if (fmt.format === 0xfffe && size >= 26) fmt.format = v.getUint16(body + 24, true);
    } else if (id === 'data') {
      if (!fmt) throw new AudioFormatError('WAV is missing its format header.');
      const { numCh, bits, format } = fmt;
      const bps = bits / 8;
      const end = Math.min(bytes.length, body + size);
      const frames = Math.floor((end - body) / (bps * numCh));
      const channels = Array.from({ length: numCh }, () => new Float32Array(frames));
      for (let i = 0; i < frames; i++) {
        for (let c = 0; c < numCh; c++) {
          const p = body + (i * numCh + c) * bps;
          let s: number;
          if (format === 3 && bits === 32) s = v.getFloat32(p, true);
          else if (format !== 1) throw new AudioFormatError('Unsupported WAV encoding.');
          else if (bits === 16) s = v.getInt16(p, true) / 0x8000;
          else if (bits === 8) s = (bytes[p] - 128) / 128;
          else if (bits === 24) s = ((bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16)) << 8 >> 8) / 0x800000;
          else if (bits === 32) s = v.getInt32(p, true) / 0x80000000;
          else throw new AudioFormatError(`Unsupported WAV bit depth: ${bits}.`);
          channels[c][i] = s;
        }
      }
      return { channels, sampleRate: fmt.sampleRate };
    }
    o = body + size + (size % 2);
  }
  throw new AudioFormatError('WAV has no audio data.');
}
