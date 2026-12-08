// 電話音声（μ-law 8kHz）と Gemini Live API（PCM16 16kHz入力 / 24kHz出力）の変換。
// 外部依存なしの純粋関数。単体確認しやすい形に保つ。

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

// G.711 μ-law デコード表（256エントリ）
const MULAW_DECODE_TABLE = (() => {
  const table = new Int16Array(256);
  for (let i = 0; i < 256; i += 1) {
    const value = ~i & 0xff;
    const sign = value & 0x80;
    const exponent = (value >> 4) & 0x07;
    const mantissa = value & 0x0f;
    let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
    sample -= MULAW_BIAS;
    table[i] = sign ? -sample : sample;
  }
  return table;
})();

export function mulawToPcm16(mulawBytes) {
  const pcm = new Int16Array(mulawBytes.length);
  for (let i = 0; i < mulawBytes.length; i += 1) {
    pcm[i] = MULAW_DECODE_TABLE[mulawBytes[i]];
  }
  return pcm;
}

export function pcm16ToMulaw(pcm) {
  const out = new Uint8Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) {
    let sample = pcm[i];
    const sign = sample < 0 ? 0x80 : 0;
    if (sample < 0) sample = -sample;
    if (sample > MULAW_CLIP) sample = MULAW_CLIP;
    sample += MULAW_BIAS;
    let exponent = 7;
    for (let mask = 0x4000; (sample & mask) === 0 && exponent > 0; mask >>= 1) {
      exponent -= 1;
    }
    const mantissa = (sample >> (exponent + 3)) & 0x0f;
    out[i] = ~(sign | (exponent << 4) | mantissa) & 0xff;
  }
  return out;
}

// 線形補間アップサンプル。電話帯域（〜3.4kHz）ではこれで十分。
export function upsample(pcm, fromRate, toRate) {
  if (fromRate === toRate) return pcm;
  const ratio = toRate / fromRate;
  const outLength = Math.floor(pcm.length * ratio);
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const pos = i / ratio;
    const index = Math.floor(pos);
    const frac = pos - index;
    const current = pcm[index] ?? 0;
    const next = pcm[index + 1] ?? current;
    out[i] = Math.round(current + (next - current) * frac);
  }
  return out;
}

// 整数比ダウンサンプル。区間平均を簡易ローパスとして使う。
export function downsample(pcm, fromRate, toRate) {
  if (fromRate === toRate) return pcm;
  const ratio = Math.round(fromRate / toRate);
  if (ratio < 1 || fromRate / ratio !== toRate) {
    throw new Error(`Unsupported downsample ratio: ${fromRate} -> ${toRate}`);
  }
  const outLength = Math.floor(pcm.length / ratio);
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    let sum = 0;
    for (let j = 0; j < ratio; j += 1) {
      sum += pcm[i * ratio + j];
    }
    out[i] = Math.round(sum / ratio);
  }
  return out;
}

export function pcm16ToBuffer(pcm) {
  const buffer = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i < pcm.length; i += 1) {
    buffer.writeInt16LE(pcm[i], i * 2);
  }
  return buffer;
}

export function bufferToPcm16(buffer) {
  const length = Math.floor(buffer.length / 2);
  const pcm = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    pcm[i] = buffer.readInt16LE(i * 2);
  }
  return pcm;
}

// Twilio Media Streams（μ-law 8kHz base64）→ Live API 入力（PCM16 16kHz base64）
export function twilioPayloadToLiveInput(payloadBase64) {
  const mulaw = Buffer.from(payloadBase64, "base64");
  const pcm8k = mulawToPcm16(mulaw);
  const pcm16k = upsample(pcm8k, 8000, 16000);
  return pcm16ToBuffer(pcm16k).toString("base64");
}

// Live API 出力（PCM16 24kHz base64）→ Twilio Media Streams（μ-law 8kHz base64）
export function liveOutputToTwilioPayload(dataBase64) {
  const pcm24k = bufferToPcm16(Buffer.from(dataBase64, "base64"));
  const pcm8k = downsample(pcm24k, 24000, 8000);
  return Buffer.from(pcm16ToMulaw(pcm8k)).toString("base64");
}
