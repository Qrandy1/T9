#!/usr/bin/env python3
"""
Оффлайн-генератор компактного бинарного морфопакета русской падежно-морфологической системы
(data/ru_morph.bin.gz, формат T9RM v1).

Использует pymorphy3 (только на этапе сборки; в рантайме расширения 0 зависимостей),
пересекает леммы со словарём data/ru_dict.txt.gz, data/modern_dict.json и data/embeddings.bin.gz,
дедуплицирует парадигмы склонения существительных, извлекает признаки прилагательных/причастий
и таблицу глагольного/предикативного управления.

Запуск:
  python scripts/build_ru_morph.py
"""

import gzip
import json
import os
import re
import struct
import time

import pymorphy3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, 'data')
RU_DICT_PATH = os.path.join(DATA_DIR, 'ru_dict.txt.gz')
MODERN_DICT_PATH = os.path.join(DATA_DIR, 'modern_dict.json')
NEURAL_LM_PATH = os.path.join(DATA_DIR, 'neural_lm.bin.gz')
EMBEDDINGS_PATH = os.path.join(DATA_DIR, 'embeddings.bin.gz')
OUT_PATH = os.path.join(DATA_DIR, 'ru_morph.bin.gz')

MAGIC = b'T9RM'
VERSION = 1
MAX_GZ_BYTES = 245 * 1024

RU_WORD_RE = re.compile(r'^[а-яё]+(?:-[а-яё]+)*$')

# Битовые маски падежей (6 бит)
CASE_NOM = 1
CASE_GEN = 2
CASE_DAT = 4
CASE_ACC = 8
CASE_INS = 16
CASE_PRE = 32

CASE_IDX_NONE = 0
CASE_IDX_NOM = 1
CASE_IDX_GEN = 2
CASE_IDX_DAT = 3
CASE_IDX_ACC = 4
CASE_IDX_INS = 5
CASE_IDX_PRE = 6

# Род (биты 0..2) и число (биты 3..4 для nomAgreement)
GENDER_M = 1
GENDER_F = 2
GENDER_N = 4
GENDER_ALL = 7

NUM_SG = 1
NUM_PL = 2
NUM_ALL = 3

# Флаги глаголов в primaryAndFlags (биты 3..7)
FLAG_MOTION_ACC = 8
FLAG_STATIC_LOC = 16
FLAG_INS_PREP = 32
FLAG_INF_TRIGGER = 64
FLAG_REFL_ONLY = 128

# Маска допустимых окончаний глагольных основ
END_INF = 1
END_PAST = 2
END_PRES1 = 4
END_PRES23 = 8
END_IMP = 16

END_GROUPS = {
    END_INF: [
        'ться', 'тись', 'чься', 'ать', 'ять', 'еть', 'ить', 'ыть', 'уть', 'оть', 'ти', 'чь',
    ],
    END_PAST: [
        'лась', 'лось', 'лись', 'лся', 'ла', 'ло', 'ли', 'л',
    ],
    END_PRES1: [
        'усь', 'юсь', 'у', 'ю',
    ],
    END_PRES23: [
        'ешься', 'ется', 'емся', 'етесь', 'утся', 'ются',
        'ишься', 'ится', 'имся', 'итесь', 'атся', 'ятся',
        'ешь', 'ет', 'ем', 'ете', 'ут', 'ют',
        'ишь', 'ит', 'им', 'ите', 'ат', 'ят',
    ],
    END_IMP: [
        'йтесь', 'йся', 'итесь', 'ись', 'йте', 'ите', 'й', 'и',
    ],
}

ALL_END_SUFFIXES = []
for _bit, _sufs in END_GROUPS.items():
    for _suf in _sufs:
        _core = _suf[:-2] if _suf.endswith(('ся', 'сь')) else _suf
        ALL_END_SUFFIXES.append((_bit, _core, _suf.endswith(('ся', 'сь'))))
# Уникальные (bit, core) отсортированные от длинных к коротким
UNIQUE_END_CORES = sorted(
    {(bit, core) for bit, core, _ in ALL_END_SUFFIXES},
    key=lambda x: (-len(x[1]), x[0]),
)

FORM_SLOTS = [
    ('sing', 'nomn'),
    ('sing', 'gent'),
    ('sing', 'datv'),
    ('sing', 'accs'),
    ('sing', 'ablt'),
    ('sing', 'loct'),
    ('plur', 'nomn'),
    ('plur', 'gent'),
    ('plur', 'datv'),
    ('plur', 'accs'),
    ('plur', 'ablt'),
    ('plur', 'loct'),
]

LOC2_NOUNS = {
    'год', 'шкаф', 'пол', 'лес', 'сад', 'берег', 'угол', 'мост', 'снег', 'аэропорт',
    'порт', 'край', 'ряд', 'бой', 'глаз', 'нос', 'рот', 'бок', 'дым', 'лед', 'вид',
    'ход', 'бег', 'счет', 'долг', 'круг', 'плен', 'быт', 'кровь', 'грудь', 'пыль',
    'грязь', 'тень', 'тишь', 'глушь', 'даль', 'ночь', 'дверь', 'печь', 'сеть', 'связь',
    'строй', 'рай', 'ад', 'полк', 'шаг', 'пот', 'пух', 'мех', 'жир', 'сок', 'чай',
    'клей', 'вес', 'цвет', 'дух', 'лад', 'род', 'воз', 'тыл', 'бор', 'пир', 'луг',
    'круг', 'мир', 'час', 'раз', 'слух', 'бред', 'гроб', 'сук', 'пруд', 'зад',
}

MANDATORY_NOUNS = {
    'программа', 'тарелка', 'карта', 'врач', 'билет', 'встреча', 'чашка', 'стол',
    'розетка', 'гитара', 'браузер', 'книга', 'машина', 'отец', 'день', 'окно', 'кофе',
    'метро', 'такси', 'счет', 'отчет', 'договор', 'экзамен', 'лекарство', 'температура',
    'бензин', 'хлеб', 'молоко', 'завтрак', 'аккумулятор', 'экран', 'клавиатура', 'пароль',
    'отель', 'чемодан', 'паспорт', 'рейс', 'поезд', 'друг', 'коллега', 'клиент', 'ручка',
    'нож', 'компания', 'проект', 'результат', 'вопрос', 'время', 'дверь', 'задача',
    'ребенок', 'человек', 'деньги', 'год', 'шкаф', 'пол', 'конец', 'работа', 'база',
    'система', 'ошибка', 'сервер', 'сайт', 'дождь', 'улица', 'кадр', 'качество', 'дело',
    'случай', 'момент', 'очередь', 'неделя', 'месяц', 'город', 'дом', 'утро', 'вечер',
    'ночь', 'обед', 'ужин', 'вода', 'чай', 'сахар', 'масло', 'сыр', 'вилка', 'ложка',
    'кастрюля', 'сковорода', 'кухня', 'комната', 'квартира', 'офис', 'магазин', 'аптека',
    'больница', 'вокзал', 'аэропорт', 'станция', 'самолет', 'автобус', 'парковка',
    'гараж', 'водитель', 'дорога', 'телефон', 'смартфон', 'ноутбук', 'компьютер',
    'мышка', 'принтер', 'роутер', 'кабель', 'адаптер', 'наушники', 'зарядка', 'батарея',
    'батарейка', 'документ', 'файл', 'папка', 'ссылка', 'страница', 'аккаунт', 'логин',
    'письмо', 'сообщение', 'ответ', 'звонок', 'совещание', 'команда', 'сделка', 'оплата',
    'сумма', 'банк', 'праздник', 'выходные', 'очки', 'часы', 'ножницы', 'сутки', 'данные',
    'финансы', 'кино', 'радио', 'фото', 'видео', 'меню', 'пальто', 'кафе', 'резюме',
    'интервью', 'хобби', 'шоу', 'евро', 'авто', 'помощь', 'поддержка', 'здоровье',
    'погода', 'любовь', 'жизнь', 'семья', 'школа', 'университет', 'студент', 'лекция',
    'диплом', 'музыка', 'песня', 'концерт', 'снимок', 'портрет', 'сеть', 'связь',
    'ресторан', 'фильм', 'продукт', 'продукты', 'таблетка', 'анализ', 'лечение',
    'градусник', 'болезнь', 'заправка', 'двигатель', 'автор', 'роман', 'библиотека',
    'зонт', 'ветер', 'небо', 'зима', 'снег', 'мороз', 'куртка', 'статья', 'строка',
    'стадия', 'имя', 'путь', 'мать', 'дочь', 'сосед', 'брат', 'лист', 'стул', 'дерево',
}

MANDATORY_ADJS = {
    'банковский', 'чистый', 'новый', 'свободный', 'рабочий', 'выставленный', 'большой',
    'хороший', 'подробный', 'интересный', 'сложный', 'вкусный', 'горячий', 'свежий',
    'теплый', 'нужный', 'критический', 'следующий', 'прошлый', 'входной', 'синий',
    'острый', 'важный', 'лишний', 'маленький', 'высокий', 'низкий', 'старый', 'другой',
    'последний', 'главный', 'основной', 'полный', 'пустой', 'быстрый', 'медленный',
    'тяжелый', 'легкий', 'трудный', 'простой', 'дорогой', 'дешевый', 'ближайший',
    'сегодняшний', 'завтрашний', 'вчерашний', 'домашний', 'утренний', 'вечерний',
    'ночной', 'дневной', 'зимний', 'летний', 'осенний', 'весенний', 'красный', 'белый',
    'черный', 'зеленый', 'желтый', 'серый', 'молодой', 'плохой', 'отличный', 'прекрасный',
    'удобный', 'полезный', 'необходимый', 'готовый', 'правильный', 'личный', 'общий',
    'местный', 'городской', 'выходной', 'открытый', 'закрытый', 'сломанный', 'разбитый',
    'любимый', 'знакомый', 'похожий', 'разный', 'целый', 'настоящий', 'будущий',
}

# Кураторские таблицы управления глаголов (по лемме в нижнем регистре, ё -> е)
CURATED_ACC_INS_VERBS = {
    'оплатить', 'оплачивать', 'заплатить', 'платить', 'писать', 'написать', 'рисовать',
    'нарисовать', 'резать', 'отрезать', 'нарезать', 'мыть', 'помыть', 'вымыть',
    'чистить', 'почистить', 'очистить', 'открывать', 'открыть', 'закрывать', 'закрыть',
    'кормить', 'накормить', 'покормить', 'накрыть', 'накрывать', 'заполнить', 'заполнять',
    'наполнить', 'наполнять', 'украсить', 'украшать', 'заменить', 'заменять',
    'обеспечить', 'обеспечивать', 'наградить', 'награждать', 'угостить', 'угощать',
    'лечить', 'вылечить', 'измерить', 'измерять', 'залить', 'заливать', 'смазать',
    'смазывать', 'заклеить', 'прибить', 'прикрутить', 'закрутить', 'подписать', 'подписывать',
    'чертить', 'начерчить', 'вытереть', 'вытирать', 'протереть', 'протирать',
    'разбить', 'расколоть', 'соединить', 'связать', 'обвязать', 'покрыть', 'покрывать',
}

CURATED_ACC_DAT_VERBS = {
    'дать', 'давать', 'передать', 'передавать', 'отправить', 'отправлять', 'писать',
    'написать', 'сказать', 'говорить', 'показать', 'показывать', 'подарить', 'дарить',
    'прислать', 'присылать', 'принести', 'приносить', 'купить', 'покупать', 'продать',
    'продавать', 'вернуть', 'возвращать', 'предложить', 'предлагать', 'пообещать',
    'обещать', 'объяснить', 'объяснять', 'рассказать', 'рассказывать', 'сообщить',
    'сообщать', 'напомнить', 'напоминать', 'пожелать', 'желать', 'простить', 'прощать',
    'запретить', 'запрещать', 'разрешить', 'разрешать', 'позволить', 'позволять',
    'поручить', 'поручать', 'доверить', 'доверять', 'сдать', 'сдавать', 'перевести',
    'переводить', 'вручить', 'вручать', 'выдать', 'выдавать', 'выставить', 'выставлять',
    'назначить', 'назначать', 'оставить', 'оставлять', 'прочитать', 'читать',
    'заказать', 'заказывать', 'приготовить', 'готовить', 'налить', 'наливать',
}

CURATED_DAT_VERBS = {
    'помочь', 'помогать', 'позвонить', 'звонить', 'ответить', 'отвечать', 'поверить',
    'верить', 'доверять', 'довериться', 'посоветовать', 'советовать', 'мешать',
    'помешать', 'нравиться', 'понравиться', 'принадлежать', 'соответствовать',
    'следовать', 'последовать', 'служить', 'послужить', 'завидовать', 'позавидовать',
    'радоваться', 'обрадоваться', 'удивляться', 'удивиться', 'улыбаться', 'улыбнуться',
    'противоречить', 'препятствовать', 'способствовать', 'угрожать', 'вредить',
    'повредить', 'сочувствовать', 'подчиняться', 'подчиниться', 'сдаться', 'сдаваться',
    'достаться', 'доставаться', 'сниться', 'присниться', 'казаться', 'показаться',
    'удаться', 'удаваться', 'приходиться', 'прийтись', 'надоесть', 'надоедать',
    'аплодировать', 'возразить', 'возражать', 'уступить', 'уступать', 'изменить',
    'жаловаться', 'пожаловаться', 'молиться', 'поклоняться', 'завидую',
}

CURATED_INS_VERBS = {
    'заниматься', 'заняться', 'пользоваться', 'воспользоваться', 'управлять',
    'владеть', 'завладеть', 'овладеть', 'руководить', 'командовать', 'заведовать',
    'располагать', 'обладать', 'интересоваться', 'заинтересоваться', 'увлекаться',
    'увлечься', 'гордиться', 'любоваться', 'полюбоваться', 'восхищаться', 'восхититься',
    'наслаждаться', 'насладиться', 'дорожить', 'пренебрегать', 'пренебречь', 'рисковать',
    'рискнуть', 'жертвовать', 'пожертвовать', 'злоупотреблять', 'являться', 'явиться',
    'стать', 'становиться', 'оказаться', 'оказываться', 'остаться', 'оставаться',
    'называться', 'считаться', 'славиться', 'пахнуть', 'дышать', 'питаться',
    'болеть', 'заболеть', 'торговать', 'обмениваться', 'обменяться', 'делиться',
    'поделиться', 'хвастаться', 'похвастаться', 'грозить', 'пригрозить', 'махать',
    'махнуть', 'кивать', 'кивнуть', 'качать', 'двигать', 'крутить', 'стучать',
    'работать', 'служить', 'быть', 'слыть', 'выглядеть', 'пахнет',
}

CURATED_GEN_VERBS = {
    'бояться', 'побояться', 'опасаться', 'пугаться', 'испугаться', 'стесняться',
    'постесняться', 'стыдиться', 'постыдиться', 'избегать', 'избежать', 'лишаться',
    'лишиться', 'лишать', 'лишить', 'достигать', 'достичь', 'добиваться', 'добиться',
    'касаться', 'коснуться', 'придерживаться', 'держаться', 'слушаться', 'послушаться',
    'дождаться', 'дожидаться', 'заслуживать', 'стоить', 'набраться', 'набираться',
    'хвататься', 'схватиться', 'остерегаться',
}

CURATED_GEN_ACC_VERBS = {
    'требовать', 'потребовать', 'ждать', 'подождать', 'ожидать', 'желать', 'пожелать',
    'просить', 'попросить', 'хотеть', 'захотеть', 'искать', 'поискать', 'добавить',
    'добавлять', 'налить', 'наливать', 'выпить', 'набрать', 'набирать', 'купить',
    'принести', 'дать', 'взять', 'попробовать',
}

MOTION_ACC_VERBS = {
    'идти', 'пойти', 'ходить', 'прийти', 'уйти', 'зайти', 'войти', 'выйти', 'перейти',
    'дойти', 'подойти', 'ехать', 'поехать', 'ездить', 'приехать', 'уехать', 'переехать',
    'заехать', 'доехать', 'бежать', 'побежать', 'бегать', 'лететь', 'полететь', 'летать',
    'прилететь', 'улететь', 'плыть', 'поплыть', 'поставить', 'ставить', 'положить',
    'класть', 'повесить', 'вешать', 'посадить', 'сажать', 'сесть', 'садиться', 'лечь',
    'ложиться', 'падать', 'прыгнуть', 'прыгать', 'бросить', 'бросать',
    'кинуть', 'кидать', 'уронить', 'ронять', 'отправить', 'отправлять', 'послать',
    'посылать', 'переместить', 'перемещать', 'поместить', 'помещать', 'добавить',
    'добавлять', 'вставить', 'вставлять', 'ввести', 'вводить', 'загрузить', 'загружать',
    'убрать', 'убирать', 'спрятать', 'прятать', 'засунуть', 'успеть', 'успевать',
    'опоздать', 'опаздывать', 'попасть', 'попадать', 'поступить', 'поступать',
    'вернуться', 'возвращаться', 'нажать', 'нажимать', 'кликнуть', 'надеять', 'надеяться',
    'рассчитывать', 'жаловаться', 'пожаловаться', 'ответить', 'отвечать', 'подписаться',
    'подписываться', 'влиять', 'повлиять', 'тратить', 'потратить', 'злиться', 'разозлиться',
    'обидеться', 'обижаться', 'пригласить', 'приглашать', 'позвать', 'звать',
    'назначить', 'назначать', 'смотреть', 'посмотреть', 'глядеть', 'поглядеть',
    'записаться', 'записываться', 'сдать', 'отдать', 'передать', 'принести', 'внести',
}

STATIC_LOC_VERBS = {
    'лежать', 'полежать', 'стоять', 'постоять', 'сидеть', 'посидеть', 'висеть',
    'находиться', 'располагаться', 'расположиться', 'жить', 'проживать', 'работать',
    'поработать', 'учиться', 'выучиться', 'заниматься', 'быть', 'бывать', 'остаться',
    'оставаться', 'спать', 'поспать', 'ночевать', 'переночевать', 'отдыхать', 'отдохнуть',
    'гулять', 'погулять', 'играть', 'поиграть', 'сыграть', 'выступать', 'выступить',
    'участвовать', 'присутствовать', 'состоять', 'храниться', 'сохраниться', 'расти',
    'вырасти', 'гореть', 'сгореть', 'открыть', 'открывать', 'закрыть', 'закрывать',
    'запустить', 'запускать', 'создать', 'создавать', 'найти', 'находить', 'искать',
    'поискать', 'увидеть', 'видеть', 'читать', 'прочитать', 'писать', 'написать',
    'печатать', 'напечатать', 'редактировать', 'отредактировать', 'править', 'проверить',
    'проверять', 'купить', 'покупать', 'заказать', 'заказывать', 'готовить', 'приготовить',
    'обедать', 'пообедать', 'ужинать', 'поужинать', 'завтракать', 'позавтракать',
    'встретиться', 'встречаться', 'общаться', 'пообщаться', 'обсуждать', 'обсудить',
    'разбираться', 'разобраться', 'сомневаться', 'нуждаться', 'варить', 'сварить',
    'жарить', 'пожарить', 'печь', 'испечь', 'кипеть', 'закипеть',
}

INS_PREP_VERBS = {
    'следить', 'проследить', 'наблюдать', 'ухаживать', 'идти', 'пойти', 'сходить',
    'прийти', 'ходить', 'сидеть', 'стоять', 'лежать', 'находиться', 'бежать', 'побежать',
    'гнаться', 'погнаться', 'охотиться', 'присмотреть', 'присматривать', 'скучать',
    'заехать', 'зайти', 'забежать', 'вернуться', 'отправиться', 'послать',
}

INF_TRIGGER_VERBS = {
    'хотеть', 'захотеть', 'мочь', 'смочь', 'уметь', 'суметь', 'любить', 'полюбить',
    'начать', 'начинать', 'стать', 'продолжить', 'продолжать', 'закончить', 'заканчивать',
    'перестать', 'переставать', 'бросить', 'бросать', 'успеть', 'успевать', 'забыть',
    'забывать', 'решить', 'решать', 'попробовать', 'пробовать', 'постараться', 'стараться',
    'пытаться', 'попытаться', 'планировать', 'запланировать', 'собираться', 'собраться',
    'обещать', 'пообещать', 'предложить', 'предлагать', 'попросить', 'просить',
    'разрешить', 'разрешать', 'позволить', 'позволять', 'запретить', 'запрещать',
    'научиться', 'учиться', 'привыкнуть', 'привыкать',
    'предпочесть', 'предпочитать', 'отказаться', 'отказываться', 'согласиться', 'соглашаться',
    'бояться', 'побояться', 'стесняться', 'постесняться', 'мечтать', 'помечтать',
    'надеяться', 'стремиться', 'спешить', 'поспешить', 'торопиться', 'поторопиться',
    'удаться', 'удаваться', 'получиться', 'получаться', 'приходиться', 'прийтись',
    'стоить', 'изволить', 'успевать', 'рискнуть', 'рисковать', 'приготовиться', 'готовиться',
}

# Предикативы и краткие формы с точным управлением и согласованием по И.п.
EXACT_PREDICATIVES = {
    # слово: (govMask, primaryCaseIdx, flags, nomAgreementMask)
    'нужен': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_M | (NUM_SG << 3)),
    'нужна': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_F | (NUM_SG << 3)),
    'нужно': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, FLAG_INF_TRIGGER, GENDER_N | (NUM_SG << 3)),
    'нужны': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_ALL | (NUM_PL << 3)),

    'необходим': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_M | (NUM_SG << 3)),
    'необходима': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_F | (NUM_SG << 3)),
    'необходимо': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, FLAG_INF_TRIGGER, GENDER_N | (NUM_SG << 3)),
    'необходимы': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_ALL | (NUM_PL << 3)),

    'важен': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_M | (NUM_SG << 3)),
    'важна': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_F | (NUM_SG << 3)),
    'важно': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, FLAG_INF_TRIGGER, GENDER_N | (NUM_SG << 3)),
    'важны': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_ALL | (NUM_PL << 3)),

    'интересен': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_M | (NUM_SG << 3)),
    'интересна': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_F | (NUM_SG << 3)),
    'интересно': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, FLAG_INF_TRIGGER, GENDER_N | (NUM_SG << 3)),
    'интересны': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_ALL | (NUM_PL << 3)),

    'полезен': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_M | (NUM_SG << 3)),
    'полезна': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_F | (NUM_SG << 3)),
    'полезно': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, FLAG_INF_TRIGGER, GENDER_N | (NUM_SG << 3)),
    'полезны': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_ALL | (NUM_PL << 3)),

    'приятен': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_M | (NUM_SG << 3)),
    'приятна': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_F | (NUM_SG << 3)),
    'приятно': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, FLAG_INF_TRIGGER, GENDER_N | (NUM_SG << 3)),
    'приятны': (CASE_NOM | CASE_DAT, CASE_IDX_NOM, 0, GENDER_ALL | (NUM_PL << 3)),

    'свободен': (CASE_NOM, CASE_IDX_NOM, 0, GENDER_M | (NUM_SG << 3)),
    'свободна': (CASE_NOM, CASE_IDX_NOM, 0, GENDER_F | (NUM_SG << 3)),
    'свободно': (CASE_NOM, CASE_IDX_NOM, 0, GENDER_N | (NUM_SG << 3)),
    'свободны': (CASE_NOM, CASE_IDX_NOM, 0, GENDER_ALL | (NUM_PL << 3)),

    'рад': (CASE_DAT, CASE_IDX_DAT, FLAG_INF_TRIGGER, 0),
    'рада': (CASE_DAT, CASE_IDX_DAT, FLAG_INF_TRIGGER, 0),
    'рады': (CASE_DAT, CASE_IDX_DAT, FLAG_INF_TRIGGER, 0),
    'благодарен': (CASE_DAT, CASE_IDX_DAT, 0, 0),
    'благодарна': (CASE_DAT, CASE_IDX_DAT, 0, 0),
    'благодарны': (CASE_DAT, CASE_IDX_DAT, 0, 0),
    'знаком': (CASE_DAT, CASE_IDX_DAT, 0, 0),
    'знакома': (CASE_DAT, CASE_IDX_DAT, 0, 0),
    'знакомы': (CASE_DAT, CASE_IDX_DAT, 0, 0),
    'верен': (CASE_DAT, CASE_IDX_DAT, 0, 0),
    'верна': (CASE_DAT, CASE_IDX_DAT, 0, 0),
    'верны': (CASE_DAT, CASE_IDX_DAT, 0, 0),

    'доволен': (CASE_INS, CASE_IDX_INS, 0, 0),
    'довольна': (CASE_INS, CASE_IDX_INS, 0, 0),
    'довольны': (CASE_INS, CASE_IDX_INS, 0, 0),
    'связан': (CASE_INS, CASE_IDX_INS, 0, 0),
    'связана': (CASE_INS, CASE_IDX_INS, 0, 0),
    'связано': (CASE_INS, CASE_IDX_INS, 0, 0),
    'связаны': (CASE_INS, CASE_IDX_INS, 0, 0),
    'занят': (CASE_INS, CASE_IDX_INS, 0, 0),
    'занята': (CASE_INS, CASE_IDX_INS, 0, 0),
    'заняты': (CASE_INS, CASE_IDX_INS, 0, 0),
    'увлечен': (CASE_INS, CASE_IDX_INS, 0, 0),
    'увлечена': (CASE_INS, CASE_IDX_INS, 0, 0),
    'увлечены': (CASE_INS, CASE_IDX_INS, 0, 0),
    'оснащен': (CASE_INS, CASE_IDX_INS, 0, 0),
    'оснащена': (CASE_INS, CASE_IDX_INS, 0, 0),
    'оснащены': (CASE_INS, CASE_IDX_INS, 0, 0),
    'богат': (CASE_INS, CASE_IDX_INS, 0, 0),
    'богата': (CASE_INS, CASE_IDX_INS, 0, 0),
    'богаты': (CASE_INS, CASE_IDX_INS, 0, 0),

    'полон': (CASE_GEN | CASE_INS, CASE_IDX_GEN, 0, 0),
    'полна': (CASE_GEN | CASE_INS, CASE_IDX_GEN, 0, 0),
    'полно': (CASE_GEN | CASE_INS, CASE_IDX_GEN, 0, 0),
    'полны': (CASE_GEN | CASE_INS, CASE_IDX_GEN, 0, 0),

    'должен': (0, 0, FLAG_INF_TRIGGER, 0),
    'должна': (0, 0, FLAG_INF_TRIGGER, 0),
    'должно': (0, 0, FLAG_INF_TRIGGER, 0),
    'должны': (0, 0, FLAG_INF_TRIGGER, 0),
    'готов': (0, 0, FLAG_INF_TRIGGER, 0),
    'готова': (0, 0, FLAG_INF_TRIGGER, 0),
    'готово': (0, 0, FLAG_INF_TRIGGER, 0),
    'готовы': (0, 0, FLAG_INF_TRIGGER, 0),
    'способен': (0, 0, FLAG_INF_TRIGGER, 0),
    'способна': (0, 0, FLAG_INF_TRIGGER, 0),
    'способны': (0, 0, FLAG_INF_TRIGGER, 0),
    'обязан': (0, 0, FLAG_INF_TRIGGER, 0),
    'обязана': (0, 0, FLAG_INF_TRIGGER, 0),
    'обязаны': (0, 0, FLAG_INF_TRIGGER, 0),
    'намерен': (0, 0, FLAG_INF_TRIGGER, 0),
    'намерена': (0, 0, FLAG_INF_TRIGGER, 0),
    'намерены': (0, 0, FLAG_INF_TRIGGER, 0),

    'надо': (0, 0, FLAG_INF_TRIGGER, 0),
    'можно': (0, 0, FLAG_INF_TRIGGER, 0),
    'нельзя': (0, 0, FLAG_INF_TRIGGER, 0),
    'пора': (0, 0, FLAG_INF_TRIGGER, 0),
    'лучше': (0, 0, FLAG_INF_TRIGGER, 0),
    'проще': (0, 0, FLAG_INF_TRIGGER, 0),
    'сложно': (0, 0, FLAG_INF_TRIGGER, 0),
    'трудно': (0, 0, FLAG_INF_TRIGGER, 0),
    'легко': (0, 0, FLAG_INF_TRIGGER, 0),
    'стоит': (CASE_GEN, CASE_IDX_GEN, FLAG_INF_TRIGGER, 0),

    'нет': (CASE_GEN, CASE_IDX_GEN, 0, 0),
    'нету': (CASE_GEN, CASE_IDX_GEN, 0, 0),
    'хватает': (CASE_GEN, CASE_IDX_GEN, 0, 0),
    'хватит': (CASE_GEN, CASE_IDX_GEN, 0, 0),
    'недостаточно': (CASE_GEN, CASE_IDX_GEN, 0, 0),
    'достаточно': (CASE_GEN, CASE_IDX_GEN, 0, 0),
    'жаль': (CASE_GEN | CASE_ACC, CASE_IDX_GEN, 0, 0),
    'жалко': (CASE_GEN | CASE_ACC, CASE_IDX_GEN, 0, 0),

    # Бытийные формы: буду + INF, но был/была/были != INF
    'буду': (CASE_INS, CASE_IDX_INS, FLAG_INF_TRIGGER, 0),
    'будешь': (CASE_INS, CASE_IDX_INS, FLAG_INF_TRIGGER, 0),
    'будет': (CASE_INS, CASE_IDX_INS, FLAG_INF_TRIGGER, 0),
    'будем': (CASE_INS, CASE_IDX_INS, FLAG_INF_TRIGGER, 0),
    'будете': (CASE_INS, CASE_IDX_INS, FLAG_INF_TRIGGER, 0),
    'будут': (CASE_INS, CASE_IDX_INS, FLAG_INF_TRIGGER, 0),
    'был': (CASE_INS, CASE_IDX_INS, FLAG_STATIC_LOC, 0),
    'была': (CASE_INS, CASE_IDX_INS, FLAG_STATIC_LOC, 0),
    'было': (CASE_INS, CASE_IDX_INS, FLAG_STATIC_LOC, 0),
    'были': (CASE_INS, CASE_IDX_INS, FLAG_STATIC_LOC, 0),
}

EXTRA_EXACT_VERB_LEMMAS = {
    'быть', 'есть', 'дать', 'давать', 'взять', 'брать', 'ждать', 'подождать',
    'помочь', 'идти', 'пойти', 'ехать', 'поехать', 'найти', 'открыть', 'закрыть',
    'купить', 'оплатить', 'поставить', 'положить', 'лежать', 'стоять', 'сидеть',
    'мочь', 'смочь', 'хотеть', 'захотеть', 'сказать', 'писать', 'написать',
    'читать', 'прочитать', 'видеть', 'увидеть', 'знать', 'понять', 'понимать',
    'сделать', 'делать', 'получить', 'получать', 'отправить', 'отправлять',
    'принести', 'прийти', 'уйти', 'зайти', 'выйти', 'сесть', 'садиться',
    'встать', 'лечь', 'упасть', 'подняться', 'подниматься', 'назначить', 'записать',
    'записаться', 'залить', 'налить', 'пить', 'выпить', 'есть', 'съесть', 'сдать',
    'проверить', 'забронировать', 'подписать', 'запустить', 'перезагрузить',
    'подключить', 'установить', 'скачать', 'удалить', 'добавить', 'ввести',
    'выбрать', 'починить', 'исправить', 'обновить', 'настроить', 'собрать',
    'успеть', 'играть', 'поиграть', 'работать', 'жить', 'любить', 'жить',
    'заниматься', 'пользоваться', 'управлять', 'владеть', 'бояться', 'избежать',
    'достичь', 'требовать', 'позвонить', 'ответить', 'посоветовать', 'передать',
    'показать', 'оставить', 'сохранить', 'создать', 'продать', 'вернуть',
}

FORBIDDEN_VERB_FORM_COLLISIONS = {
    'дела', 'делаю', 'пили', 'печь', 'стать', 'три', 'мой', 'мою', 'моем', 'моет',
    'были', 'дали', 'жил', 'стол', 'дом', 'день', 'раз', 'час', 'год', 'мир',
    'свет', 'цвет', 'ход', 'вид', 'ряд', 'сон', 'нос', 'рот', 'вес', 'лес',
    'шаг', 'край', 'бой', 'чай', 'пол', 'сын', 'брат', 'друг', 'враг',
}


def fold_yo(s):
    return s.replace('ё', 'е')


def adj_parse_fem_nomn_forms(parse):
    forms = []
    for form in parse.lexeme:
        tag = form.tag
        if tag.POS in ('ADJF', 'PRTF') and tag.case == 'nomn' and tag.number == 'sing' and tag.gender == 'femn':
            forms.append(fold_yo(form.word.lower()))
    return forms


def derive_adj_flags(a_lem, parse):
    orig_lem = parse.normal_form.lower()
    fem_forms = adj_parse_fem_nomn_forms(parse)
    is_ox = 1 if orig_lem.endswith('ой') else 0
    is_soft = 2 if (
        any(form.endswith('яя') for form in fem_forms) or
        a_lem.endswith('ний') or
        a_lem in {'карий', 'синий'}
    ) else 0
    is_sib_vel = 4 if (len(a_lem) >= 4 and a_lem[-3] in 'гкхжшчщ') else 0
    is_poss = 8 if (
        'Poss' in parse.tag or any(form.endswith('ья') for form in fem_forms)
    ) else 0
    return is_ox | is_soft | is_sib_vel | is_poss


def load_ru_dict():
    dict_freqs = {}
    if os.path.exists(RU_DICT_PATH):
        with gzip.open(RU_DICT_PATH, 'rt', encoding='utf-8') as f:
            for line in f:
                sp = line.rfind(' ')
                if sp <= 0:
                    continue
                w = line[:sp].strip().lower()
                if not w or not RU_WORD_RE.match(w):
                    continue
                try:
                    freq = int(line[sp + 1:].strip())
                except ValueError:
                    continue
                wf = fold_yo(w)
                if freq > dict_freqs.get(wf, 0):
                    dict_freqs[wf] = freq
    if os.path.exists(MODERN_DICT_PATH):
        with open(MODERN_DICT_PATH, 'r', encoding='utf-8') as f:
            raw = json.load(f)
        ru_mod = raw.get('ru', {}) if isinstance(raw, dict) else {}
        for raw_w, raw_f in ru_mod.items():
            w = fold_yo(str(raw_w).strip().lower())
            if w and RU_WORD_RE.match(w):
                f_val = int(raw_f)
                if f_val > dict_freqs.get(w, 0):
                    dict_freqs[w] = f_val
    return dict_freqs


def load_ru_embedding_words():
    words = set()
    if os.path.exists(NEURAL_LM_PATH):
        with gzip.open(NEURAL_LM_PATH, 'rb') as f:
            raw = f.read()
        if len(raw) >= 48 and raw[:4] == b'T9NL':
            special_count, ru_count, _en_count, words_byte_len = struct.unpack_from('<iiii', raw, 20)
            all_words = raw[48:48 + words_byte_len].decode('utf-8').split('\n')
            for w in all_words[special_count:special_count + ru_count]:
                wf = fold_yo(w.strip().lower())
                if wf and RU_WORD_RE.match(wf):
                    words.add(wf)
            return words
    if not os.path.exists(EMBEDDINGS_PATH):
        return words
    with gzip.open(EMBEDDINGS_PATH, 'rb') as f:
        raw = f.read()
    if len(raw) < 20 or raw[:4] != b'T9EB':
        return words
    _, _ver, _dim, ru_count, _en_count, words_byte_len = struct.unpack_from('<4sHHiii', raw, 0)
    words_text = raw[20:20 + words_byte_len].decode('utf-8')
    all_words = words_text.split('\n')
    for w in all_words[:ru_count]:
        wf = fold_yo(w.strip().lower())
        if wf and RU_WORD_RE.match(wf):
            words.add(wf)
    return words


def lcp_len(strings):
    if not strings:
        return 0
    s0 = strings[0]
    prefix_len = len(s0)
    for s in strings[1:]:
        if len(s) < prefix_len:
            prefix_len = len(s)
        for i in range(prefix_len):
            if s[i] != s0[i]:
                prefix_len = i
                break
        if prefix_len == 0:
            return 0
    return prefix_len


def pick_best_parse_for_pos(parses, target_pos_set, allow_proper=False):
    candidates = []
    for p in parses:
        if p.tag.POS not in target_pos_set:
            continue
        if not allow_proper and any(t in p.tag for t in ('Name', 'Surn', 'Patr', 'Geox', 'Orgn', 'Trad', 'Abbr')):
            continue
        candidates.append(p)
    if candidates:
        return candidates[0]
    return None


def extract_noun_entry(morph, lemma_folded, dict_freqs):
    if lemma_folded == 'деньги':
        # В OpenCorpora леммой числится архаичное "деньга", в современном русском это Pltm "деньги"
        # stem = "ден", stem_delta = len("деньги") - 3 = 3
        meta = GENDER_ALL | 16
        return ('деньги', 3, meta, '-,-,-,-,-,-,ьги,ег,ьгам,ьги,ьгами,ьгах')

    # Пробуем разобрать лемму
    parses = morph.parse(lemma_folded)
    p = None
    for cand in parses:
        if cand.tag.POS == 'NOUN' and fold_yo(cand.normal_form) == lemma_folded:
            if not any(t in cand.tag for t in ('Name', 'Surn', 'Patr', 'Geox', 'Orgn', 'Trad', 'Abbr')):
                p = cand
                break
    if p is None:
        return None
    if '-' in lemma_folded and len(lemma_folded) > 20:
        return None

    tag = p.tag
    is_pltm = 'Pltm' in tag
    is_sgtm = 'Sgtm' in tag
    is_fixd = 'Fixd' in tag

    if is_pltm:
        gender_mask = GENDER_ALL
    elif 'Ms-f' in tag:
        gender_mask = GENDER_M | GENDER_F
    elif tag.gender == 'masc':
        gender_mask = GENDER_M
    elif tag.gender == 'femn':
        gender_mask = GENDER_F
    elif tag.gender == 'neut':
        gender_mask = GENDER_N
    else:
        return None

    anim_bit = 8 if tag.animacy == 'anim' else 0
    meta = (
        (gender_mask & 7)
        | anim_bit
        | (16 if is_pltm else 0)
        | (32 if is_fixd else 0)
        | (64 if is_sgtm else 0)
    )

    forms = []
    non_empty_forms = []
    for num, case in FORM_SLOTS:
        if is_pltm and num == 'sing':
            forms.append('')
            continue
        if is_sgtm and num == 'plur':
            # Для неисчисляемых пробуем, есть ли вообще мн.ч. в словаре; если нет — пусто
            inf = p.inflect({num, case})
            if inf:
                fw = fold_yo(inf.word)
                if fw in dict_freqs:
                    forms.append(fw)
                    non_empty_forms.append(fw)
                else:
                    forms.append('')
            else:
                forms.append('')
            continue
        inf = p.inflect({num, case})
        if inf:
            fw = fold_yo(inf.word)
            forms.append(fw)
            non_empty_forms.append(fw)
        else:
            forms.append('')

    if not any(forms):
        return None

    # 13-я форма: loc2 (второй предложный падеж: в году, в шкафу, на полу, в сети...)
    loc2_word = ''
    if not is_pltm and not is_fixd:
        inf_loc2 = p.inflect({'sing', 'loc2'})
        if inf_loc2:
            lw = fold_yo(inf_loc2.word)
            loct_sg = forms[5]
            if lw and lw != loct_sg and (lw in dict_freqs or lemma_folded in LOC2_NOUNS):
                loc2_word = lw
                non_empty_forms.append(lw)

    # Проверяем, чтобы хотя бы форма И.п. ед.ч. (или мн.ч. для Pltm) совпадала с леммой
    base_form = forms[6] if is_pltm else forms[0]
    if base_form != lemma_folded:
        if not is_pltm and forms[0]:
            lemma_folded = forms[0]
        elif is_pltm and forms[6]:
            lemma_folded = forms[6]

    non_empty_for_lcp = [lemma_folded] + non_empty_forms
    stem_len = lcp_len(non_empty_for_lcp)
    # Супплетивные или короткие (человек/люди, ребенок/дети): если stem_len == 0, суффиксы = полные формы
    stem_delta = len(lemma_folded) - stem_len
    if stem_delta > 250:
        return None

    suffixes = []
    for fw in forms:
        if not fw:
            suffixes.append('-')
        else:
            suffixes.append(fw[stem_len:])
    if loc2_word:
        suffixes.append(loc2_word[stem_len:])

    return (lemma_folded, stem_delta, meta, ','.join(suffixes))


def collect_data():
    t0 = time.time()
    morph = pymorphy3.MorphAnalyzer()
    dict_freqs = load_ru_dict()
    emb_words = load_ru_embedding_words()
    print(f'Loaded ru_dict={len(dict_freqs):,}, ru_embeddings={len(emb_words):,}')

    # Сортируем слова из словаря по частоте и берем топ 320 000 + все эмбеддинги + обязательные слова
    sorted_dict = sorted(dict_freqs.items(), key=lambda x: -x[1])
    probe_words = [w for w, _ in sorted_dict[:320000]]
    seen_probe = set(probe_words)
    for w in emb_words | MANDATORY_NOUNS | MANDATORY_ADJS | EXTRA_EXACT_VERB_LEMMAS:
        wf = fold_yo(w)
        if wf not in seen_probe:
            seen_probe.add(wf)
            probe_words.append(wf)

    noun_lemma_scores = {}
    adj_lemma_scores = {}
    adj_flags_map = {}
    verb_lemma_scores = {}

    for idx, w in enumerate(probe_words):
        freq = dict_freqs.get(w, 100)
        if w in emb_words:
            freq = max(freq, 50000)
        if w in MANDATORY_NOUNS or w in MANDATORY_ADJS:
            freq = max(freq, 200000)

        parses = morph.parse(w)
        if not parses:
            continue

        # Существительное
        np = pick_best_parse_for_pos(parses, {'NOUN'}, allow_proper=False)
        if np is not None:
            n_lem = fold_yo(np.normal_form)
            if RU_WORD_RE.match(n_lem) and len(n_lem) >= 2:
                prev_s = noun_lemma_scores.get(n_lem, 0)
                if freq > prev_s or w == n_lem:
                    noun_lemma_scores[n_lem] = max(prev_s, freq)

        # Прилагательное / полное причастие
        ap = pick_best_parse_for_pos(parses, {'ADJF', 'PRTF'}, allow_proper=False)
        if ap is not None and ap.score >= 0.15:
            a_lem = fold_yo(ap.normal_form)
            if RU_WORD_RE.match(a_lem) and len(a_lem) >= 3:
                # Проверяем, что это нормальное прилагательное/причастие на -ий/-ый/-ой
                if a_lem.endswith(('ый', 'ий', 'ой')) or 'Poss' in ap.tag:
                    prev_s = adj_lemma_scores.get(a_lem, 0)
                    if freq > prev_s or w == a_lem:
                        adj_lemma_scores[a_lem] = max(prev_s, freq)
                    if a_lem not in adj_flags_map:
                        # Derive declension flags from the actual adjectival parse
                        # rather than the first homonymous parse of the lemma.
                        adj_flags_map[a_lem] = derive_adj_flags(a_lem, ap)

        # Глагол / инфинитив
        vp = pick_best_parse_for_pos(parses, {'INFN', 'VERB'}, allow_proper=False)
        if vp is not None and vp.score >= 0.15:
            v_lem = fold_yo(vp.normal_form)
            if RU_WORD_RE.match(v_lem) and len(v_lem) >= 3:
                if freq > verb_lemma_scores.get(v_lem, 0):
                    verb_lemma_scores[v_lem] = freq

    # Гарантируем обязательные слова
    for w in MANDATORY_NOUNS:
        wf = fold_yo(w)
        noun_lemma_scores[wf] = max(noun_lemma_scores.get(wf, 0), 500000)
    for w in MANDATORY_ADJS:
        wf = fold_yo(w)
        adj_lemma_scores[wf] = max(adj_lemma_scores.get(wf, 0), 500000)
        if wf not in adj_flags_map:
            is_ox = 1 if wf.endswith('ой') else 0
            is_soft = 2 if wf.endswith('ний') else 0
            is_sib_vel = 4 if (len(wf) >= 4 and wf[-3] in 'гкхжшчщ') else 0
            adj_flags_map[wf] = is_ox | is_soft | is_sib_vel

    # Бонус леммам, которые сами есть в embeddings.bin.gz
    for w in emb_words:
        if w in noun_lemma_scores:
            noun_lemma_scores[w] = max(noun_lemma_scores[w], 300000)
        if w in adj_lemma_scores:
            adj_lemma_scores[w] = max(adj_lemma_scores[w], 300000)

    print(
        f'Parsed candidates in {time.time() - t0:.2f}s: '
        f'nouns={len(noun_lemma_scores):,}, adjs={len(adj_lemma_scores):,}, verbs={len(verb_lemma_scores):,}'
    )
    return morph, dict_freqs, emb_words, noun_lemma_scores, adj_lemma_scores, adj_flags_map, verb_lemma_scores


def build_verb_tables(morph, verb_lemma_scores, noun_set, adj_set):
    # Сортируем глаголы по частоте
    all_verbs = sorted(verb_lemma_scores.items(), key=lambda x: -x[1])
    target_verbs = []
    seen_v = set()
    for w in (
        list(CURATED_ACC_INS_VERBS)
        + list(CURATED_ACC_DAT_VERBS)
        + list(CURATED_DAT_VERBS)
        + list(CURATED_INS_VERBS)
        + list(CURATED_GEN_VERBS)
        + list(CURATED_GEN_ACC_VERBS)
        + list(MOTION_ACC_VERBS)
        + list(STATIC_LOC_VERBS)
        + list(INS_PREP_VERBS)
        + list(INF_TRIGGER_VERBS)
        + list(EXTRA_EXACT_VERB_LEMMAS)
    ):
        wf = fold_yo(w)
        if wf not in seen_v:
            seen_v.add(wf)
            target_verbs.append(wf)

    for w, _ in all_verbs:
        if len(target_verbs) >= 2600:
            break
        if w not in seen_v:
            seen_v.add(w)
            target_verbs.append(w)

    # (stem, is_refl) -> [gov_mask, primary_idx, flags, end_mask, freq]
    stem_records = {}
    # exact_form -> [gov_mask, primary_idx, flags, nom_agree, freq]
    exact_records = {}

    for word, (gov, prim, flags, nom_agree) in EXACT_PREDICATIVES.items():
        wf = fold_yo(word)
        exact_records[wf] = [gov, prim, flags, nom_agree, 10_000_000]

    for v_lem in target_verbs:
        parses = morph.parse(v_lem)
        vp = None
        for p in parses:
            if p.tag.POS in ('INFN', 'VERB') and fold_yo(p.normal_form) == v_lem:
                vp = p
                break
        if vp is None:
            continue

        is_tran = 'tran' in vp.tag
        gov = 0
        prim = CASE_IDX_NONE
        if v_lem in CURATED_DAT_VERBS:
            gov |= CASE_DAT
            prim = CASE_IDX_DAT
        if v_lem in CURATED_INS_VERBS:
            gov |= CASE_INS
            prim = CASE_IDX_INS
        if v_lem in CURATED_GEN_VERBS:
            gov |= CASE_GEN
            prim = CASE_IDX_GEN
        if v_lem in CURATED_GEN_ACC_VERBS:
            gov |= CASE_GEN | CASE_ACC
            if prim == CASE_IDX_NONE:
                prim = CASE_IDX_ACC
        if v_lem in CURATED_ACC_INS_VERBS:
            gov |= CASE_ACC | CASE_INS
            prim = CASE_IDX_ACC
        if v_lem in CURATED_ACC_DAT_VERBS:
            gov |= CASE_ACC | CASE_DAT
            prim = CASE_IDX_ACC
        if gov == 0 and is_tran:
            gov = CASE_ACC
            prim = CASE_IDX_ACC

        flags = 0
        if v_lem in MOTION_ACC_VERBS:
            flags |= FLAG_MOTION_ACC
        if v_lem in STATIC_LOC_VERBS:
            flags |= FLAG_STATIC_LOC
        if v_lem in INS_PREP_VERBS:
            flags |= FLAG_INS_PREP
        if v_lem in INF_TRIGGER_VERBS:
            flags |= FLAG_INF_TRIGGER

        if gov == 0 and flags == 0:
            continue

        freq = verb_lemma_scores.get(v_lem, 1000)
        is_extra_exact = v_lem in EXTRA_EXACT_VERB_LEMMAS

        # Извлекаем все личные/инфинитивные/прошедшие/повелительные формы (без причастий PRTF/PRTS!)
        for form in vp.lexeme:
            if form.tag.POS not in ('INFN', 'VERB'):
                continue
            fw = fold_yo(form.word)
            if not RU_WORD_RE.match(fw) or '-' in fw:
                continue
            if fw in FORBIDDEN_VERB_FORM_COLLISIONS:
                continue

            is_refl = fw.endswith(('ся', 'сь'))
            core = fw[:-2] if is_refl else fw

            # Если слово короткое или входит в ключевой список — кладём в exactVerbs (если не коллизия)
            matched_stem = False
            for bit, suf in UNIQUE_END_CORES:
                if suf and core.endswith(suf):
                    stem = core[:-len(suf)]
                    if len(stem) >= 3:
                        key = (stem, is_refl)
                        rec = stem_records.get(key)
                        if rec is None:
                            stem_records[key] = [gov, prim, flags, bit, freq]
                        elif freq >= rec[4]:
                            # Более частый глагол задаёт основное управление, но биты окончаний объединяем
                            rec[0] = gov
                            rec[1] = prim
                            rec[2] = flags
                            rec[3] |= bit
                            rec[4] = freq
                        else:
                            rec[3] |= bit
                        matched_stem = True
                        break

            # Если основа слишком короткая (<3) или нерегулярный императив/прошедшее без суффикса, или ключевой глагол:
            if not matched_stem or is_extra_exact or len(fw) <= 5:
                allow_in_exact = (fw not in noun_set and fw not in adj_set) or (is_extra_exact and fw == v_lem)
                if allow_in_exact and fw not in exact_records:
                    exact_records[fw] = [gov, prim, flags, 0, freq]
                elif allow_in_exact and fw in exact_records and exact_records[fw][4] < 10_000_000 and freq > exact_records[fw][4]:
                    exact_records[fw] = [gov, prim, flags, 0, freq]

    # Коллизия: если для одной и той же основы есть и refl=True, и refl=False —
    # в verbStems (map по stem) храним по ключу (или разделяем): если refl=True в отдельной мапе?
    # По формату T9RM verbStems — единый отсортированный список строк.
    # Чтобы поддерживать и возвратные и невозвратные формы (например "занимать" [ACC] и "заниматься" [INS]),
    # для возвратных основ добавляем маркерный префикс/суффикс "~" -> напр. "занима~" для -ся/-сь!
    # Это 100% однозначно и 0 коллизий в едином массиве verbStems!
    verb_stem_entries = []
    for (stem, is_refl), (gov, prim, flags, end_mask, _freq) in stem_records.items():
        stem_key = (stem + '~') if is_refl else stem
        prim_and_flags = (prim & 7) | flags | (FLAG_REFL_ONLY if is_refl else 0)
        verb_stem_entries.append((stem_key, gov, prim_and_flags, end_mask))
    verb_stem_entries.sort(key=lambda x: x[0])

    exact_verb_entries = []
    for form, (gov, prim, flags, nom_agree, _freq) in exact_records.items():
        prim_and_flags = (prim & 7) | flags
        exact_verb_entries.append((form, gov, prim_and_flags, nom_agree))
    exact_verb_entries.sort(key=lambda x: x[0])

    return verb_stem_entries, exact_verb_entries


def pack_binary(noun_entries, paradigms, adj_entries, verb_stem_entries, exact_verb_entries):
    # Сортируем все строковые секции лексикографически для бинарного поиска/единообразия
    noun_entries.sort(key=lambda x: x[0])
    adj_entries.sort(key=lambda x: x[0])

    sec0 = '\n'.join(paradigms)
    sec1 = '\n'.join(e[0] for e in noun_entries)
    sec2 = '\n'.join(e[0] for e in adj_entries)
    sec3 = '\n'.join(e[0] for e in verb_stem_entries)
    sec4 = '\n'.join(e[0] for e in exact_verb_entries)
    strings_bytes = (sec0 + '\x00' + sec1 + '\x00' + sec2 + '\x00' + sec3 + '\x00' + sec4).encode('utf-8')

    header = struct.pack(
        '<4sHHiiiiii',
        MAGIC,
        VERSION,
        len(paradigms),
        len(noun_entries),
        len(adj_entries),
        len(verb_stem_entries),
        len(exact_verb_entries),
        len(strings_bytes),
        0,
    )

    noun_stem_deltas = bytes(e[1] for e in noun_entries)
    noun_meta = bytes(e[2] for e in noun_entries)
    noun_paradigm_ids = b''.join(struct.pack('<H', e[3]) for e in noun_entries)
    adj_flags = bytes(e[1] for e in adj_entries)

    vs_gov = bytes(e[1] for e in verb_stem_entries)
    vs_pf = bytes(e[2] for e in verb_stem_entries)
    vs_end = bytes(e[3] for e in verb_stem_entries)

    ev_gov = bytes(e[1] for e in exact_verb_entries)
    ev_pf = bytes(e[2] for e in exact_verb_entries)
    ev_nom = bytes(e[3] for e in exact_verb_entries)

    raw = (
        header
        + strings_bytes
        + noun_stem_deltas
        + noun_meta
        + noun_paradigm_ids
        + adj_flags
        + vs_gov
        + vs_pf
        + vs_end
        + ev_gov
        + ev_pf
        + ev_nom
    )
    return raw, gzip.compress(raw, compresslevel=9)


def main():
    t0 = time.time()
    morph, dict_freqs, emb_words, noun_scores, adj_scores, adj_flags_map, verb_scores = collect_data()

    # Отбираем существительные (приоритет: обязательные + эмбеддинги + частота)
    sorted_nouns = sorted(noun_scores.items(), key=lambda x: -x[1])
    sorted_adjs = sorted(adj_scores.items(), key=lambda x: -x[1])

    # Первичная выборка до 28 000 существительных и 10 000 прилагательных
    raw_noun_candidates = [w for w, _ in sorted_nouns[:28000]]
    raw_adj_candidates = [w for w, _ in sorted_adjs[:10000]]

    # Строим парадигмы для всех noun-кандидатов
    paradigm_map = {}
    paradigms = []
    noun_records = []
    seen_nouns = set()

    for w in raw_noun_candidates:
        ent = extract_noun_entry(morph, w, dict_freqs)
        if ent is None:
            continue
        lem, stem_delta, meta, p_str = ent
        if lem in seen_nouns:
            continue
        seen_nouns.add(lem)
        pid = paradigm_map.get(p_str)
        if pid is None:
            pid = len(paradigms)
            paradigm_map[p_str] = pid
            paradigms.append(p_str)
        priority = (
            1 if (lem in MANDATORY_NOUNS or lem in emb_words) else 0,
            noun_scores.get(lem, noun_scores.get(w, 0)),
        )
        noun_records.append((lem, stem_delta, meta, pid, priority))

    noun_set = {e[0] for e in noun_records}
    adj_records = []
    for w in raw_adj_candidates:
        if w in noun_set and w not in MANDATORY_ADJS:
            # Слова вроде "столовая"/"животное" не считаем чистым прилагательным только если не обязательное
            pass
        fl = adj_flags_map.get(w, 0)
        priority = (1 if (w in MANDATORY_ADJS or w in emb_words) else 0, adj_scores.get(w, 0))
        adj_records.append((w, fl, priority))

    adj_set = {e[0] for e in adj_records}
    verb_stem_entries, exact_verb_entries = build_verb_tables(morph, verb_scores, noun_set, adj_set)

    # Сортируем по приоритету, чтобы при необходимости подрезки бюджета удалялись только редкие хвостовые леммы
    noun_records.sort(key=lambda x: (-x[4][0], -x[4][1], x[0]))
    adj_records.sort(key=lambda x: (-x[2][0], -x[2][1], x[0]))

    # Авто-подбор объёма под строгий бюджет <= 245 KB gz
    n_limit = len(noun_records)
    a_limit = len(adj_records)
    while True:
        cur_nouns = [(e[0], e[1], e[2], e[3]) for e in noun_records[:n_limit]]
        cur_adjs = [(e[0], e[1]) for e in adj_records[:a_limit]]
        # Пересобираем только используемые парадигмы
        used_pids = sorted({e[3] for e in cur_nouns})
        pid_remap = {old: new for new, old in enumerate(used_pids)}
        compact_paradigms = [paradigms[old] for old in used_pids]
        compact_nouns = [(lem, sd, meta, pid_remap[pid]) for lem, sd, meta, pid in cur_nouns]

        raw, gz = pack_binary(compact_nouns, compact_paradigms, cur_adjs, verb_stem_entries, exact_verb_entries)
        if len(gz) <= MAX_GZ_BYTES or (n_limit <= 15000 and a_limit <= 5000):
            break
        if n_limit > 20000:
            n_limit -= 2000
        elif a_limit > 6000:
            a_limit -= 1000
        else:
            n_limit -= 1000

    with open(OUT_PATH, 'wb') as f:
        f.write(gz)

    print(
        f'Saved {OUT_PATH}: {len(gz) / 1024:.1f} KB gz ({len(raw) / 1024:.1f} KB raw) in {time.time() - t0:.2f}s'
    )
    print(
        f'  paradigms={len(compact_paradigms)}, nouns={len(compact_nouns):,}, '
        f'adjs={len(cur_adjs):,}, verbStems={len(verb_stem_entries):,}, exactVerbs={len(exact_verb_entries):,}'
    )


if __name__ == '__main__':
    main()
