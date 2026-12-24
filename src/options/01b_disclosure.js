  // Draft copy. Keep the two languages and the three equally weighted
  // actions together. Nothing on this screen saves until a choice is made.
  const disclosureCopy = {
    ru: {
      title: 'Настройте приватность T9',
      input: 'Для подсказок и исправлений T9 обрабатывает ввод, небольшой контекст редактора и выделенный текст в браузере. Словари и модель работают локально. Сайт видит введённый и принятый текст. Чувствительные поля распознаются не всегда. Отключайте T9 на конфиденциальных сайтах.',
      storage: 'В обоих режимах сохраняются локальные числовые показатели. Без автосохранения T9 не записывает новые слова, связки и тексты исправлений и не учится на отменах. С персонализацией T9 сохраняет эти данные в профиле для улучшения подсказок.',
      history: 'Смена режима и отзыв согласия не удаляют прежние записи. После запуска T9 может использовать их и в разрешённых приватных окнах. Удалить их можно в настройках. Копирование и экспорт выполняются отдельно. JSON не зашифрован.',
      page: 'Разрешить ограниченные видимые фрагменты страницы для контекстных подсказок',
      private: 'Разрешить обработку в приватных окнах без сохранения ввода, если разрешено браузером',
      basic: 'Начать без автоматического сохранения слов', personal: 'Начать с персонализацией',
      later: 'Не сейчас', revoke: 'Отозвать согласие', retry: 'Проверить ещё раз', settings: 'Открыть настройки и управление данными',
      pending: 'T9 на паузе до вашего выбора.', off: 'T9 на паузе. Вы можете вернуться позже.',
      active: 'Выбран режим без автосохранения слов.', learning: 'Выбрана персонализация.',
      limits: 'Действуют общий выключатель и ограничения сайтов.',
      busy: 'Проверяем выбор…', error: 'Не удалось подтвердить выбор. Проверьте состояние и повторите.',
      locked: 'Менять согласие можно только в обычном окне.'
    },
    en: {
      title: 'Choose your T9 privacy settings',
      input: 'For suggestions and corrections, T9 processes your typing, limited editor context and selected text in your browser. The dictionaries and model run locally. Sites see text you type or accept. Sensitive fields are not always recognized. Disable T9 on confidential sites.',
      storage: 'Both modes keep local numerical metrics. Without automatic storage, T9 does not record new words, word combinations or correction text, or learn from undo. Personalization saves these records in your browser profile to improve suggestions.',
      history: 'Changing modes or withdrawing consent keeps earlier records. Once active, T9 can use them even in private windows if you allow private processing. Delete them in settings. Copy and export are separate actions. JSON backups are not encrypted.',
      page: 'Allow limited visible page text for contextual suggestions',
      private: 'Allow processing in private windows without saving input, subject to browser permission',
      basic: 'Start without automatic word storage', personal: 'Start with personalization',
      later: 'Not now', revoke: 'Withdraw consent', retry: 'Check again', settings: 'Open settings and manage data',
      pending: 'T9 is paused until you choose.', off: 'T9 is paused. You can return later.',
      active: 'Automatic word storage is off.', learning: 'Personalization is selected.',
      limits: 'The main switch and site restrictions still apply.',
      busy: 'Checking your choice…', error: 'Could not confirm your choice. Check the current status and try again.',
      locked: 'Use a regular window to change consent.'
    }
  };

  function initDisclosure() {
    const panel = document.getElementById('disclosure');
    if (!panel) return;
    const field = name => document.getElementById('disclosure-' + name);
    const lang = field('lang');
    if (!lang) return;
    lang.value = /^ru/i.test(chrome.i18n?.getUILanguage?.() || 'ru') ? 'ru' : 'en';
    let state, busy = false, error = false, dirty = false;
    function render() {
      const t = disclosureCopy[lang.value] || disclosureCopy.ru;
      panel.lang = lang.value;
      for (const id of ['title','input','storage','history','page','private','basic','personal','settings','retry']) {
        field(id).textContent = t[id];
      }
      field('later').textContent = state?.active ? t.revoke : t.later;
      field('actions').disabled = busy || error || !state || state.readOnly;
      field('retry').hidden = !error;
      field('status').textContent = busy ? t.busy : error ? t.error : state?.readOnly ? t.locked :
        state?.active ? (state.mode === 'personal' ? t.learning : t.active) + ' ' + t.limits :
        state?.mode === 'later' ? t.off : t.pending;
    }
    function sync(mode) {
      if (busy) { dirty = true; return; }
      busy = true;
      render();
      const request = mode ? {
        type: 'T9_DISCLOSURE_CHOOSE', expected: state.expected, mode,
        page: field('context').checked, privateWindows: field('incognito').checked
      } : { type: 'T9_DISCLOSURE_STATE' };
      let done = false;
      const timer = setTimeout(() => finish(null), 15000);
      function finish(result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        busy = false;
        error = !result?.ok || typeof result.expected !== 'string' || (mode && mode !== result.mode);
        if (!error) {
          state = result;
          field('context').checked = state.page;
          field('incognito').checked = state.privateWindows;
        }
        render();
        const refresh = dirty && !error;
        dirty = false;
        if (refresh) sync();
      }
      try {
        chrome.runtime.sendMessage(request, res => finish(chrome.runtime.lastError ? null : res));
      } catch (_) { finish(null); }
    }
    lang.addEventListener('change', render);
    for (const mode of ['basic','personal','later']) {
      field(mode).addEventListener('click', () => sync(mode));
    }
    field('retry').addEventListener('click', () => sync());
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes.privacyDisclosureDecision || changes.privacyDisclosureCommit ||
          changes.storeOriginalWords)) sync();
    });
    sync();
  }
