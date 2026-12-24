#!/usr/bin/env node
'use strict';

/**
 * Бенчмарк качества предсказания длинных фраз RU/EN T9 (Top-1, Top-3, Top-5, MRR, latency).
 * Сравнивает качество подсказок при отключённом и включённом семантическом контексте
 * на реальных словарях, N-граммах и int8-эмбеддингах (data/embeddings.bin.gz).
 *
 * Запуск:
 *   node scripts/benchmark_predict.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EXTENSION_BASE, ADMIN_UI } = require('../tests/helpers/mock_sender');

const ROOT = path.resolve(__dirname, '..');

const CASES = [
  // === 1. RU: короткие префиксы (1–2 буквы) в тематических длинных фразах ===
  { group: 'ru_short_prefix', type: 'query', prefix: 'ак', prev2Word: 'быстро', prevWord: 'садится', topicWords: ['ноутбук', 'экран', 'разрядился', 'клавиатура'], expected: ['аккумулятор'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'эк', prev2Word: 'у', prevWord: 'ноутбука', topicWords: ['аккумулятор', 'клавиатура', 'зарядка', 'яркость'], expected: ['экран'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'кл', prev2Word: 'на', prevWord: 'ноутбуке', topicWords: ['экран', 'мышка', 'кнопки', 'работает'], expected: ['клавиатура', 'клавиатуре', 'клавиатуру'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ро', prev2Word: 'нужна', prevWord: 'свободная', topicWords: ['кабель', 'адаптер', 'зарядка', 'ноутбуком'], expected: ['розетка'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ба', prev2Word: 'упала', prevWord: 'на', topicWords: ['сервер', 'код', 'программа', 'ошибка'], expected: ['база', 'базе'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'пр', prev2Word: 'написать', prevWord: 'новую', topicWords: ['сервере', 'код', 'ошибка', 'система'], expected: ['программу', 'программа'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ош', prev2Word: 'возникла', prevWord: 'критическая', topicWords: ['сервер', 'код', 'система', 'программа'], expected: ['ошибка'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'си', prev2Word: 'нагружается', prevWord: 'вся', topicWords: ['сервер', 'база', 'программа', 'сеть'], expected: ['система'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'бр', prev2Word: 'открыть', prevWord: 'в', topicWords: ['сайт', 'страница', 'интернет', 'ссылка'], expected: ['браузере', 'браузер'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'па', prev2Word: 'ввести', prevWord: 'новый', topicWords: ['аккаунт', 'вход', 'логин', 'доступ'], expected: ['пароль'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ча', prev2Word: 'горячий', prevWord: 'свежий', topicWords: ['кофе', 'завтрак', 'кухня', 'сахар'], expected: ['чай'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ча', prev2Word: 'на', prevWord: 'столе', topicWords: ['кофе', 'утром', 'завтрак', 'кухня'], expected: ['чашка', 'чай', 'чашки'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'мо', prev2Word: 'добавить', prevWord: 'тёплое', topicWords: ['кофе', 'чашка', 'утром', 'завтрак'], expected: ['молоко'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'за', prev2Word: 'приготовить', prevWord: 'вкусный', topicWords: ['кофе', 'кухня', 'утром', 'хлеб'], expected: ['завтрак'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'та', prev2Word: 'поставить', prevWord: 'чистую', topicWords: ['кухня', 'обед', 'ложка', 'вилка'], expected: ['тарелку', 'тарелка'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'хл', prev2Word: 'купить', prevWord: 'свежий', topicWords: ['завтрак', 'масло', 'сыр', 'магазин'], expected: ['хлеб'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'би', prev2Word: 'нужно', prevWord: 'купить', topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'], expected: ['билет', 'билеты'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'че', prev2Word: 'собрать', prevWord: 'большой', topicWords: ['аэропорт', 'рейс', 'паспорт', 'отель'], expected: ['чемодан'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'па', prev2Word: 'проверить', prevWord: 'загран', topicWords: ['аэропорт', 'рейс', 'билет', 'виза'], expected: ['паспорт'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'от', prev2Word: 'забронировать', prevWord: 'хороший', topicWords: ['аэропорт', 'поездка', 'билет', 'чемодан'], expected: ['отель'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ре', prev2Word: 'задержали', prevWord: 'наш', topicWords: ['аэропорт', 'билет', 'самолет', 'посадка'], expected: ['рейс'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'по', prev2Word: 'успеть', prevWord: 'на', topicWords: ['вокзал', 'билет', 'станция', 'вагон'], expected: ['поезд'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'от', prev2Word: 'отправить', prevWord: 'подробный', topicWords: ['офис', 'проект', 'работа', 'задача'], expected: ['отчет', 'отчёт'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'вс', prev2Word: 'назначить', prevWord: 'рабочую', topicWords: ['офис', 'проект', 'команда', 'звонок'], expected: ['встречу', 'встреча'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'до', prev2Word: 'подписать', prevWord: 'новый', topicWords: ['компания', 'клиент', 'сделка', 'оплата'], expected: ['договор'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'сч', prev2Word: 'оплатить', prevWord: 'выставленный', topicWords: ['банк', 'оплата', 'сумма', 'договор'], expected: ['счет', 'счёт'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ка', prev2Word: 'оплатить', prevWord: 'банковской', topicWords: ['банк', 'счет', 'деньги', 'магазин'], expected: ['картой', 'карта'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'вр', prev2Word: 'записаться', prevWord: 'к', topicWords: ['больница', 'лечение', 'таблетки', 'анализы'], expected: ['врачу', 'врач'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ле', prev2Word: 'купить', prevWord: 'нужное', topicWords: ['аптека', 'врач', 'температура', 'болезнь'], expected: ['лекарство', 'лекарства'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'те', prev2Word: 'высокая', prevWord: 'поднялась', topicWords: ['врач', 'болезнь', 'лекарство', 'градусник'], expected: ['температура'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ма', prev2Word: 'поставить', prevWord: 'свою', topicWords: ['дорога', 'парковка', 'водитель', 'гараж'], expected: ['машину', 'машина'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'бе', prev2Word: 'залить', prevWord: 'полный', topicWords: ['машина', 'дорога', 'заправка', 'двигатель'], expected: ['бензин', 'бензина'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'кн', prev2Word: 'прочитать', prevWord: 'интересную', topicWords: ['автор', 'роман', 'страница', 'библиотека'], expected: ['книгу', 'книга'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'эк', prev2Word: 'сдать', prevWord: 'сложный', topicWords: ['университет', 'студент', 'лекция', 'диплом'], expected: ['экзамен'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'до', prev2Word: 'сильный', prevWord: 'пошёл', topicWords: ['погода', 'зонт', 'ветер', 'небо'], expected: ['дождь'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'хо', prev2Word: 'на', prevWord: 'улице', topicWords: ['зима', 'снег', 'мороз', 'куртка'], expected: ['холодно'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ги', prev2Word: 'играть', prevWord: 'на', topicWords: ['музыка', 'песня', 'концерт', 'аккорды'], expected: ['гитаре', 'гитара'] },
  { group: 'ru_short_prefix', type: 'query', prefix: 'ка', prev2Word: 'сделать', prevWord: 'красивое', topicWords: ['фото', 'снимок', 'объектив', 'портрет'], expected: ['кадр', 'качество'] },

  // === 2. EN: короткие префиксы (1–2 буквы) в тематических длинных фразах ===
  { group: 'en_short_prefix', type: 'query', prefix: 'ba', prev2Word: 'my', prevWord: 'laptop', topicWords: ['screen', 'charger', 'power', 'charging'], expected: ['battery'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'ch', prev2Word: 'forgot', prevWord: 'the', topicWords: ['laptop', 'battery', 'cable', 'power'], expected: ['charger', 'charge'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'ke', prev2Word: 'broken', prevWord: 'mechanical', topicWords: ['laptop', 'mouse', 'monitor', 'typing'], expected: ['keyboard'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'sc', prev2Word: 'cracked', prevWord: 'the', topicWords: ['laptop', 'battery', 'monitor', 'display'], expected: ['screen'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'da', prev2Word: 'deploy', prevWord: 'new', topicWords: ['server', 'cloud', 'software', 'backup'], expected: ['database', 'data'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'se', prev2Word: 'restart', prevWord: 'the', topicWords: ['deploy', 'database', 'network', 'cloud'], expected: ['server'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'ne', prev2Word: 'check', prevWord: 'the', topicWords: ['server', 'router', 'internet', 'connection'], expected: ['network'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'so', prev2Word: 'install', prevWord: 'the', topicWords: ['server', 'computer', 'update', 'code'], expected: ['software'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'co', prev2Word: 'review', prevWord: 'the', topicWords: ['software', 'server', 'function', 'bug'], expected: ['code'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'bu', prev2Word: 'fix', prevWord: 'this', topicWords: ['code', 'software', 'server', 'error'], expected: ['bug'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'br', prev2Word: 'morning', prevWord: 'hot', topicWords: ['coffee', 'kitchen', 'milk', 'toast'], expected: ['breakfast', 'bread'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'ki', prev2Word: 'clean', prevWord: 'the', topicWords: ['coffee', 'breakfast', 'cooking', 'dinner'], expected: ['kitchen'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'co', prev2Word: 'drink', prevWord: 'morning', topicWords: ['breakfast', 'cup', 'milk', 'sugar'], expected: ['coffee'] },
  { group: 'en_short_prefix', type: 'query', prefix: 're', prev2Word: 'follow', prevWord: 'the', topicWords: ['kitchen', 'cooking', 'dinner', 'cake'], expected: ['recipe'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'di', prev2Word: 'cook', prevWord: 'a', topicWords: ['kitchen', 'recipe', 'restaurant', 'salad'], expected: ['dinner'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'lu', prev2Word: 'pack', prevWord: 'your', topicWords: ['airport', 'flight', 'hotel', 'ticket'], expected: ['luggage'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'pa', prev2Word: 'bring', prevWord: 'your', topicWords: ['airport', 'flight', 'luggage', 'ticket'], expected: ['passport'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'ti', prev2Word: 'book', prevWord: 'a', topicWords: ['airport', 'flight', 'hotel', 'train'], expected: ['ticket'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'ho', prev2Word: 'book', prevWord: 'a', topicWords: ['airport', 'flight', 'luggage', 'vacation'], expected: ['hotel'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'fl', prev2Word: 'missed', prevWord: 'my', topicWords: ['airport', 'ticket', 'luggage', 'passport'], expected: ['flight'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'me', prev2Word: 'schedule', prevWord: 'a', topicWords: ['office', 'project', 'team', 'calendar'], expected: ['meeting'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'pr', prev2Word: 'finish', prevWord: 'the', topicWords: ['office', 'meeting', 'deadline', 'team'], expected: ['project'] },
  { group: 'en_short_prefix', type: 'query', prefix: 're', prev2Word: 'send', prevWord: 'the', topicWords: ['office', 'project', 'manager', 'weekly'], expected: ['report'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'co', prev2Word: 'sign', prevWord: 'the', topicWords: ['client', 'company', 'agreement', 'legal'], expected: ['contract'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'in', prev2Word: 'pay', prevWord: 'the', topicWords: ['bank', 'payment', 'client', 'account'], expected: ['invoice'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'do', prev2Word: 'visit', prevWord: 'the', topicWords: ['hospital', 'medicine', 'fever', 'nurse'], expected: ['doctor'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'ho', prev2Word: 'taken', prevWord: 'to', topicWords: ['doctor', 'medicine', 'emergency', 'ambulance'], expected: ['hospital'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'me', prev2Word: 'take', prevWord: 'this', topicWords: ['doctor', 'hospital', 'sick', 'pharmacy'], expected: ['medicine'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'en', prev2Word: 'check', prevWord: 'the', topicWords: ['car', 'driving', 'road', 'fuel'], expected: ['engine'] },
  { group: 'en_short_prefix', type: 'query', prefix: 'we', prev2Word: 'check', prevWord: 'the', topicWords: ['rain', 'sunny', 'forecast', 'cold'], expected: ['weather'] },

  // === 3. Next-Word: прогноз следующего слова с учётом смысла предложения ===
  { group: 'next_word', type: 'next', prev2Word: 'новый', prevWord: 'хороший', topicWords: ['кофе', 'завтрак', 'кухня', 'чашка'], expected: ['ресторан'] },
  { group: 'next_word', type: 'next', prev2Word: 'вышел', prevWord: 'хороший', topicWords: ['кино', 'актёр', 'режиссёр', 'сценарий'], expected: ['фильм'] },
  { group: 'next_word', type: 'next', prev2Word: 'на', prevWord: 'столе', topicWords: ['кофе', 'завтрак', 'кухня', 'тарелка'], expected: ['чашка', 'лежит', 'стоит'] },
  { group: 'next_word', type: 'next', prev2Word: 'нужен', prevWord: 'новый', topicWords: ['сервер', 'код', 'программа', 'компьютер'], expected: ['компьютер', 'сайт', 'проект'] },
  { group: 'next_word', type: 'next', prev2Word: 'нужно', prevWord: 'купить', topicWords: ['аэропорт', 'рейс', 'чемодан', 'поездка'], expected: ['билет', 'билеты'] },
  { group: 'next_word', type: 'next', prev2Word: 'нужно', prevWord: 'купить', topicWords: ['завтрак', 'молоко', 'магазин', 'масло'], expected: ['хлеб', 'продукты'] },
  { group: 'next_word', type: 'next', prev2Word: 'очень', prevWord: 'вкусный', topicWords: ['чашка', 'утром', 'кофе', 'сахар'], expected: ['кофе', 'чай', 'завтрак'] },
  { group: 'next_word', type: 'next', prev2Word: 'deploy', prevWord: 'new', topicWords: ['server', 'cloud', 'database', 'software'], expected: ['project', 'version', 'feature'] },
  { group: 'next_word', type: 'next', prev2Word: 'book', prevWord: 'new', topicWords: ['airport', 'flight', 'ticket', 'luggage'], expected: ['hotel', 'flight'] },
  { group: 'next_word', type: 'next', prev2Word: 'check', prevWord: 'your', topicWords: ['airport', 'flight', 'luggage', 'ticket'], expected: ['passport', 'bag', 'email'] },
  { group: 'next_word', type: 'next', prev2Word: 'drink', prevWord: 'hot', topicWords: ['morning', 'breakfast', 'kitchen', 'cup'], expected: ['coffee', 'tea'] },
  { group: 'next_word', type: 'next', prev2Word: 'write', prevWord: 'clean', topicWords: ['server', 'software', 'database', 'deploy'], expected: ['code'] },
  { group: 'next_word', type: 'next', prev2Word: 'schedule', prevWord: 'team', topicWords: ['office', 'project', 'calendar', 'manager'], expected: ['meeting'] },
  { group: 'next_word', type: 'next', prev2Word: 'need', prevWord: 'more', topicWords: ['battery', 'laptop', 'charger', 'cable'], expected: ['power', 'time'] },
  { group: 'next_word', type: 'next', prev2Word: 'open', prevWord: 'the', topicWords: ['laptop', 'browser', 'website', 'link'], expected: ['door', 'window', 'page', 'browser'] },
  { group: 'next_word', type: 'next', prev2Word: 'fix', prevWord: 'the', topicWords: ['server', 'code', 'software', 'error'], expected: ['problem', 'bug', 'issue'] },

  // === 4. Phrase Completion: 2-словные фразовые подсказки по контексту ===
  { group: 'phrase_completion', type: 'query', prefix: 'ко', prev2Word: '', prevWord: 'в', topicWords: ['неделя', 'месяц', 'понедельник', 'пятница'], expected: ['конце недели'] },
  { group: 'phrase_completion', type: 'query', prefix: 'ко', prev2Word: '', prevWord: 'в', topicWords: ['спор', 'итог', 'история', 'разговор'], expected: ['конце концов'] },
  { group: 'phrase_completion', type: 'query', prefix: 'ок', prev2Word: '', prevWord: 'после', topicWords: ['проект', 'офис', 'задача', 'совещание'], expected: ['окончания работы'] },
  { group: 'phrase_completion', type: 'query', prefix: 'б', prev2Word: '', prevWord: 'в', topicWords: ['завтра', 'сроки', 'неделя', 'планы'], expected: ['ближайшее время', 'ближайшие дни'] },
  { group: 'phrase_completion', type: 'query', prefix: 'вр', prev2Word: '', prevWord: 'доброго', topicWords: ['утро', 'письмо', 'коллеги', 'здравствуйте'], expected: ['времени суток'] },
  { group: 'phrase_completion', type: 'query', prefix: 'ап', prev2Word: '', prevWord: 'приятного', topicWords: ['завтрак', 'обед', 'кухня', 'еда'], expected: ['аппетита'] },
  { group: 'phrase_completion', type: 'query', prefix: 'ве', prev2Word: '', prevWord: 'приятного', topicWords: ['кино', 'фильм', 'отдых', 'вечеринка'], expected: ['вечера'] },
  { group: 'phrase_completion', type: 'query', prefix: 'дн', prev2Word: '', prevWord: 'хорошего', topicWords: ['утро', 'работа', 'кофе', 'настроение'], expected: ['дня и настроения'] },
  { group: 'phrase_completion', type: 'query', prefix: 'ра', prev2Word: '', prevWord: 'для', topicWords: ['проект', 'офис', 'алгоритм', 'задача'], expected: ['решения задачи', 'работы'] },
  { group: 'phrase_completion', type: 'query', prefix: 'ре', prev2Word: '', prevWord: 'для', topicWords: ['код', 'программа', 'ошибка', 'система'], expected: ['решения задачи'] },
  { group: 'phrase_completion', type: 'query', prefix: 'по', prev2Word: '', prevWord: 'без', topicWords: ['сервер', 'установка', 'запуск', 'система'], expected: ['проблем'] },
  { group: 'phrase_completion', type: 'query', prefix: 'св', prev2Word: '', prevWord: 'в', topicWords: ['письмо', 'работа', 'документ', 'перенос'], expected: ['связи с тем'] },
  { group: 'phrase_completion', type: 'query', prefix: 'ст', prev2Word: '', prevWord: 'в', topicWords: ['редактор', 'отчет', 'документ', 'работа'], expected: ['стадии', 'строке', 'статье'] },
  { group: 'phrase_completion', type: 'query', prefix: 'бл', prev2Word: '', prevWord: 'заранее', topicWords: ['ответ', 'письмо', 'помощь', 'вопрос'], expected: ['благодарю за ответ', 'благодарен за помощь'] },
  { group: 'phrase_completion', type: 'query', prefix: 'sp', prev2Word: '', prevWord: 'to', topicWords: ['office', 'manager', 'meeting', 'team'], expected: ['speak'] },
  { group: 'phrase_completion', type: 'query', prefix: 'co', prev2Word: '', prevWord: 'looking', topicWords: ['meeting', 'project', 'team', 'tomorrow'], expected: ['continue', 'collaborate', 'company'] },

  // === 5. Neutral Control: обычная повседневная речь RU/EN без узкой темы ===
  // RU short-prefix (12)
  { group: 'neutral_control', type: 'query', prefix: 'д', prev2Word: 'привет', prevWord: 'как', topicWords: ['сегодня', 'утром', 'нормально'], expected: ['дела'] },
  { group: 'neutral_control', type: 'query', prefix: 'ск', prev2Word: 'я', prevWord: 'хочу', topicWords: ['сейчас', 'тебе', 'очень'], expected: ['сказать'] },
  { group: 'neutral_control', type: 'query', prefix: 'го', prev2Word: 'в', prevWord: 'этом', topicWords: ['время', 'жизни', 'много'], expected: ['году'] },
  { group: 'neutral_control', type: 'query', prefix: 'де', prev2Word: 'на', prevWord: 'самом', topicWords: ['кстати', 'думаю', 'хорошо'], expected: ['деле'] },
  { group: 'neutral_control', type: 'query', prefix: 'по', prev2Word: 'спасибо', prevWord: 'за', topicWords: ['очень', 'всегда', 'приятно'], expected: ['помощь', 'поздравления', 'понимание', 'поддержку'] },
  { group: 'neutral_control', type: 'query', prefix: 'на', prev2Word: 'не', prevWord: 'могу', topicWords: ['сейчас', 'почему', 'бывает'], expected: ['найти'] },
  { group: 'neutral_control', type: 'query', prefix: 'бу', prev2Word: '', prevWord: 'сегодня', topicWords: ['день', 'время', 'потом'], expected: ['будет'] },
  { group: 'neutral_control', type: 'query', prefix: 'сд', prev2Word: '', prevWord: 'нужно', topicWords: ['быстро', 'потом', 'всё'], expected: ['сделать'] },
  { group: 'neutral_control', type: 'query', prefix: 'хо', prev2Word: '', prevWord: 'очень', topicWords: ['день', 'сегодня', 'думаю'], expected: ['хорошо', 'хочется'] },
  { group: 'neutral_control', type: 'query', prefix: 'ра', prev2Word: 'мы', prevWord: 'будем', topicWords: ['завтра', 'вместе', 'время'], expected: ['работать', 'рады'] },
  { group: 'neutral_control', type: 'query', prefix: 'по', prev2Word: 'до', prevWord: 'сих', topicWords: ['пока', 'еще', 'время'], expected: ['пор'] },
  { group: 'neutral_control', type: 'query', prefix: 'ес', prev2Word: 'у', prevWord: 'меня', topicWords: ['вопрос', 'время', 'мысль'], expected: ['есть'] },
  // EN short-prefix (12)
  { group: 'neutral_control', type: 'query', prefix: 'g', prev2Word: 'want', prevWord: 'to', topicWords: ['today', 'later', 'maybe'], expected: ['go', 'get'] },
  { group: 'neutral_control', type: 'query', prefix: 'm', prev2Word: 'you', prevWord: 'so', topicWords: ['thank', 'really', 'always'], expected: ['much'] },
  { group: 'neutral_control', type: 'query', prefix: 'to', prev2Word: 'see', prevWord: 'you', topicWords: ['later', 'soon', 'maybe'], expected: ['tomorrow', 'tonight', 'today'] },
  { group: 'neutral_control', type: 'query', prefix: 'gr', prev2Word: 'was', prevWord: 'a', topicWords: ['really', 'good', 'time'], expected: ['great'] },
  { group: 'neutral_control', type: 'query', prefix: 'ab', prev2Word: 'told', prevWord: 'me', topicWords: ['yesterday', 'something', 'really'], expected: ['about'] },
  { group: 'neutral_control', type: 'query', prefix: 'ta', prev2Word: 'need', prevWord: 'to', topicWords: ['today', 'later', 'soon'], expected: ['talk', 'take'] },
  { group: 'neutral_control', type: 'query', prefix: 'kn', prev2Word: 'did', prevWord: 'not', topicWords: ['really', 'actually', 'why'], expected: ['know'] },
  { group: 'neutral_control', type: 'query', prefix: 'im', prev2Word: 'is', prevWord: 'very', topicWords: ['really', 'thing', 'think'], expected: ['important'] },
  { group: 'neutral_control', type: 'query', prefix: 'kn', prev2Word: 'let', prevWord: 'me', topicWords: ['please', 'soon', 'later'], expected: ['know'] },
  { group: 'neutral_control', type: 'query', prefix: 'qu', prev2Word: 'have', prevWord: 'a', topicWords: ['quick', 'please', 'ask'], expected: ['question'] },
  { group: 'neutral_control', type: 'query', prefix: 'he', prev2Word: 'can', prevWord: 'you', topicWords: ['please', 'today', 'thanks'], expected: ['help'] },
  { group: 'neutral_control', type: 'query', prefix: 'mo', prev2Word: '', prevWord: 'good', topicWords: ['hello', 'today', 'everyone'], expected: ['morning'] },
  // RU/EN next-word (12)
  { group: 'neutral_control', type: 'next', prev2Word: '', prevWord: 'привет', topicWords: [], expected: ['как', 'что', 'ты'] },
  { group: 'neutral_control', type: 'next', prev2Word: '', prevWord: 'доброе', topicWords: ['сегодня', 'всем'], expected: ['утро'] },
  { group: 'neutral_control', type: 'next', prev2Word: 'на', prevWord: 'самом', topicWords: ['конечно', 'думаю'], expected: ['деле'] },
  { group: 'neutral_control', type: 'next', prev2Word: '', prevWord: 'как', topicWords: ['привет', 'давно'], expected: ['дела', 'ты', 'вы'] },
  { group: 'neutral_control', type: 'next', prev2Word: '', prevWord: 'спасибо', topicWords: ['очень', 'рад'], expected: ['за', 'большое'] },
  { group: 'neutral_control', type: 'next', prev2Word: '', prevWord: 'доброго', topicWords: ['всем', 'здравствуйте'], expected: ['времени суток'] },
  { group: 'neutral_control', type: 'next', prev2Word: '', prevWord: 'thank', topicWords: ['hello', 'much'], expected: ['you'] },
  { group: 'neutral_control', type: 'next', prev2Word: 'looking', prevWord: 'forward', topicWords: ['soon', 'again'], expected: ['to'] },
  { group: 'neutral_control', type: 'next', prev2Word: '', prevWord: 'good', topicWords: ['hello', 'everyone'], expected: ['morning', 'night', 'day', 'idea'] },
  { group: 'neutral_control', type: 'next', prev2Word: 'have', prevWord: 'a', topicWords: ['thanks', 'bye'], expected: ['nice', 'good', 'great'] },
  { group: 'neutral_control', type: 'next', prev2Word: 'i', prevWord: 'want', topicWords: ['really', 'now'], expected: ['to'] },
  { group: 'neutral_control', type: 'next', prev2Word: '', prevWord: 'see', topicWords: ['later', 'bye'], expected: ['you'] },

  // === 6. RU Case Inflection: строгий контроль точной падежно-родовой формы (без подстраховки И.п.) ===
  { group: 'ru_case_inflection', type: 'query', prefix: 'пр', prev2Word: 'написать', prevWord: 'новую', topicWords: ['сервере', 'код', 'ошибка', 'система'], expected: ['программу'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'та', prev2Word: 'поставить', prevWord: 'чистую', topicWords: ['кухня', 'обед', 'ложка', 'вилка'], expected: ['тарелку'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ка', prev2Word: 'оплатить', prevWord: 'банковской', topicWords: ['банк', 'счет', 'деньги', 'магазин'], expected: ['картой', 'карточкой'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'вр', prev2Word: 'записаться', prevWord: 'к', topicWords: ['больница', 'лечение', 'таблетки', 'анализы'], expected: ['врачу'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'вс', prev2Word: 'назначить', prevWord: 'рабочую', topicWords: ['офис', 'проект', 'команда', 'звонок'], expected: ['встречу'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'би', prev2Word: 'купить', prevWord: 'пять', topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'], expected: ['билетов'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ча', prev2Word: 'принести', prevWord: 'две', topicWords: ['кофе', 'завтрак', 'кухня', 'блюдце'], expected: ['чашки'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ст', prev2Word: 'лежит', prevWord: 'на', topicWords: ['кухня', 'завтрак', 'чашка', 'тарелка'], expected: ['столе'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ст', prev2Word: 'поставить', prevWord: 'на', topicWords: ['кухня', 'завтрак', 'чашка', 'тарелка'], expected: ['стол'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'кн', prev2Word: 'прочитать', prevWord: 'интересную', topicWords: ['автор', 'роман', 'страница', 'библиотека'], expected: ['книгу'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ма', prev2Word: 'поставить', prevWord: 'свою', topicWords: ['дорога', 'парковка', 'водитель', 'гараж'], expected: ['машину'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ги', prev2Word: 'играть', prevWord: 'на', topicWords: ['музыка', 'песня', 'концерт', 'аккорды'], expected: ['гитаре'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'бр', prev2Word: 'открыть', prevWord: 'в', topicWords: ['сайт', 'страница', 'интернет', 'ссылка'], expected: ['браузере'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'кл', prev2Word: 'работать', prevWord: 'на', topicWords: ['ноутбук', 'экран', 'мышка', 'кнопки'], expected: ['клавиатуре'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ро', prev2Word: 'нужна', prevWord: 'свободная', topicWords: ['кабель', 'адаптер', 'зарядка', 'ноутбуком'], expected: ['розетка'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ча', prev2Word: 'выпить', prevWord: 'свежую', topicWords: ['кофе', 'завтрак', 'кухня', 'блюдце'], expected: ['чашку'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'вр', prev2Word: 'позвонить', prevWord: 'знакомому', topicWords: ['больница', 'лечение', 'рецепт', 'анализы'], expected: ['врачу'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'до', prev2Word: 'подписать', prevWord: 'без', topicWords: ['компания', 'клиент', 'сделка', 'оплата'], expected: ['договора'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'пр', prev2Word: 'доволен', prevWord: 'новой', topicWords: ['сервер', 'код', 'компьютер', 'система'], expected: ['программой'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'от', prev2Word: 'работать', prevWord: 'над', topicWords: ['офис', 'проект', 'задача', 'таблица'], expected: ['отчётом', 'отчетом'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'го', prev2Word: 'успеть', prevWord: 'в', topicWords: ['время', 'календарь', 'план', 'зима'], expected: ['год'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'го', prev2Word: 'жить', prevWord: 'в', topicWords: ['дом', 'квартира', 'улица', 'страна'], expected: ['городе'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'кн', prev2Word: 'взять', prevWord: 'три', topicWords: ['автор', 'роман', 'библиотека', 'страница'], expected: ['книги'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'пр', prev2Word: 'удалить', prevWord: 'старые', topicWords: ['компьютер', 'сервер', 'система', 'файл'], expected: ['программы'] },
  { group: 'ru_case_inflection', type: 'next', prev2Word: 'поставить', prevWord: 'чистую', topicWords: ['кухня', 'обед', 'ложка', 'вилка'], expected: ['тарелку', 'чашку', 'посуду'] },
  { group: 'ru_case_inflection', type: 'next', prev2Word: 'оплатить', prevWord: 'банковской', topicWords: ['банк', 'счет', 'деньги', 'магазин'], expected: ['картой', 'карточкой'] },
  { group: 'ru_case_inflection', type: 'next', prev2Word: 'записаться', prevWord: 'к', topicWords: ['больница', 'лечение', 'таблетки', 'анализы'], expected: ['врачу', 'доктору'] },
  { group: 'ru_case_inflection', type: 'next', prev2Word: 'купить', prevWord: 'пять', topicWords: ['аэропорт', 'рейс', 'чемодан', 'отель'], expected: ['билетов'] },
  // Склонение прилагательных после предлогов (inflectRuAdjToSlot)
  { group: 'ru_case_inflection', type: 'query', prefix: 'но', prev2Word: 'жить', prevWord: 'в', topicWords: ['новый', 'дом', 'квартира', 'район'], expected: ['новом', 'новой', 'новых'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'бо', prev2Word: 'жить', prevWord: 'в', topicWords: ['большой', 'город', 'дом', 'улица'], expected: ['большом', 'большой', 'большом городе'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ли', prev2Word: 'работать', prevWord: 'без', topicWords: ['лишний', 'вопрос', 'проблема', 'шум'], expected: ['лишних', 'лишних вопросов'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'хо', prev2Word: 'работать', prevWord: 'с', topicWords: ['хороший', 'команда', 'проект', 'настроение'], expected: ['хорошим', 'хорошей'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'но', prev2Word: 'перейти', prevWord: 'к', topicWords: ['новый', 'проект', 'этап', 'задача'], expected: ['новому', 'новым', 'новой'] },
  // Согласование подлежащего со сказуемым (прошедшее время / краткое причастие / краткое прилагательное)
  { group: 'ru_case_inflection', type: 'query', prefix: 'поех', prev2Word: '', prevWord: 'машина', topicWords: ['дорога', 'город', 'быстро', 'водитель'], expected: ['поехала'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'откр', prev2Word: '', prevWord: 'окно', topicWords: ['комната', 'улица', 'воздух', 'дом'], expected: ['открыто'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'вып', prev2Word: '', prevWord: 'задача', topicWords: ['проект', 'срок', 'работа', 'команда'], expected: ['выполнена'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'приш', prev2Word: '', prevWord: 'письмо', topicWords: ['почта', 'адрес', 'ответ', 'клиент'], expected: ['пришло'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'гот', prev2Word: '', prevWord: 'документы', topicWords: ['подпись', 'офис', 'договор', 'папка'], expected: ['готовы'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'уп', prev2Word: '', prevWord: 'сервер', topicWords: ['ошибка', 'база', 'сеть', 'перезагрузка'], expected: ['упал'] },
  // Глубокий skip-3/4 контекст и согласование через запятую (который/которая/которое/которые)
  { group: 'ru_case_inflection', type: 'query', prefix: 'ст', prev3Word: 'лежит', prev2Word: 'прямо', prevWord: 'на', topicWords: ['кухня', 'завтрак', 'чашка', 'тарелка'], expected: ['столе'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'пр', prev3Word: 'написать', prev2Word: 'очень', prevWord: 'длинную', topicWords: ['сервере', 'код', 'ошибка', 'система'], expected: ['программу'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'ка', prev3Word: 'оплатить', prev2Word: 'новой', prevWord: 'банковской', topicWords: ['банк', 'счет', 'деньги', 'магазин'], expected: ['картой', 'карточкой'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'кот', prev2Word: '', prevWord: '', prevPunct: ',', prevClauseWord: 'машина', topicWords: ['дорога', 'город'], expected: ['которая'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'кот', prev2Word: '', prevWord: '', prevPunct: ',', prevClauseWord: 'письмо', topicWords: ['почта', 'ответ'], expected: ['которое'] },
  { group: 'ru_case_inflection', type: 'query', prefix: 'кот', prev2Word: '', prevWord: '', prevPunct: ',', prevClauseWord: 'документы', topicWords: ['офис', 'договор'], expected: ['которые'] },

  // === EXTENDED (одноимённые с validation группы, отдельно от DEV Mirror) ===
  // 1. ext_code_switch (10): смена языка RU->EN и EN->RU на границе слова (из stage-17-typos 9b5b7fa)
  ...[
    ['я уже отправил', 'pull', ['код', 'request', 'ветка']],
    ['перед релизом обнови наш', 'server', ['логи', 'запросы', 'database']],
    ['нам снова перенесли общий', 'deadline', ['проект', 'сроки', 'релиз']],
    ['после тестов отправь на', 'review', ['задача', 'изменения']],
    ['завтра перед созвоном пришлю', 'link', ['встреча', 'zoom', 'календарь']],
    ['по итогам встречи please check', 'отчёт', ['данные', 'таблица', 'продажи'], ['отчёт', 'отчет']],
    ['насчёт поездки let me know', 'когда', ['билеты', 'вылет', 'время']],
    ['по задаче первый pull request', 'готов', ['код', 'тесты', 'ревью']],
    ['для нашей встречи please', 'пришли', ['материалы', 'почта', 'повестка']],
    ['я обновил дизайн please', 'проверь', ['макет', 'кнопки', 'цвет']]
  ].map(([context, target, topicWords, expectedList]) => {
    const leftContext = context.split(' ');
    return {
      group: 'ext_code_switch', part: 'extended', type: 'query',
      prefix: target.slice(0, 2), expected: expectedList || [target], topicWords, leftContext,
      prevWord: leftContext[leftContext.length - 1], prev2Word: leftContext[leftContext.length - 2]
    };
  }),

  // 2. ext_typos (8): одна перестановка или соседняя клавиша в 5-буквенном префиксе (из 9b5b7fa)
  { group: 'ext_typos', part: 'extended', type: 'query', prefix: 'докму', prev2Word: 'пришли', prevWord: 'мне', topicWords: ['подпись', 'договор'], expected: ['документы'] },
  { group: 'ext_typos', part: 'extended', type: 'query', prefix: 'всрте', prev2Word: 'перенести', prevWord: 'нашу', topicWords: ['завтра', 'офис'], expected: ['встречу'] },
  { group: 'ext_typos', part: 'extended', type: 'query', prefix: 'почмн', prev2Word: 'надо', prevWord: 'быстро', topicWords: ['машина', 'ремонт'], expected: ['починить'] },
  { group: 'ext_typos', part: 'extended', type: 'query', prefix: 'рачпи', prev2Word: 'посмотри', prevWord: 'новое', topicWords: ['поезда', 'вокзал'], expected: ['расписание'] },
  { group: 'ext_typos', part: 'extended', type: 'query', prefix: 'mesas', prev2Word: 'send', prevWord: 'a', topicWords: ['phone', 'chat'], expected: ['message'] },
  { group: 'ext_typos', part: 'extended', type: 'query', prefix: 'proej', prev2Word: 'finish', prevWord: 'the', topicWords: ['deadline', 'team'], expected: ['project'] },
  { group: 'ext_typos', part: 'extended', type: 'query', prefix: 'tompr', prev2Word: 'see', prevWord: 'you', topicWords: ['morning', 'office'], expected: ['tomorrow'] },
  { group: 'ext_typos', part: 'extended', type: 'query', prefix: 'wewth', prev2Word: 'check', prevWord: 'the', topicWords: ['rain', 'forecast'], expected: ['weather'] },

  // 3. ext_long_chat (8): длинный многорепликовый левый контекст (6–12 слов) + тема
  ...[
    ['мы уже обсудили задачу на созвоне и решили обновить новый', 'ре', 'релиз', ['проект', 'сроки', 'тесты', 'билд']],
    ['вчера команда провела ревью кода и попросила поправить критичную', 'ош', 'ошибку', ['сервер', 'логи', 'баг', 'тесты']],
    ['я заехал в магазин за продуктами но забыл купить свежий', 'хл', 'хлеб', ['молоко', 'сыр', 'ужин', 'кухня']],
    ['поездка на выходные подтверждена и нам осталось забронировать удобный', 'от', 'отель', ['билеты', 'поезд', 'город', 'номер']],
    ['we reviewed all the slides together and need to update the', 'fi', 'final', ['report', 'presentation', 'client', 'meeting']],
    ['the build passed on staging so we can safely start the', 'de', 'deploy', ['server', 'release', 'logs', 'production']],
    ['thanks for sharing the notes please send me the updated', 'sc', 'schedule', ['meeting', 'calendar', 'team', 'tomorrow']],
    ['our laptop battery died during the call so I need the', 'ch', 'charger', ['laptop', 'power', 'cable', 'office']]
  ].map(([context, prefix, target, topicWords]) => {
    const leftContext = context.split(' ');
    return {
      group: 'ext_long_chat', part: 'extended', type: 'query',
      prefix, expected: [target], topicWords, leftContext,
      prevWord: leftContext[leftContext.length - 1], prev2Word: leftContext[leftContext.length - 2]
    };
  }),

  // 4. ext_mid_edit (8): правка в середине предложения (тема из левого и правого окна)
  ...[
    ['я отправлю обновлённый', 'до', 'договор', ['подпись', 'клиент', 'неделя', 'сделка']],
    ['завтра мы планируем провести', 'вс', 'встречу', ['команда', 'офис', 'проект', 'обсудить']],
    ['нужно проверить состояние нашего', 'се', 'сервера', ['логи', 'ошибка', 'перезагрузка', 'база']],
    ['она купила билеты на', 'по', 'поезд', ['вокзал', 'москва', 'отправление', 'выходные']],
    ['please review the updated', 'co', 'code', ['repository', 'tests', 'bug', 'branch']],
    ['before the meeting add a', 'sh', 'short', ['summary', 'notes', 'document', 'team']],
    ['we need to pay the', 'in', 'invoice', ['client', 'contract', 'friday', 'account']],
    ['check the network and restart the', 'da', 'database', ['server', 'error', 'backup', 'logs']]
  ].map(([context, prefix, target, topicWords]) => {
    const leftContext = context.split(' ');
    return {
      group: 'ext_mid_edit', part: 'extended', type: 'query',
      prefix, expected: [target], topicWords, topicOrigin: 'left_right_window', leftContext,
      prevWord: leftContext[leftContext.length - 1], prev2Word: leftContext[leftContext.length - 2]
    };
  })
];

const MIRROR_CASES = CASES.filter((tc) => tc.part !== 'extended');

function createEnv() {
  const storageData = {
    ...require(path.join(ROOT, 'tests/helpers/disclosure')).accepted(),
    enabled: true,
    learningEnabled: true,
    yoMode: 'force',
    hyphenSupport: true,
    bigramSuggestions: true,
    semanticRerank: true,
    showSuggestions: true,
    maxSuggestions: 5
  };
  const listeners = [];
  const chrome = {
    runtime: {
      lastError: null,
      getURL: (rel) => rel === '' ? EXTENSION_BASE : path.join(ROOT, rel),
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onInstalled: { addListener() {} }
    },
    storage: {
      local: {
        get(defaults, cb) {
          const out = { ...defaults, ...storageData };
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) {
          Object.assign(storageData, items);
          if (cb) cb();
          return Promise.resolve();
        }
      },
      onChanged: { addListener() {} }
    }
  };

  const sandbox = {
    console, setTimeout, clearTimeout, performance: globalThis.performance, URL,
    Date, Math, Map, Set, RegExp, Array, Object, JSON, Promise, Number, String, Boolean, Error,
    Float64Array, Int32Array, Uint8Array, Blob, Response, DecompressionStream,
    chrome,
    fetch(p) {
      const buf = fs.readFileSync(p);
      return Promise.resolve({
        ok: true,
        body: new Blob([buf]).stream(),
        arrayBuffer: () => Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
        text: () => Promise.resolve(buf.toString('utf8')),
        json: () => Promise.resolve(JSON.parse(buf.toString('utf8')))
      });
    },
    importScripts(...files) {
      for (const f of files) {
        vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of ['languages.js', 'settings.js', 'engine.js', 'background.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }

  function send(msg, sender = {}) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (resp) => {
        if (done) return;
        done = true;
        resolve(resp);
      };
      let handled = false;
      for (const fn of listeners) {
        if (fn(require(path.join(ROOT, 'tests/helpers/disclosure')).editorMessage(storageData, msg), sender, finish) === true) handled = true;
      }
      if (!handled && !done) reject(new Error('Unhandled message ' + msg.type));
    });
  }

  return { send, ctx };
}

function findBestRank(suggestions, expectedList) {
  if (!Array.isArray(suggestions) || suggestions.length === 0) return -1;
  let best = -1;
  for (let i = 0; i < suggestions.length; i += 1) {
    const s = String(suggestions[i]).toLowerCase();
    for (const exp of expectedList) {
      if (s === exp.toLowerCase()) {
        const rank = i + 1;
        if (best === -1 || rank < best) best = rank;
      }
    }
  }
  return best;
}

function clearRuntimeCaches(ctx) {
  if (!ctx) return;
  vm.runInContext(
    `queryCache.clear();
     if (typeof neuralLm !== "undefined" && neuralLm && typeof T9_ENGINE.clearNeuralContextCache === "function") {
       T9_ENGINE.clearNeuralContextCache(neuralLm);
       if ((neuralLm.ctxCache && neuralLm.ctxCache.size !== 0) || (neuralLm.kvCache && neuralLm.kvCache.size !== 0)) {
         throw new Error("Neural context/KV caches were not cleared");
       }
     }`,
    ctx
  );
}

function getPredictInputKey(tc) {
  return JSON.stringify([
    tc.type || 'query',
    tc.prefix || '',
    tc.prev4Word || '',
    tc.prev3Word || '',
    tc.prev2Word || '',
    tc.prevWord || '',
    Array.isArray(tc.leftContext) ? tc.leftContext : null,
    tc.prevPunct || '',
    tc.prevClauseWord || '',
    Boolean(tc.isBOS),
    Array.isArray(tc.topicWords) ? tc.topicWords : []
  ]);
}

function analyzeDatasetComposition(casesList, defaultTopicOrigin) {
  const list = Array.isArray(casesList) ? casesList : [];
  const seenKeys = new Set();
  let multiExpected = 0;
  let withTopics = 0;
  const topicOrigins = Object.create(null);
  for (const tc of list) {
    seenKeys.add(getPredictInputKey(tc));
    if (Array.isArray(tc.expected) && tc.expected.length > 1) multiExpected += 1;
    const hasTopics = Array.isArray(tc.topicWords) && tc.topicWords.length > 0;
    if (hasTopics) {
      withTopics += 1;
      const origin = tc.topicOrigin || (tc.group === 'ext_mid_edit' ? 'left_right_window' : defaultTopicOrigin || 'unknown');
      topicOrigins[origin] = (topicOrigins[origin] || 0) + 1;
    } else {
      topicOrigins.none = (topicOrigins.none || 0) + 1;
    }
  }
  return {
    total: list.length,
    uniqueInputs: seenKeys.size,
    duplicateInputs: list.length - seenKeys.size,
    multiExpected,
    multiExpectedPct: pctNum(multiExpected, list.length),
    withTopics,
    withTopicsPct: pctNum(withTopics, list.length),
    topicOrigins
  };
}

function loadPredictDataset(filePath, label) {
  const abs = path.isAbsolute(filePath) ? filePath : path.join(ROOT, filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Predict dataset file not found: ${abs}`);
  }
  const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
  return {
    label: label || data.split || path.basename(abs),
    meta: data,
    cases: Array.isArray(data.cases) ? data.cases : []
  };
}

function loadHoldoutPredict() {
  return loadPredictDataset(path.join(ROOT, 'scripts', 'holdout', 'predict.json'), 'VALIDATION (former holdout)');
}

function loadReleaseTestPredict() {
  return loadPredictDataset(path.join(ROOT, 'scripts', 'release_test', 'predict.json'), 'RELEASE_TEST (closed)');
}

function makeEmptyPredictBucket(part) {
  return {
    part: part || 'mirror',
    count: 0,
    top1: 0,
    top3: 0,
    top5: 0,
    mrrSum: 0,
    primaryTop1: 0,
    primaryMrrSum: 0,
    msSum: 0,
    composeTriggered: 0,
    composeFirstTokenTop1: 0,
    composeFullPhraseTop1: 0,
    composeChangedFirstWord: 0
  };
}

function percentileFromSorted(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = Math.min(sortedArr.length - 1, Math.max(0, Math.ceil(sortedArr.length * p) - 1));
  return sortedArr[idx];
}

async function runMode(send, ctx, modeOrOpts, casesList, extraOpts) {
  clearRuntimeCaches(ctx);
  const list = Array.isArray(casesList) ? casesList : CASES;
  const opts = extraOpts || {};
  const isObjMode = modeOrOpts && typeof modeOrOpts === 'object';
  const semanticRerank = isObjMode ? Boolean(modeOrOpts.semanticRerank) : Boolean(modeOrOpts);
  const neuralRerank = isObjMode
    ? (modeOrOpts.neuralRerank !== undefined ? Boolean(modeOrOpts.neuralRerank) : semanticRerank)
    : (opts.neuralRerank !== undefined ? Boolean(opts.neuralRerank) : semanticRerank);
  const ghostCompose = isObjMode ? Boolean(modeOrOpts.ghostCompose) : Boolean(opts.ghostCompose);
  const disabledScorers = opts.disabledScorers;
  const nowMs = opts.nowMs;

  const byGroup = Object.create(null);
  const byPart = {
    mirror: makeEmptyPredictBucket('mirror'),
    extended: makeEmptyPredictBucket('extended')
  };
  const total = makeEmptyPredictBucket('all');
  const dedupTotal = makeEmptyPredictBucket('dedup');
  const seenInputKeys = new Set();
  const latencies = [];
  let apiErrors = 0;

  for (const tc of list) {
    const part = tc.part === 'extended' ? 'extended' : 'mirror';
    if (!byGroup[tc.group]) {
      byGroup[tc.group] = makeEmptyPredictBucket(part);
    }
    const g = byGroup[tc.group];
    const pBucket = byPart[part];
    const inputKey = getPredictInputKey(tc);
    const isUniqueInput = !seenInputKeys.has(inputKey);
    if (isUniqueInput) seenInputKeys.add(inputKey);

    const t0 = performance.now();
    const res =
      tc.type === 'next'
        ? await send({
            type: 'T9_NEXT_WORD',
            prevWord: tc.prevWord,
            prev2Word: tc.prev2Word || '',
            prev3Word: tc.prev3Word || '',
            prev4Word: tc.prev4Word || '',
            leftContext: tc.leftContext,
            prevPunct: tc.prevPunct || '',
            prevClauseWord: tc.prevClauseWord || '',
            isBOS: Boolean(tc.isBOS),
            topicWords: tc.topicWords || [],
            semanticRerank,
            neuralRerank,
            ghostCompose,
            nowMs,
            disabledScorers,
            limit: 5
          })
        : await send({
            type: 'T9_QUERY',
            prefix: tc.prefix,
            prevWord: tc.prevWord || '',
            prev2Word: tc.prev2Word || '',
            prev3Word: tc.prev3Word || '',
            prev4Word: tc.prev4Word || '',
            leftContext: tc.leftContext,
            prevPunct: tc.prevPunct || '',
            prevClauseWord: tc.prevClauseWord || '',
            isBOS: Boolean(tc.isBOS),
            topicWords: tc.topicWords || [],
            semanticRerank,
            neuralRerank,
            ghostCompose,
            nowMs,
            disabledScorers,
            limit: 5
          });
    const elapsed = performance.now() - t0;
    latencies.push(elapsed);

    if (!res || res.ok !== true || !Array.isArray(res.suggestions)) {
      apiErrors += 1;
    }

    const suggestions = res && res.ok === true && Array.isArray(res.suggestions) ? res.suggestions : [];
    const rank = findBestRank(suggestions, tc.expected);
    const primaryRank = findBestRank(suggestions, Array.isArray(tc.expected) ? tc.expected.slice(0, 1) : []);

    // Моделирование Ghost Compose отображения (07_suggestions_and_actions.js): разделяем первый токен и полную фразу
    let displayedTop1 = suggestions.length > 0 ? String(suggestions[0]) : '';
    let composeTriggered = false;
    let composeChangedFirstWord = false;
    if (
      ghostCompose &&
      res &&
      res.ok === true &&
      res.composePhrase &&
      displayedTop1 &&
      displayedTop1.indexOf(' ') === -1
    ) {
      const phrase = String(res.composePhrase);
      const validPrefix =
        tc.type === 'next' ||
        !tc.prefix ||
        phrase.toLowerCase().startsWith(String(tc.prefix).toLowerCase());
      if (validPrefix) {
        composeTriggered = true;
        const origFirst = displayedTop1.toLowerCase();
        const compFirst = phrase.split(/\s+/)[0].toLowerCase();
        if (origFirst !== compFirst) composeChangedFirstWord = true;
        displayedTop1 = phrase;
      }
    }
    const displayedFirstTok = displayedTop1 ? displayedTop1.split(/\s+/)[0].toLowerCase() : '';
    const expectedLower = (Array.isArray(tc.expected) ? tc.expected : []).map((e) => String(e).toLowerCase());
    const expectedFirstTokens = expectedLower.map((e) => e.split(/\s+/)[0]);
    const composeFirstHit = Boolean(displayedFirstTok && expectedFirstTokens.includes(displayedFirstTok));
    const composeFullHit = Boolean(displayedTop1 && expectedLower.includes(displayedTop1.toLowerCase()));

    const targets = isUniqueInput ? [g, pBucket, total, dedupTotal] : [g, pBucket, total];
    for (const bucket of targets) {
      bucket.count += 1;
      bucket.msSum += elapsed;
      if (rank === 1) bucket.top1 += 1;
      if (rank > 0 && rank <= 3) bucket.top3 += 1;
      if (rank > 0 && rank <= 5) bucket.top5 += 1;
      if (rank > 0) bucket.mrrSum += 1 / rank;
      if (primaryRank === 1) bucket.primaryTop1 += 1;
      if (primaryRank > 0) bucket.primaryMrrSum += 1 / primaryRank;
      if (composeTriggered) bucket.composeTriggered += 1;
      if (composeChangedFirstWord) bucket.composeChangedFirstWord += 1;
      if (composeFirstHit) bucket.composeFirstTokenTop1 += 1;
      if (composeFullHit) bucket.composeFullPhraseTop1 += 1;
    }
  }

  latencies.sort((a, b) => a - b);
  return {
    byGroup,
    byPart,
    total,
    dedupTotal,
    apiErrors,
    p50Ms: percentileFromSorted(latencies, 0.5),
    p95Ms: percentileFromSorted(latencies, 0.95)
  };
}

function pctNum(n, d) {
  return (n / Math.max(1, d)) * 100;
}

function fmtPct(n, d) {
  return `${pctNum(n, d).toFixed(1)}%`;
}

function printPredictTable(title, groupKeys, baseByGroup, semByGroup, baseTotal, semTotal) {
  if (title) console.log(title);
  console.log('Группа             |  N  | Top-1 (base->sem)   | Top-3 (base->sem)   | Top-5 (base->sem)   | MRR (base->sem)  | Avg ms');
  console.log('-------------------+-----+---------------------+---------------------+---------------------+------------------+-------');
  for (const grp of groupKeys) {
    const b = baseByGroup[grp];
    const s = semByGroup[grp];
    const bMrr = (b.mrrSum / Math.max(1, b.count)).toFixed(3);
    const sMrr = (s.mrrSum / Math.max(1, s.count)).toFixed(3);
    console.log(
      `${grp.padEnd(18)} | ${String(s.count).padStart(3)} | ` +
        `${fmtPct(b.top1, b.count).padStart(6)} -> ${fmtPct(s.top1, s.count).padEnd(9)} | ` +
        `${fmtPct(b.top3, b.count).padStart(6)} -> ${fmtPct(s.top3, s.count).padEnd(9)} | ` +
        `${fmtPct(b.top5, b.count).padStart(6)} -> ${fmtPct(s.top5, s.count).padEnd(9)} | ` +
        `${bMrr} -> ${sMrr.padEnd(9)} | ${(s.msSum / Math.max(1, s.count)).toFixed(3)}`
    );
  }
  const bMrr = baseTotal.mrrSum / Math.max(1, baseTotal.count);
  const sMrr = semTotal.mrrSum / Math.max(1, semTotal.count);
  const avgMs = semTotal.msSum / Math.max(1, semTotal.count);
  console.log('-------------------+-----+---------------------+---------------------+---------------------+------------------+-------');
  console.log(
    `${'TOTAL'.padEnd(18)} | ${String(semTotal.count).padStart(3)} | ` +
      `${fmtPct(baseTotal.top1, baseTotal.count).padStart(6)} -> ${fmtPct(semTotal.top1, semTotal.count).padEnd(9)} | ` +
      `${fmtPct(baseTotal.top3, baseTotal.count).padStart(6)} -> ${fmtPct(semTotal.top3, semTotal.count).padEnd(9)} | ` +
      `${fmtPct(baseTotal.top5, baseTotal.count).padStart(6)} -> ${fmtPct(semTotal.top5, semTotal.count).padEnd(9)} | ` +
      `${bMrr.toFixed(3)} -> ${sMrr.toFixed(3).padEnd(9)} | ${avgMs.toFixed(3)}`
  );
}

async function main() {
  const argv = process.argv.slice(2);
  const isValidation = argv.includes('--holdout') || argv.includes('--validation');
  const isReleaseTest = argv.includes('--release-test');
  const customArg = argv.find((a) => a.startsWith('--dataset='));
  const withGap = argv.includes('--gap');
  const withChannels = argv.includes('--channels');

  let dataset;
  let splitKind = 'dev';
  if (customArg) {
    splitKind = 'external';
    dataset = loadPredictDataset(customArg.slice('--dataset='.length));
  } else if (isReleaseTest) {
    splitKind = 'release_test';
    dataset = loadReleaseTestPredict();
  } else if (isValidation) {
    splitKind = 'validation';
    dataset = loadHoldoutPredict();
  } else {
    dataset = { label: 'DEV', meta: null, cases: CASES };
  }
  const cases = dataset.cases;
  const isExternal = splitKind !== 'dev';
  const defaultTopicOrigin = isExternal ? 'external_document' : 'manual_curated';
  const comp = analyzeDatasetComposition(cases, defaultTopicOrigin);

  const { send, ctx } = createEnv();
  const stats = await send({ type: 'T9_STATS', waitSymSpell: true }, ADMIN_UI);
  const neuralInfo = stats.neuralVocabSize
    ? `, нейро: ${stats.neuralVocabSize} слов (RU: ${stats.neuralRuCount}, EN: ${stats.neuralEnCount}, dim=${stats.neuralDim})`
    : '';
  const modeTag = isExternal ? `${dataset.label} (aggregates only)` : 'DEV';
  console.log(
    `[Predict Benchmark | ${modeTag}] Слов: ${stats.totalWords}, векторов: ${stats.semanticVectorsCount} (RU: ${stats.semanticRuVectors}, EN: ${stats.semanticEnVectors})${neuralInfo}, кейсов: ${cases.length}`
  );
  console.log(
    `[Dataset Profile] уникальных входов: ${comp.uniqueInputs}/${comp.total}, ` +
      `альт. ответов (>1): ${comp.multiExpected}/${comp.total} (${comp.multiExpectedPct.toFixed(1)}%), ` +
      `с темой: ${comp.withTopics}/${comp.total} (${comp.withTopicsPct.toFixed(1)}%), ` +
      `источник тем: ${JSON.stringify(comp.topicOrigins)}\n`
  );

  // Прогрев JIT перед замером latency
  const warmupList = [
    ...CASES.slice(0, 10),
    ...CASES.filter((c) => c.type === 'next' && c.prevWord === 'clean').slice(0, 1),
    ...CASES.filter((c) => c.type === 'next' && c.prevWord === 'купить').slice(0, 1),
    ...CASES.filter((c) => c.type === 'next').slice(0, 2)
  ];
  for (let i = 0; i < warmupList.length; i += 1) {
    const wc = warmupList[i];
    await send({
      type: wc.type === 'next' ? 'T9_NEXT_WORD' : 'T9_QUERY',
      prefix: wc.prefix || 'п',
      prevWord: wc.prevWord || '',
      prev2Word: wc.prev2Word || '',
      topicWords: wc.topicWords || [],
      semanticRerank: wc.type === 'next' ? true : i % 2 === 1,
      limit: 5
    });
  }

  const base = await runMode(send, ctx, { semanticRerank: false, neuralRerank: false }, cases);
  const sem = await runMode(send, ctx, { semanticRerank: true, neuralRerank: true }, cases);
  const composeEval = await runMode(send, ctx, { semanticRerank: true, neuralRerank: true, ghostCompose: true }, cases);

  if (isExternal) {
    const mirrorGroups = Object.keys(sem.byGroup).filter((g) => sem.byGroup[g].part === 'mirror');
    const extendedGroups = Object.keys(sem.byGroup).filter((g) => sem.byGroup[g].part === 'extended');
    if (mirrorGroups.length > 0) {
      printPredictTable('=== MIRROR (одноимённые с dev группы) ===', mirrorGroups, base.byGroup, sem.byGroup, base.byPart.mirror, sem.byPart.mirror);
      console.log('');
    }
    if (extendedGroups.length > 0) {
      printPredictTable('=== EXTENDED (расширенные сложные сценарии, отдельно от dev-разрыва) ===', extendedGroups, base.byGroup, sem.byGroup, base.byPart.extended, sem.byPart.extended);
    }

    const bt = base.total;
    const st = sem.total;
    const bMrr = bt.mrrSum / Math.max(1, bt.count);
    const sMrr = st.mrrSum / Math.max(1, st.count);
    const avgMs = st.msSum / Math.max(1, st.count);
    const deltaTop1 = pctNum(st.top1, st.count) - pctNum(bt.top1, bt.count);
    const deltaMrr = sMrr - bMrr;
    console.log(
      `\n[${dataset.label} OVERALL] Top-1 ${fmtPct(bt.top1, bt.count)} -> ${fmtPct(st.top1, st.count)} (${deltaTop1 >= 0 ? '+' : ''}${deltaTop1.toFixed(1)} п.п.), ` +
        `MRR ${bMrr.toFixed(3)} -> ${sMrr.toFixed(3)} (${deltaMrr >= 0 ? '+' : ''}${deltaMrr.toFixed(3)}), ` +
        `avg=${avgMs.toFixed(3)} мс (p50=${sem.p50Ms.toFixed(3)}, p95=${sem.p95Ms.toFixed(3)})`
    );
    console.log(
      `[D2 Controls] Dedup (${sem.dedupTotal.count}): Top-1 ${fmtPct(sem.dedupTotal.top1, sem.dedupTotal.count)}, MRR ${(sem.dedupTotal.mrrSum / Math.max(1, sem.dedupTotal.count)).toFixed(3)} | ` +
        `Primary-only Top-1: ${fmtPct(st.primaryTop1, st.count)} | ` +
        `Ghost Compose: triggered=${composeEval.total.composeTriggered}/${composeEval.total.count}, first-token Top-1=${fmtPct(composeEval.total.composeFirstTokenTop1, composeEval.total.count)}, full-phrase Top-1=${fmtPct(composeEval.total.composeFullPhraseTop1, composeEval.total.count)} | ` +
        `API errors=${base.apiErrors + sem.apiErrors + composeEval.apiErrors}`
    );

    if (withChannels) {
      const semOnly = await runMode(send, ctx, { semanticRerank: true, neuralRerank: false }, cases);
      const neuralOnly = await runMode(send, ctx, { semanticRerank: false, neuralRerank: true }, cases);
      console.log('\n=== Раздельные каналы при одинаковом контексте ===');
      for (const [lbl, r] of [
        ['none       ', base],
        ['sem only   ', semOnly],
        ['neural only', neuralOnly],
        ['sem+neural ', sem]
      ]) {
        console.log(
          `  ${lbl}: Top-1 ${fmtPct(r.total.top1, r.total.count)} (${r.total.top1}/${r.total.count}), Top-3 ${fmtPct(r.total.top3, r.total.count)}, MRR ${(r.total.mrrSum / Math.max(1, r.total.count)).toFixed(3)}`
        );
      }
    }

    if (withGap && mirrorGroups.length > 0) {
      const mirrorDev = CASES.filter((tc) => mirrorGroups.includes(tc.group));
      const devSem = await runMode(send, ctx, { semanticRerank: true, neuralRerank: true }, mirrorDev);
      console.log('\n=== Индикатор переобучения (dev - validation, ТОЛЬКО зеркальная часть) ===');
      console.log('Группа             | Dev Top-1 | Val Top-1     | Разрыв (dev-val)     | Dev MRR | Val MRR');
      console.log('-------------------+-----------+---------------+----------------------+---------+------------');
      for (const grp of mirrorGroups) {
        const ds = devSem.byGroup[grp];
        const hs = sem.byGroup[grp];
        if (!ds || !hs) continue;
        const d1 = pctNum(ds.top1, ds.count);
        const h1 = pctNum(hs.top1, hs.count);
        const gap = d1 - h1;
        const dMrr = ds.mrrSum / Math.max(1, ds.count);
        const hMrr = hs.mrrSum / Math.max(1, hs.count);
        const warn = gap > 5 ? ' [! >5 п.п.]' : '';
        console.log(
          `${grp.padEnd(18)} | ${d1.toFixed(1).padStart(8)}% | ${h1.toFixed(1).padStart(12)}% | ` +
            `${(gap >= 0 ? '+' : '') + gap.toFixed(1)} п.п.${warn}`.padEnd(20) +
            ` | ${dMrr.toFixed(3).padStart(7)} | ${hMrr.toFixed(3).padStart(11)}`
        );
      }
      const dTot1 = pctNum(devSem.total.top1, devSem.total.count);
      const hTot1 = pctNum(sem.byPart.mirror.top1, sem.byPart.mirror.count);
      const totGap = dTot1 - hTot1;
      const dTotMrr = devSem.total.mrrSum / Math.max(1, devSem.total.count);
      const hTotMrr = sem.byPart.mirror.mrrSum / Math.max(1, sem.byPart.mirror.count);
      console.log('-------------------+-----------+---------------+----------------------+---------+------------');
      console.log(
        `${'MIRROR TOTAL'.padEnd(18)} | ${dTot1.toFixed(1).padStart(8)}% | ${hTot1.toFixed(1).padStart(12)}% | ` +
          `${(totGap >= 0 ? '+' : '') + totGap.toFixed(1)} п.п.${totGap > 5 ? ' [! >5 п.п.]' : ''}`.padEnd(20) +
          ` | ${dTotMrr.toFixed(3).padStart(7)} | ${hTotMrr.toFixed(3).padStart(11)}`
      );

      if (extendedGroups.length > 0) {
        const extDev = CASES.filter((tc) => tc.part === 'extended' && extendedGroups.includes(tc.group));
        if (extDev.length > 0) {
          const devExtSem = await runMode(send, ctx, { semanticRerank: true, neuralRerank: true }, extDev);
          console.log('\n=== Сопоставление EXTENDED-групп (dev vs validation) ===');
          console.log('Группа             | Dev Top-1 | Val Top-1     | Разрыв (dev-val)     | Dev MRR | Val MRR');
          console.log('-------------------+-----------+---------------+----------------------+---------+------------');
          for (const grp of extendedGroups) {
            const ds = devExtSem.byGroup[grp];
            const hs = sem.byGroup[grp];
            if (!ds || !hs) continue;
            const d1 = pctNum(ds.top1, ds.count);
            const h1 = pctNum(hs.top1, hs.count);
            const gap = d1 - h1;
            const dMrr = ds.mrrSum / Math.max(1, ds.count);
            const hMrr = hs.mrrSum / Math.max(1, hs.count);
            console.log(
              `${grp.padEnd(18)} | ${d1.toFixed(1).padStart(8)}% | ${h1.toFixed(1).padStart(12)}% | ` +
                `${(gap >= 0 ? '+' : '') + gap.toFixed(1)} п.п.`.padEnd(20) +
                ` | ${dMrr.toFixed(3).padStart(7)} | ${hMrr.toFixed(3).padStart(11)}`
            );
          }
          const de1 = pctNum(devExtSem.total.top1, devExtSem.total.count);
          const ve1 = pctNum(sem.byPart.extended.top1, sem.byPart.extended.count);
          const eGap = de1 - ve1;
          console.log('-------------------+-----------+---------------+----------------------+---------+------------');
          console.log(
            `${'EXTENDED TOTAL'.padEnd(18)} | ${de1.toFixed(1).padStart(8)}% | ${ve1.toFixed(1).padStart(12)}% | ` +
              `${(eGap >= 0 ? '+' : '') + eGap.toFixed(1)} п.п.`.padEnd(20) +
              ` | ${(devExtSem.total.mrrSum / Math.max(1, devExtSem.total.count)).toFixed(3).padStart(7)} | ${(sem.byPart.extended.mrrSum / Math.max(1, sem.byPart.extended.count)).toFixed(3).padStart(11)}`
          );
        }
      }
    }

    if (base.apiErrors + sem.apiErrors + composeEval.apiErrors > 0 || sMrr < bMrr || avgMs >= 5.0) {
      process.exitCode = 1;
    }
    return;
  }

  const devMirrorGroups = Object.keys(sem.byGroup).filter((g) => sem.byGroup[g].part === 'mirror');
  const devExtendedGroups = Object.keys(sem.byGroup).filter((g) => sem.byGroup[g].part === 'extended');
  if (devExtendedGroups.length > 0) {
    printPredictTable('=== DEV MIRROR (сопоставимо с базовым бейзлайном 181 кейс) ===', devMirrorGroups, base.byGroup, sem.byGroup, base.byPart.mirror, sem.byPart.mirror);
    console.log('');
    printPredictTable('=== DEV EXTENDED (расширенные сложные сценарии) ===', devExtendedGroups, base.byGroup, sem.byGroup, base.byPart.extended, sem.byPart.extended);
    const bm = base.byPart.mirror;
    const sm = sem.byPart.mirror;
    console.log(
      `\n[DEV MIRROR] Top-1 ${fmtPct(bm.top1, bm.count)} -> ${fmtPct(sm.top1, sm.count)} ` +
        `(${(pctNum(sm.top1, sm.count) - pctNum(bm.top1, bm.count)).toFixed(1)} п.п.), ` +
        `MRR ${(bm.mrrSum / bm.count).toFixed(3)} -> ${(sm.mrrSum / sm.count).toFixed(3)}`
    );
  } else {
    printPredictTable('', Object.keys(sem.byGroup), base.byGroup, sem.byGroup, base.total, sem.total);
  }

  const bt = base.total;
  const st = sem.total;
  const bMrr = bt.mrrSum / bt.count;
  const sMrr = st.mrrSum / st.count;
  const avgMs = st.msSum / st.count;
  const deltaTop1 = ((st.top1 - bt.top1) / st.count) * 100;
  const deltaTop3 = ((st.top3 - bt.top3) / st.count) * 100;
  const deltaTop5 = ((st.top5 - bt.top5) / st.count) * 100;
  const deltaMrr = sMrr - bMrr;
  const devMirBase = base.byPart.mirror;
  const devMirSem = sem.byPart.mirror;
  if (devExtendedGroups.length > 0 && devMirSem.count > 0) {
    console.log(
      `[DEV OVERALL] Top-1 ${fmtPct(bt.top1, bt.count)} -> ${fmtPct(st.top1, st.count)}, MRR ${bMrr.toFixed(3)} -> ${sMrr.toFixed(3)}, ` +
        `Mirror Top-1 ${fmtPct(devMirSem.top1, devMirSem.count)} (base ${fmtPct(devMirBase.top1, devMirBase.count)})`
    );
  }
  console.log(
    `\nПрирост семантики+нейро: Top-1 ${deltaTop1 >= 0 ? '+' : ''}${deltaTop1.toFixed(1)} п.п., ` +
      `Top-3 ${deltaTop3 >= 0 ? '+' : ''}${deltaTop3.toFixed(1)} п.п., ` +
      `Top-5 ${deltaTop5 >= 0 ? '+' : ''}${deltaTop5.toFixed(1)} п.п., ` +
      `MRR ${deltaMrr >= 0 ? '+' : ''}${deltaMrr.toFixed(3)}, ` +
      `avg=${avgMs.toFixed(3)} мс (p50=${sem.p50Ms.toFixed(3)}, p95=${sem.p95Ms.toFixed(3)})`
  );
  console.log(
    `Срезы D2: Dedup (${sem.dedupTotal.count} уник.): Top-1 ${fmtPct(sem.dedupTotal.top1, sem.dedupTotal.count)}, MRR ${(sem.dedupTotal.mrrSum / Math.max(1, sem.dedupTotal.count)).toFixed(3)} | ` +
      `Primary-only Top-1: ${fmtPct(st.primaryTop1, st.count)} | ` +
      `Ghost Compose: triggered=${composeEval.total.composeTriggered}/${composeEval.total.count}, first-token Top-1=${fmtPct(composeEval.total.composeFirstTokenTop1, composeEval.total.count)}, full-phrase Top-1=${fmtPct(composeEval.total.composeFullPhraseTop1, composeEval.total.count)} | ` +
      `API errors=${base.apiErrors + sem.apiErrors + composeEval.apiErrors}`
  );

  if (withChannels) {
    const semOnly = await runMode(send, ctx, { semanticRerank: true, neuralRerank: false }, cases);
    const neuralOnly = await runMode(send, ctx, { semanticRerank: false, neuralRerank: true }, cases);
    console.log('\n=== Раздельные каналы при одинаковом контексте ===');
    for (const [lbl, r] of [
      ['none       ', base],
      ['sem only   ', semOnly],
      ['neural only', neuralOnly],
      ['sem+neural ', sem]
    ]) {
      console.log(
        `  ${lbl}: Top-1 ${fmtPct(r.total.top1, r.total.count)} (${r.total.top1}/${r.total.count}), Top-3 ${fmtPct(r.total.top3, r.total.count)}, MRR ${(r.total.mrrSum / Math.max(1, r.total.count)).toFixed(3)}`
      );
    }
  }

  const neutralBase = base.byGroup.neutral_control;
  const neutralSem = sem.byGroup.neutral_control;
  const neutralBaseMrr = neutralBase ? neutralBase.mrrSum / neutralBase.count : 0;
  const neutralSemMrr = neutralSem ? neutralSem.mrrSum / neutralSem.count : 0;
  if (neutralBase && neutralSem) {
    const nDelta = neutralSemMrr - neutralBaseMrr;
    console.log(
      `Анти-регрессия neutral_control: MRR ${neutralBaseMrr.toFixed(3)} -> ${neutralSemMrr.toFixed(3)} (${nDelta >= 0 ? '+' : ''}${nDelta.toFixed(3)})`
    );
  }

  if (
    base.apiErrors + sem.apiErrors + composeEval.apiErrors > 0 ||
    sMrr < bMrr ||
    avgMs >= 5.0 ||
    (neutralBase && neutralSem && neutralSemMrr < neutralBaseMrr - 0.01)
  ) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('PREDICT BENCHMARK ERROR:', err);
    process.exitCode = 1;
  });
}

module.exports = {
  CASES,
  MIRROR_CASES,
  createEnv,
  clearRuntimeCaches,
  getPredictInputKey,
  analyzeDatasetComposition,
  runMode,
  findBestRank,
  loadPredictDataset,
  loadHoldoutPredict,
  loadReleaseTestPredict,
  pctNum
};
