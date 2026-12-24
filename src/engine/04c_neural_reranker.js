  const NEURAL_LM_MAGIC_0 = 84; // 'T'
  const NEURAL_LM_MAGIC_1 = 57; // '9'
  const NEURAL_LM_MAGIC_2 = 78; // 'N'
  const NEURAL_LM_MAGIC_3 = 76; // 'L'
  const NEURAL_LM_VERSION = 1;
  const NEURAL_LM_HEADER_SIZE = 48;
  const NEURAL_MAX_SEQ_LEN = 9;
  const NEURAL_ROPE_BASE = 1000.0;
  const NEURAL_CTX_CACHE_CAP = 64;
  const NEURAL_KV_CACHE_CAP = 16;
  const NEURAL_SINGLE_CHAR_WORDS = new Set(['в', 'и', 'с', 'к', 'о', 'у', 'я', 'а', 'a', 'i']);

  const NEURAL_TOKEN_PAD = 0;
  const NEURAL_TOKEN_UNK = 1;
  const NEURAL_TOKEN_BOS = 2;
  const NEURAL_TOKEN_COMMA = 3;
  const NEURAL_TOKEN_NUM = 4;

  const NEURAL_IS_LITTLE_ENDIAN = (function () {
    const buf = new ArrayBuffer(2);
    new DataView(buf).setInt16(0, 256, true);
    return new Int16Array(buf)[0] === 256;
  })();

  const NEURAL_TOPIC_STOPWORDS = new Set([
    // RU
    'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все', 'всё',
    'она', 'так', 'его', 'но', 'да', 'ты', 'к', 'ко', 'у', 'же', 'вы', 'за', 'бы', 'по',
    'только', 'ее', 'её', 'мне', 'было', 'вот', 'от', 'меня', 'еще', 'ещё', 'нет', 'о', 'об',
    'из', 'ему', 'теперь', 'когда', 'даже', 'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни',
    'быть', 'был', 'него', 'до', 'вас', 'нибудь', 'опять', 'уж', 'вам', 'ведь', 'там', 'потом',
    'себя', 'ничего', 'ей', 'может', 'они', 'тут', 'где', 'есть', 'надо', 'ней', 'для', 'мы',
    'тебя', 'их', 'чем', 'была', 'сам', 'чтоб', 'без', 'будто', 'чего', 'раз', 'тоже', 'себе',
    'под', 'будет', 'ж', 'тогда', 'кто', 'этот', 'того', 'потому', 'этого', 'какой', 'совсем',
    'ним', 'здесь', 'этом', 'один', 'почти', 'мой', 'тем', 'чтобы', 'нее', 'неё', 'сейчас',
    'были', 'куда', 'зачем', 'всех', 'никогда', 'можно', 'при', 'наконец', 'два', 'другой',
    'хоть', 'после', 'над', 'больше', 'тот', 'через', 'эти', 'нас', 'про', 'всего', 'них',
    'какая', 'много', 'разве', 'три', 'эту', 'моя', 'впрочем', 'хорошо', 'свою', 'этой',
    'перед', 'иногда', 'лучше', 'чуть', 'том', 'нельзя', 'такой', 'им', 'более', 'всегда',
    'конечно', 'всю', 'между', 'это', 'очень', 'просто', 'нужно', 'буду', 'будем', 'будешь',
    // EN
    'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on',
    'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we',
    'say', 'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their',
    'what', 'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when',
    'make', 'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take', 'into', 'your',
    'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only',
    'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two', 'how', 'our',
    'well', 'way', 'even', 'new', 'want', 'because', 'any', 'these', 'give', 'most', 'us',
    'is', 'are', 'was', 'were', 'been', 'being', 'has', 'had', 'did', 'does', 'very', 'really',
    'much', 'more', 'too', 'here', 'should', 'may', 'might', 'must', 'am', 'still', 'such'
  ]);

  function neuralBuildRopeTables(maxSeq, headDim) {
    const half = headDim >> 1;
    const cos = new Float32Array(maxSeq * half);
    const sin = new Float32Array(maxSeq * half);
    for (let p = 0; p < maxSeq; p += 1) {
      const base = p * half;
      for (let j = 0; j < half; j += 1) {
        const invFreq = Math.pow(NEURAL_ROPE_BASE, (-2.0 * j) / headDim);
        const angle = p * invFreq;
        cos[base + j] = Math.cos(angle);
        sin[base + j] = Math.sin(angle);
      }
    }
    return { cos, sin, half };
  }

  function neuralReadF32Array(dv, ab, baseOffset, offset, count) {
    const byteOff = baseOffset + offset;
    let out;
    if (NEURAL_IS_LITTLE_ENDIAN && (byteOff & 3) === 0) {
      out = new Float32Array(count);
      out.set(new Float32Array(ab, byteOff, count));
    } else {
      out = new Float32Array(count);
      for (let i = 0; i < count; i += 1) {
        out[i] = dv.getFloat32(offset + i * 4, true);
      }
    }
    return { arr: out, nextOffset: offset + count * 4 };
  }

  function neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, rows, cols) {
    const scRes = neuralReadF32Array(dv, ab, baseOffset, offset, rows);
    const scales = scRes.arr;
    const qStart = scRes.nextOffset;
    const qLen = rows * cols;
    const qView = new Int8Array(ab, baseOffset + qStart, qLen);
    const mat = new Float32Array(qLen);
    const limit4 = cols - 3;
    for (let r = 0; r < rows; r += 1) {
      const s = scales[r];
      const rowOff = r * cols;
      let c = 0;
      for (; c < limit4; c += 4) {
        mat[rowOff + c] = qView[rowOff + c] * s;
        mat[rowOff + c + 1] = qView[rowOff + c + 1] * s;
        mat[rowOff + c + 2] = qView[rowOff + c + 2] * s;
        mat[rowOff + c + 3] = qView[rowOff + c + 3] * s;
      }
      for (; c < cols; c += 1) {
        mat[rowOff + c] = qView[rowOff + c] * s;
      }
    }
    const nextOffset = qStart + ((qLen + 3) & ~3);
    return { mat, nextOffset };
  }

  const NEURAL_PREFIX1_BUCKET_CAP = 160;
  const NEURAL_PREFIX2_BUCKET_CAP = 384;

  function neuralGetPrefixBucket(model, langId, prefix) {
    if (!model || typeof prefix !== 'string') return null;
    const len = prefix.length;
    if (len !== 1 && len !== 2) return null;
    const isRu = langId === 'ru';
    if (!isRu && langId !== 'en') return null;
    const mapField = isRu
      ? (len === 1 ? 'ruByPrefix1' : 'ruByPrefix2')
      : (len === 1 ? 'enByPrefix1' : 'enByPrefix2');
    let map = model[mapField];
    if (!map) {
      map = new Map();
      model[mapField] = map;
    }
    const cached = map.get(prefix);
    if (cached !== undefined) return cached;

    const words = model.words;
    const start = isRu ? model.specialCount : model.specialCount + model.ruCount;
    const end = isRu ? model.specialCount + model.ruCount : model.vocabSize;
    const cap = len === 1 ? NEURAL_PREFIX1_BUCKET_CAP : NEURAL_PREFIX2_BUCKET_CAP;
    const c0 = prefix.charCodeAt(0);
    const c1 = len === 2 ? prefix.charCodeAt(1) : -1;
    const ids = [];
    for (let id = start; id < end && ids.length < cap; id += 1) {
      const w = words[id];
      if (!w || w.length < 2) continue;
      if (w.charCodeAt(0) !== c0) continue;
      if (len === 2 && w.charCodeAt(1) !== c1) continue;
      ids.push(id);
    }
    if (ids.length === 0) {
      map.set(prefix, null);
      return null;
    }
    const BucketArray = model.vocabSize <= 65535 && typeof Uint16Array === 'function' ? Uint16Array : Int32Array;
    const bucket = new BucketArray(ids);
    map.set(prefix, bucket);
    return bucket;
  }

  function parseNeuralLmHeader(dv, byteLength) {
    if (
      dv.getUint8(0) !== NEURAL_LM_MAGIC_0 ||
      dv.getUint8(1) !== NEURAL_LM_MAGIC_1 ||
      dv.getUint8(2) !== NEURAL_LM_MAGIC_2 ||
      dv.getUint8(3) !== NEURAL_LM_MAGIC_3
    ) {
      return null;
    }
    const version = dv.getUint16(4, true);
    const dim = dv.getUint16(6, true);
    const ffnDim = dv.getUint16(8, true);
    const numLayers = dv.getUint16(10, true);
    const numHeads = dv.getUint16(12, true);
    const topicHiddenDim = dv.getUint16(14, true);
    const vocabSize = dv.getInt32(16, true);
    const specialCount = dv.getInt32(20, true);
    const ruCount = dv.getInt32(24, true);
    const enCount = dv.getInt32(28, true);
    const wordsByteLen = dv.getInt32(32, true);
    const wordsPaddedLen = dv.getInt32(36, true);
    const denseByteLen = dv.getInt32(40, true);
    const logitScale = dv.getFloat32(44, true);

    if (
      version !== NEURAL_LM_VERSION ||
      dim < 16 ||
      dim > 512 ||
      (dim & 3) !== 0 ||
      ffnDim < 16 ||
      ffnDim > 2048 ||
      (ffnDim & 3) !== 0 ||
      numLayers < 1 ||
      numLayers > 6 ||
      numHeads < 1 ||
      numHeads > 16 ||
      dim % numHeads !== 0 ||
      ((dim / numHeads) & 1) !== 0 ||
      topicHiddenDim < 8 ||
      topicHiddenDim > 512 ||
      (topicHiddenDim & 3) !== 0 ||
      vocabSize <= 0 ||
      specialCount < 5 ||
      ruCount < 0 ||
      enCount < 0 ||
      specialCount + ruCount + enCount !== vocabSize ||
      wordsByteLen < 0 ||
      wordsPaddedLen < wordsByteLen ||
      denseByteLen <= 0 ||
      !Number.isFinite(logitScale) ||
      logitScale <= 0
    ) {
      return null;
    }

    const biasSectionBytes = 4 + ((vocabSize * 2 + 3) & ~3);
    const embScaleBytes = vocabSize * 4;
    const embQBytes = vocabSize * dim;
    const expectedTotal =
      NEURAL_LM_HEADER_SIZE +
      wordsPaddedLen +
      embScaleBytes +
      biasSectionBytes +
      embQBytes +
      denseByteLen;
    if (expectedTotal !== byteLength) return null;

    return {
      version,
      dim,
      ffnDim,
      numLayers,
      numHeads,
      topicHiddenDim,
      vocabSize,
      specialCount,
      ruCount,
      enCount,
      wordsByteLen,
      wordsPaddedLen,
      denseByteLen,
      logitScale,
      embQBytes
    };
  }

  function parseNeuralLmVocabBias(dv, ab, baseOffset, offset, vocabSize) {
    const biasScale = dv.getFloat32(offset, true);
    let nextOff = offset + 4;
    const vocabBias = new Float32Array(vocabSize);
    const biasByteOff = baseOffset + nextOff;
    if (NEURAL_IS_LITTLE_ENDIAN && (biasByteOff & 1) === 0) {
      const i16View = new Int16Array(ab, biasByteOff, vocabSize);
      const lim4 = vocabSize - 3;
      let i = 0;
      for (; i < lim4; i += 4) {
        vocabBias[i] = i16View[i] * biasScale;
        vocabBias[i + 1] = i16View[i + 1] * biasScale;
        vocabBias[i + 2] = i16View[i + 2] * biasScale;
        vocabBias[i + 3] = i16View[i + 3] * biasScale;
      }
      for (; i < vocabSize; i += 1) {
        vocabBias[i] = i16View[i] * biasScale;
      }
    } else {
      for (let i = 0; i < vocabSize; i += 1) {
        vocabBias[i] = dv.getInt16(nextOff + i * 2, true) * biasScale;
      }
    }
    nextOff += (vocabSize * 2 + 3) & ~3;
    return { vocabBias, nextOffset: nextOff };
  }

  function parseNeuralLmDenseWeights(dv, ab, baseOffset, startOffset, header) {
    const { dim, ffnDim, numLayers, topicHiddenDim, denseByteLen } = header;
    let offset = startOffset;

    let r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
    const wIn = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const bIn = r.arr;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const normIn = r.arr;
    offset = r.nextOffset;

    const layers = new Array(numLayers);
    for (let l = 0; l < numLayers; l += 1) {
      r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
      const ln1 = r.arr;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
      const wq = r.mat;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
      const wk = r.mat;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
      const wv = r.mat;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
      const wo = r.mat;
      offset = r.nextOffset;
      r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
      const ln2 = r.arr;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, ffnDim, dim);
      const w1 = r.mat;
      offset = r.nextOffset;
      r = neuralReadF32Array(dv, ab, baseOffset, offset, ffnDim);
      const b1 = r.arr;
      offset = r.nextOffset;
      r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, ffnDim);
      const w2 = r.mat;
      offset = r.nextOffset;
      r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
      const b2 = r.arr;
      offset = r.nextOffset;
      layers[l] = { ln1, wq, wk, wv, wo, ln2, w1, b1, w2, b2 };
    }

    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const lnSeq = r.arr;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const lnTopic = r.arr;
    offset = r.nextOffset;
    r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, topicHiddenDim, dim);
    const wt1 = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, topicHiddenDim);
    const bt1 = r.arr;
    offset = r.nextOffset;
    r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, topicHiddenDim);
    const wt2 = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const bt2 = r.arr;
    offset = r.nextOffset;
    r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim * 2);
    const wg = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const bg = r.arr;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const lnOut = r.arr;
    offset = r.nextOffset;
    r = neuralReadQuantizedMatToF32(dv, ab, baseOffset, offset, dim, dim);
    const wOut = r.mat;
    offset = r.nextOffset;
    r = neuralReadF32Array(dv, ab, baseOffset, offset, dim);
    const bOut = r.arr;
    offset = r.nextOffset;

    if (offset - startOffset !== denseByteLen) return null;
    return { wIn, bIn, normIn, layers, lnSeq, lnTopic, wt1, bt1, wt2, bt2, wg, bg, lnOut, wOut, bOut };
  }

  function createNeuralLmScratch(dim, ffnDim, topicHiddenDim) {
    return {
      embBuf: new Float32Array(dim),
      x: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      u: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      q: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      k: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      v: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      attnOut: new Float32Array(NEURAL_MAX_SEQ_LEN * dim),
      projTmp: new Float32Array(dim),
      ffnMid: new Float32Array(ffnDim),
      scores: new Float32Array(NEURAL_MAX_SEQ_LEN),
      hLast: new Float32Array(dim),
      topicEmb: new Float32Array(dim),
      topicNorm: new Float32Array(dim),
      topicMid: new Float32Array(topicHiddenDim),
      topicVec: new Float32Array(dim),
      gateIn: new Float32Array(dim * 2),
      gateOut: new Float32Array(dim),
      outNorm: new Float32Array(dim)
    };
  }

  function parseNeuralLmBuffer(rawBuf) {
    if (!rawBuf || typeof rawBuf.byteLength !== 'number') return null;
    const hasBacking = rawBuf.buffer && typeof rawBuf.byteOffset === 'number';
    const ab = hasBacking ? rawBuf.buffer : rawBuf;
    const baseOffset = hasBacking ? rawBuf.byteOffset : 0;
    const byteLength = rawBuf.byteLength;
    if (byteLength < NEURAL_LM_HEADER_SIZE) return null;

    const dv = new DataView(ab, baseOffset, byteLength);
    const header = parseNeuralLmHeader(dv, byteLength);
    if (!header) return null;

    const {
      version, dim, ffnDim, numLayers, numHeads, topicHiddenDim,
      vocabSize, specialCount, ruCount, enCount, wordsByteLen, wordsPaddedLen, logitScale, embQBytes
    } = header;

    let offset = NEURAL_LM_HEADER_SIZE;
    const wordsBytes = new Uint8Array(ab, baseOffset + offset, wordsByteLen);
    const wordsText = decodeMorphUtf8Bytes(wordsBytes);
    offset += wordsPaddedLen;

    const words = wordsText.split('\n');
    if (words.length !== vocabSize) return null;

    const ruIndexMap = new Map();
    const enIndexMap = new Map();
    const ruStart = specialCount;
    const enStart = specialCount + ruCount;
    for (let i = ruStart; i < enStart; i += 1) {
      const w = words[i];
      if (w) ruIndexMap.set(w, i);
    }
    for (let i = enStart; i < vocabSize; i += 1) {
      const w = words[i];
      if (w) enIndexMap.set(w, i);
    }

    const scRead = neuralReadF32Array(dv, ab, baseOffset, offset, vocabSize);
    const embScales = scRead.arr;
    offset = scRead.nextOffset;

    const biasRead = parseNeuralLmVocabBias(dv, ab, baseOffset, offset, vocabSize);
    const vocabBias = biasRead.vocabBias;
    offset = biasRead.nextOffset;

    const embQ = new Int8Array(embQBytes);
    embQ.set(new Int8Array(ab, baseOffset + offset, embQBytes));
    offset += embQBytes;

    const dense = parseNeuralLmDenseWeights(dv, ab, baseOffset, offset, header);
    if (!dense) return null;

    const headDim = dim / numHeads;
    const rope = neuralBuildRopeTables(NEURAL_MAX_SEQ_LEN, headDim);
    const scratch = createNeuralLmScratch(dim, ffnDim, topicHiddenDim);

    return {
      version,
      dim,
      ffnDim,
      numLayers,
      numHeads,
      headDim,
      invSqrtHeadDim: 1.0 / Math.sqrt(headDim),
      topicHiddenDim,
      vocabSize,
      specialCount,
      ruCount,
      enCount,
      logitScale,
      words,
      ruIndexMap,
      enIndexMap,
      ruByPrefix1: null,
      ruByPrefix2: null,
      enByPrefix1: null,
      enByPrefix2: null,
      embScales,
      vocabBias,
      embQ,
      ...dense,
      rope,
      scratch,
      ctxCache: new Map(),
      kvCache: new Map()
    };
  }

  function clearNeuralContextCache(model) {
    if (model && model.ctxCache) {
      model.ctxCache.clear();
    }
    if (model && model.kvCache) {
      model.kvCache.clear();
    }
  }

  function neuralRmsNorm(src, srcOff, gamma, dst, dstOff, dim) {
    let sumSq = 0.0;
    for (let i = 0; i < dim; i += 4) {
      const a = src[srcOff + i];
      const b = src[srcOff + i + 1];
      const c = src[srcOff + i + 2];
      const d = src[srcOff + i + 3];
      sumSq += a * a + b * b + c * c + d * d;
    }
    const invRms = 1.0 / Math.sqrt(sumSq / dim + 1e-6);
    for (let i = 0; i < dim; i += 4) {
      dst[dstOff + i] = src[srcOff + i] * invRms * gamma[i];
      dst[dstOff + i + 1] = src[srcOff + i + 1] * invRms * gamma[i + 1];
      dst[dstOff + i + 2] = src[srcOff + i + 2] * invRms * gamma[i + 2];
      dst[dstOff + i + 3] = src[srcOff + i + 3] * invRms * gamma[i + 3];
    }
  }

  // Мономорфный 4-строчный блочный matvec без bias (4x меньше чтений x[] из памяти)
  function neuralMatVecNoBias(mat, rows, cols, x, xOff, out, outOff) {
    for (let r = 0; r < rows; r += 4) {
      let o0 = r * cols;
      let o1 = o0 + cols;
      let o2 = o1 + cols;
      let o3 = o2 + cols;
      let s0 = 0.0;
      let s1 = 0.0;
      let s2 = 0.0;
      let s3 = 0.0;
      for (let c = 0; c < cols; c += 4) {
        const x0 = x[xOff + c];
        const x1 = x[xOff + c + 1];
        const x2 = x[xOff + c + 2];
        const x3 = x[xOff + c + 3];
        s0 += mat[o0] * x0 + mat[o0 + 1] * x1 + mat[o0 + 2] * x2 + mat[o0 + 3] * x3;
        s1 += mat[o1] * x0 + mat[o1 + 1] * x1 + mat[o1 + 2] * x2 + mat[o1 + 3] * x3;
        s2 += mat[o2] * x0 + mat[o2 + 1] * x1 + mat[o2 + 2] * x2 + mat[o2 + 3] * x3;
        s3 += mat[o3] * x0 + mat[o3 + 1] * x1 + mat[o3 + 2] * x2 + mat[o3 + 3] * x3;
        o0 += 4;
        o1 += 4;
        o2 += 4;
        o3 += 4;
      }
      out[outOff + r] = s0;
      out[outOff + r + 1] = s1;
      out[outOff + r + 2] = s2;
      out[outOff + r + 3] = s3;
    }
  }

  // Мономорфный 4-строчный блочный matvec с bias
  function neuralMatVecBias(mat, rows, cols, x, xOff, bias, out, outOff) {
    for (let r = 0; r < rows; r += 4) {
      let o0 = r * cols;
      let o1 = o0 + cols;
      let o2 = o1 + cols;
      let o3 = o2 + cols;
      let s0 = bias[r];
      let s1 = bias[r + 1];
      let s2 = bias[r + 2];
      let s3 = bias[r + 3];
      for (let c = 0; c < cols; c += 4) {
        const x0 = x[xOff + c];
        const x1 = x[xOff + c + 1];
        const x2 = x[xOff + c + 2];
        const x3 = x[xOff + c + 3];
        s0 += mat[o0] * x0 + mat[o0 + 1] * x1 + mat[o0 + 2] * x2 + mat[o0 + 3] * x3;
        s1 += mat[o1] * x0 + mat[o1 + 1] * x1 + mat[o1 + 2] * x2 + mat[o1 + 3] * x3;
        s2 += mat[o2] * x0 + mat[o2 + 1] * x1 + mat[o2 + 2] * x2 + mat[o2 + 3] * x3;
        s3 += mat[o3] * x0 + mat[o3 + 1] * x1 + mat[o3 + 2] * x2 + mat[o3 + 3] * x3;
        o0 += 4;
        o1 += 4;
        o2 += 4;
        o3 += 4;
      }
      out[outOff + r] = s0;
      out[outOff + r + 1] = s1;
      out[outOff + r + 2] = s2;
      out[outOff + r + 3] = s3;
    }
  }

  function neuralApplyRopeInPlace(vec, vecOff, pos, numHeads, headDim, rope) {
    const half = rope.half;
    const trigOff = pos * half;
    const cos = rope.cos;
    const sin = rope.sin;
    for (let h = 0; h < numHeads; h += 1) {
      const hOff = vecOff + h * headDim;
      for (let j = 0; j < half; j += 1) {
        const idx0 = hOff + (j << 1);
        const x0 = vec[idx0];
        const x1 = vec[idx0 + 1];
        const c = cos[trigOff + j];
        const s = sin[trigOff + j];
        vec[idx0] = x0 * c - x1 * s;
        vec[idx0 + 1] = x0 * s + x1 * c;
      }
    }
  }

  function neuralDecodeEmbeddingRow(model, tokenId, dst) {
    const dim = model.dim;
    const scale = model.embScales[tokenId];
    const embQ = model.embQ;
    const rowOff = tokenId * dim;
    for (let i = 0; i < dim; i += 4) {
      dst[i] = embQ[rowOff + i] * scale;
      dst[i + 1] = embQ[rowOff + i + 1] * scale;
      dst[i + 2] = embQ[rowOff + i + 2] * scale;
      dst[i + 3] = embQ[rowOff + i + 3] * scale;
    }
  }

  function lookupNeuralWordId(model, rawWord, langId, ruMorph) {
    if (!model || !rawWord) return null;
    const w = String(rawWord).trim().toLowerCase();
    if (!w) return null;

    if (/^\d+(?:[.,:/-]\d+)*$/.test(w)) {
      return { id: NEURAL_TOKEN_NUM, isLemmaFallback: false };
    }

    const c0 = w.charCodeAt(0);
    const isCyr = (c0 >= 1072 && c0 <= 1103) || c0 === 1105;
    const isLat = c0 >= 97 && c0 <= 122;
    const isRu = isCyr ? true : (isLat ? false : langId === 'ru');
    if (isRu) {
      const folded = foldRuYo(w);
      const exactId = model.ruIndexMap.get(folded);
      if (exactId !== undefined) {
        return { id: exactId, isLemmaFallback: false };
      }
      if (ruMorph && typeof analyzeRuNominalWord === 'function') {
        const an = analyzeRuNominalWord(w, folded, ruMorph);
        if (an && an.length > 0) {
          for (let i = 0; i < an.length; i += 1) {
            const r = an[i];
            let lemma = '';
            if (r.pos === 'noun' && r.lemmaIdx >= 0) {
              lemma = ruMorph.nounLemmas[r.lemmaIdx];
            } else if (r.pos === 'adj' && r.lemmaIdx >= 0) {
              lemma = ruMorph.adjLemmas[r.lemmaIdx];
            }
            if (lemma) {
              const lid = model.ruIndexMap.get(lemma);
              if (lid !== undefined) {
                return { id: lid, isLemmaFallback: true };
              }
            }
          }
        }
      }
      return null;
    }

    const enId = model.enIndexMap.get(w);
    if (enId !== undefined) {
      return { id: enId, isLemmaFallback: false };
    }
    if (w.length >= 5) {
      let base = '';
      if (w.endsWith('ies') && w.length >= 5) base = w.slice(0, -3) + 'y';
      else if (w.endsWith('es') && w.length >= 5) base = w.slice(0, -2);
      else if (w.endsWith('s') && !w.endsWith('ss')) base = w.slice(0, -1);
      else if (w.endsWith('ing') && w.length >= 6) base = w.slice(0, -3);
      else if (w.endsWith('ed') && w.length >= 5) base = w.slice(0, -2);
      if (base) {
        const bid = model.enIndexMap.get(base);
        if (bid !== undefined) {
          return { id: bid, isLemmaFallback: true };
        }
        if (w.endsWith('ing') || w.endsWith('ed')) {
          const bidE = model.enIndexMap.get(base + 'e');
          if (bidE !== undefined) {
            return { id: bidE, isLemmaFallback: true };
          }
        }
      }
    }
    return null;
  }

  function buildNeuralContextIds(model, leftWords, prevPunct, prevClauseWord, isBOS, langId, ruMorph) {
    if (!model) return null;
    const rawTokens = [];
    if (prevPunct === ',') {
      if (Array.isArray(leftWords) && leftWords.length > 0) {
        const startC = Math.max(0, leftWords.length - 6);
        for (let i = startC; i < leftWords.length; i += 1) {
          if (leftWords[i]) rawTokens.push(leftWords[i]);
        }
      } else if (prevClauseWord) {
        rawTokens.push(prevClauseWord);
      }
      rawTokens.push(',');
    } else if (Array.isArray(leftWords) && leftWords.length > 0) {
      const start = Math.max(0, leftWords.length - (NEURAL_MAX_SEQ_LEN - 1));
      for (let i = start; i < leftWords.length; i += 1) {
        const tok = leftWords[i];
        if (tok) rawTokens.push(tok);
      }
    }

    const ids = [];
    const prependBos = Boolean(isBOS) && rawTokens.length < NEURAL_MAX_SEQ_LEN && prevPunct !== ',';
    if (prependBos) {
      ids.push(NEURAL_TOKEN_BOS);
    }

    let knownCount = 0;
    for (let i = 0; i < rawTokens.length && ids.length < NEURAL_MAX_SEQ_LEN; i += 1) {
      const t = rawTokens[i];
      if (t === ',') {
        ids.push(NEURAL_TOKEN_COMMA);
        knownCount += 1;
        continue;
      }
      const hit = lookupNeuralWordId(model, t, langId, ruMorph);
      if (hit) {
        ids.push(hit.id);
        if (hit.id >= model.specialCount) knownCount += 1;
      } else {
        ids.push(NEURAL_TOKEN_UNK);
      }
    }

    if (ids.length === 0) return null;
    if (knownCount === 0 && !isBOS) return null;
    return ids;
  }

  // Причинный прогон 2-слойного трансформера с инкрементальным KV-кэшем по префиксу tokenIds
  function neuralRunTransformerWithKvCache(model, tokenIds, seqLen, bypassCache) {
    const dim = model.dim;
    const ffnDim = model.ffnDim;
    const numHeads = model.numHeads;
    const headDim = model.headDim;
    const invSqrtHeadDim = model.invSqrtHeadDim;
    const numLayers = model.numLayers;
    const s = model.scratch;
    const canKv = !bypassCache && Boolean(model.kvCache);

    let fullKey = '';
    let prefixLen = 0;
    let prefixEntry = null;
    if (canKv) {
      fullKey = String(tokenIds[0]);
      for (let i = 1; i < seqLen; i += 1) fullKey += ',' + tokenIds[i];
      const exact = model.kvCache.get(fullKey);
      if (exact) {
        model.kvCache.delete(fullKey);
        model.kvCache.set(fullKey, exact);
        s.hLast.set(exact.hLast);
        return;
      }
      for (let pLen = seqLen - 1; pLen >= 1; pLen -= 1) {
        let pKey = String(tokenIds[0]);
        for (let i = 1; i < pLen; i += 1) pKey += ',' + tokenIds[i];
        const hit = model.kvCache.get(pKey);
        if (hit) {
          prefixLen = pLen;
          prefixEntry = hit;
          break;
        }
      }
    }

    const embStart = prefixEntry ? prefixLen : 0;
    for (let t = embStart; t < seqLen; t += 1) {
      neuralDecodeEmbeddingRow(model, tokenIds[t], s.embBuf);
      neuralMatVecBias(model.wIn, dim, dim, s.embBuf, 0, model.bIn, s.projTmp, 0);
      neuralRmsNorm(s.projTmp, 0, model.normIn, s.x, t * dim, dim);
    }

    const newKs = canKv ? new Array(numLayers) : null;
    const newVs = canKv ? new Array(numLayers) : null;
    const pElems = prefixLen * dim;

    for (let l = 0; l < numLayers; l += 1) {
      const layer = model.layers[l];
      const isLastLayer = l === numLayers - 1;
      const qStart = isLastLayer ? seqLen - 1 : embStart;

      if (prefixEntry) {
        s.k.set(prefixEntry.ks[l], 0);
        s.v.set(prefixEntry.vs[l], 0);
      }

      for (let t = embStart; t < seqLen; t += 1) {
        const off = t * dim;
        neuralRmsNorm(s.x, off, layer.ln1, s.u, off, dim);
        neuralMatVecNoBias(layer.wk, dim, dim, s.u, off, s.k, off);
        neuralMatVecNoBias(layer.wv, dim, dim, s.u, off, s.v, off);
        neuralApplyRopeInPlace(s.k, off, t, numHeads, headDim, model.rope);
        if (t >= qStart) {
          neuralMatVecNoBias(layer.wq, dim, dim, s.u, off, s.q, off);
          neuralApplyRopeInPlace(s.q, off, t, numHeads, headDim, model.rope);
        }
      }

      if (canKv) {
        const kSnap = new Float32Array(seqLen * dim);
        const vSnap = new Float32Array(seqLen * dim);
        if (prefixEntry && pElems > 0) {
          kSnap.set(prefixEntry.ks[l], 0);
          vSnap.set(prefixEntry.vs[l], 0);
        }
        kSnap.set(s.k.subarray(pElems, seqLen * dim), pElems);
        vSnap.set(s.v.subarray(pElems, seqLen * dim), pElems);
        newKs[l] = kSnap;
        newVs[l] = vSnap;
      }

      for (let t = qStart; t < seqLen; t += 1) {
        const tOff = t * dim;
        for (let h = 0; h < numHeads; h += 1) {
          const qhOff = tOff + h * headDim;
          let maxScore = -1e30;
          for (let j = 0; j <= t; j += 1) {
            const khOff = j * dim + h * headDim;
            let dot = 0.0;
            for (let d = 0; d < headDim; d += 4) {
              dot +=
                s.q[qhOff + d] * s.k[khOff + d] +
                s.q[qhOff + d + 1] * s.k[khOff + d + 1] +
                s.q[qhOff + d + 2] * s.k[khOff + d + 2] +
                s.q[qhOff + d + 3] * s.k[khOff + d + 3];
            }
            const sc = dot * invSqrtHeadDim;
            s.scores[j] = sc;
            if (sc > maxScore) maxScore = sc;
          }

          let expSum = 0.0;
          for (let j = 0; j <= t; j += 1) {
            const e = Math.exp(s.scores[j] - maxScore);
            s.scores[j] = e;
            expSum += e;
          }
          const invSum = 1.0 / (expSum || 1.0);

          const outHOff = tOff + h * headDim;
          for (let d = 0; d < headDim; d += 4) {
            s.attnOut[outHOff + d] = 0.0;
            s.attnOut[outHOff + d + 1] = 0.0;
            s.attnOut[outHOff + d + 2] = 0.0;
            s.attnOut[outHOff + d + 3] = 0.0;
          }
          for (let j = 0; j <= t; j += 1) {
            const w = s.scores[j] * invSum;
            const vhOff = j * dim + h * headDim;
            for (let d = 0; d < headDim; d += 4) {
              s.attnOut[outHOff + d] += w * s.v[vhOff + d];
              s.attnOut[outHOff + d + 1] += w * s.v[vhOff + d + 1];
              s.attnOut[outHOff + d + 2] += w * s.v[vhOff + d + 2];
              s.attnOut[outHOff + d + 3] += w * s.v[vhOff + d + 3];
            }
          }
        }

        // Wo + Residual
        neuralMatVecNoBias(layer.wo, dim, dim, s.attnOut, tOff, s.projTmp, 0);
        for (let d = 0; d < dim; d += 4) {
          s.x[tOff + d] += s.projTmp[d];
          s.x[tOff + d + 1] += s.projTmp[d + 1];
          s.x[tOff + d + 2] += s.projTmp[d + 2];
          s.x[tOff + d + 3] += s.projTmp[d + 3];
        }

        // Pre-LN2 + SiLU FFN + Residual
        neuralRmsNorm(s.x, tOff, layer.ln2, s.u, tOff, dim);
        neuralMatVecBias(layer.w1, ffnDim, dim, s.u, tOff, layer.b1, s.ffnMid, 0);
        for (let f = 0; f < ffnDim; f += 1) {
          const z = s.ffnMid[f];
          s.ffnMid[f] = z / (1.0 + Math.exp(-z));
        }
        neuralMatVecBias(layer.w2, dim, ffnDim, s.ffnMid, 0, layer.b2, s.projTmp, 0);
        for (let d = 0; d < dim; d += 4) {
          s.x[tOff + d] += s.projTmp[d];
          s.x[tOff + d + 1] += s.projTmp[d + 1];
          s.x[tOff + d + 2] += s.projTmp[d + 2];
          s.x[tOff + d + 3] += s.projTmp[d + 3];
        }
      }
    }

    const lastOff = (seqLen - 1) * dim;
    neuralRmsNorm(s.x, lastOff, model.lnSeq, s.hLast, 0, dim);

    if (canKv && fullKey) {
      if (model.kvCache.size >= NEURAL_KV_CACHE_CAP) {
        const oldest = model.kvCache.keys().next().value;
        model.kvCache.delete(oldest);
      }
      model.kvCache.set(fullKey, {
        len: seqLen,
        ks: newKs,
        vs: newVs,
        hLast: new Float32Array(s.hLast)
      });
    }
  }

  function computeNeuralContextQuery(model, tokenIds, topicWords, langId, ruMorph, opts) {
    if (!model || !tokenIds || tokenIds.length === 0) return null;
    const seqLen = Math.min(tokenIds.length, NEURAL_MAX_SEQ_LEN);

    const topicIds = [];
    if (Array.isArray(topicWords) && topicWords.length > 0) {
      const seenTopic = new Set();
      const cap = Math.min(topicWords.length, 20);
      for (let i = 0; i < cap && topicIds.length < 10; i += 1) {
        const rawT = String(topicWords[i] || '').trim().toLowerCase();
        if (!rawT || rawT.length < 3 || NEURAL_TOPIC_STOPWORDS.has(rawT)) continue;
        const foldedT = (rawT.charCodeAt(0) >= 1072 || rawT.charCodeAt(0) === 1105) ? foldRuYo(rawT) : rawT;
        if (NEURAL_TOPIC_STOPWORDS.has(foldedT)) continue;
        const hit = lookupNeuralWordId(model, rawT, langId, ruMorph);
        if (hit && hit.id >= model.specialCount && !seenTopic.has(hit.id)) {
          seenTopic.add(hit.id);
          topicIds.push(hit.id);
        }
      }
    }

    const bypassCache = Boolean(opts && opts.bypassCache);
    let cacheKey = '';
    if (!bypassCache && model.ctxCache) {
      cacheKey = langId + '|' + tokenIds.slice(0, seqLen).join(',') + '|' + topicIds.join(',');
      const cached = model.ctxCache.get(cacheKey);
      if (cached) {
        model.ctxCache.delete(cacheKey);
        model.ctxCache.set(cacheKey, cached);
        return cached;
      }
    }

    const dim = model.dim;
    const s = model.scratch;

    neuralRunTransformerWithKvCache(model, tokenIds, seqLen, bypassCache);

    // 4. Ветка тематического контекста документа (если переданы topicWords)
    if (topicIds.length > 0) {
      for (let d = 0; d < dim; d += 4) {
        s.topicEmb[d] = 0.0;
        s.topicEmb[d + 1] = 0.0;
        s.topicEmb[d + 2] = 0.0;
        s.topicEmb[d + 3] = 0.0;
      }
      const tCount = topicIds.length;
      const embQ = model.embQ;
      const embScales = model.embScales;
      for (let i = 0; i < tCount; i += 1) {
        const tid = topicIds[i];
        const sc = embScales[tid];
        const rowOff = tid * dim;
        for (let d = 0; d < dim; d += 4) {
          s.topicEmb[d] += embQ[rowOff + d] * sc;
          s.topicEmb[d + 1] += embQ[rowOff + d + 1] * sc;
          s.topicEmb[d + 2] += embQ[rowOff + d + 2] * sc;
          s.topicEmb[d + 3] += embQ[rowOff + d + 3] * sc;
        }
      }
      const invT = 1.0 / tCount;
      for (let d = 0; d < dim; d += 4) {
        s.topicEmb[d] *= invT;
        s.topicEmb[d + 1] *= invT;
        s.topicEmb[d + 2] *= invT;
        s.topicEmb[d + 3] *= invT;
      }

      neuralRmsNorm(s.topicEmb, 0, model.lnTopic, s.topicNorm, 0, dim);
      neuralMatVecBias(model.wt1, model.topicHiddenDim, dim, s.topicNorm, 0, model.bt1, s.topicMid, 0);
      for (let f = 0; f < model.topicHiddenDim; f += 1) {
        const z = s.topicMid[f];
        s.topicMid[f] = z / (1.0 + Math.exp(-z));
      }
      neuralMatVecBias(model.wt2, dim, model.topicHiddenDim, s.topicMid, 0, model.bt2, s.topicVec, 0);

      for (let d = 0; d < dim; d += 4) {
        s.gateIn[d] = s.hLast[d];
        s.gateIn[d + 1] = s.hLast[d + 1];
        s.gateIn[d + 2] = s.hLast[d + 2];
        s.gateIn[d + 3] = s.hLast[d + 3];
        s.gateIn[dim + d] = s.topicVec[d];
        s.gateIn[dim + d + 1] = s.topicVec[d + 1];
        s.gateIn[dim + d + 2] = s.topicVec[d + 2];
        s.gateIn[dim + d + 3] = s.topicVec[d + 3];
      }
      neuralMatVecBias(model.wg, dim, dim * 2, s.gateIn, 0, model.bg, s.gateOut, 0);
      for (let d = 0; d < dim; d += 1) {
        const g = 1.0 / (1.0 + Math.exp(-s.gateOut[d]));
        s.hLast[d] += g * s.topicVec[d];
      }
    }

    // 5. Раздельная выходная проекция W_out(RMSNorm(h_fused)) + b_out
    neuralRmsNorm(s.hLast, 0, model.lnOut, s.outNorm, 0, dim);
    const queryOut = new Float32Array(dim);
    neuralMatVecBias(model.wOut, dim, dim, s.outNorm, 0, model.bOut, queryOut, 0);

    if (model.logitScale !== 1.0) {
      const ls = model.logitScale;
      for (let d = 0; d < dim; d += 4) {
        queryOut[d] *= ls;
        queryOut[d + 1] *= ls;
        queryOut[d + 2] *= ls;
        queryOut[d + 3] *= ls;
      }
    }

    if (!bypassCache && model.ctxCache && cacheKey) {
      if (model.ctxCache.size >= NEURAL_CTX_CACHE_CAP) {
        const oldest = model.ctxCache.keys().next().value;
        model.ctxCache.delete(oldest);
      }
      model.ctxCache.set(cacheKey, queryOut);
    }

    return queryOut;
  }

  function scoreNeuralWordWithQuery(model, queryVec, word, langId, ruMorph, biasWeight) {
    if (!model || !queryVec || !word) return NaN;
    const hit = lookupNeuralWordId(model, word, langId, ruMorph);
    if (!hit || hit.id < model.specialCount) return NaN;
    const id = hit.id;
    const dim = model.dim;
    const embQ = model.embQ;
    const rowOff = id * dim;
    let acc0 = 0.0;
    let acc1 = 0.0;
    let acc2 = 0.0;
    let acc3 = 0.0;
    for (let d = 0; d < dim; d += 4) {
      acc0 += queryVec[d] * embQ[rowOff + d];
      acc1 += queryVec[d + 1] * embQ[rowOff + d + 1];
      acc2 += queryVec[d + 2] * embQ[rowOff + d + 2];
      acc3 += queryVec[d + 3] * embQ[rowOff + d + 3];
    }
    const bw = biasWeight === undefined ? 1.0 : biasWeight;
    let logit = (acc0 + acc1 + acc2 + acc3) * model.embScales[id] + model.vocabBias[id] * bw;
    if (hit.isLemmaFallback) {
      logit -= 0.45;
    }
    return logit;
  }

  function scoreNeuralCandidates(model, queryVec, candidates, langId, ruMorph, biasWeight) {
    const n = Array.isArray(candidates) ? candidates.length : 0;
    const out = new Float32Array(n);
    if (!model || !queryVec || n === 0) {
      for (let i = 0; i < n; i += 1) out[i] = NaN;
      return out;
    }
    for (let i = 0; i < n; i += 1) {
      const cand = candidates[i];
      if (!cand || cand.indexOf(' ') !== -1) {
        out[i] = NaN;
      } else {
        out[i] = scoreNeuralWordWithQuery(model, queryVec, cand, langId, ruMorph, biasWeight);
      }
    }
    return out;
  }

  function findNeuralPrefixCandidates(model, queryVec, normPrefix, langId, topK, biasWeight) {
    if (!model || !queryVec || !normPrefix) return [];
    const len = normPrefix.length;
    if (len < 1 || len > 2) return [];
    const bucket = neuralGetPrefixBucket(model, langId, normPrefix);
    if (!bucket || bucket.length === 0) return [];

    const kCap = Math.max(1, Math.min(Number(topK) || 6, 16));
    const dim = model.dim;
    const embQ = model.embQ;
    const embScales = model.embScales;
    const vocabBias = model.vocabBias;
    const words = model.words;
    const bw = biasWeight === undefined ? 1.0 : biasWeight;

    const topIds = new Int32Array(kCap);
    const topScores = new Float32Array(kCap);
    let filled = 0;
    let minVal = -1e30;
    let minPos = 0;

    for (let i = 0; i < bucket.length; i += 1) {
      const id = bucket[i];
      const w = words[id];
      if (!w || w.length <= len) continue;
      const rowOff = id * dim;
      let acc0 = 0.0;
      let acc1 = 0.0;
      let acc2 = 0.0;
      let acc3 = 0.0;
      for (let d = 0; d < dim; d += 4) {
        acc0 += queryVec[d] * embQ[rowOff + d];
        acc1 += queryVec[d + 1] * embQ[rowOff + d + 1];
        acc2 += queryVec[d + 2] * embQ[rowOff + d + 2];
        acc3 += queryVec[d + 3] * embQ[rowOff + d + 3];
      }
      const logit = (acc0 + acc1 + acc2 + acc3) * embScales[id] + vocabBias[id] * bw;

      if (filled < kCap) {
        topIds[filled] = id;
        topScores[filled] = logit;
        if (filled === 0 || logit < minVal) {
          minVal = logit;
          minPos = filled;
        }
        filled += 1;
      } else if (logit > minVal) {
        topIds[minPos] = id;
        topScores[minPos] = logit;
        minVal = topScores[0];
        minPos = 0;
        for (let m = 1; m < kCap; m += 1) {
          if (topScores[m] < minVal) {
            minVal = topScores[m];
            minPos = m;
          }
        }
      }
    }

    const out = [];
    for (let i = 0; i < filled; i += 1) {
      out.push({ word: words[topIds[i]], id: topIds[i], logit: topScores[i] });
    }
    out.sort((a, b) => b.logit - a.logit);
    return out;
  }

  function findNeuralNextWordCandidates(model, queryVec, langId, topK, scanLimit, excludeSet, extraBiasFn) {
    if (!model || !queryVec) return [];
    const isRu = langId === 'ru';
    const start = isRu ? model.specialCount : model.specialCount + model.ruCount;
    const langEnd = isRu ? model.specialCount + model.ruCount : model.vocabSize;
    const cap = Math.max(200, Math.min(Number(scanLimit) || 2400, langEnd - start));
    const end = start + cap;
    const kCap = Math.max(1, Math.min(Number(topK) || 6, 16));

    const dim = model.dim;
    const embQ = model.embQ;
    const embScales = model.embScales;
    const vocabBias = model.vocabBias;
    const words = model.words;
    const hasExtraBias = typeof extraBiasFn === 'function';

    const topIds = new Int32Array(kCap);
    const topScores = new Float32Array(kCap);
    let filled = 0;
    let minVal = -1e30;
    let minPos = 0;

    for (let id = start; id < end; id += 1) {
      const w = words[id];
      if (!w || (w.length < 2 && !NEURAL_SINGLE_CHAR_WORDS.has(w))) continue;
      if (excludeSet && excludeSet.has(w)) continue;
      const rowOff = id * dim;
      let acc0 = 0.0;
      let acc1 = 0.0;
      let acc2 = 0.0;
      let acc3 = 0.0;
      for (let d = 0; d < dim; d += 4) {
        acc0 += queryVec[d] * embQ[rowOff + d];
        acc1 += queryVec[d + 1] * embQ[rowOff + d + 1];
        acc2 += queryVec[d + 2] * embQ[rowOff + d + 2];
        acc3 += queryVec[d + 3] * embQ[rowOff + d + 3];
      }
      let logit = (acc0 + acc1 + acc2 + acc3) * embScales[id] + vocabBias[id];
      if (hasExtraBias) {
        logit += extraBiasFn(w, id);
      }

      if (filled < kCap) {
        topIds[filled] = id;
        topScores[filled] = logit;
        if (filled === 0 || logit < minVal) {
          minVal = logit;
          minPos = filled;
        }
        filled += 1;
      } else if (logit > minVal) {
        topIds[minPos] = id;
        topScores[minPos] = logit;
        minVal = topScores[0];
        minPos = 0;
        for (let m = 1; m < kCap; m += 1) {
          if (topScores[m] < minVal) {
            minVal = topScores[m];
            minPos = m;
          }
        }
      }
    }

    const out = [];
    for (let i = 0; i < filled; i += 1) {
      out.push({ word: words[topIds[i]], id: topIds[i], logit: topScores[i] });
    }
    out.sort((a, b) => b.logit - a.logit);
    return out;
  }

  function computeNeuralRerankMultipliers(logits, maxBoost, minPenalty, zScale) {
    const n = logits ? logits.length : 0;
    const mults = new Float32Array(n);
    for (let i = 0; i < n; i += 1) mults[i] = 1.0;
    if (n < 2) return mults;

    let validCount = 0;
    let sum = 0.0;
    for (let i = 0; i < n; i += 1) {
      const v = logits[i];
      if (Number.isFinite(v)) {
        validCount += 1;
        sum += v;
      }
    }
    if (validCount < 2) return mults;

    const mean = sum / validCount;
    let varSum = 0.0;
    for (let i = 0; i < n; i += 1) {
      const v = logits[i];
      if (Number.isFinite(v)) {
        const d = v - mean;
        varSum += d * d;
      }
    }
    const std = Math.sqrt(varSum / validCount);
    if (std < 0.12) return mults;

    // Масштабно-инвариантный z-скор + учёт реальной уверенности (разброса логитов)
    const hi = maxBoost || 3.2;
    const lo = minPenalty || 0.48;
    const logHi = Math.log(hi);
    const logLo = Math.log(lo);
    const denom = Math.max(0.75, std);
    const gain = zScale !== undefined ? zScale : 1.0;

    for (let i = 0; i < n; i += 1) {
      const v = logits[i];
      if (!Number.isFinite(v)) continue;
      const z = ((v - mean) / denom) * gain;
      const clampedZ = z > 2.4 ? 2.4 : z < -2.2 ? -2.2 : z;
      const logMult = clampedZ >= 0 ? (clampedZ / 2.4) * logHi : (-clampedZ / 2.2) * logLo;
      mults[i] = Math.exp(logMult);
    }
    return mults;
  }

  // Immutable normalization statistics depend only on the shipped model
  // weights, not on any query. Cache them per semantic view so isolated
  // private/aggregate-only requests never recompute the full-vocabulary pass
  // while still keeping every mutable readiness row in scratch objects.
  const NEURAL_SEMANTIC_BASE_CACHE = new WeakMap();

  function getNeuralSemanticBase(view, langId) {
    if (!view || !view.isNeuralView || !view.model) return null;
    const isRu = langId === 'ru';
    if (!isRu && langId !== 'en') return null;
    const model = view.model;
    const dim = model.dim;
    const start = isRu ? model.specialCount : model.specialCount + model.ruCount;
    const count = isRu ? model.ruCount : model.enCount;
    if (!(count > 0) || !(dim > 0)) return null;
    const baseKey = isRu ? 'ru' : 'en';
    let entry = NEURAL_SEMANTIC_BASE_CACHE.get(view);
    const cached = entry && entry[baseKey];
    if (cached && cached.model === model && cached.start === start && cached.count === count) return cached;

    const embQ = model.embQ;
    const invRaw = new Float32Array(count);
    const mean = new Float32Array(dim);
    const lim4 = dim - 3;

    for (let idx = 0; idx < count; idx += 1) {
      const o = (start + idx) * dim;
      let ns = 0.0;
      let d = 0;
      for (; d < lim4; d += 4) {
        const a = embQ[o + d];
        const b = embQ[o + d + 1];
        const c = embQ[o + d + 2];
        const e = embQ[o + d + 3];
        ns += a * a + b * b + c * c + e * e;
      }
      for (; d < dim; d += 1) {
        const a = embQ[o + d];
        ns += a * a;
      }
      const ir = 1.0 / Math.sqrt(ns > 1e-9 ? ns : 1.0);
      invRaw[idx] = ir;
      d = 0;
      for (; d < lim4; d += 4) {
        mean[d] += embQ[o + d] * ir;
        mean[d + 1] += embQ[o + d + 1] * ir;
        mean[d + 2] += embQ[o + d + 2] * ir;
        mean[d + 3] += embQ[o + d + 3] * ir;
      }
      for (; d < dim; d += 1) {
        mean[d] += embQ[o + d] * ir;
      }
    }

    const invCount = 1.0 / count;
    for (let d = 0; d < dim; d += 1) {
      mean[d] *= invCount;
    }
    const base = { start, count, invRaw, mean, model };
    if (!entry) {
      entry = {};
      NEURAL_SEMANTIC_BASE_CACHE.set(view, entry);
    }
    entry[baseKey] = base;
    return base;
  }

  // A normal worker may reuse an already-built immutable iso base (invRaw and
  // mean are pure functions of the shipped model). Mutable row readiness and
  // canonical caches must stay private to one isolated request.
  function createNeuralSemanticScratchIso(iso) {
    if (!iso || !iso.model || !iso.model.embQ || !(iso.count > 0)) return null;
    return {
      start: iso.start,
      count: iso.count,
      invRaw: iso.invRaw,
      invCen: new Float32Array(iso.count),
      mean: iso.mean,
      model: iso.model
    };
  }

  function neuralEnsureSemanticInvCen(iso, idx) {
    const cached = iso.invCen[idx];
    if (cached !== 0) return cached;
    const model = iso.model;
    const dim = model.dim;
    const embQ = model.embQ;
    const mean = iso.mean;
    const o = (iso.start + idx) * dim;
    const ir = iso.invRaw[idx];
    const lim4 = dim - 3;
    let ns = 0.0;
    let d = 0;
    for (; d < lim4; d += 4) {
      const a = embQ[o + d] * ir - mean[d];
      const b = embQ[o + d + 1] * ir - mean[d + 1];
      const c = embQ[o + d + 2] * ir - mean[d + 2];
      const e = embQ[o + d + 3] * ir - mean[d + 3];
      ns += a * a + b * b + c * c + e * e;
    }
    for (; d < dim; d += 1) {
      const a = embQ[o + d] * ir - mean[d];
      ns += a * a;
    }
    iso.invCen[idx] = 1.0 / Math.sqrt(ns > 1e-8 ? ns : 1e-8);
    return iso.invCen[idx];
  }

  function ensureNeuralSemanticIso(view, langId) {
    if (!view || !view.isNeuralView || !view.model) return null;
    const isRu = langId === 'ru';
    if (!isRu && langId !== 'en') return null;
    const existing = isRu ? view._ruIso : view._enIso;
    if (existing) return existing;

    const base = getNeuralSemanticBase(view, langId);
    if (!base) return null;
    const { start, count, invRaw, mean, model } = base;

    // invCen is filled lazily per row on first use: only rows that actually
    // participate in a query need centered-norm normalization. The formula and
    // arithmetic order are identical to the former full-vocabulary pre-pass.
    const invCen = new Float32Array(count);
    const iso = { start, count, invRaw, invCen, mean, model };
    if (isRu) view._ruIso = iso;
    else view._enIso = iso;
    return iso;
  }

  function createSemanticViewFromNeuralLm(model) {
    if (!model || !model.embQ || !(model.dim > 0)) return null;
    return {
      isNeuralView: true,
      source: 'neural_lm',
      version: model.version,
      dim: model.dim,
      specialCount: model.specialCount,
      ruStart: model.specialCount,
      enStart: model.specialCount + model.ruCount,
      ruCount: model.ruCount,
      enCount: model.enCount,
      totalCount: model.ruCount + model.enCount,
      words: model.words,
      ruIndexMap: model.ruIndexMap,
      enIndexMap: model.enIndexMap,
      vectors: model.embQ,
      model,
      _ruIso: null,
      _enIso: null,
      _rowCache: null,
      _domainProfiles: null
    };
  }

  // === Локальная адаптация стиля под домен/сайт (on-device centroid bias без дообучения весов) ===
  const DOMAIN_STYLE_TECH_HOSTS = new Set([
    'github.com', 'gist.github.com', 'gitlab.com', 'bitbucket.org',
    'stackoverflow.com', 'stackexchange.com', 'superuser.com', 'serverfault.com',
    'news.ycombinator.com', 'habr.com', 'dev.to', 'npmjs.com', 'pypi.org',
    'crates.io', 'docs.rs', 'developer.mozilla.org', 'leetcode.com', 'codeforces.com',
    'linear.app', 'vercel.com', 'cloudflare.com', 'supabase.com', 'docker.com'
  ]);
  const DOMAIN_STYLE_WORK_HOSTS = new Set([
    'mail.google.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com',
    'mail.yandex.ru', 'mail.ru', 'e.mail.ru', 'docs.google.com', 'sheets.google.com',
    'slides.google.com', 'drive.google.com', 'notion.so', 'confluence.atlassian.net',
    'jira.atlassian.net', 'linkedin.com', 'trello.com', 'asana.com', 'monday.com',
    'slack.com', 'app.slack.com', 'teams.microsoft.com', 'figma.com', 'miro.com'
  ]);
  const DOMAIN_STYLE_CHAT_HOSTS = new Set([
    'web.telegram.org', 'discord.com', 'vk.com', 'web.whatsapp.com', 'reddit.com',
    'x.com', 'twitter.com', 'instagram.com', 'facebook.com', 'threads.net',
    'messenger.com', 't.me', 'youtube.com', 'twitch.tv'
  ]);

  const DOMAIN_STYLE_ANCHORS = Object.freeze({
    tech: Object.freeze({
      ru: ['код', 'сервер', 'ошибка', 'база', 'данных', 'функция', 'метод', 'тест', 'ветка', 'коммит', 'релиз', 'конфиг', 'запрос', 'система', 'модуль', 'сборка'],
      en: ['code', 'server', 'error', 'bug', 'function', 'api', 'database', 'query', 'commit', 'branch', 'deploy', 'build', 'test', 'module', 'config', 'issue']
    }),
    work: Object.freeze({
      ru: ['отчет', 'договор', 'встреча', 'проект', 'задача', 'клиент', 'команда', 'коллеги', 'согласовать', 'подпись', 'срок', 'письмо', 'счет', 'документ', 'план', 'бюджет'],
      en: ['report', 'meeting', 'project', 'deadline', 'client', 'team', 'invoice', 'contract', 'schedule', 'review', 'please', 'regards', 'attached', 'update', 'proposal', 'approval']
    }),
    chat: Object.freeze({
      ru: ['привет', 'дела', 'нормально', 'класс', 'круто', 'спасибо', 'пожалуйста', 'давай', 'сегодня', 'завтра', 'вечером', 'созвонимся', 'понял', 'хорошо', 'кстати', 'ладно'],
      en: ['hey', 'thanks', 'awesome', 'cool', 'sure', 'yeah', 'gonna', 'tomorrow', 'tonight', 'later', 'sounds', 'good', 'great', 'please', 'sorry', 'check']
    })
  });

  function classifySiteDomain(rawHost) {
    if (!rawHost || typeof rawHost !== 'string') return '';
    let host = rawHost.trim().toLowerCase();
    if (!host) return '';
    if (host.indexOf('://') !== -1) {
      try {
        host = new URL(host).hostname.toLowerCase();
      } catch (_) {
        return '';
      }
    }
    host = host.replace(/^www\./, '').replace(/:\d+$/, '');
    if (!host || host === 'local-file') return '';

    if (DOMAIN_STYLE_TECH_HOSTS.has(host) || host.endsWith('.github.io') || host.endsWith('.stackoverflow.com')) {
      return 'tech';
    }
    if (DOMAIN_STYLE_WORK_HOSTS.has(host) || host.endsWith('.atlassian.net') || host.endsWith('.office.com')) {
      return 'work';
    }
    if (DOMAIN_STYLE_CHAT_HOSTS.has(host) || host.endsWith('.telegram.org') || host.endsWith('.reddit.com')) {
      return 'chat';
    }
    return '';
  }

  function getDomainStyleProfile(semanticView, profile, langId, ruMorph) {
    if (!semanticView || !semanticView.isNeuralView || !profile) return null;
    if (langId !== 'ru' && langId !== 'en') return null;
    const profMap = DOMAIN_STYLE_ANCHORS[profile];
    if (!profMap || !profMap[langId]) return null;
    if (!semanticView._domainProfiles) semanticView._domainProfiles = Object.create(null);
    const cacheKey = profile + ':' + langId;
    if (Object.prototype.hasOwnProperty.call(semanticView._domainProfiles, cacheKey)) {
      return semanticView._domainProfiles[cacheKey];
    }

    const iso = ensureNeuralSemanticIso(semanticView, langId);
    const model = semanticView.model;
    if (!iso || !model) {
      semanticView._domainProfiles[cacheKey] = null;
      return null;
    }

    const anchors = profMap[langId];
    const anchorSet = new Set();
    const dim = model.dim;
    const embQ = model.embQ;
    const centroid = new Float32Array(dim);
    let hitCount = 0;

    for (let i = 0; i < anchors.length; i += 1) {
      const aw = anchors[i];
      anchorSet.add(aw);
      const hit = lookupNeuralWordId(model, aw, langId, langId === 'ru' ? ruMorph : null);
      if (!hit || hit.id < iso.start || hit.id >= iso.start + iso.count) continue;
      const localIdx = hit.id - iso.start;
      const ir = iso.invRaw[localIdx];
      const ic = neuralEnsureSemanticInvCen(iso, localIdx);
      const off = hit.id * dim;
      for (let d = 0; d < dim; d += 1) {
        centroid[d] += (embQ[off + d] * ir - iso.mean[d]) * ic;
      }
      hitCount += 1;
    }

    if (hitCount < 3) {
      semanticView._domainProfiles[cacheKey] = null;
      return null;
    }
    let normSq = 0.0;
    for (let d = 0; d < dim; d += 1) normSq += centroid[d] * centroid[d];
    const invNorm = 1.0 / Math.sqrt(normSq > 1e-9 ? normSq : 1.0);
    for (let d = 0; d < dim; d += 1) centroid[d] *= invNorm;

    const entry = { vec: centroid, anchorSet };
    semanticView._domainProfiles[cacheKey] = entry;
    return entry;
  }

  function computeDomainStyleLogitBias(semanticView, profile, word, langId, ruMorph) {
    if (!semanticView || !profile || !word || word.indexOf(' ') !== -1) return 0;
    const dp = getDomainStyleProfile(semanticView, profile, langId, ruMorph);
    if (!dp) return 0;
    const model = semanticView.model;
    const iso = ensureNeuralSemanticIso(semanticView, langId);
    if (!model || !iso) return 0;

    const wLow = String(word).trim().toLowerCase();
    const wFold = langId === 'ru' ? foldRuYo(wLow) : wLow;
    const isAnchor = dp.anchorSet.has(wLow) || dp.anchorSet.has(wFold);

    const wCosMin = T9_WEIGHTS.DOMAIN_STYLE_COS_MIN;
    const wSlope = T9_WEIGHTS.DOMAIN_STYLE_LOGIT_SLOPE;
    const wMaxBias = T9_WEIGHTS.DOMAIN_STYLE_MAX_LOGIT_BIAS;
    const wAnchorMin = T9_WEIGHTS.DOMAIN_STYLE_ANCHOR_MIN_BIAS;

    const hit = lookupNeuralWordId(model, wLow, langId, langId === 'ru' ? ruMorph : null);
    if (!hit || hit.id < iso.start || hit.id >= iso.start + iso.count) {
      return isAnchor ? wAnchorMin : 0;
    }

    const localIdx = hit.id - iso.start;
    const ir = iso.invRaw[localIdx];
    const ic = neuralEnsureSemanticInvCen(iso, localIdx);
    const dim = model.dim;
    const embQ = model.embQ;
    const mean = iso.mean;
    const cVec = dp.vec;
    const off = hit.id * dim;
    let dot = 0.0;
    for (let d = 0; d < dim; d += 1) {
      dot += (embQ[off + d] * ir - mean[d]) * ic * cVec[d];
    }

    let bias = 0;
    if (dot > wCosMin) {
      bias = Math.min(wMaxBias, (dot - wCosMin) * wSlope);
    }
    if (isAnchor && bias < wAnchorMin) bias = wAnchorMin;
    return bias;
  }

  function applyDomainStyleBiasToLogits(logits, words, semanticView, profile, langId, ruMorph) {
    if (!logits || !words || !semanticView || !profile) return;
    const dp = getDomainStyleProfile(semanticView, profile, langId, ruMorph);
    if (!dp) return;
    const n = Math.min(logits.length, words.length);
    for (let i = 0; i < n; i += 1) {
      if (!Number.isFinite(logits[i])) continue;
      const b = computeDomainStyleLogitBias(semanticView, profile, words[i], langId, ruMorph);
      if (b > 0) logits[i] += b;
    }
  }

  // === 2-словный Ghost Compose поверх KV-кэша neural_lm ===
  function computeNeuralGhostCompose(model, baseCtxIds, firstWord, step1Info, topicWords, langId, ruMorph, opts, ctx) {
    if (!model || !Array.isArray(baseCtxIds) || baseCtxIds.length === 0 || !firstWord) return null;
    if (langId !== 'ru' && langId !== 'en') return null;
    const w1 = String(firstWord).trim().toLowerCase();
    if (!w1 || w1.indexOf(' ') !== -1) return null;
    const context = ctx || {};
    const ignoredSet = context.ignoredWordsSet;
    if (ignoredSet && ignoredSet.has(w1)) return null;

    const wStep1MinMargin = T9_WEIGHTS.GHOST_COMPOSE_STEP1_MIN_MARGIN;
    const wStep2MinLogit = T9_WEIGHTS.GHOST_COMPOSE_STEP2_MIN_LOGIT;
    const wStep2MinMargin = T9_WEIGHTS.GHOST_COMPOSE_STEP2_MIN_MARGIN;
    const wNgramDiscount = T9_WEIGHTS.GHOST_COMPOSE_NGRAM_CONFIRM_DISCOUNT;
    const wVocabScan = T9_WEIGHTS.GHOST_COMPOSE_VOCAB_SCAN;
    const wMaxPhraseLen = T9_WEIGHTS.GHOST_COMPOSE_MAX_PHRASE_LEN;
    const wRuGramMin = T9_WEIGHTS.GHOST_COMPOSE_RU_GRAMMAR_MIN;
    const wEnGramMin = T9_WEIGHTS.GHOST_COMPOSE_EN_GRAMMAR_MIN;

    const isPrefix = Boolean(step1Info && step1Info.isPrefixMatch);
    const prefixLen = isPrefix ? (Number(step1Info.prefixLen) || 0) : 0;
    const step1Margin = step1Info && Number.isFinite(step1Info.margin) ? step1Info.margin : 0;
    if (!isPrefix && step1Margin < wStep1MinMargin) return null;
    if (isPrefix && prefixLen < 2 && step1Margin < wStep1MinMargin) return null;

    const w1Hit = lookupNeuralWordId(model, w1, langId, langId === 'ru' ? ruMorph : null);
    if (!w1Hit || w1Hit.id < model.specialCount) return null;

    const step2Ids = baseCtxIds.length >= NEURAL_MAX_SEQ_LEN
      ? baseCtxIds.slice(baseCtxIds.length - (NEURAL_MAX_SEQ_LEN - 1))
      : baseCtxIds.slice();
    step2Ids.push(w1Hit.id);

    const effectiveTopicWords = Array.isArray(topicWords) && topicWords.length >= 2 ? topicWords : [];
    const qVec2 = computeNeuralContextQuery(model, step2Ids, effectiveTopicWords, langId, langId === 'ru' ? ruMorph : null);
    if (!qVec2) return null;

    const prevWord = opts && opts.prevWord ? String(opts.prevWord).trim().toLowerCase() : '';
    const excl = new Set([w1]);
    if (langId === 'ru') excl.add(foldRuYo(w1));
    if (prevWord) {
      excl.add(prevWord);
      if (langId === 'ru') excl.add(foldRuYo(prevWord));
    }
    const cands = findNeuralNextWordCandidates(model, qVec2, langId, 4, wVocabScan, excl);
    if (!cands || cands.length === 0) return null;

    const top1 = cands[0];
    const w2 = top1.word;
    if (!w2 || (w2.length < 2 && !(langId === 'en' && w2 === 'a')) || (ignoredSet && ignoredSet.has(w2))) return null;
    if (opts && opts.hyphenSupport === false && w2.indexOf('-') !== -1) return null;
    if (w1.length + 1 + w2.length > wMaxPhraseLen) return null;
    if (top1.logit < wStep2MinLogit) return null;

    const w1Norm = langId === 'ru' ? foldRuYo(w1) : w1;
    const w2Norm = langId === 'ru' ? foldRuYo(w2) : w2;
    const prevNorm = prevWord && langId === 'ru' ? foldRuYo(prevWord) : prevWord;
    let ngramConfirmed = false;
    if (context.trigramsByPair && prevWord) {
      const uTri = context.trigramsByPair.get(prevWord + '\t' + w1);
      if (uTri && uTri.some((r) => r && r.next === w2)) ngramConfirmed = true;
    }
    if (!ngramConfirmed && context.bigramsByPrev) {
      const uBi = context.bigramsByPrev.get(w1);
      if (uBi && uBi.some((r) => r && r.next === w2)) ngramConfirmed = true;
    }
    if (!ngramConfirmed && context.corpusNgrams) {
      if (prevWord && typeof lookupCorpusTrigramMatch === 'function') {
        if (lookupCorpusTrigramMatch(context.corpusNgrams, prevWord, prevNorm, w1, w1Norm, w2, w2Norm, true)) {
          ngramConfirmed = true;
        }
      }
      if (!ngramConfirmed && typeof lookupCorpusBigramMatch === 'function') {
        if (lookupCorpusBigramMatch(context.corpusNgrams, w1, w1Norm, w2, w2Norm, true)) {
          ngramConfirmed = true;
        }
      }
    }

    const step2Margin = cands.length >= 2 ? top1.logit - cands[1].logit : top1.logit;
    const minMargin = ngramConfirmed ? wStep2MinMargin * wNgramDiscount : wStep2MinMargin;
    if (step2Margin < minMargin) return null;

    if (langId === 'ru' && ruMorph && typeof inferRuTargetSlot === 'function' && typeof scoreRuSlotAgreement === 'function') {
      const slot = inferRuTargetSlot(prevWord, w1, ruMorph, null);
      if (slot && scoreRuSlotAgreement(w2, slot, ruMorph) < wRuGramMin) return null;
      if (typeof getRuGrammarCaseMultiplier === 'function' && getRuGrammarCaseMultiplier(prevWord, w1, w2) < wRuGramMin) {
        return null;
      }
    } else if (langId === 'en' && typeof getEnGrammarMultiplier === 'function') {
      if (getEnGrammarMultiplier(prevWord, w1, w2) < wEnGramMin) return null;
    }

    return {
      word2: w2,
      phrase: w1 + ' ' + w2,
      logit: top1.logit,
      margin: step2Margin,
      ngramConfirmed
    };
  }
