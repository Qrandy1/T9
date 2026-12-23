/* Vanilla JS runtime for the Neural Error Detector T9ED v1 (CharCNN, INT8).
 *
 * Works in browsers and Node (CommonJS).  Pure JS, zero dependencies, no eval,
 * fully local inference.  See ../ARCHITECTURE.md for integration notes.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.T9ErrorDetector = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAGIC = [0x54, 0x39, 0x45, 0x44]; // "T9ED"
  const VERSION = 1;
  const PAD_ID = 0;
  const UNK_ID = 1;
  const BOS_ID = 2;
  const EOS_ID = 3;

  function sigmoid(x) {
    if (x >= 0) {
      const e = Math.exp(-x);
      return 1 / (1 + e);
    }
    const e = Math.exp(x);
    return e / (1 + e);
  }

  // Abramowitz & Stegun 7.1.26, |error| < 1.5e-7
  function erf(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y =
      1 -
      (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) *
        Math.exp(-ax * ax);
    return sign * y;
  }

  const INV_SQRT2 = 0.7071067811865476;
  function gelu(x) {
    return 0.5 * x * (1 + erf(x * INV_SQRT2));
  }

  class T9ErrorDetector {
    constructor(buffer) {
      const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
      if (u8.byteLength < 10) throw new Error('T9ED: file too short');
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      for (let i = 0; i < 4; i += 1) {
        if (u8[i] !== MAGIC[i]) throw new Error('T9ED: bad magic');
      }
      const version = dv.getUint16(4, true);
      if (version !== VERSION) throw new Error('T9ED: unsupported version ' + version);
      const headerLen = dv.getUint32(6, true);
      if (10 + headerLen > u8.byteLength) throw new Error('T9ED: truncated header');
      const headerBytes = u8.subarray(10, 10 + headerLen);
      const headerText = new TextDecoder('utf-8').decode(headerBytes);
      const header = JSON.parse(headerText);
      if (header.format !== 'T9ED' || header.arch !== 'char_cnn' || header.pooling !== 'max_avg') {
        throw new Error('T9ED: unsupported model header');
      }
      this.header = header;
      this.maxLen = header.max_len | 0;
      this.embDim = header.emb_dim | 0;
      this.hiddenDim = header.hidden_dim | 0;
      this.temperature = Number((header.calibration && header.calibration.temperature) || 1.0);
      this.threshold = Number((header.calibration && header.calibration.threshold) || 0.5);
      this.targetFpr = header.calibration ? header.calibration.target_fpr : null;
      this.vocabSize = header.vocab.length;
      this.charToId = new Map();
      for (let i = 0; i < header.vocab.length; i += 1) this.charToId.set(header.vocab[i], i);

      let off = 10 + headerLen;
      const total = u8.byteLength;
      const need = (n, what) => {
        if (off + n > total) throw new Error('T9ED: truncated payload at ' + what);
      };
      const readF32 = () => {
        const v = dv.getFloat32(off, true);
        off += 4;
        return v;
      };

      // Embedding: int8 [V, E] then float32 scales [V]
      const embCount = this.vocabSize * this.embDim;
      need(embCount + 4 * this.vocabSize, 'embedding');
      const embRawOff = off;
      off += embCount;
      const embScales = new Float32Array(this.vocabSize);
      for (let i = 0; i < this.vocabSize; i += 1) embScales[i] = readF32();
      this.emb = new Float32Array(embCount);
      for (let r = 0; r < this.vocabSize; r += 1) {
        const sc = embScales[r];
        const rowBase = r * this.embDim;
        for (let c = 0; c < this.embDim; c += 1) {
          this.emb[rowBase + c] = dv.getInt8(embRawOff + rowBase + c) * sc;
        }
      }

      // Convolutions
      this.convs = [];
      for (let li = 0; li < header.convs.length; li += 1) {
        const spec = header.convs[li];
        const inC = spec.in | 0;
        const outC = spec.out | 0;
        const k = spec.kernel | 0;
        if (inC !== this.embDim) {
          throw new Error('T9ED: unsupported conv input channels');
        }
        const wCount = outC * inC * k;
        need(wCount + 4 * outC * 2, 'conv' + li);
        const wRawOff = off;
        off += wCount;
        const scales = new Float32Array(outC);
        for (let o = 0; o < outC; o += 1) scales[o] = readF32();
        const bias = new Float32Array(outC);
        for (let o = 0; o < outC; o += 1) bias[o] = readF32();
        const weights = new Float32Array(wCount);
        for (let o = 0; o < outC; o += 1) {
          const sc = scales[o];
          const rowBase = o * inC * k;
          for (let j = 0; j < inC * k; j += 1) {
            weights[rowBase + j] = dv.getInt8(wRawOff + rowBase + j) * sc;
          }
        }
        this.convs.push({ inC, outC, k, weights, bias, pad: (k - 1) >> 1 });
      }

      const pooledDim = 2 * this.convs.reduce((acc, c) => acc + c.outC, 0);

      // fc1
      const fc1Count = this.hiddenDim * pooledDim;
      need(fc1Count + 4 * this.hiddenDim * 2, 'fc1');
      let wOff = off;
      off += fc1Count;
      const fc1Scales = new Float32Array(this.hiddenDim);
      for (let i = 0; i < this.hiddenDim; i += 1) fc1Scales[i] = readF32();
      this.fc1Bias = new Float32Array(this.hiddenDim);
      for (let i = 0; i < this.hiddenDim; i += 1) this.fc1Bias[i] = readF32();
      this.fc1W = new Float32Array(fc1Count);
      for (let r = 0; r < this.hiddenDim; r += 1) {
        const sc = fc1Scales[r];
        const base = r * pooledDim;
        for (let j = 0; j < pooledDim; j += 1) this.fc1W[base + j] = dv.getInt8(wOff + base + j) * sc;
      }

      // fc2
      const fc2Count = this.hiddenDim;
      need(fc2Count + 4 * 2, 'fc2');
      wOff = off;
      off += fc2Count;
      const fc2Scale = readF32();
      this.fc2Bias = readF32();
      this.fc2W = new Float32Array(fc2Count);
      for (let j = 0; j < fc2Count; j += 1) this.fc2W[j] = dv.getInt8(wOff + j) * fc2Scale;

      if (off !== total) throw new Error('T9ED: trailing bytes ' + (total - off));
    }

    encode(token) {
      const ids = [BOS_ID];
      const chars = Array.from(String(token || ''));
      for (let i = 0; i < chars.length && ids.length < this.maxLen - 1; i += 1) {
        const ch = chars[i];
        const id = this.charToId.get(ch);
        ids.push(id === undefined ? UNK_ID : id);
      }
      ids.push(EOS_ID);
      return ids;
    }

    forwardLogit(ids) {
      const L = ids.length;
      const E = this.embDim;
      const embX = new Array(E);
      for (let c = 0; c < E; c += 1) embX[c] = new Float32Array(L);
      for (let t = 0; t < L; t += 1) {
        const row = ids[t] * E;
        for (let c = 0; c < E; c += 1) embX[c][t] = this.emb[row + c];
      }

      const pooledParts = [];
      for (let li = 0; li < this.convs.length; li += 1) {
        const conv = this.convs[li];
        const { inC, outC, k, pad, weights, bias } = conv;
        const maxParts = new Array(outC);
        const avgParts = new Array(outC);
        for (let oc = 0; oc < outC; oc += 1) {
          const wBase = oc * inC * k;
          let maxV = -Infinity;
          let sumV = 0;
          for (let t = 0; t < L; t += 1) {
            let acc = bias[oc];
            for (let ic = 0; ic < inC; ic += 1) {
              const xc = embX[ic];
              const wRow = wBase + ic * k;
              for (let kh = 0; kh < k; kh += 1) {
                const pos = t + kh - pad;
                if (pos >= 0 && pos < L) acc += xc[pos] * weights[wRow + kh];
              }
            }
            const v = gelu(acc);
            if (v > maxV) maxV = v;
            sumV += v;
          }
          maxParts[oc] = maxV;
          avgParts[oc] = sumV / L;
        }
        pooledParts.push(...maxParts, ...avgParts);
      }

      const h = new Float32Array(this.hiddenDim);
      const P = pooledParts.length;
      for (let i = 0; i < this.hiddenDim; i += 1) {
        let acc = this.fc1Bias[i];
        const base = i * P;
        for (let j = 0; j < P; j += 1) acc += pooledParts[j] * this.fc1W[base + j];
        h[i] = gelu(acc);
      }
      let logit = this.fc2Bias;
      for (let j = 0; j < this.hiddenDim; j += 1) logit += h[j] * this.fc2W[j];
      return logit;
    }

    predict(token) {
      const ids = this.encode(token);
      const logit = this.forwardLogit(ids);
      const probability = sigmoid(logit / this.temperature);
      return {
        token: String(token || ''),
        logit,
        probability,
        isError: probability >= this.threshold,
        threshold: this.threshold,
        temperature: this.temperature,
      };
    }

    predictBatch(tokens) {
      const out = new Array(tokens.length);
      for (let i = 0; i < tokens.length; i += 1) out[i] = this.predict(tokens[i]);
      return out;
    }
  }

  return { T9ErrorDetector, sigmoid, gelu, VERSION };
});
