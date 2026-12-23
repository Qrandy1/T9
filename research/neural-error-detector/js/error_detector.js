/* Vanilla JS runtime for the Neural Error Detector T9ED v1/v2 (INT8).
 *
 * v1: CharCNN only.  v2: Hybrid CNN + engine-feature MLP (36 features).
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
  const VERSION_1 = 1;
  const VERSION_2 = 2;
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
    constructor(buffer, options) {
      const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
      if (u8.byteLength < 10) throw new Error('T9ED: file too short');
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      for (let i = 0; i < 4; i += 1) {
        if (u8[i] !== MAGIC[i]) throw new Error('T9ED: bad magic');
      }
      const version = dv.getUint16(4, true);
      if (version !== VERSION_1 && version !== VERSION_2) {
        throw new Error('T9ED: unsupported version ' + version);
      }
      const headerLen = dv.getUint32(6, true);
      if (10 + headerLen > u8.byteLength) throw new Error('T9ED: truncated header');
      const headerBytes = u8.subarray(10, 10 + headerLen);
      const headerText = new TextDecoder('utf-8').decode(headerBytes);
      const header = JSON.parse(headerText);
      if (header.format !== 'T9ED' || header.pooling !== 'max_avg') {
        throw new Error('T9ED: unsupported model header');
      }
      const expectedArch = version === VERSION_1 ? 'char_cnn' : 'hybrid_cnn_mlp';
      if (header.arch !== expectedArch) {
        throw new Error('T9ED: arch ' + header.arch + ' does not match version ' + version);
      }
      this.version = version;
      this.arch = header.arch;
      this.header = header;
      this.maxLen = header.max_len | 0;
      this.embDim = header.emb_dim | 0;
      this.temperature = Number((header.calibration && header.calibration.temperature) || 1.0);
      this.threshold = Number((header.calibration && header.calibration.threshold) || 0.5);
      this.targetFpr = header.calibration ? header.calibration.target_fpr : null;
      this.vocabSize = header.vocab.length;
      this.charToId = new Map();
      for (let i = 0; i < header.vocab.length; i += 1) this.charToId.set(header.vocab[i], i);
      this.featureExtractor =
        options && options.featureExtractor
          ? options.featureExtractor
          : options && typeof options.extract === 'function'
            ? options
            : null;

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
      const readRows = (rows, cols, what) => {
        const count = rows * cols;
        need(count + 8 * rows, what);
        const wOff = off;
        off += count;
        const scales = new Float32Array(rows);
        for (let i = 0; i < rows; i += 1) scales[i] = readF32();
        const bias = new Float32Array(rows);
        for (let i = 0; i < rows; i += 1) bias[i] = readF32();
        const weights = new Float32Array(count);
        for (let r = 0; r < rows; r += 1) {
          const sc = scales[r];
          const base = r * cols;
          for (let j = 0; j < cols; j += 1) weights[base + j] = dv.getInt8(wOff + base + j) * sc;
        }
        return { rows, cols, weights, bias };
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
        const mat = readRows(outC, inC * k, 'conv' + li);
        this.convs.push({ inC, outC, k, weights: mat.weights, bias: mat.bias, pad: (k - 1) >> 1 });
      }
      const pooledDim = 2 * this.convs.reduce((acc, c) => acc + c.outC, 0);

      if (version === VERSION_1) {
        this.hiddenDim = header.hidden_dim | 0;
        this.fc1 = readRows(this.hiddenDim, pooledDim, 'fc1');
        this.fc2 = readRows(1, this.hiddenDim, 'fc2');
      } else {
        this.charDim = header.char_dim | 0;
        this.featDim = header.feat_dim | 0;
        this.featureDim = header.feature_dim | 0;
        this.featureNames = header.feature_names || [];
        const std = header.feature_standardizer || {};
        this.featureMeans = Float32Array.from(std.means || []);
        this.featureStds = Float32Array.from(std.stds || []);
        if (this.featureMeans.length !== this.featureDim || this.featureStds.length !== this.featureDim) {
          throw new Error('T9ED v2: invalid feature standardizer');
        }
        this.charProj = readRows(this.charDim, pooledDim, 'char_proj');
        this.featFc1 = readRows(this.featDim, this.featureDim, 'feat_fc1');
        this.head = readRows(1, this.charDim + this.featDim, 'head');
      }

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

    _charPooled(ids) {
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
      return pooledParts;
    }

    _forwardLinear(input, layer) {
      const out = new Float32Array(layer.rows);
      for (let i = 0; i < layer.rows; i += 1) {
        let acc = layer.bias[i];
        const base = i * layer.cols;
        for (let j = 0; j < layer.cols; j += 1) acc += input[j] * layer.weights[base + j];
        out[i] = acc;
      }
      return out;
    }

    forwardLogit(ids, rawFeatures) {
      const pooledParts = this._charPooled(ids);
      if (this.version === VERSION_1) {
        const pre = this._forwardLinear(pooledParts, this.fc1);
        const h = new Float32Array(pre.length);
        for (let i = 0; i < pre.length; i += 1) h[i] = gelu(pre[i]);
        return this._forwardLinear(h, this.fc2)[0];
      }
      if (!rawFeatures || rawFeatures.length !== this.featureDim) {
        throw new Error('T9ED v2: expected ' + this.featureDim + ' raw features');
      }
      const preChar = this._forwardLinear(pooledParts, this.charProj);
      const charH = new Float32Array(preChar.length);
      for (let i = 0; i < preChar.length; i += 1) charH[i] = gelu(preChar[i]);
      const std = new Float32Array(this.featureDim);
      for (let j = 0; j < this.featureDim; j += 1) {
        std[j] = (Number(rawFeatures[j]) - this.featureMeans[j]) / this.featureStds[j];
      }
      const preFeat = this._forwardLinear(std, this.featFc1);
      const featH = new Float32Array(preFeat.length);
      for (let i = 0; i < preFeat.length; i += 1) featH[i] = gelu(preFeat[i]);
      const fused = new Float32Array(charH.length + featH.length);
      fused.set(charH, 0);
      fused.set(featH, charH.length);
      return this._forwardLinear(fused, this.head)[0];
    }

    predict(token, rawFeatures) {
      const ids = this.encode(token);
      let feats = rawFeatures;
      if (this.version === VERSION_2 && feats === undefined) {
        if (!this.featureExtractor) {
          throw new Error(
            'T9ED v2: pass raw 36 features or construct T9ErrorDetector(buf, { featureExtractor })'
          );
        }
        feats = this.featureExtractor.extract(token);
      }
      const logit = this.forwardLogit(ids, feats);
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

    predictBatch(tokens, featureRows) {
      const out = new Array(tokens.length);
      for (let i = 0; i < tokens.length; i += 1) {
        const row = featureRows ? featureRows[i] : undefined;
        out[i] = this.predict(tokens[i], row);
      }
      return out;
    }
  }

  return { T9ErrorDetector, sigmoid, gelu, VERSION: VERSION_2, VERSIONS: [VERSION_1, VERSION_2] };
});
