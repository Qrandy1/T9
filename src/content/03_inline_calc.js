  function formatCalcNumber(num, maxDecimals = 6) {
    if (!Number.isFinite(num)) return '';
    const rounded = Object.is(num, -0) ? 0 : Number(num.toFixed(maxDecimals));
    if (!Number.isFinite(rounded)) return '';
    if (Math.abs(rounded) >= 1e15 || (rounded !== 0 && Math.abs(rounded) < 1e-9)) {
      return String(rounded);
    }
    const fixed = rounded.toFixed(maxDecimals);
    return fixed.replace(/\.?0+$/, '');
  }

  function evalArithmeticCore(rawExpr, opts = {}) {
    const allowSingleNumber = Boolean(opts.allowSingleNumber);
    let expr = String(rawExpr || '').trim();
    if (!expr || expr.length > 96) return null;

    expr = expr
      .replace(/[×·]/g, '*')
      .replace(/[÷]/g, '/')
      .replace(/[–—−]/g, '-')
      .replace(/(\d),(\d)/g, '$1.$2');

    // Процент от числа: "15% от 8400" или "15% of 8400"
    const pctOfMatch = expr.match(/^(.+?)%\s*(?:от|of)\s+(.+)$/i);
    if (pctOfMatch) {
      const leftVal = evalArithmeticCore(pctOfMatch[1], { allowSingleNumber: true });
      const rightVal = evalArithmeticCore(pctOfMatch[2], { allowSingleNumber: true });
      if (!leftVal || !rightVal) return null;
      const val = (leftVal.value / 100) * rightVal.value;
      if (!Number.isFinite(val)) return null;
      return { value: val, text: formatCalcNumber(val, 6), hasOp: true, cleanExpr: expr };
    }

    const tokens = [];
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if ((ch >= '0' && ch <= '9') || ch === '.') {
        let numStr = '';
        let dots = 0;
        while (i < expr.length && ((expr[i] >= '0' && expr[i] <= '9') || expr[i] === '.')) {
          if (expr[i] === '.') {
            dots += 1;
            if (dots > 1) return null;
          }
          numStr += expr[i];
          i += 1;
        }
        if (numStr === '.') return null;
        const num = Number(numStr);
        if (!Number.isFinite(num)) return null;
        tokens.push({ type: 'num', value: num });
        continue;
      }
      if ('+-*/^()%'.indexOf(ch) !== -1) {
        tokens.push({ type: 'op', value: ch });
        i += 1;
        continue;
      }
      return null;
    }

    if (tokens.length === 0) return null;

    let pos = 0;
    let hasOp = false;
    let depth = 0;

    function peek() {
      return pos < tokens.length ? tokens[pos] : null;
    }

    function consume() {
      const t = tokens[pos];
      pos += 1;
      return t;
    }

    function parseExpr() {
      if (depth > 32) return null;
      depth += 1;
      const res = parseAddSub();
      depth -= 1;
      return res;
    }

    function parseAddSub() {
      let left = parseMulDiv();
      if (!left) return null;
      while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        hasOp = true;
        const right = parseMulDiv();
        if (!right) return null;
        let rVal = right.value;
        if (right.isPercent) {
          rVal = left.value * (rVal / 100);
        }
        const nextVal = op === '+' ? left.value + rVal : left.value - rVal;
        if (!Number.isFinite(nextVal)) return null;
        left = { value: nextVal, isPercent: false };
      }
      return left;
    }

    function resolvePct(node) {
      return node.isPercent ? node.value / 100 : node.value;
    }

    function parseMulDiv() {
      let left = parsePow();
      if (!left) return null;
      while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value;
        hasOp = true;
        const right = parsePow();
        if (!right) return null;
        const lv = resolvePct(left);
        const rv = resolvePct(right);
        if (op === '/' && rv === 0) return null;
        const nextVal = op === '*' ? lv * rv : lv / rv;
        if (!Number.isFinite(nextVal)) return null;
        left = { value: nextVal, isPercent: false };
      }
      return left;
    }

    function parsePow() {
      const left = parseUnary();
      if (!left) return null;
      if (peek() && peek().type === 'op' && peek().value === '^') {
        consume();
        hasOp = true;
        const right = parsePow();
        if (!right) return null;
        const nextVal = Math.pow(resolvePct(left), resolvePct(right));
        if (!Number.isFinite(nextVal)) return null;
        return { value: nextVal, isPercent: false };
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        hasOp = true;
        const inner = parseUnary();
        if (!inner) return null;
        return { value: op === '-' ? -inner.value : inner.value, isPercent: inner.isPercent };
      }
      return parsePostfix();
    }

    function parsePostfix() {
      const node = parsePrimary();
      if (!node) return null;
      if (peek() && peek().type === 'op' && peek().value === '%') {
        consume();
        hasOp = true;
        return { value: node.value, isPercent: true };
      }
      return node;
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) return null;
      if (tok.type === 'num') {
        consume();
        return { value: tok.value, isPercent: false };
      }
      if (tok.type === 'op' && tok.value === '(') {
        consume();
        const inner = parseExpr();
        if (!inner || !peek() || peek().type !== 'op' || peek().value !== ')') {
          return null;
        }
        consume();
        return { value: resolvePct(inner), isPercent: false };
      }
      return null;
    }

    const parsed = parseExpr();
    if (!parsed || pos !== tokens.length) return null;
    if (!allowSingleNumber && !hasOp) return null;

    const finalVal = parsed.isPercent ? parsed.value / 100 : parsed.value;
    if (!Number.isFinite(finalVal)) return null;
    return { value: finalVal, text: formatCalcNumber(finalVal, 6), hasOp, cleanExpr: expr };
  }

  const UNIT_CATALOG = (function buildUnitCatalog() {
    const byKey = Object.create(null);
    function reg(cat, factor, ruForms, enForms, aliases) {
      const def = { cat, factor, ruForms, enForms };
      for (let i = 0; i < aliases.length; i += 1) {
        const k = aliases[i].toLowerCase();
        if (!byKey[k]) byKey[k] = [];
        byKey[k].push(def);
      }
    }
    // Length (base: m)
    reg('length', 0.001, ['мм', 'мм', 'мм', 'мм'], ['mm', 'mm'], ['мм', 'миллиметр', 'миллиметра', 'миллиметров', 'миллиметры', 'mm']);
    reg('length', 0.01, ['см', 'см', 'см', 'см'], ['cm', 'cm'], ['см', 'сантиметр', 'сантиметра', 'сантиметров', 'сантиметры', 'cm']);
    reg('length', 0.1, ['дм', 'дм', 'дм', 'дм'], ['dm', 'dm'], ['дм', 'dm']);
    reg('length', 1, ['м', 'м', 'м', 'м'], ['m', 'm'], ['м', 'метр', 'метра', 'метров', 'метры', 'm', 'meter', 'meters', 'metre', 'metres']);
    reg('length', 1000, ['км', 'км', 'км', 'км'], ['km', 'km'], ['км', 'километр', 'километра', 'километров', 'километры', 'km', 'kilometer', 'kilometers']);
    reg('length', 1609.344, ['миля', 'мили', 'миль', 'миль'], ['mi', 'mi'], ['миля', 'мили', 'миль', 'mi', 'mile', 'miles']);
    reg('length', 0.9144, ['ярд', 'ярда', 'ярдов', 'ярда'], ['yd', 'yd'], ['ярд', 'ярда', 'ярдов', 'ярды', 'yd', 'yard', 'yards']);
    reg('length', 0.3048, ['фут', 'фута', 'футов', 'фута'], ['ft', 'ft'], ['фут', 'фута', 'футов', 'футы', 'ft', 'foot', 'feet']);
    reg('length', 0.0254, ['дюйм', 'дюйма', 'дюймов', 'дюйма'], ['in', 'in'], ['дюйм', 'дюйма', 'дюймов', 'дюймы', 'in', 'inch', 'inches']);

    // Mass (base: g)
    reg('mass', 0.001, ['мг', 'мг', 'мг', 'мг'], ['mg', 'mg'], ['мг', 'миллиграмм', 'миллиграмма', 'миллиграммов', 'миллиграммы', 'mg']);
    reg('mass', 1, ['г', 'г', 'г', 'г'], ['g', 'g'], ['г', 'гр', 'грамм', 'грамма', 'граммов', 'граммы', 'g', 'gram', 'grams']);
    reg('mass', 1000, ['кг', 'кг', 'кг', 'кг'], ['kg', 'kg'], ['кг', 'килограмм', 'килограмма', 'килограммов', 'килограммы', 'kg', 'kilogram', 'kilograms']);
    reg('mass', 1000000, ['т', 'т', 'т', 'т'], ['t', 't'], ['т', 'тонна', 'тонны', 'тонн', 't', 'ton', 'tons']);
    reg('mass', 453.59237, ['фунт', 'фунта', 'фунтов', 'фунта'], ['lb', 'lbs'], ['фунт', 'фунта', 'фунтов', 'фунты', 'lb', 'lbs', 'pound', 'pounds']);
    reg('mass', 28.349523125, ['унция', 'унции', 'унций', 'унции'], ['oz', 'oz'], ['унция', 'унции', 'унций', 'oz', 'ounce', 'ounces']);

    // Temperature (special)
    reg('temp', 'c', ['°C', '°C', '°C', '°C'], ['°C', '°C'], ['c', '°c', 'с', '°с', 'цельсий', 'цельсия', 'celsius']);
    reg('temp', 'f', ['°F', '°F', '°F', '°F'], ['°F', '°F'], ['f', '°f', 'ф', '°ф', 'фаренгейт', 'фаренгейта', 'fahrenheit']);
    reg('temp', 'k', ['K', 'K', 'K', 'K'], ['K', 'K'], ['k', '°k', 'к', 'кельвин', 'кельвина', 'kelvin']);

    // Data (binary 1024, base: bit)
    reg('data', 1, ['бит', 'бита', 'бит', 'бит'], ['bit', 'bits'], ['бит', 'бита', 'битов', 'биты', 'bit', 'bits']);
    reg('data', 8, ['Б', 'Б', 'Б', 'Б'], ['B', 'B'], ['б', 'байт', 'байта', 'байтов', 'байты', 'b', 'byte', 'bytes']);
    reg('data', 8192, ['КБ', 'КБ', 'КБ', 'КБ'], ['KB', 'KB'], ['кб', 'кбайт', 'kb']);
    reg('data', 8388608, ['МБ', 'МБ', 'МБ', 'МБ'], ['MB', 'MB'], ['мб', 'мбайт', 'mb']);
    reg('data', 8589934592, ['ГБ', 'ГБ', 'ГБ', 'ГБ'], ['GB', 'GB'], ['гб', 'гбайт', 'gb']);
    reg('data', 8796093022208, ['ТБ', 'ТБ', 'ТБ', 'ТБ'], ['TB', 'TB'], ['тб', 'тбайт', 'tb']);

    // Time (base: s)
    reg('time', 0.001, ['мс', 'мс', 'мс', 'мс'], ['ms', 'ms'], ['мс', 'ms']);
    reg('time', 1, ['сек', 'сек', 'сек', 'сек'], ['s', 's'], ['с', 'сек', 'секунда', 'секунды', 'секунд', 's', 'sec', 'secs', 'second', 'seconds']);
    reg('time', 60, ['мин', 'мин', 'мин', 'мин'], ['min', 'min'], ['мин', 'минута', 'минуты', 'минут', 'm', 'min', 'mins', 'minute', 'minutes']);
    reg('time', 3600, ['ч', 'ч', 'ч', 'ч'], ['h', 'h'], ['ч', 'час', 'часа', 'часов', 'часы', 'h', 'hr', 'hrs', 'hour', 'hours']);
    reg('time', 86400, ['дн', 'дн', 'дн', 'дн'], ['d', 'd'], ['д', 'дн', 'день', 'дня', 'дней', 'дни', 'сут', 'суток', 'd', 'day', 'days']);
    reg('time', 604800, ['нед', 'нед', 'нед', 'нед'], ['w', 'w'], ['нед', 'неделя', 'недели', 'недель', 'w', 'wk', 'week', 'weeks']);

    // Speed (base: m/s)
    reg('speed', 1, ['м/с', 'м/с', 'м/с', 'м/с'], ['m/s', 'm/s'], ['м/с', 'm/s', 'mps']);
    reg('speed', 1 / 3.6, ['км/ч', 'км/ч', 'км/ч', 'км/ч'], ['km/h', 'km/h'], ['км/ч', 'km/h', 'kmh', 'kph']);
    reg('speed', 1609.344 / 3600, ['миль/ч', 'миль/ч', 'миль/ч', 'миль/ч'], ['mph', 'mph'], ['миль/ч', 'mph']);
    reg('speed', 1852 / 3600, ['узел', 'узла', 'узлов', 'узла'], ['kt', 'kt'], ['узел', 'узла', 'узлов', 'узлы', 'узл', 'kt', 'kts', 'knot', 'knots']);

    // Volume (base: ml)
    reg('volume', 1, ['мл', 'мл', 'мл', 'мл'], ['ml', 'ml'], ['мл', 'ml']);
    reg('volume', 1000, ['л', 'л', 'л', 'л'], ['l', 'l'], ['л', 'литр', 'литра', 'литров', 'литры', 'l', 'liter', 'liters', 'litre', 'litres']);
    reg('volume', 3785.411784, ['галлон', 'галлона', 'галлонов', 'галлона'], ['gal', 'gal'], ['галлон', 'галлона', 'галлонов', 'галлоны', 'gal', 'gallon', 'gallons']);

    // Area (base: m2)
    reg('area', 0.0001, ['см²', 'см²', 'см²', 'см²'], ['cm²', 'cm²'], ['см2', 'см²', 'cm2', 'cm²']);
    reg('area', 1, ['м²', 'м²', 'м²', 'м²'], ['m²', 'm²'], ['м2', 'м²', 'm2', 'm²']);
    reg('area', 100, ['сотка', 'сотки', 'соток', 'сотки'], ['are', 'are'], ['сотка', 'сотки', 'соток']);
    reg('area', 10000, ['га', 'га', 'га', 'га'], ['ha', 'ha'], ['га', 'гектар', 'гектара', 'гектаров', 'гектары', 'ha', 'hectare', 'hectares']);
    reg('area', 1000000, ['км²', 'км²', 'км²', 'км²'], ['km²', 'km²'], ['км2', 'км²', 'km2', 'km²']);

    return byKey;
  })();

  function formatUnitSuffix(def, num, useRu) {
    if (!useRu) {
      return Math.abs(num) === 1 ? def.enForms[0] : def.enForms[1];
    }
    const forms = def.ruForms;
    if (!Number.isInteger(num)) {
      return forms[3] || forms[1];
    }
    const abs = Math.abs(Math.round(num));
    const mod100 = abs % 100;
    const mod10 = abs % 10;
    if (mod100 >= 11 && mod100 <= 14) return forms[2];
    if (mod10 === 1) return forms[0];
    if (mod10 >= 2 && mod10 <= 4) return forms[1];
    return forms[2];
  }

  function convertTempValue(val, fromCode, toCode) {
    let celsius = val;
    if (fromCode === 'f') celsius = (val - 32) * (5 / 9);
    else if (fromCode === 'k') celsius = val - 273.15;
    if (toCode === 'c') return celsius;
    if (toCode === 'f') return celsius * (9 / 5) + 32;
    if (toCode === 'k') return celsius + 273.15;
    return NaN;
  }

  function evalUnitConversion(rawExpr) {
    const cleaned = String(rawExpr || '').trim().replace(/°\s+/g, '°');
    if (!cleaned || cleaned.length > 96) return null;

    const splitMatch = cleaned.match(/^(.+?)\s+(в|to|in|->)\s+([a-zа-яё°²0-9/]+)$/i);
    if (!splitMatch) return null;

    const lhs = splitMatch[1].trim();
    const connector = splitMatch[2].toLowerCase();
    const dstRaw = splitMatch[3].trim();
    const dstDefs = UNIT_CATALOG[dstRaw.toLowerCase()];
    if (!dstDefs || dstDefs.length === 0) return null;

    const useRu =
      connector === 'в' ||
      /[а-яё]/i.test(dstRaw) ||
      /[а-яё]/i.test(lhs);

    // Проверка составных величин слева (например, "3 ч 40 мин")
    const partRe = /([+-]?\d+(?:[.,]\d+)?)\s*([a-zа-яё°²0-9/]+)/gi;
    const parts = [];
    let consumed = '';
    let pm;
    while ((pm = partRe.exec(lhs)) !== null) {
      parts.push({ num: Number(pm[1].replace(',', '.')), unit: pm[2].toLowerCase() });
      consumed += pm[0];
    }
    const lhsNoSpaces = lhs.replace(/\s+/g, '');
    const consumedNoSpaces = consumed.replace(/\s+/g, '');

    if (parts.length >= 2 && lhsNoSpaces === consumedNoSpaces) {
      for (let d = 0; d < dstDefs.length; d += 1) {
        const dstDef = dstDefs[d];
        if (dstDef.cat === 'temp') continue;
        let baseSum = 0;
        let allOk = true;
        for (let p = 0; p < parts.length; p += 1) {
          const pDefs = UNIT_CATALOG[parts[p].unit];
          const matchDef = pDefs ? pDefs.find((u) => u.cat === dstDef.cat) : null;
          if (!matchDef || !Number.isFinite(parts[p].num)) {
            allOk = false;
            break;
          }
          baseSum += parts[p].num * matchDef.factor;
        }
        if (allOk) {
          const outVal = baseSum / dstDef.factor;
          if (!Number.isFinite(outVal)) return null;
          const decimals = outVal !== 0 && Math.abs(outVal) < 0.01 ? 4 : 2;
          const numText = formatCalcNumber(outVal, decimals);
          const outNum = Number(numText);
          const valueText = `${numText} ${formatUnitSuffix(dstDef, outNum, useRu)}`;
          return {
            valueText,
            withExprText: `${lhs} = ${valueText}`,
            kind: 'convert'
          };
        }
      }
      return null;
    }

    // Одиночное значение или арифметическое выражение + единица слева ("120 км", "(100+20) км", "25 c")
    const singleMatch = lhs.match(/^(.+?)\s*([a-zа-яё°²]+(?:\/[a-zа-яё]+|[2²])?)$/i);
    if (!singleMatch) return null;
    const numExpr = singleMatch[1].trim();
    const srcUnitRaw = singleMatch[2].trim().toLowerCase();
    const srcDefs = UNIT_CATALOG[srcUnitRaw];
    if (!srcDefs || srcDefs.length === 0) return null;

    const numRes = evalArithmeticCore(numExpr, { allowSingleNumber: true });
    if (!numRes) return null;

    let matchedSrc = null;
    let matchedDst = null;
    for (let s = 0; s < srcDefs.length && !matchedDst; s += 1) {
      for (let d = 0; d < dstDefs.length; d += 1) {
        if (srcDefs[s].cat === dstDefs[d].cat) {
          matchedSrc = srcDefs[s];
          matchedDst = dstDefs[d];
          break;
        }
      }
    }
    if (!matchedSrc || !matchedDst) return null;

    const outVal =
      matchedDst.cat === 'temp'
        ? convertTempValue(numRes.value, matchedSrc.factor, matchedDst.factor)
        : (numRes.value * matchedSrc.factor) / matchedDst.factor;
    if (!Number.isFinite(outVal)) return null;

    const decimals = outVal !== 0 && Math.abs(outVal) < 0.01 ? 4 : 2;
    const numText = formatCalcNumber(outVal, decimals);
    const outNum = Number(numText);
    const valueText = `${numText} ${formatUnitSuffix(matchedDst, outNum, useRu)}`;
    return {
      valueText,
      withExprText: `${lhs} = ${valueText}`,
      kind: 'convert'
    };
  }

  function evalInlineCalc(rawExpr) {
    const trimmed = String(rawExpr || '').trim();
    if (!trimmed || trimmed.length > 96) return null;

    const conv = evalUnitConversion(trimmed);
    if (conv) return conv;

    const arith = evalArithmeticCore(trimmed, { allowSingleNumber: false });
    if (!arith) return null;
    return {
      valueText: arith.text,
      withExprText: `${trimmed} = ${arith.text}`,
      kind: 'calc'
    };
  }

  function extractInlineCalcFromLine(beforeText, caretEnd, el) {
    if (!settings.inlineCalculatorEnabled) return null;
    if (!beforeText || !el || isSensitiveField(el) || isInsideCodeEditor(el)) return null;

    const lastNl = Math.max(beforeText.lastIndexOf('\n'), beforeText.lastIndexOf('\r'));
    const lineStart = lastNl + 1;
    const line = beforeText.slice(lineStart);
    const eqIdx = line.lastIndexOf('=');
    if (eqIdx === -1) return null;
    if (eqIdx > 0 && !/\s/.test(line[eqIdx - 1])) return null;

    const expr = line.slice(eqIdx + 1);
    if (!expr || !expr.trim() || expr.length > 96) return null;
    if (/^\s*=/.test(expr)) return null;

    const calcResult = evalInlineCalc(expr);
    if (!calcResult) return null;

    const rawToken = line.slice(eqIdx);
    return {
      start: caretEnd - rawToken.length,
      end: caretEnd,
      rawToken,
      calcResult
    };
  }

