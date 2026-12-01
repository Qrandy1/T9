$ErrorActionPreference = 'Stop'

$rootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$tempDir = Join-Path $rootDir 'temp'
$dataDir = Join-Path $rootDir 'data'

if (-not (Test-Path $tempDir)) { New-Item -ItemType Directory -Path $tempDir | Out-Null }
if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Path $dataDir | Out-Null }

$sources = @(
  @{
    Name = 'russian.txt'
    Url  = 'https://raw.githubusercontent.com/danakt/russian-words/master/russian.txt'
    Dest = (Join-Path $tempDir 'russian.txt')
  },
  @{
    Name = 'ru_full.txt'
    Url  = 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/ru/ru_full.txt'
    Dest = (Join-Path $tempDir 'ru_full.txt')
  },
  @{
    Name = 'words_alpha.txt'
    Url  = 'https://raw.githubusercontent.com/dwyl/english-words/master/words_alpha.txt'
    Dest = (Join-Path $tempDir 'words_alpha.txt')
  },
  @{
    Name = 'en_full.txt'
    Url  = 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_full.txt'
    Dest = (Join-Path $tempDir 'en_full.txt')
  }
)

Write-Host '[build_dicts] Downloading raw word lists into temp/...'
foreach ($src in $sources) {
  $existingLen = if (Test-Path $src.Dest) { (Get-Item $src.Dest).Length } else { 0 }
  if ($existingLen -le 0) {
    Write-Host "  -> Downloading $($src.Name)..."
    & curl.exe -sSL --fail --retry 3 --max-time 180 -o $src.Dest $src.Url
    if ($LASTEXITCODE -ne 0) {
      throw "curl failed for $($src.Name) with exit code $LASTEXITCODE"
    }
  } else {
    Write-Host "  -> Using cached $($src.Name) ($existingLen bytes)"
  }
}

$modernRuWords = @(
  'вайб', 'вайбовый', 'вайбить', 'кринж', 'кринжовый', 'кринжатина', 'рофл', 'рофлить',
  'чилить', 'чиллить', 'чилл', 'чил', 'фиксить', 'пофиксить', 'фикс', 'багфикс', 'хотфикс',
  'деплой', 'деплоить', 'задеплоить', 'пушить', 'запушить', 'коммит', 'коммитить', 'закоммитить',
  'рефакторинг', 'рефакторить', 'отрефакторить', 'мержить', 'смержить', 'бэкенд', 'фронтенд',
  'фуллстек', 'девопс', 'промпт', 'промптить', 'нейросеть', 'нейронка', 'чатбот', 'телега',
  'инста', 'инстаграм', 'тикток', 'тиктоки', 'рилс', 'рилсы', 'шортс', 'подкаст', 'подкастер',
  'стрим', 'стримить', 'постримить', 'стример', 'донат', 'донатить', 'задонатить', 'хайп',
  'хайпить', 'хайповый', 'хайпануть', 'флекс', 'флексить', 'шеймить', 'зашеймить', 'буллинг',
  'кибербуллинг', 'токсик', 'токсичный', 'токсичность', 'абьюз', 'абьюзер', 'газлайтинг',
  'осознанность', 'майндсет', 'кейс', 'инсайт', 'оффер', 'онбординг', 'оффбординг',
  'релокация', 'релоцироваться', 'удаленка', 'удалёнка', 'удаленщик', 'фриланс', 'фрилансер',
  'митап', 'хакатон', 'нетворкинг', 'агрегатор', 'маркетплейс', 'кэшбэк', 'кешбэк', 'крипта',
  'криптовалюта', 'блокчейн', 'токен', 'токены', 'майнить', 'майнинг', 'трейдинг', 'трейдер',
  'стартап', 'стартапер', 'питчинг', 'питч', 'вайфай', 'блютуз', 'скриншот', 'скринить',
  'отскринить', 'заскринить', 'скрин', 'войс', 'войсик', 'кружочек', 'стикер', 'стикерпак',
  'эмодзи', 'смайлик', 'гифка', 'мем', 'мемы', 'мемный', 'мемас', 'пранк', 'пранкер',
  'спойлер', 'спойлерить', 'заспойлерить', 'краш', 'крашиха', 'шипперить', 'фанфик', 'изи',
  'норм', 'нормис', 'имба', 'имбовый', 'жиза', 'жизненно', 'скуф', 'альтушка', 'тюбик',
  'масик', 'сигма', 'чечик', 'кэжуал', 'лук', 'аутфит', 'мерч', 'коллаба', 'коллаборация',
  'тимлид', 'техлид', 'джуниор', 'мидл', 'сеньор', 'созвон', 'созвониться', 'синк', 'дейлик',
  'ретроспектива', 'спринт', 'бэклог', 'таска', 'таски', 'тикет', 'ревью', 'кодревью',
  'апрув', 'апрувить', 'заапрувить', 'релиз', 'релизить', 'зарелизить', 'продакшн', 'прод',
  'стейджинг', 'сервак', 'сервер', 'сервисный', 'микросервис', 'контейнер', 'докер',
  'кубернетес', 'парсер', 'парсить', 'спарсить', 'апишка', 'эндопоинт', 'эндпоинт', 'вебхук',
  'кэшировать', 'кешировать', 'логировать', 'залогировать', 'логин', 'разлогиниться', 'залогиниться',
  'юзер', 'юзернейм', 'аккаунт', 'акк', 'бан', 'банить', 'забанить', 'разбанить', 'мут',
  'замутить', 'кикнуть', 'тег', 'тегать', 'тегнуть', 'упоминание', 'репост', 'репостнуть',
  'ретвит', 'лайк', 'лайкать', 'лайкнуть', 'дизлайк', 'подписка', 'отписка', 'коммент',
  'комментить', 'чекнуть', 'чекать', 'почекать', 'скипнуть', 'скипать', 'дропнуть', 'дроп',
  'абузить', 'фармить', 'гриндить', 'лутать', 'донатер', 'геймер', 'гейминг', 'киберспорт',
  'спидран', 'патч', 'нерфить', 'баффать', 'тиммейт', 'соло', 'дуо', 'сквад', 'лобби',
  'дискорд', 'зум', 'гугл', 'яндекс', 'ватсап', 'вотсап', 'вайбер', 'телеграм', 'гитхаб',
  'дедлайн', 'факап', 'прокрастинация', 'выгорание', 'ресурс', 'ресурсный', 'триггер',
  'триггерить', 'триггернуть', 'флешбэк', 'гештальт', 'инфоповод', 'инфоцыган', 'кликбейт',
  'фейк', 'фейковый', 'пруф', 'пруфы', 'контент', 'креатор', 'блогер', 'инфлюенсер',
  'амбассадор', 'подписота', 'охваты', 'вовлеченность', 'конверсия', 'лиды', 'таргет',
  'таргетолог', 'сеошник', 'эсэмэм', 'копирайт', 'копирайтер', 'дизайнер', 'моушн',
  'рендер', 'рендерить', 'отрендерить', 'исходник', 'пресет', 'плагин', 'аддон', 'расширение',
  'автокомплит', 'автокоррект', 'сниппет', 'сниппеты', 'биграмма', 'биграммы', 'хештег',
  'хэштег', 'сторис', 'хайлайт', 'пин', 'запинить', 'анпин', 'оффтоп', 'флуд', 'флудить',
  'спам', 'спамить', 'бот', 'боты', 'капча', 'тотал', 'респект', 'респектнуть', 'красава',
  'огонь', 'топчик', 'суперский', 'кайф', 'кайфовый', 'кайфовать', 'облом', 'трэш', 'треш',
  'трэшовый', 'хардкор', 'лайтово', 'лайтовый', 'чилловый', 'душнила', 'душнить', 'душный',
  'слив', 'слить', 'залить', 'качать', 'скачать', 'загрузить', 'поделиться', 'сохранить'
)

$essentialContractions = @(
  "don't", "can't", "won't", "didn't", "doesn't", "isn't", "aren't", "wasn't", "weren't",
  "haven't", "hasn't", "hadn't", "couldn't", "wouldn't", "shouldn't", "mustn't", "needn't",
  "it's", "that's", "there's", "here's", "what's", "who's", "where's", "when's", "why's", "how's",
  "i'm", "you're", "we're", "they're", "he's", "she's", "i've", "you've", "we've", "they've",
  "i'll", "you'll", "we'll", "they'll", "he'll", "she'll", "it'll",
  "i'd", "you'd", "we'd", "they'd", "he'd", "she'd", "let's", "o'clock", "y'all"
)

$blockedTyposRu = @(
  'здраствуйте', 'пожалуста', 'извените', 'сичас', 'вобще', 'девченки', 'придти', 'сдесь', 'симпотичный'
)

$blockedTyposEn = @(
  'teh', 'recieve', 'definately', 'occurence', 'acommodate', 'seperate', 'untill', 'beleive', 'becuase',
  'dont', 'didnt', 'doesnt', 'isnt', 'arent', 'wasnt', 'werent', 'havent', 'hasnt', 'hadnt',
  'couldnt', 'wouldnt', 'shouldnt', 'mustnt', 'youre', 'theyre', 'thats', 'whats', 'theres'
)

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;

public static class T9DictBuilder {
  private static readonly Regex Repeat3Re = new Regex(@"(.)\1\1", RegexOptions.Compiled);

  public static int BuildRussian(
    string morphPath,
    string freqPath,
    string outGzPath,
    string[] modernWords,
    string[] blockedTypos,
    int targetCount
  ) {
    var enc1251 = Encoding.GetEncoding(1251);
    var utf8 = new UTF8Encoding(false);
    var singleValid = new HashSet<string>(StringComparer.Ordinal) {
      "\u0430", "\u0431", "\u0432", "\u0436", "\u0438", "\u043a", "\u043e", "\u0441", "\u0443", "\u044f"
    };
    var blockedSet = new HashSet<string>(blockedTypos ?? Array.Empty<string>(), StringComparer.Ordinal);
    var strictRe = new Regex("^(?:[\u0430-\u044f\u0451]{2,}(?:-[\u0430-\u044f\u0451]{2,})*|[\u0430-\u044f\u0451]-(?:[\u0430-\u044f\u0451]{2,}))$", RegexOptions.Compiled);
    var noVowelRe = new Regex("^[^\u0430\u0435\u0451\u0438\u043e\u0443\u044b\u044d\u044e\u044f]+$", RegexOptions.Compiled);

    var morphSet = new HashSet<string>(StringComparer.Ordinal);
    var morphList = new List<string>(1600000);
    using (var sr = new StreamReader(morphPath, enc1251)) {
      string line;
      while ((line = sr.ReadLine()) != null) {
        string w = line.Trim().ToLowerInvariant();
        if (w.Length == 0 || w.Length > 32) continue;
        if ((w.Length == 1 && singleValid.Contains(w)) || strictRe.IsMatch(w)) {
          if (morphSet.Add(w)) morphList.Add(w);
        }
      }
    }
    Console.WriteLine("  -> Validated RU morphological forms: " + morphSet.Count);

    var dict = new Dictionary<string, long>(targetCount + 20000, StringComparer.Ordinal);
    int interCount = 0;
    int extraFreqCount = 0;
    using (var sr = new StreamReader(freqPath, utf8)) {
      string line;
      while ((line = sr.ReadLine()) != null) {
        int sp = line.LastIndexOf(' ');
        if (sp <= 0) continue;
        string w = line.Substring(0, sp).Trim().ToLowerInvariant();
        if (w.Length == 0 || w.Length > 32 || blockedSet.Contains(w)) continue;
        long freq;
        if (!long.TryParse(line.Substring(sp + 1).Trim(), out freq) || freq <= 0) continue;

        bool validSingle = (w.Length == 1 && singleValid.Contains(w));
        if (!validSingle && !strictRe.IsMatch(w)) continue;

        bool inMorph = morphSet.Contains(w);
        if (inMorph && freq >= 2) {
          long prev;
          if (!dict.TryGetValue(w, out prev)) {
            dict.Add(w, freq);
            interCount++;
          } else if (freq > prev) {
            dict[w] = freq;
          }
        } else if (!inMorph && freq >= 2500 && w.Length >= 3 && !Repeat3Re.IsMatch(w) && !noVowelRe.IsMatch(w)) {
          long prev;
          if (!dict.TryGetValue(w, out prev)) {
            dict.Add(w, freq);
            extraFreqCount++;
          } else if (freq > prev) {
            dict[w] = freq;
          }
        }
      }
    }
    Console.WriteLine("  -> RU morph intersection (freq>=2): " + interCount + ", high-freq modern (freq>=2500): " + extraFreqCount);

    int modernAdded = 0;
    if (modernWords != null) {
      foreach (string mw in modernWords) {
        if (string.IsNullOrEmpty(mw)) continue;
        string w = mw.Trim().ToLowerInvariant();
        long prev;
        if (!dict.TryGetValue(w, out prev)) {
          dict.Add(w, 4500);
          modernAdded++;
        } else if (prev < 4500) {
          dict[w] = 4500;
        }
      }
    }
    Console.WriteLine("  -> Modern Runet/IT words added: " + modernAdded);

    int needPad = targetCount - dict.Count;
    int padded = 0;
    if (needPad > 0) {
      var remaining = new List<string>(morphList.Count);
      for (int i = 0; i < morphList.Count; i++) {
        string mw = morphList[i];
        if (!dict.ContainsKey(mw) && mw.Length <= 22 && !blockedSet.Contains(mw)) {
          remaining.Add(mw);
        }
      }
      if (remaining.Count <= needPad) {
        for (int i = 0; i < remaining.Count; i++) {
          if (!dict.ContainsKey(remaining[i])) {
            dict.Add(remaining[i], 1);
            padded++;
          }
        }
      } else {
        double step = (double)remaining.Count / (double)needPad;
        for (int k = 0; k < needPad; k++) {
          int idx = (int)Math.Floor(k * step);
          if (idx >= remaining.Count) idx = remaining.Count - 1;
          string mw = remaining[idx];
          if (!dict.ContainsKey(mw)) {
            dict.Add(mw, 1);
            padded++;
          }
        }
      }
    }
    Console.WriteLine("  -> Padded clean morphological forms (freq=1): " + padded);
    return WriteSortedGz(dict, 0, outGzPath);
  }

  public static int BuildEnglish(
    string alphaPath,
    string freqPath,
    string outGzPath,
    string[] contractions,
    string[] blockedTypos,
    int targetCount
  ) {
    var utf8 = new UTF8Encoding(false);
    var blockedSet = new HashSet<string>(blockedTypos ?? Array.Empty<string>(), StringComparer.Ordinal);
    var alphaSet = new HashSet<string>(400000, StringComparer.Ordinal);
    using (var sr = new StreamReader(alphaPath, utf8)) {
      string line;
      while ((line = sr.ReadLine()) != null) {
        string w = line.Trim().ToLowerInvariant();
        if (w.Length > 0 && w.Length <= 28) alphaSet.Add(w);
      }
    }
    Console.WriteLine("  -> Clean English alpha lexicon: " + alphaSet.Count);

    var enRe = new Regex(@"^[a-z]+(?:'[a-z]+)?$", RegexOptions.Compiled);
    var noVowelRe = new Regex("^[^aeiouy]+$", RegexOptions.Compiled);
    var skipNoVowel = new HashSet<string>(StringComparer.Ordinal) { "nth", "hmm", "shh", "brr", "tsk" };

    var dict = new Dictionary<string, long>(targetCount + 10000, StringComparer.Ordinal);
    using (var sr = new StreamReader(freqPath, utf8)) {
      string line;
      while ((line = sr.ReadLine()) != null) {
        int sp = line.LastIndexOf(' ');
        if (sp <= 0) continue;
        string w = line.Substring(0, sp).Trim().ToLowerInvariant();
        if (w.Length == 0 || w.Length > 28 || blockedSet.Contains(w)) continue;
        long freq;
        if (!long.TryParse(line.Substring(sp + 1).Trim(), out freq) || freq <= 0) continue;

        if (w.Length == 1) {
          if (w != "a" && w != "i") continue;
        } else {
          if (!enRe.IsMatch(w) || Repeat3Re.IsMatch(w)) continue;
          if (w.Length >= 3 && noVowelRe.IsMatch(w) && !skipNoVowel.Contains(w)) continue;
          int ap = w.IndexOf('\'');
          if (ap > 0) {
            string stem = w.Substring(0, ap);
            if (!alphaSet.Contains(stem) && freq < 500) continue;
          } else {
            if (!alphaSet.Contains(w) && freq < 2500) continue;
          }
        }

        long prev;
        if (!dict.TryGetValue(w, out prev)) dict.Add(w, freq);
        else if (freq > prev) dict[w] = freq;
      }
    }

    if (contractions != null) {
      var brokenSplitStems = new HashSet<string>(StringComparer.Ordinal) {
        "didn", "doesn", "isn", "aren", "wasn", "weren", "haven", "hasn", "hadn",
        "couldn", "wouldn", "shouldn", "mustn", "needn", "ve", "ll", "d"
      };
      // Map OpenSubtitles tokenized stem frequencies (e.g. "don't" split into "don" + "t") to real contractions.
      var transferMap = new Dictionary<string, string>(StringComparer.Ordinal) {
        { "don't", "don" }, { "can't", "can" }, { "won't", "won" },
        { "didn't", "didn" }, { "doesn't", "doesn" }, { "isn't", "isn" },
        { "aren't", "aren" }, { "wasn't", "wasn" }, { "weren't", "weren" },
        { "haven't", "haven" }, { "hasn't", "hasn" }, { "hadn't", "hadn" },
        { "couldn't", "couldn" }, { "wouldn't", "wouldn" }, { "shouldn't", "shouldn" },
        { "mustn't", "mustn" }, { "needn't", "needn" }, { "it's", "it" },
        { "that's", "that" }, { "i'm", "i" }, { "you're", "you" }, { "they're", "they" }
      };
      foreach (string c in contractions) {
        if (string.IsNullOrEmpty(c)) continue;
        string w = c.Trim().ToLowerInvariant();
        long boost = 50000;
        string stemKey;
        long stemFreq;
        if (transferMap.TryGetValue(w, out stemKey) && dict.TryGetValue(stemKey, out stemFreq)) {
          if (stemKey == "don") {
            boost = Math.Max(boost, stemFreq);
            dict["don"] = Math.Min(stemFreq, 40000);
          } else if (brokenSplitStems.Contains(stemKey)) {
            boost = Math.Max(boost, stemFreq);
          } else {
            boost = Math.Max(boost, stemFreq / 2);
          }
        }
        long prev;
        if (!dict.TryGetValue(w, out prev)) dict.Add(w, boost);
        else if (prev < boost) dict[w] = boost;
      }
      foreach (string bs in brokenSplitStems) {
        dict.Remove(bs);
      }
    }

    return WriteSortedGz(dict, targetCount, outGzPath);
  }

  private static int WriteSortedGz(Dictionary<string, long> dict, int maxCount, string outPath) {
    var list = new List<KeyValuePair<string, long>>(dict);
    list.Sort((a, b) => {
      int c = b.Value.CompareTo(a.Value);
      return c != 0 ? c : StringComparer.Ordinal.Compare(a.Key, b.Key);
    });
    int limit = maxCount > 0 ? Math.Min(maxCount, list.Count) : list.Count;
    var utf8 = new UTF8Encoding(false);
    using (var fs = File.Create(outPath))
    using (var gz = new GZipStream(fs, CompressionMode.Compress))
    using (var sw = new StreamWriter(gz, utf8)) {
      sw.NewLine = "\n";
      for (int i = 0; i < limit; i++) {
        sw.Write(list[i].Key);
        sw.Write(' ');
        sw.Write(list[i].Value);
        sw.Write('\n');
      }
    }
    return limit;
  }
}
"@

$ruOutGz = Join-Path $dataDir 'ru_dict.txt.gz'
$enOutGz = Join-Path $dataDir 'en_dict.txt.gz'

Write-Host '[build_dicts] Building Russian dictionary (target ~450,000)...'
$finalRuCount = [T9DictBuilder]::BuildRussian(
  (Join-Path $tempDir 'russian.txt'),
  (Join-Path $tempDir 'ru_full.txt'),
  $ruOutGz,
  $modernRuWords,
  $blockedTyposRu,
  450000
)

Write-Host '[build_dicts] Building English dictionary (target 120,000)...'
$finalEnCount = [T9DictBuilder]::BuildEnglish(
  (Join-Path $tempDir 'words_alpha.txt'),
  (Join-Path $tempDir 'en_full.txt'),
  $enOutGz,
  $essentialContractions,
  $blockedTyposEn,
  120000
)

Write-Host '[build_dicts] Cleaning temp/ raw files and legacy 50k dictionaries...'
if (Test-Path $tempDir) { Remove-Item -Path $tempDir -Recurse -Force }
foreach ($oldFile in @('ru_50k.txt', 'en_50k.txt')) {
  $p = Join-Path $dataDir $oldFile
  if (Test-Path $p) { Remove-Item -Path $p -Force }
}

$ruSizeKB = [Math]::Round((Get-Item $ruOutGz).Length / 1024.0, 1)
$enSizeKB = [Math]::Round((Get-Item $enOutGz).Length / 1024.0, 1)
Write-Host ("[build_dicts] Done! ru_dict.txt.gz = {0} KB ({1} words), en_dict.txt.gz = {2} KB ({3} words)" -f $ruSizeKB, $finalRuCount, $enSizeKB, $finalEnCount)
