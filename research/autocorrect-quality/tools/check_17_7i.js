'use strict';

// Open diagnostics, separate from the benchmark and the H panel.
// Compare the production runtime from any checkout, with a clean profile.
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '../../..'));
const {createRuntimeEnv} = require(path.join(root, 'research/autocorrect-quality/benchmark'));
const groups = {
  reported: ['CMake', 'rustup', 'uvicorn', 'zsh', 'ngrok', 'код на шарпе', 'он в конфе', 'наш фронтендер'],
  libraries: 'numpy pandas scipy jax flask axios serde reqwest tokio lodash pygame boto3 polars express pydantic vite webpack nodemon libuv pandasql'.split(' '),
  languages: 'Rust Kotlin Dart Swift Julia Zig Nim Lua Erlang Elixir Scala Raku TypeScript OCaml Haskell Fortran Prolog Clojure PHP COBOL'.split(' '),
  frameworks: 'Django Flask Rails Symfony Angular Vue Svelte FastAPI Laravel React SolidJS Qt Next.js Remix Nuxt NestJS tornado gin rocket spring'.split(' '),
  commands: 'bash fish ksh csh ssh scp grep awk sed tar gzip rg fzf htop wget curl kubectl pipenv yarn pnpm npm psql clang cargo cmake podman tmux nvim ffmpeg rsync'.split(' '),
  models: 'GPT-4o Claude Llama Mistral Gemma Qwen DeepSeek Grok Gemini Codex ChatGPT Whisper Midjourney StableDiffusion DALL-E llama3 Mixtral Phi-4 BERT RoBERTa'.split(' '),
  programs: 'Zotero Obsidian Slack Signal Telegram Discord Blender Gimp Krita Inkscape KeePass VLC VSCode IntelliJ PyCharm XCode DBeaver WebStorm Firefox LibreOffice'.split(' '),
  informal: ['на бэке', 'в личке', 'в админке', 'на фронте', 'в джире', 'го в катку', 'в митинге', 'на созвоне',
    'в конфиге', 'пиши на расте', 'на го', 'у девопса', 'он бэкендер', 'опытный фулстекер', 'код на плюсах',
    'в видосе', 'на деплое', 'в дискорде', 'на релизе', 'после апдейта', 'скинь логи', 'это рофл', 'моя репа',
    'крутой стример', 'он тестировщик', 'в телеге', 'в ветке', 'в треде', 'в шараге', 'на демке'],
  typos: ['порверка|проверка', 'докумнет|документ', 'севрер|сервер', 'текксст|текст', 'рбаота|работа',
    'првоерить|проверить', 'пльзователь|пользователь', 'капустаа|капуста', 'сеогдня|сегодня', 'письом|письмо',
    'helo|hello', 'recieve|receive', 'wrold|world', 'definately|definitely', 'tommorow|tomorrow',
    'beacuse|because', 'langauge|language', 'HEllo|Hello', 'ПРивет|Привет', 'teh|the']
};

async function run() {
  const {send} = createRuntimeEnv(process.argv[3] || 'normal');
  if (!(await send({type: 'T9_STATS', waitSymSpell: true}))?.ok) throw Error('Initialization failed');
  for (const [group, items] of Object.entries(groups)) {
    let correct = 0, wrong = 0, skip = 0;
    for (const item of items) {
      const [phrase, expected] = item.split('|');
      const [word, prevWord = '', prev2Word = '', prev3Word = ''] = phrase.split(' ').reverse();
      const res = await send({type: 'T9_AUTOCORRECT', word, prevWord, prev2Word, prev3Word});
      if (!res?.ok) throw Error(phrase);
      if ((res.autocorrect || word) === (expected || word)) correct++;
      else {
        if (res.autocorrect) wrong++;
        else skip++;
        console.log(phrase, '→', res.autocorrect || '∅', res.reason || '');
      }
    }
    console.log(group, {correct, wrong, skip});
  }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
