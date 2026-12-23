"""Self-contained RU/EN lexicon for the synthetic error-detection dataset.

The lexicon is authored for this research prototype (plus nominative brand names
and deterministic invented brand-like names).  It deliberately does NOT read
the extension dictionaries or any T9 benchmark/holdout files, so training data
has clear provenance and cannot overlap protected evaluation sets.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Iterable

from .common import LEXICON_VERSION, stable_digest

TOKEN_RE = re.compile(r"^[A-Za-zА-Яа-яЁё0-9._/@+#'-]+$")
MAX_TOKEN_LEN = 32
MIN_TOKEN_LEN = 2


@dataclass(frozen=True)
class LexiconEntry:
    token: str
    family: str
    category: str  # common | colloquial | technical | brands | rare_valid | mixed
    language: str  # ru | en | mixed
    subcategory: str = ""


def _words(s: str) -> list[str]:
    return [w for w in s.split() if w]


def _normalize(token: str) -> str:
    return unicodedata.normalize("NFC", token.strip())


def _valid_token(token: str) -> bool:
    if not (MIN_TOKEN_LEN <= len(token) <= MAX_TOKEN_LEN):
        return False
    if not TOKEN_RE.match(token):
        return False
    return any(ch.isalpha() for ch in token)


def _script_language(token: str) -> str:
    has_ru = any("а" <= ch.lower() <= "я" or ch.lower() == "ё" for ch in token)
    has_en = any("a" <= ch.lower() <= "z" for ch in token)
    if has_ru and has_en:
        return "mixed"
    if has_ru:
        return "ru"
    if has_en:
        return "en"
    return "mixed"


COMMON_RU_FAMILIES = {
    "дом": "дом дома дому домом доме домашний домашняя домашнее домашние",
    "работа": "работа работы работе работу работой работать работает работают работник работница",
    "время": "время времени временем временный временно современный современная современное",
    "человек": "человек человека человеку человеком люди людей людям человеческий",
    "жизнь": "жизнь жизни жизнью жить живу живёшь живут живой живая",
    "день": "день дня дню днём дни дней дневной дневник",
    "слово": "слово слова слову словом словарь словаря словесный",
    "город": "город города городу городом городе городской городская горожанин",
    "страна": "страна страны стране страну страной страновой",
    "вода": "вода воды воде воду водой водный водяной наводнение",
    "книга": "книга книги книге книгу книгой книжный книжка книжки",
    "друг": "друг друга другу другом друзья друзей дружить дружба дружный",
    "ночь": "ночь ночи ночью ночной ночевать полночь",
    "утро": "утро утра утру утром утренний утренняя",
    "школа": "школа школы школе школу школой школьник школьный",
    "семья": "семья семьи семье семью семьёй семейный семейная",
    "земля": "земля земли земле землю землёй земной земляной",
    "свет": "свет света свету светом свете светлый светлая освещение",
    "стол": "стол стола столу столом столе столик настольный",
    "окно": "окно окна окну окном окне окошко оконный",
    "дверь": "дверь двери дверью дверной дверца",
    "дорога": "дорога дороги дороге дорогу дорожный дорожка",
    "машина": "машина машины машине машину машиной машинный машинист",
    "письмо": "письмо письма письму письмом письме письменный письменность",
    "рука": "рука руки руке руку рукой ручной наручный",
    "нога": "нога ноги ноге ногу ногой ножной",
    "голова": "голова головы голове голову головой головной",
    "глаз": "глаз глаза глазу глазом глазах глазной",
    "лицо": "лицо лица лицу лицом лице личный личность",
    "сердце": "сердце сердца сердцу сердцем сердечный",
    "душа": "душа души душе душу душой душевный",
    "мысль": "мысль мысли мыслью мыслить мышление",
    "память": "память памяти памятью памятный запоминать",
    "знание": "знание знания знанию знанием знающий",
    "язык": "язык языка языку языком языки языковой",
    "речь": "речь речи речью речевой",
    "звук": "звук звука звуку звуком звуки звуковой",
    "голос": "голос голоса голосу голосом голоса голосовой",
    "музыка": "музыка музыки музыке музыку музыкой музыкальный",
    "песня": "песня песни песне песню песней песенный",
    "игра": "игра игры игре игру игрой играть играет играют игровой",
    "спорт": "спорт спорта спорту спортом спортивный спортсмен",
    "здоровье": "здоровье здоровья здоровью здоровьем здоровый здоровая",
    "врач": "врач врача врачу врачом врачи врачебный",
    "больница": "больница больницы больнице больницу больницей больничный",
    "лекарство": "лекарство лекарства лекарству лекарством лекарственный",
    "еда": "еда еды еде еду едой съесть",
    "хлеб": "хлеб хлеба хлебу хлебом хлебный",
    "молоко": "молоко молока молоку молоком молочный",
    "чай": "чай чая чаю чаем чайный",
    "кофе": "кофе кофейный кофейня",
    "яблоко": "яблоко яблока яблоку яблоком яблочный",
    "дерево": "дерево дерева дереву деревом деревья деревянный",
    "лес": "лес леса лесу лесом леса лесной",
    "поле": "поле поля полю полем поля полевой",
    "река": "река реки реке реку рекой речной",
    "море": "море моря морю морем морской",
    "озеро": "озеро озера озеру озером озёрный",
    "гора": "гора горы горе гору горой горный",
    "небо": "небо неба небу небом небесный",
    "солнце": "солнце солнца солнцу солнцем солнечный",
    "луна": "луна луны луне луну луной лунный",
    "звезда": "звезда звезды звезде звезду звездой звёздный",
    "погода": "погода погоды погоде погоду погодой погодный",
    "зима": "зима зимы зиме зиму зимой зимний",
    "весна": "весна весны весне весну весной весенний",
    "лето": "лето лета лету летом летний",
    "осень": "осень осени осенью осенний",
    "дождь": "дождь дождя дождю дождём дожди дождливый",
    "снег": "снег снега снегу снегом снежный снежный",
    "ветер": "ветер ветра ветру ветром ветреный",
    "огонь": "огонь огня огню огнём огни огненный",
    "тепло": "тепло тепла теплу теплом тёплый тёплая",
    "холод": "холод холода холоду холодом холодный холодная",
    "цена": "цена цены цене цену ценой ценный",
    "деньги": "деньги денег деньгам деньгами денежный",
    "магазин": "магазин магазина магазину магазином магазины магазинный",
    "покупка": "покупка покупки покупке покупку покупкой покупать",
    "товар": "товар товара товару товаром товары товарный",
    "заказ": "заказ заказа заказу заказом заказы заказать",
    "доставка": "доставка доставки доставке доставку доставкой доставить",
    "телефон": "телефон телефона телефону телефоном телефоны телефонный",
    "компьютер": "компьютер компьютера компьютеру компьютером компьютеры компьютерный",
    "интернет": "интернет интернета интернету интернетом интернетовский",
    "программа": "программа программы программе программу программой программный",
    "система": "система системы системе систему системой системный",
    "задача": "задача задачи задаче задачу задачей задачи задачный",
    "вопрос": "вопрос вопроса вопросу вопросом вопросы вопросник",
    "ответ": "ответ ответа ответу ответом ответы ответить",
    "пример": "пример примера примеру примером примеры примерный",
    "число": "число числа числу числом числа числовой",
    "буква": "буква буквы букве букву буквой буквенный",
    "текст": "текст текста тексту текстом тексты текстовый",
    "страница": "страница страницы странице страницу страницей страничный",
    "файл": "файл файла файлу файлом файлы файловый",
    "новый": "новый новая новое новые нового новому новым новых",
    "большой": "большой большая большое большие большого большому большим больших",
    "маленький": "маленький маленькая маленькое маленькие маленького маленькому",
    "хороший": "хороший хорошая хорошее хорошие хорошего хорошему",
    "плохой": "плохой плохая плохое плохие плохого плохому",
    "русский": "русский русская русское русские русского русскому",
    "английский": "английский английская английское английские английского английскому",
    "сегодня": "сегодня сегодняшний сегодняшняя сегодняшнее",
    "завтра": "завтра завтрашний завтрашняя завтрашнее",
    "вчера": "вчера вчерашний вчерашняя вчерашнее",
    "пожалуйста": "пожалуйста",
    "спасибо": "спасибо",
    "здравствуйте": "здравствуйте здравствуй",
    "сейчас": "сейчас",
    "потом": "потом",
    "очень": "очень",
    "хорошо": "хорошо",
    "плохо": "плохо",
    "можно": "можно",
    "нужно": "нужно",
    "надо": "надо",
    "будет": "будет будут будешь будем",
    "было": "было была были был",
    "есть": "есть",
    "нет": "нет",
    "который": "который которая которое которые которого которой которых",
    "какой": "какой какая какое какие какого какой каких",
    "где": "где",
    "когда": "когда",
    "куда": "куда",
    "откуда": "откуда",
    "почему": "почему",
    "зачем": "зачем",
    "как": "как",
    "так": "так",
    "там": "там",
    "тут": "тут",
    "здесь": "здесь",
    "всегда": "всегда",
    "никогда": "никогда",
    "иногда": "иногда",
    "часто": "часто",
    "редко": "редко",
    "много": "много",
    "мало": "мало",
    "лучший": "лучший лучшая лучшее лучшие лучшего",
}

COMMON_EN_FAMILIES = {
    "work": "work works worked working worker workers workplace",
    "time": "time times timed timing timely",
    "home": "home homes homework hometown homemade",
    "house": "house houses housing household households",
    "book": "book books booked booking bookstore bookcase",
    "friend": "friend friends friendly friendship unfriendly",
    "school": "school schools schooling schoolboy schoolgirl",
    "water": "water waters watered watering waterfall",
    "light": "light lights lighted lighting lighter lighthouse daylight",
    "night": "night nights nightly midnight overnight",
    "morning": "morning mornings",
    "family": "family families familiar familiarity",
    "country": "country countries countryside",
    "city": "city cities citizen citizens citizenship",
    "street": "street streets streetlight",
    "write": "write writes writing writer writers written rewrite rewriting",
    "read": "read reads reading reader readers readable unreadable",
    "speak": "speak speaks speaking speaker speakers speech speeches",
    "listen": "listen listens listening listener listeners",
    "learn": "learn learns learning learner learners learned",
    "teach": "teach teaches teaching teacher teachers",
    "build": "build builds building buildings builder builders rebuild rebuilt",
    "create": "create creates created creating creation creative creativity creator",
    "develop": "develop develops developed developing development developer developers",
    "manage": "manage manages managed managing manager managers management",
    "use": "use uses used using useful useless user users usage reusable",
    "help": "help helps helped helping helpful helpless helper",
    "play": "play plays played played playing player players playful",
    "move": "move moves moved moving movement",
    "change": "change changes changed changing changeable exchange",
    "open": "open opens opened opening opener openly",
    "close": "close closes closed closing closely closure",
    "start": "start starts started starting starter restart",
    "finish": "finish finishes finished finishing finisher",
    "ask": "ask asks asked asking",
    "answer": "answer answers answered answering answerable unanswered",
    "find": "find finds finding findings finder",
    "think": "think thinks thinking thinker thinkers rethink",
    "know": "know knows knowing known knowledge knowledgeable unknown",
    "see": "see sees seeing seen unseen foreseeable",
    "look": "look looks looked looking lookout overlook",
    "come": "come comes coming newcomer outcome",
    "go": "go goes going gone outgoing undergo",
    "take": "take takes taking taken mistake mistaken overtake",
    "give": "give gives giving given forgive forgiveness",
    "make": "make makes making maker remake makeover",
    "get": "get gets getting gotten forget forgotten",
    "put": "put puts putting input output",
    "keep": "keep keeps keeping keeper keepsake upkeep",
    "hold": "hold holds holding holder holders household threshold",
    "turn": "turn turns turned turning return returned returning",
    "call": "call calls called calling caller recall callback",
    "wait": "wait waits waited waiting waiter await awaiting",
    "live": "live lives lived living alive lively",
    "love": "love loves loved loving lovely beloved lover",
    "eat": "eat eats eating eaten eater eatery",
    "drink": "drink drinks drinking drank drunk drinkable",
    "sleep": "sleep sleeps sleeping slept sleepy asleep sleeper",
    "walk": "walk walks walked walking walker sidewalk walkway",
    "run": "run runs running runner runners runaway overrun",
    "drive": "drive drives driven driving driver drivers driveway",
    "fly": "fly flies flying flew flown flight flights flyer",
    "travel": "travel travels traveled traveling traveler travelers",
    "buy": "buy buys buying bought buyer buyers buyout",
    "sell": "sell sells selling sold seller sellers resell",
    "pay": "pay pays paying paid payment payments payable unpaid",
    "send": "send sends sending sent sender resend unsent",
    "receive": "receive receives received receiving receiver reception receipt",
    "choose": "choose chooses choosing chosen choice choices choosy",
    "decide": "decide decides decided deciding decision decisions decisive",
    "explain": "explain explains explained explaining explanation explanations explanatory",
    "describe": "describe describes described describing description descriptions descriptive",
    "compare": "compare compares compared comparing comparison comparisons comparable",
    "measure": "measure measures measured measuring measurement measurements measurable",
    "improve": "improve improves improved improving improvement improvements",
    "require": "require requires required requiring requirement requirements",
    "provide": "provide provides provided providing provider providers provision",
    "support": "support supports supported supporting supporter supporters supportive",
    "report": "report reports reported reporting reporter reporters reportedly",
    "check": "check checks checked checking checker checklist checkout",
    "test": "test tests tested testing tester testers",
    "plan": "plan plans planned planning planner planners unplanned",
    "design": "design designs designed designing designer designers redesign",
    "project": "project projects projected projecting projection projector",
    "problem": "problem problems problematic",
    "question": "question questions questioned questioning questionable unquestionably",
    "place": "place places placed placing placement",
    "world": "world worlds worldwide",
    "people": "people peoples",
    "person": "person persons personal personally personality",
    "child": "child children childhood childish",
    "woman": "woman women",
    "food": "food foods foodie",
    "money": "money monetary",
    "market": "market markets marketing marketer",
    "phone": "phone phones phoned phoning smartphone",
    "computer": "computer computers computing",
    "internet": "internet intranet",
    "program": "program programs programmed programming programmer programmers",
    "system": "system systems systemic systematic",
    "number": "number numbers numbered numbering numerous",
    "letter": "letter letters lettering",
    "word": "word words worded wording wordy",
    "page": "page pages paged paging",
    "color": "color colors colored coloring colorful",
    "music": "music musical musician musicians",
    "story": "story stories",
    "picture": "picture pictures pictured picturing",
    "nature": "nature natural naturally",
    "weather": "weather",
    "summer": "summer summers",
    "winter": "winter winters",
    "spring": "spring springs",
    "autumn": "autumn autumnal",
    "river": "river rivers",
    "sea": "sea seas seaside",
    "mountain": "mountain mountains",
    "forest": "forest forests forestry",
    "road": "road roads roadside",
    "car": "car cars",
    "train": "train trains trained training trainer",
    "plane": "plane planes",
    "doctor": "doctor doctors doctoral",
    "hospital": "hospital hospitals",
    "medicine": "medicine medicines medical",
    "health": "health healthy healthier unhealthy",
    "sport": "sport sports sporting",
    "game": "game games gaming gamer gamers",
    "song": "song songs",
    "voice": "voice voices voiced",
    "sound": "sound sounds sounded sounding",
    "idea": "idea ideas ideal",
    "mind": "mind minds minded mindful",
    "memory": "memory memories memorable",
    "language": "language languages linguistic",
    "speech": "speech speeches",
}

COMMON_RU_EXTRA_FAMILIES = {
    "кто": "кто кого кому кем ком",
    "кот": "кот кота коту котом коты котов котик",
    "лук": "лук лука луку луком луки",
    "люк": "люк люка люку люком люки",
    "компания": "компания компании компанию компанией компаний",
    "кампания": "кампания кампании кампанию кампанией кампаний",
    "порог": "порог порога порогу порогом пороги порогов",
    "порок": "порок порока пороку пороком пороки пороков",
    "плод": "плод плода плоду плодом плоды плодов",
    "плот": "плот плота плоту плотом плоты плоты",
    "пруд": "пруд пруда пруду прудом пруды прудов",
    "прут": "прут прута пруту прутом прутья прутьев",
    "код": "код кода коду кодом коды кодов",
    "сом": "сом сома сому сомом сомы сомов",
    "сам": "сам сама само сами самого самому",
    "бак": "бак бака баку баком баки баков",
    "бок": "бок бока боку боком бока боков",
    "доска": "доска доски доске доску доской досок",
    "дочка": "дочка дочки дочке дочку дочкой дочек",
    "стена": "стена стены стене стену стеной стен",
    "сцена": "сцена сцены сцене сцену сценой сцен",
    "точка": "точка точки точке точку точкой точек",
    "суп": "суп супа супу супом супы супов",
    "суд": "суд суда суду судом суды судов",
    "мак": "мак мака маку маком маки маков",
    "рак": "рак рака раку раком раки раков",
    "гость": "гость гостя гостю гостем гости гостей",
    "кость": "кость кости костью костей косточка",
    "лес": "лес леса лесу лесом леса лесов",
    "лез": "лез лезла лезли лезть",
    "коса": "коса косы косе косу косой косы",
    "коза": "коза козы козе козу козой коз",
    "гора": "гора горы горе гору горой гор",
    "горе": "горе горя горю горем",
    "сыр": "сыр сыра сыру сыром сыры сыров",
    "сор": "сор сора сору сором",
    "дом": "дом дома дому домом доме домашний",
    "том": "том тома тому томом тома томов",
    "мир": "мир мира миру миром мире мирный",
}

COMMON_EN_EXTRA_FAMILIES = {
    "form": "form forms formed forming formal format",
    "from": "from",
    "trial": "trial trials",
    "trail": "trail trails",
    "united": "united uniting",
    "untied": "untied untie unties",
    "casual": "casual casually casualness",
    "causal": "causal causally causality",
    "angel": "angel angels",
    "angle": "angle angles angled",
    "desert": "desert deserts",
    "dessert": "dessert desserts",
    "quiet": "quiet quietly quietness",
    "quite": "quite",
    "affect": "affect affects affected affecting",
    "effect": "effect effects effected effective",
    "compliment": "compliment compliments complimented",
    "complement": "complement complements complemented",
    "stationary": "stationary",
    "stationery": "stationery",
    "breath": "breath breaths",
    "breathe": "breathe breathes breathed breathing",
    "advice": "advice",
    "advise": "advise advises advised advising",
    "course": "course courses",
    "coarse": "coarse coarsely",
    "whole": "whole wholly",
    "hole": "hole holes",
    "then": "then",
    "than": "than",
    "were": "were",
    "where": "where wherever",
    "passed": "passed",
    "past": "past",
    "manager": "manager managers managerial",
    "manger": "manger mangers",
    "accept": "accept accepts accepted accepting",
    "except": "except excepting exception",
    "lose": "lose loses losing lost",
    "loose": "loose loosely loosen",
    "principal": "principal principals",
    "principle": "principle principles",
    "stationary-state": "stationary-state",
    "piece": "piece pieces",
    "peace": "peace peaceful peacefully",
}

COLLOQUIAL_RU = """
щас чё че норм спс пж пжл пож сяб здарова прив приветик ваще короч капец ниче ничё чуток ща
мб хз имхо лол кек рофл кринж краш имба чилл чиллить агриться беситься офигеть обалдеть
прикольно классно круто супер топчик зашибись фигня фигню тема тему базар тура движ лайк лайки
репост сторис стрим стримить видос фоточка фотки себяшка бустер скипнуть забить забил забей
хайп хайповый го гоу погнали двинули сорян сорри окей ок ага угу неа типа вроде кароч кароче
вообще чутка жесть жестко жесткий пипец беда ужас кошмар прелесть няшка милота залипать
залипаю залип хайпануть кринжовый токсик буллинг вайб вайбовый атмосфера лампово уютно
душевно по-братски по-любому походу по-ходу видимо наверное наверно внатуре реально
капец просто дичь жуть класс суперски блин блинчик черт ёлки ёпрст упс ой агась ясно понятно
ясн понял принял погнали полетели хорош хватит давай давайте ну-ка эй алло привет-привет
пока пока-пока увидимся спокночи доброе утро добрый вечер какдела чекак нормдела всёок
ваще-то всё-таки как-то что-то где-то когда-то почему-то зачем-то
лан ланчок агась ням нямка хаха хахаха хех хих ахах ойой вау ухты ого
чел челик чекай чекнуть кину скинь кидай глянь гляну зырь зырим пиши напишу
мем мемы мемчик мемный стрим стримить лайк лайкнуть лайки лайкать шерить шарить
пофиг фиолетово нормок походу вроде реально внатуре капец жесть жуть классно
круто суперски зашибись офигенно обалденно прикольно угарно смешно ржачно
понятно ясн ясно понял принял погнали полетели давай давайте хватит хорош
кринжово вайбово атмосферно лампово уютно душевно мило няшно милота
сорян сорь сорри сори извиняюсь простите прости
чё-то чёто че-то что-то как-то где-то когда-то зачем-то почему-то
кот чатик флудилка вайб-чек вайбчек кринж-контент мем-культура
стрим-сетап стрим-рум ламповый-вечер уютненько по-домашнему
шедевруха топовость классность зачётность кайфовость
бесячка бесячевый выбешивать раздражает раздражающе
восхитительно восторг восторженно прелестно чудненько
облом обломчик обломаться обломно невезуха невезение
запариться запарно запарка аврал авралить
тупить затупить протупить натупить
глючить заглючить переглючить глюкануть
лагать залагать лагать
лагать лагаю лагал лагает лагнуло
чинить починить зачинить починяю
тестить протестить тестирование тестировщик
дебажить задебажить дебажу дебажил
релизить зарелизить релизим релизил
фиксить зафиксить фиксим фиксил
ишью ишьюшка ишьюс ишьюсы
пулл-реквест пуллреквест пулл-реквеста пуллреквесты
мержить смержить мержим мержил
коммитить закоммитить коммитим коммитил
апдейт апдейтить апдейтнул апдейтнуться
апдейтнуть заапдейтить обновлёнка обновление
скачать скачивать скачал скачанный
загрузить загружать загрузил загруженный
выгрузить выгружать выгрузил выгруженный
прикрепить прикреплять прикрепил прикреплённый
переслать пересылать переслал пересланный
перекинуть перекидывать перекинул
скинуть скидывать скинул скинутый
закинуть закидывать закинул закинутый
накидать накидывать накидал накиданный
подкинуть подкидывать подкинул подкинутый
докинуть докидывать докинул
сохранить сохранять сохранил сохранённый
сохраниться сохраняется сохранилось
удалиться удаляется удалилось
скачаться скачивается скачалось
зависнуть зависает зависло
перезагрузить перезагружать перезагрузил
выключить выключать выключил выключенный
включить включать включил включённый
отключить отключать отключил отключённый
подключить подключать подключил подключённый
переподключить переподключать переподключил
настроить настраивать настроил настроенный
перенастроить перенастраивать перенастроил
откатить откатывать откатил откаченный
откатиться откатываться откатилось
обновить обновлять обновил обновлённый
обновиться обновляется обновилось
починить починяться починилось
сломаться ломается сломалось поломка поломки
глюк глючный глючно глюкануть
баг бажный багнутый забагать
фича фичный фичевый фички
фикс фиксовый фиксануть
релиз релизный релизить
деплой деплойный деплоить
конфиг конфижный конфигнуть
скрипт скриптовый скриптануть
модуль модульный модулить
пакет пакетный пакетик
плагин плагинный плагинить
шаблон шаблонный шаблонить
сниппет сниппетик сниппетный
макрос макросный макросить
хоткей хоткеи хоткейный
шорткат шорткаты шорткатный
таб табы табнуть
тред тредовый тредить
пост постовый постить запостить
репост репостить репостнуть
лайк лайкнуть лайкать лайковый
дизлайк дизлайкнуть дизлайкать
коммент комментить закомментить
реплай реплаить ответить
сабскрайб сабскрайбить подписка подписочка
донат донатить задонатить донатик
стрим стримить застримить стримчик
коллаб коллабить коллабнуть
челлендж челленджить челленджер
тренд трендовый трендить заттрендить
вайб вайбовый вайбить вайбануть
кринж кринжовый кринжевать кринжануть
рофл рофлить рофлянка рофлянуть
мем мемный меметичный мемас
токсик токсичный токсичить затоксичить
буллить забуллить буллинг буллят
хайп хайповый хайпануть
имба имбовый имбаланс
топ топовый топчик топово
фейл фейловый фейлить зафейлить
эпик эпичный эпично эпичность
лул лулик лулить
кек кекать кекнуть
вау вау-эффект вау-вау
ништяк ништячный
зашквар зашкварный
стыдоба стыдобушка
кайф кайфовый кайфануть
лафа лафовый
халява халявный халявщик
шара шарный
бонус бонусный бонусить
плюшка плюшечка
фишка фишечный фишечка
мулька мулечка
тема темка темочка
движ движовый движуха
туса тусовка тусоваться тусовочный
движуха движухнуть
базар базарный базарить
треп трёп трепаться потрещать
пообщаться поболтать поболтаем
созвон созвониться созваниваться
созвончик созвонный
переписка переписочка переписываться
мессенджер мессенджеры мессенджерный
телега тележка тележный
вк вконтакте вконтактик
ютуб ютубчик ютубный
тикток тиктокер тиктокерша
инста инсточка инстаграмный
телеграм телеграмчик телеграмный
ватсап ватсапик
дискорд дискордик дискордный
щас-щас сиюсекундочку секундочку минутку погодь обожди подожди погоди
классняк топово топчик огонь огонёк пушка имба переоценёнка недооценёнка
кринжмастер мемас мемасик мемасики видосик видосики сторисик рилс рилсик
тред треды постик пост посты реплай реплаи апвоут даунвоут лайкос
стримерша стримчик зритель зрители подписчик подписчики донов донейшн
чат чатик чатиться флуд флудить троллинг тролли хейтер хейтеры хейтить
токсик токсичность буллить буллинг вайбчек романтизация рефлексия рефлексировать
залипон залипалово пофигизм пофигист забить-забить наброситься накинуть
инфа инфы информацию инфа-сотка инфа-сто-процентов пруф пруфы пруфани
фейк фейки фейковый кринжак кринжануть рофлить рофлянка лолка лолкать
агриться агрюсь агрился бомбить бомбит бомбануло подгорать подгорело
зашквар зашквариться позорник позорно стыдоба стыдобища
кайф кайфово кайфануть кайфули кайфовать вкайф невкайф
ништяк ништяки ништяково зачёт зачётно зачётный зачётик
жесть жестяк жестик жесточайше мощно мощняк мощь
дичь дичища дичинушка бред бредятина бредовый чушь чухня
фигня фигняшка фигняшный ерунда ерундовина чепуха ахинея
засада засадочка напряг напряжёнка запарка запариться запарно
духота душно душнила душнить токсичить
милота милотень няшно няшность няшечка няшный
лампово ламповость уютненько душевненько тепло-тепло
ржака ржач ржачно ржаться угорать угар угарный
смеха ради смешнотики смехотень хохотать хохотун
топорный топорно кривовато кривенько так-себе середнячок
шедеврально шедевр шикарно шикарный шик блеск
кошмарно ужасно ужастик жуть жутик страшилка
офигенно офигенчик обалденно обалдеть балдёж
ошарашить ошарашен выпасть в осадок выпал
зависнуть зависаю зависончик тупить затуп
глюк глючит глючный глюкануло лагает лаги лаг
багануть баганул бажина багованно
деплоить задеплоить откатить откатик перезалить
закинуть закидываю скинуть скидываю перекинуть
глянуть гляну глянь-ка зыркнуть зырк зыркнул
черкануть чиркануть накидать накидаю накидал
подскажи подскажите подсказочка наводочка наводка
сори-сори извинямба извиняюсь-извиняюсь прошу прощения
спс-спс пасибочки спасибочки благодарочка благодарствую
здарова-здарова приветос приветики салют-салют
пока-пока до-встречи увидимся-увидимся созвон созвончик
спокночи спокойной-ночи доброе-утро добрый-вечер
хайп-трейн хайповать хайпожор хайпожоры хайпочка
мем-генератор мем-фабрика мем-шаблон мем-стрим
кринж-ролик кринж-момент кринж-история кринж-вечер
вайб-сессия вайб-кухня вайб-музыка вайб-фильм
ламп-стрим ламп-чат ламп-вечер ламп-компания
топ-список топ-модель топ-релиз топ-игра топ-сериал
треш-контент треш-стрим треш-ролик треш-мем
жиза жиза-жиза жизать жизанул жизненно жизняк
база база-база базировать базанул базарчик
кринж-кринж кринжануть кринжовый-кринжовый
мемас-мемас мемасик-мемасик рофлянка-рофлянка
чилл-зона чилл-аут чиллить-чиллить
агро-режим агро-чат агро-стрим
токсик-чат токсик-коммент токсик-сообщество
душнила-режим душнила-чат душнить-душнить
нытик нытьё нытики ныть ныть-ныть
позитивчик позитив позитивный позитивиться
негативчик негатив негативный негативиться
угарчик угарно угарный-угарный
ржач-ржач ржачно-ржачно ржач-стрим
шедевр-шедевр шедеврально-шедеврально
топчик-топчик топово-топово классно-классно
сорянчик сорян-сорян извинямба-извинямба
спасибчик спасибочки-спасибочки благодарочка-благодарочка
приветик-приветик здарова-здарова салют-салют
погоди-погоди обожди-обожди секундочку-секундочку
минуточку-минуточку минутку-минутку
щас-щас ща-ща щас-сейчас
"""

COLLOQUIAL_EN = """
gonna wanna gotta kinda sorta dunno yep yup nope nah yeah yay whoa wow oops ouch hmm uh um eh meh
lol lmao rofl omg wtf brb btw tbh imo imho idk afk asap fyi fomo yolo sus cap cringe based slay
vibe vibes flex ghosted salty shady bougie lowkey highkey deadass irl dm dms rn thx thnx ty pls plz
sry srry cuz coz lemme gimme outta ma ya yo sup wassup fam bro bruh dude sis homie bestie ngl fr
frfr smh fml gg wp glhf ez noob newbie pro op nerf buff lag laggy ping rickroll meme memes viral
stream streamer vlog vlogger selfie selfies hashtag emoji emojis unboxing giveaway spam ghost
doomscroll doomscrolling binge googling googled texting texted friending lmao ikr omfg rn tfw mfw
irl tldr eli5 ama psa nvm jk rly idc idgaf tbf wdym hbu hmu ly sm luv xoxo
bruh sheesh yeet bet slaps mid goated rizz delulu vibing cringe sus cap flex ghost
lowkey highkey deadass fam bro dude sis homie bestie ngl frfr smh fml gg wp glhf
ez noob newbie pro op nerf buff lag laggy ping meme memes viral
stream streamer vlog vlogger selfie selfies hashtag emoji emojis unboxing giveaway spam
doomscroll doomscrolling binge googling googled texting texted friending
bromance frenemy ghosting ghosted stan stans stanned stumping simp simping simps
rizz rizzing rizzler delulu aura mewing skibidi brainrot gyatt bussin bussing
sigma alpha beta omega chad gigachad mid ratatouille glowup glow-up sidequest
hater haters hating hype hyped hyping flex flexing flexed flexer grind grinding
grindset hustle hustler sidehustle hustleculture burnout burntout overworked underpaid
vibecheck vibe-check vibechecking energy frequency manifestation manifesting
situationship situationships breadcrumbing gaslight gaslighting lovebombing
doompost doomer doomposting hopepost copepost copemaxing blackpill redpill bluepill
touchgrass touch-grass grass-touching chronically-online online persona
repost reposting reposted snippet snippets thumbnail thumbnails b-roll unbox unboxed
collab collabs collabing collabed shoutout shoutouts subscribe subscribed subscribing
subscriber subscribers subscribercount viewcount likecount commentcount
commenter commenters comment-section community-post communitypost
livestream livestreaming livestreamer co-stream costream host hosting hosted
speedrun speedrunning speedrunner glitchless anypercent randomizer
speedruntech framewar framewars framerate fpsdrop lagspike pingpong packetloss
hitbox hitboxes hurtbox respawn respawning respawned checkpoint loadout loadouts
grindspot farming farmed farming xp xp-farm leveling levelup prestige prestiged
metagame meta-gaming tierlist tier-list overpowered underpowered rebalanced
rebalance patchnotes patch-notes hotfix nerfing buffing buffed nerfed
quickscope noscope flick flicked flicking aim aimtrain aim-training
clip clips clipping streamclip highlight highlightreel reel reels
thread threads posting posted replying replied quoting quoted
bookmark bookmarks bookmarking bookmarklet newsletter newsletters substack
podcast podcasts podcaster podcasting episode episodes season seasonfinale
bingeable binge-watch binge-watching watchlist watchparty watchalong
spoiler spoilers spoilery no-spoilers synopsis recap recaps
canon canonically headcanon fanon fanfic fanfics fanfiction fanart fanedit
cosplay cosplayer cosplaying fandom fandoms stanaccount fanaccount
memeing memed memeworthy dank dankmeme normie normies boomer zoomer millennial
genz gen-z genalpha boomerang okboomer ok-zoomer
bet betcha betcha-bet no-cap cap-nocap periodt slay slayed slaying slaya
mother serve serving served ate ate-it left-no-crumbs
itgirl it-boy maincharacter main-character main-character-energy
npc npcs npcenergy sidecharacter side-character plot armor plotarmor
redflag redflags greenflag greenflags ick icks icked icky
ghostlight ghostlights softlaunch soft-launch hardlaunch hard-launch
situationsituationship rebound rebounds reboundrelationship
ex exes exfriend ex-friend situationshipstatus
sneaky-link sneakylink linkinbio link-in-bio bio-link
dm me dm-me dmmed dmed dming inbox inboxes inboxed
retweet retweets retweeted retweeting quote-tweet quotetweet quote-tweeted
tweet tweets tweeted tweeting tweetstorm tweetdeck
hashtagging trend trending trends trendsetter viralvideo viralpost
algorithm algorithms algorithmically feed feeds fyp foryou for-you-page
unfollow unfollowed unfollowing unfollower unfollowers
block blocked blocking blocker blocklist mute muted muting mutebutton
report reported reporting reportbutton communityguidelines
shadowban shadowbanned shadowbanning deplatform deplatformed deplatforming
cancel cancelculture canceled cancelled canceling cancelling canceler
callout callouts calloutpost calloutculture dragging dragged drag
receipts received-receipts tea spillingtea spill-the-tea
clapback clapbacks clapbacked read read-for-filth reading
flexculture flex-culture humblebrag humblebragging humblebragged
softboy softgirl softboi eboy egirl e-boy e-girl
cottagecore goblincore normcore darkacademia lightacademia
aesthetic aesthetics aesthetician vibecoding vibecode vibecoded
vibecoder prompt prompt-engineering promptengineer promptinject
chatbot chatbots ai-agent ai-agents agentic autonomous-agent
rag llm llms slm slms multimodal diffusion-gen membership
jailbreak jailbreaking jailbroken guardrails guardrail
hallucinate hallucinating hallucination hallucinations
fine-tune finetune finetuned finetuning finetuner
quantize quantized quantization int8 int4 gguf safetensors
tokenizer tokenizers tokenize tokenized tokenizing embedding embedding-model
inference-server model-card modelcard benchmarks leaderboard eval evals
benchmarking dataset datasets dataloader tokenizer-config
aigc aiart ai-art aigenerated ai-generated synthetic-media deepfake deepfakes
prompt-chaining chain-of-thought cot cot-prompt zero-shot few-shot
system-prompt user-prompt prompt-template prompt-library
vibes vibe-check vibe-checker vibechecker
vibey vibiest vibechecking vibesession vibetrain
memeable memeability memepage memepost memelord memelords
cringepost cringetopia cringefest cringeworthy cringebait
basedtake hot-take hottake takes hot-takes
speedrun-clip clipfarm clipper clippers clipchannel
streamclip streamclips streamhighlight streamhighlights
commentbait engagementbait clickbait clickbaity clickbaiter
ragebait ragebaiting ragebaitpost ragebaiting
sub-bait subscriberbait likebait sharebait
trendjack trendjacking trendjacker trendhopping
twitterthread tweetthread threadreader threadstorm
hashtagchallenge hashtaggame hashtagtrend
discordserver discordbot redditpost redditthread subreddit
telegramchannel telegrampost whatsappgroup whatsappchat
instastory instapost instareel instagramreel
tiktokvideo tiktoktrend tiktokdance tiktokfilter
youtubevideo youtubechannel youtuber youtubers
twitchstream twitchchat twitchclips twitchclipper
podcastclip podcastclips podcastguest podcastguest
newsletterpost substackpost blogpost blogposting
aiartwork aiimage aiimages aivideo aivideos aivoice
promptdump promptdump promptshare promptswap
llmops llmbench llmeval llmjudge llmrouter
agenticworkflow agenticflow agenticloop agenticstack
ragpipeline ragstack ragarray ragindex
vectordb vectordbs vectoretrieval vectorsearch
embeddingstore embeddingcache embeddingindex
finetunetune finetunelab finetunerecipe
quantizedmodel quantizedweights quantload quantkernel
modelfile modelcard modelcards modelserver
inferenceapi inferenceengine inferenceendpoint
tokenbudget tokenlimit tokenwindow tokencontext
contextwindow contextlength contextlimit
hallucinationcheck hallucinationrate
deepfakevideo deepfakeaudio deepfakeimage
syntheticdata syntheticdataset syntheticcorpus
dataaugmentation dataaugment dataaugmented
labelleddata labeleddata weaklabels weaksupervision
crowdlabel crowdlabeling annotator annotators
redteam redteaming redteamers safetyeval safetyevals
alignment alignmenttax rewardmodel rewardhacking
rollout rollouts trajectory trajectories
toolcall toolcalls functioncall functioncalls
chainofthought treethoughts selfconsistency
systemprompt userprompt assistantprompt
promptinjection promptinjection jailbreakprompt
"""

# Russian technical roots with explicit inflectional forms to keep word families
# together during the family-level split.
TECH_RU_FAMILIES = {
    "кэш": "кэш кеш кэша кеша кэши кеши кэшировать кэширование",
    "бэкенд": "бэкенд бекенд бэкенда бекенда бэкенды бэкендов",
    "фронтенд": "фронтенд фронтенда фронтенды фронтендов",
    "деплой": "деплой деплоя деплои деплоить деплоймент",
    "релиз": "релиз релиза релизу релизы релизов релизный",
    "репозиторий": "репозиторий репозитория репозитории репозиториев",
    "коммит": "коммит коммита коммиты коммитов коммитить",
    "мердж": "мердж мерджа мерджи мерджить мердж-реквест",
    "баг": "баг бага багу баги багов багфикс баг-репорт",
    "фикс": "фикс фикса фиксы фиксов фиксить",
    "фича": "фича фичи фичу фич фичи",
    "хотфикс": "хотфикс хотфикса хотфиксы хотфиксов",
    "ребейз": "ребейз ребейза ребейзить",
    "скрипт": "скрипт скрипта скрипту скрипты скриптов скриптинг",
    "парсер": "парсер парсера парсеры парсеров парсинг",
    "токен": "токен токена токены токенов токенизация токенизатор",
    "логит": "логит логита логиты логитов",
    "датасет": "датасет датасета датасеты датасетов",
    "чекпоинт": "чекпоинт чекпоинта чекпоинты чекпоинтов",
    "рантайм": "рантайм рантайма рантайме",
    "интерфейс": "интерфейс интерфейса интерфейсы интерфейсов",
    "сервер": "сервер сервера серверу серверы серверов серверный",
    "кластер": "кластер кластера кластеры кластеров кластеризация",
    "контейнер": "контейнер контейнера контейнеры контейнеров контейнеризация",
    "микросервис": "микросервис микросервиса микросервисы микросервисов",
    "эндпоинт": "эндпоинт эндпоинта эндпоинты эндпоинтов",
    "вебхук": "вебхук вебхука вебхуки вебхуков",
    "алгоритм": "алгоритм алгоритма алгоритмы алгоритмов алгоритмический",
    "компилятор": "компилятор компилятора компиляторы компиляторов компиляция",
    "интерпретатор": "интерпретатор интерпретатора интерпретаторы",
    "рефакторинг": "рефакторинг рефакторинга рефакторить",
    "дебаг": "дебаг дебага дебагить дебаггер отладка отладчик",
    "профилировщик": "профилировщик профилировщика профилировщики",
    "линтер": "линтер линтера линтеры линтеров линтинг",
    "форматтер": "форматтер форматтера форматтеры",
    "квантование": "квантование квантования квантованный квантовать",
    "инференс": "инференс инференса инференсе",
    "эмбеддинг": "эмбеддинг эмбеддинга эмбеддинги эмбеддингов",
    "градиент": "градиент градиента градиенты градиентов",
    "маска": "маска маски маске маску маской маскирование",
    "трансформер": "трансформер трансформера трансформеры трансформеров",
    "свёртка": "свёртка свёртки свёртке свёртку свёрточный",
    "нейрон": "нейрон нейрона нейроны нейронов нейронный",
    "нейросеть": "нейросеть нейросети нейросетью нейросетевой",
    "вес": "вес веса весу веса весов весовой",
    "смещение": "смещение смещения смещению смещением",
    "вероятность": "вероятность вероятности вероятностью вероятностный",
    "порог": "порог порога пороги порогов пороговый",
    "калибровка": "калибровка калибровки калибровке калибровку калибровать",
    "метрика": "метрика метрики метрике метрику метрик",
    "точность": "точность точности точностью точный",
    "полнота": "полнота полноты полноте полнотой",
    "выборка": "выборка выборки выборке выборку выборок",
    "признак": "признак признака признаки признаков признаковый",
    "классификатор": "классификатор классификатора классификаторы классификаторов",
    "классификация": "классификация классификации классификацию",
    "регрессия": "регрессия регрессии регрессию регрессионный",
    "функция": "функция функции функцию функций функциональный",
    "формула": "формула формулы формуле формулу формулой",
    "матрица": "матрица матрицы матрице матрицу матриц матричный",
    "вектор": "вектор вектора векторы векторов векторный",
    "тензор": "тензор тензора тензоры тензоров тензорный",
    "слой": "слой слоя слои слоёв слоями",
    "архитектура": "архитектура архитектуры архитектуре архитектуру архитектурный",
    "параметр": "параметр параметра параметры параметров",
    "оптимизация": "оптимизация оптимизации оптимизацию оптимизировать",
    "регуляризация": "регуляризация регуляризации регуляризацию",
    "нормализация": "нормализация нормализации нормализацию нормализовать",
    "сериализация": "сериализация сериализации сериализацию",
    "авторизация": "авторизация авторизации авторизацию авторизовать",
    "аутентификация": "аутентификация аутентификации аутентификацию",
    "шифрование": "шифрование шифрования шифрованием шифровать",
    "сжатие": "сжатие сжатия сжатием сжимать",
    "распаковка": "распаковка распаковки распаковкой",
    "загрузка": "загрузка загрузки загрузке загрузку загрузить",
    "выгрузка": "выгрузка выгрузки выгрузке выгрузку выгрузить",
    "обработка": "обработка обработки обработке обработку обработать",
    "генерация": "генерация генерации генерацию генерировать",
    "проверка": "проверка проверки проверке проверку проверить",
    "тестирование": "тестирование тестирования тестированием тестировать",
    "развёртывание": "развёртывание развёртывания развёртыванием",
    "интеграция": "интеграция интеграции интеграцию интегрировать",
    "миграция": "миграция миграции миграцию мигрировать",
    "масштабирование": "масштабирование масштабирования масштабировать",
    "производительность": "производительность производительности производительностью",
    "задержка": "задержка задержки задержке задержку задержек",
    "память": "память памяти памятью запоминать запоминание",
    "буфер": "буфер буфера буферы буферов буферизация",
    "поток": "поток потока потоку потоки потоков потоковый",
    "процесс": "процесс процесса процессу процессы процессов",
    "ядро": "ядро ядра ядру ядром ядер",
    "драйвер": "драйвер драйвера драйверы драйверов",
    "прошивка": "прошивка прошивки прошивке прошивку прошивать",
    "роутер": "роутер роутера роутеры роутеров",
    "коммутатор": "коммутатор коммутатора коммутаторы коммутаторов",
    "данные": "данные данных данным данными",
    "запрос": "запрос запроса запросу запросы запросов запросить",
    "ответ": "ответа ответу ответы ответов ответить",
    "ошибка": "ошибка ошибки ошибке ошибку ошибок ошибочный",
    "исключение": "исключение исключения исключению исключением",
    "лог": "лог логи логов логирование логировать",
    "конфигурация": "конфигурация конфигурации конфигурацию конфиг конфиги конфигов",
    "сборка": "сборка сборки сборке сборку сборок собирать",
    "зависимость": "зависимость зависимости зависимостей зависимый",
    "пакет": "пакет пакета пакету пакеты пакетов пакетный",
    "модуль": "модуль модуля модули модулей модульный",
    "библиотека": "библиотека библиотеки библиотеке библиотеку библиотек",
    "фреймворк": "фреймворк фреймворка фреймворки фреймворков",
    "плагин": "плагин плагина плагины плагинов",
    "расширение": "расширение расширения расширению расширением расширять",
    "браузер": "браузер браузера браузеры браузеров браузерный",
    "движок": "движок движка движку движки движков",
    "версия": "версия версии версию версий версионный",
    "обновление": "обновление обновления обновлению обновлением обновить",
    "откат": "откат отката откаты откатить",
    "копия": "копия копии копию копий копировать",
    "бэкап": "бэкап бэкапа бэкапы бэкапов бэкапить",
    "хранилище": "хранилище хранилища хранилищу хранилищем",
    "кодировка": "кодировка кодировки кодировке кодировку",
    "формат": "формат формата формату форматы форматов форматировать",
    "индекс": "индекс индекса индексу индексы индексов индексация",
    "поиск": "поиск поиска поиску поиском искать",
    "ранжирование": "ранжирование ранжирования ранжированием ранжировать",
    "сортировка": "сортировка сортировки сортировке сортировку сортировать",
    "фильтрация": "фильтрация фильтрации фильтрацию фильтровать",
    "фильтр": "фильтр фильтра фильтры фильтров фильтровать",
    "правило": "правило правила правилу правилом правил",
    "настройка": "настройка настройки настройке настройку настроек настроить",
    "опция": "опция опции опцию опций опциональный",
    "флаг": "флаг флага флагу флаги флагов",
    "режим": "режим режима режиму режимы режимов",
    "профиль": "профиль профиля профили профилей профилировать",
    "сессия": "сессия сессии сессию сессий",
    "сервис": "сервис сервиса сервисы сервисов серверный",
    "приложение": "приложение приложения приложению приложением приложений",
    "инструмент": "инструмент инструмента инструменты инструментов",
    "утилита": "утилита утилиты утилите утилиту утилит",
    "консоль": "консоль консоли консолью консольный",
    "команда": "команда команды команде команду команд",
    "терминал": "терминал терминала терминалы терминалов",
    "редактор": "редактор редактора редакторы редакторов",
    "эмулятор": "эмулятор эмулятора эмуляторы эмуляторов",
    "симулятор": "симулятор симулятора симуляторы симуляторов",
    "генератор": "генератор генератора генераторы генераторов",
    "валидатор": "валидатор валидатора валидаторы валидаторов",
    "экспорт": "экспорт экспорта экспорту экспортом экспортировать",
    "импорт": "импорт импорта импорту импортом импортировать",
    "верификация": "верификация верификации верификацию верифицировать",
    "децентрализация": "децентрализация децентрализации децентрализацию",
    "синхронизация": "синхронизация синхронизации синхронизацию синхронизировать",
    "асинхронность": "асинхронность асинхронности асинхронный асинхронно",
    "многопоточность": "многопоточность многопоточности многопоточный",
    "нейросетевой": "нейросетевой нейросетевая нейросетевое нейросетевые",
    "токенизатор": "токенизатор токенизатора токенизаторы токенизаторов",
    "токенизировать": "токенизировать токенизирует токенизированный токенизация",
    "векторизация": "векторизация векторизации векторизацию векторизовать",
    "эмбеддинговый": "эмбеддинговый эмбеддинговая эмбеддинговое",
    "трансформерный": "трансформерный трансформерная трансформерное",
    "претрейнинг": "претрейнинг претрейнинга претрейнить",
    "дообучение": "дообучение дообучения дообучением дообучить",
    "файнтюнинг": "файнтюнинг файнтюнинга файнтюнить",
    "генеративный": "генеративный генеративная генеративное генеративные",
    "мультимодальный": "мультимодальный мультимодальная мультимодальное мультимодальные",
    "автономный": "автономный автономная автономное автономные",
    "агентный": "агентный агентная агентное агентные",
    "промпт": "промпт промпта промпты промптов промптить",
    "промптинг": "промптинг промптинга промптингом",
    "контекстное-окно": "контекстное-окно контекстного-окна контекстные-окна",
    "контекстный": "контекстный контекстная контекстное контекстные",
    "галлюцинация": "галлюцинация галлюцинации галлюцинацию галлюцинировать",
    "квантизация": "квантизация квантизации квантизацию квантовать",
    "квантованный": "квантованный квантованная квантованное квантованные",
    "сериализовать": "сериализовать сериализует сериализованный",
    "десериализация": "десериализация десериализации десериализовать",
    "регуляризовать": "регуляризовать регуляризует регуляризованный",
    "нормализовать": "нормализовать нормализует нормализованный",
    "стандартизация": "стандартизация стандартизации стандартизацию стандартизировать",
    "инициализация": "инициализация инициализации инициализацию инициализировать",
    "конфигурировать": "конфигурировать конфигурирует конфигурированный",
    "развёртывать": "развёртывать развёртывает развёрнутый развёртывание",
    "деплоить": "деплоить деплоит задеплоил задеплоенный",
    "форк": "форк форка форки форков форкнуть",
    "пулреквест": "пулреквест пулреквеста пулреквесты пулреквестов",
    "кодревью": "кодревью кодревьюер код-ревью",
    "техдолг": "техдолг техдолга техдолги техдолгов",
    "легаси": "легаси легаси-код легаси-система",
    "рефакторить": "рефакторить рефакторю рефакторил рефакторенный",
    "юнит-тест": "юнит-тест юнит-теста юнит-тесты юнит-тестов",
    "интеграционный": "интеграционный интеграционная интеграционное интеграционные",
    "регрессионный": "регрессионный регрессионная регрессионное регрессионные",
    "профилировать": "профилировать профилирует профилированный профилирование",
    "бенчмарк": "бенчмарк бенчмарка бенчмарки бенчмарков",
    "латентность": "латентность латентности латентностью",
    "пропускная-способность": "пропускная-способность пропускной-способности",
    "отказоустойчивость": "отказоустойчивость отказоустойчивости отказоустойчивостью",
    "масштабируемость": "масштабируемость масштабируемости масштабируемостью",
    "воспроизводимость": "воспроизводимость воспроизводимости воспроизводимостью",
    "детерминированность": "детерминированность детерминированности детерминированностью",
    "чекпоинтить": "чекпоинтить чекпоинтит чекпоинтил",
    "датасетный": "датасетный датасетная датасетное датасетные",
    "валидационный": "валидационный валидационная валидационное валидационные",
    "тестовый": "тестовый тестовая тестовое тестовые",
    "тренировочный": "тренировочный тренировочная тренировочное тренировочные",
    "обучающий": "обучающий обучающая обучающее обучающие",
    "инференсный": "инференсный инференсная инференсное инференсные",
    "предсказание": "предсказание предсказания предсказанием предсказать",
    "предсказывать": "предсказывать предсказывает предсказанный",
    "классифицировать": "классифицировать классифицирует классифицированный",
    "регрессировать": "регрессировать регрессирует регрессированный",
    "оптимизировать": "оптимизировать оптимизирует оптимизированный",
    "минимизировать": "минимизировать минимизирует минимизированный",
    "максимизировать": "максимизировать максимизирует максимизированный",
    "аугментация": "аугментация аугментации аугментацию аугментировать",
    "регуляризация-l2": "регуляризация-l2 l2-регуляризация",
    "дропаут": "дропаут дропаута дропаутом",
    "ватчдог": "ватчдог ватчдога ватчдоги",
    "пейсинг": "пейсинг пейсинга пейсингом",
    "батч": "батч батча батчи батчей батч-сайз",
    "эпоха": "эпоха эпохи эпохе эпоху эпох",
    "шаг-обучения": "шаг-обучения шаги-обучения",
    "скорость-обучения": "скорость-обучения скорости-обучения",
    "функция-потерь": "функция-потерь функции-потерь",
    "градиентный": "градиентный градиентная градиентное градиентные",
    "обратное-распространение": "обратное-распространение обратного-распространения",
    "свёрточный": "свёрточный свёрточная свёрточное свёрточные",
    "рекуррентный": "рекуррентный рекуррентная рекуррентное рекуррентные",
    "полносвязный": "полносвязный полносвязная полносвязное полносвязные",
    "активация": "активация активации активацию активационный",
    "сигмоида": "сигмоида сигмоиды сигмоиду сигмоидный",
    "софтмакс": "софтмакс софтмакса софтмаксный",
    "логистический": "логистический логистическая логистическое",
    "перцептрон": "перцептрон перцептрона перцептроны перцептронов",
    "многослойный": "многослойный многослойная многослойное многослойные",
    "однослойный": "однослойный однослойная однослойное",
    "гиперпараметр": "гиперпараметр гиперпараметра гиперпараметры гиперпараметров",
    "метапараметр": "метапараметр метапараметра метапараметры",
    "конвергенция": "конвергенция конвергенции конвергенцию сходимость",
    "переобучение": "переобучение переобучения переобучением переобучить",
    "недообучение": "недообучение недообучения недообучением",
    "обобщение": "обобщение обобщения обобщением обобщать",
    "обобщающая-способность": "обобщающая-способность обобщающей-способности",
    "ансамбль": "ансамбль ансамбля ансамбли ансамблевый",
    "бэггинг": "бэггинг бэггинга бэггингом",
    "бустинг": "бустинг бустинга бустингом бустинговый",
    "стекинг": "стекинг стекинга стекингом",
    "кросс-валидация": "кросс-валидация кросс-валидации кросс-валидацией",
    "стратификация": "стратификация стратификации стратифицировать",
    "выборка-странная": "выборка-странная выборки-странной",
    "утечка-данных": "утечка-данных утечки-данных утечкой-данных",
    "разметка": "разметка разметки разметке разметку разметить",
    "аннотация": "аннотация аннотации аннотацию аннотировать",
    "синтетика": "синтетика синтетики синтетический синтетические",
    "прокси-метрика": "прокси-метрика прокси-метрики прокси-метрикой",
    "бейзлайн": "бейзлайн бейзлайна бейзлайны бейзлайнов",
    "бенчмаркать": "бенчмаркать бенчмаркает бенчмаркал",
    "верифицировать": "верифицировать верифицирует верифицированный",
    "валидировать": "валидировать валидирует валидированный",
    "визуализация": "визуализация визуализации визуализацию визуализировать",
    "агрегация": "агрегация агрегации агрегацию агрегировать",
    "декомпозиция": "декомпозиция декомпозиции декомпозицию декомпозировать",
    "интерполяция": "интерполяция интерполяции интерполяцию интерполировать",
    "экстраполяция": "экстраполяция экстраполяции экстраполяцию экстраполировать",
    "аппроксимация": "аппроксимация аппроксимации аппроксимацию аппроксимировать",
}

TECH_RU_EXTRA = {
    "нейронка": "нейронка нейронки нейронке нейронку нейронок",
    "нейронный": "нейронный нейронная нейронное нейронные",
    "моделька": "моделька модельки модельке модельку моделек",
    "моделировать": "моделировать моделирует моделировал",
    "датасетик": "датасетик датасетика датасетики",
    "тренировать": "тренировать тренирует тренировал тренированный",
    "обучать": "обучать обучает обучал обученный",
    "тестировать": "тестировать тестирует тестировал",
    "валидировать-модель": "валидировать-модель валидирует-модель",
    "инференсить": "инференсить инференсит инференсил",
    "предсказать": "предсказать предскажет предсказал предсказанный",
    "классифицировать-текст": "классифицировать-текст классифицирует-текст",
    "токенизировать-текст": "токенизировать-текст токенизирует-текст",
    "эмбеддинги": "эмбеддинги эмбеддингов эмбеддингам",
    "векторный": "векторный векторная векторное векторные",
    "матричный": "матричный матричная матричное матричные",
    "тензорный": "тензорный тензорная тензорное тензорные",
    "пул": "пул пула пулы пулов пулинг",
    "пулинг": "пулинг пулинга пулингом",
    "страйд": "страйд страйда страйды страйдов",
    "паддинг": "паддинг паддинга паддингом",
    "дропаут-слой": "дропаут-слой дропаут-слоя дропаут-слои",
    "батчнорм": "батчнорм батчнорма батчнормом",
    "лейернорм": "лейернорм лейернорма лейернормом",
    "скрытый-слой": "скрытый-слой скрытого-слоя скрытые-слои",
    "выходной-слой": "выходной-слой выходного-слоя выходные-слои",
    "входной-слой": "входной-слой входного-слоя входные-слои",
    "функция-активации": "функция-активации функции-активации",
    "вес-модели": "вес-модели веса-модели весов-модели",
    "веса-модели": "веса-модели весов-модели",
    "чекпоинт-модели": "чекпоинт-модели чекпоинта-модели",
    "вес-файл": "вес-файл вес-файла вес-файлы",
    "формат-модели": "формат-модели формата-модели",
    "квантованная-модель": "квантованная-модель квантованной-модели",
    "инт8": "инт8 инт8-модель инт8-квантование",
    "фп32": "фп32 фп32-модель фп32-квантование",
    "фп16": "фп16 фп16-модель фп16-квантование",
    "бф16": "бф16 бф16-модель бф16-квантование",
    "контекст-модели": "контекст-модели контекста-модели",
    "окно-контекста": "окно-контекста окна-контекста",
    "максимальная-длина": "максимальная-длина максимальной-длины",
    "словарь-токенов": "словарь-токенов словаря-токенов",
    "словарь-модели": "словарь-модели словаря-модели",
    "локальный-инференс": "локальный-инференс локального-инференса",
    "браузерный-инференс": "браузерный-инференс браузерного-инференса",
    "офлайн-инференс": "офлайн-инференс офлайн-инференса",
    "клиентский-инференс": "клиентский-инференс клиентского-инференса",
    "серверный-инференс": "серверный-инференс серверного-инференса",
    "граничный-инференс": "граничный-инференс граничного-инференса",
    "туманный-инференс": "туманный-инференс туманного-инференса",
    "облачный-инференс": "облачный-инференс облачного-инференса",
    "распределённый-инференс": "распределённый-инференс распределённого-инференса",
    "батчевый-инференс": "батчевый-инференс батчевого-инференса",
    "потоковый-инференс": "потоковый-инференс потокового-инференса",
    "адаптер-инференса": "адаптер-инференса адаптера-инференса",
    "рантайм-модели": "рантайм-модели рантайма-модели",
    "интерпретатор-модели": "интерпретатор-модели интерпретатора-модели",
    "валидация-модели": "валидация-модели валидации-модели",
    "калибровка-вероятностей": "калибровка-вероятностей калибровки-вероятностей",
    "порог-срабатывания": "порог-срабатывания порога-срабатывания",
    "уровень-ложных": "уровень-ложных уровня-ложных",
    "ложное-срабатывание": "ложное-срабатывание ложного-срабатывания ложные-срабатывания",
    "пропуск-ошибки": "пропуск-ошибки пропуска-ошибки пропуски-ошибок",
    "детектор-ошибок": "детектор-ошибок детектора-ошибок детекторы-ошибок",
    "корректор-ошибок": "корректор-ошибок корректора-ошибок",
    "автокоррекция": "автокоррекция автокоррекции автокоррекцию",
    "автозамена": "автозамена автозамены автозамену автозаменой",
    "подсказка-слов": "подсказка-слов подсказки-слов подсказок-слов",
    "предсказание-слов": "предсказание-слов предсказания-слов",
    "языковая-модель": "языковая-модель языковой-модели языковые-модели",
    "символьная-модель": "символьная-модель символьной-модели символьные-модели",
    "словесная-модель": "словесная-модель словесной-модели",
    "гибридная-модель": "гибридная-модель гибридной-модели гибридные-модели",
    "компактная-модель": "компактная-модель компактной-модели",
    "лёгкая-модель": "лёгкая-модель лёгкой-модели",
    "маленькая-модель": "маленькая-модель маленькой-модели",
    "большая-модель": "большая-модель большой-модели большие-модели",
    "базовая-модель": "базовая-модель базовой-модели базовые-модели",
    "исходная-модель": "исходная-модель исходной-модели",
    "обученная-модель": "обученная-модель обученной-модели",
    "предобученная-модель": "предобученная-модель предобученной-модели",
    "дообученная-модель": "дообученная-модель дообученной-модели",
    "квантованная-сеть": "квантованная-сеть квантованной-сети",
    "нейронная-сеть": "нейронная-сеть нейронной-сети нейронные-сети",
    "свёрточная-сеть": "свёрточная-сеть свёрточной-сети свёрточные-сети",
    "рекуррентная-сеть": "рекуррентная-сеть рекуррентной-сети",
    "полносвязная-сеть": "полносвязная-сеть полносвязной-сети",
    "архитектура-модели": "архитектура-модели архитектуры-модели",
    "конфигурация-модели": "конфигурация-модели конфигурации-модели",
    "параметры-модели": "параметры-модели параметров-модели",
    "размер-модели": "размер-модели размера-модели",
    "размер-весов": "размер-весов размера-весов",
    "количество-параметров": "количество-параметров количества-параметров",
    "число-параметров": "число-параметров числа-параметров",
    "скорость-инференса": "скорость-инференса скорости-инференса",
    "время-инференса": "время-инференса времени-инференса",
    "задержка-инференса": "задержка-инференса задержки-инференса",
    "пропускная-способность-инференса": "пропускная-способность-инференса",
    "потребление-памяти": "потребление-памяти потребления-памяти",
    "использование-памяти": "использование-памяти использования-памяти",
    "занимаемая-память": "занимаемая-память занимаемой-памяти",
    "оперативная-память": "оперативная-память оперативной-памяти",
    "видеопамять": "видеопамять видеопамяти видеопамятью",
    "графический-ускоритель": "графический-ускоритель графического-ускорителя",
    "видеокарта": "видеокарта видеокарты видеокарте видеокарту видеокартой",
    "видюха": "видюха видюхи видюхе видюху видюхой",
    "материнка": "материнка материнки материнке материнку",
    "процессор": "процессор процессора процессоры процессоров",
    "оперативка": "оперативка оперативки оперативке оперативку",
    "накопитель": "накопитель накопителя накопители накопителей",
    "флешка": "флешка флешки флешке флешку флешкой",
    "винчестер": "винчестер винчестера винчестеры винчестеров",
    "системник": "системник системника системники системников",
    "ноутбук": "ноутбук ноутбука ноутбуки ноутбуков ноутбучный",
    "моноблок": "моноблок моноблока моноблоки моноблоков",
    "периферия": "периферия периферии периферию периферийный",
    "клавиатура": "клавиатура клавиатуры клавиатуре клавиатуру клавиатурой",
    "мышка": "мышка мышки мышке мышку мышкой",
    "коврик": "коврик коврика коврики ковриков",
    "гарнитура": "гарнитура гарнитуры гарнитуре гарнитуру",
    "наушники": "наушники наушников наушникам наушниками",
    "микрофон": "микрофон микрофона микрофоны микрофонов",
    "вебкамера": "вебкамера вебкамеры вебкамере вебкамеру",
    "монитор": "монитор монитора мониторы мониторов",
    "дисплей": "дисплей дисплея дисплеи дисплеев",
    "разрешение": "разрешение разрешения разрешению разрешением",
    "частота-обновления": "частота-обновления частоты-обновления",
    "герцовка": "герцовка герцовки герцовке герцовку",
    "пиксель": "пиксель пикселя пиксели пикселей",
    "тайминг": "тайминг тайминга тайминги таймингов",
    "разгон": "разгон разгона разгону разгоном разогнать",
    "андервольтинг": "андервольтинг андервольтинга андервольтить",
    "температура": "температура температуры температуре температуру температурный",
    "троттлинг": "троттлинг троттлинга троттлить",
    "бенч": "бенч бенча бенчи бенчей",
    "фурмарк": "фурмарк фурмарка фурмарком",
    "стресс-тест": "стресс-тест стресс-теста стресс-тесты стресс-тестов",
    "стабильность": "стабильность стабильности стабильностью стабильный",
    "прошиться": "прошиться прошился прошиваться",
    "перепрошить": "перепрошить перепрошил перепрошивка",
    "бутлоадер": "бутлоадер бутлоадера бутлоадеры",
    "загрузчик": "загрузчик загрузчика загрузчики загрузчиков",
    "биос": "биос биоса биосом биосный",
    "юефи": "юефи юефишный",
    "раздел-диска": "раздел-диска раздела-диска разделы-диска",
    "файловая-система": "файловая-система файловой-системы файловые-системы",
    "резервная-копия": "резервная-копия резервной-копии резервные-копии",
    "бэкапить": "бэкапить бэкапит бэкапил бэкапленный",
    "восстановить": "восстановить восстановит восстановил восстановленный",
    "синхронизировать": "синхронизировать синхронизирует синхронизированный",
    "зашифровать": "зашифровать зашифрует зашифровал зашифрованный",
    "расшифровать": "расшифровать расшифрует расшифровал расшифрованный",
    "хэшировать": "хэшировать хэширует хэшировал хэшированный",
    "солёный-хэш": "солёный-хэш солёного-хэша",
    "подпись-файла": "подпись-файла подписи-файла",
    "контрольная-сумма": "контрольная-сумма контрольной-суммы контрольные-суммы",
    "чексумма": "чексумма чексуммы чексумме чексумму",
    "хеш-сумма": "хеш-сумма хеш-суммы хеш-сумму",
    "воспроизвести": "воспроизвести воспроизведёт воспроизвёл воспроизведённый",
    "перезапустить": "перезапустить перезапустит перезапустил перезапущенный",
    "возобновить": "возобновить возобновит возобновил возобновлённый",
    "продолжить-обучение": "продолжить-обучение продолжит-обучение",
    "докачать": "докачать докачает докачал докачанный",
    "переподключиться": "переподключиться переподключится переподключился",
    "отключение-среды": "отключение-среды отключения-среды",
    "таймаут-сессии": "таймаут-сессии таймаута-сессии",
    "потеря-сессии": "потеря-сессии потери-сессии",
    "автосохранение": "автосохранение автосохранения автосохранением",
    "авторестарт": "авторестарт авторестарта авторестартом",
    "контрольная-точка": "контрольная-точка контрольной-точки контрольные-точки",
    "промежуточный-чекпоинт": "промежуточный-чекпоинт промежуточного-чекпоинта",
    "последний-чекпоинт": "последний-чекпоинт последнего-чекпоинта",
    "лучший-чекпоинт": "лучший-чекпоинт лучшего-чекпоинта",
    "состояние-оптимизатора": "состояние-оптимизатора состояния-оптимизатора",
    "состояние-планировщика": "состояние-планировщика состояния-планировщика",
    "генератор-случайных-чисел": "генератор-случайных-чисел генератора-случайных-чисел",
    "фиксация-сида": "фиксация-сида фиксации-сида",
    "детерминизм": "детерминизм детерминизма детерминизмом",
    "детерминированный": "детерминированный детерминированная детерминированное",
    "недетерминированный": "недетерминированный недетерминированная недетерминированное",
    "побитово-одинаковый": "побитово-одинаковый побитово-одинаковая побитово-одинаковое",
    "эквивалентность": "эквивалентность эквивалентности эквивалентностью",
    "несовместимость": "несовместимость несовместимости несовместимостью",
    "совместимость": "совместимость совместимости совместимостью",
    "деградация-качества": "деградация-качества деградации-качества",
    "дрейф-данных": "дрейф-данных дрейфа-данных",
    "сдвиг-распределения": "сдвиг-распределения сдвига-распределения",
    "доменный-сдвиг": "доменный-сдвиг доменного-сдвига",
    "утечка-метки": "утечка-метки утечки-метки",
    "утечка-семейства": "утечка-семейства утечки-семейства",
    "кросс-сплит": "кросс-сплит кросс-сплита кросс-сплиты",
    "внутри-сплита": "внутри-сплита",
    "между-сплитами": "между-сплитами",
    "валидационная-выборка": "валидационная-выборка валидационной-выборки",
    "тестовая-выборка": "тестовая-выборка тестовой-выборки",
    "обучающая-выборка": "обучающая-выборка обучающей-выборки",
    "контрольная-выборка": "контрольная-выборка контрольной-выборки",
    "стратифицированный-сплит": "стратифицированный-сплит стратифицированного-сплита",
    "семейный-сплит": "семейный-сплит семейного-сплита",
    "разбиение-по-семьям": "разбиение-по-семьям разбиения-по-семьям",
    "проверка-утечек": "проверка-утечек проверки-утечек",
    "аудит-данных": "аудит-данных аудита-данных",
    "аудит-качества": "аудит-качества аудита-качества",
    "аудит-утечек": "аудит-утечек аудита-утечек",
    "отчёт-эксперимента": "отчёт-эксперимента отчёта-эксперимента",
    "протокол-эксперимента": "протокол-эксперимента протокола-эксперимента",
    "воспроизводимый-прогон": "воспроизводимый-прогон воспроизводимого-прогона",
    "сравнение-архитектур": "сравнение-архитектур сравнения-архитектур",
    "аблация": "аблация аблации аблацию аблационный",
    "абляция": "абляция абляции абляцию абляционный",
    "контрольный-эксперимент": "контрольный-эксперимент контрольного-эксперимента",
    "базовая-линия": "базовая-линия базовой-линии базовые-линии",
    "словарный-бейзлайн": "словарный-бейзлайн словарного-бейзлайна",
    "простые-признаки": "простые-признаки простых-признаков",
    "ручные-признаки": "ручные-признаки ручных-признаков",
    "инженерия-признаков": "инженерия-признаков инженерии-признаков",
    "извлечение-признаков": "извлечение-признаков извлечения-признаков",
    "вектор-признаков": "вектор-признаков вектора-признаков векторы-признаков",
    "матрица-признаков": "матрица-признаков матрицы-признаков",
    "стандартизация-признаков": "стандартизация-признаков стандартизации-признаков",
    "нормализация-признаков": "нормализация-признаков нормализации-признаков",
    "важность-признаков": "важность-признаков важности-признаков",
    "отбор-признаков": "отбор-признаков отбора-признаков",
    "словарная-группа": "словарная-группа словарной-группы словарные-группы",
    "символьная-ветка": "символьная-ветка символьной-ветки символьные-ветки",
    "признаковая-ветка": "признаковая-ветка признаковой-ветки",
    "слияние-веток": "слияние-веток слияния-веток",
    "гибридная-архитектура": "гибридная-архитектура гибридной-архитектуры",
    "компактная-архитектура": "компактная-архитектура компактной-архитектуры",
    "лёгкая-архитектура": "лёгкая-архитектура лёгкой-архитектуры",
    "свёртка-по-символам": "свёртка-по-символам свёртки-по-символам",
    "свёрточный-слой": "свёрточный-слой свёрточного-слоя свёрточные-слои",
    "пулинг-макс": "пулинг-макс пулинга-макс",
    "пулинг-среднее": "пулинг-среднее пулинга-среднее",
    "глобальный-пулинг": "глобальный-пулинг глобального-пулинга",
    "максимальный-пулинг": "максимальный-пулинг максимального-пулинга",
    "усреднённый-пулинг": "усреднённый-пулинг усреднённого-пулинга",
    "остаточное-соединение": "остаточное-соединение остаточного-соединения",
    "нормализация-слоя": "нормализация-слоя нормализации-слоя",
    "батч-нормализация": "батч-нормализация батч-нормализации",
    "весовая-инициализация": "весовая-инициализация весовой-инициализации",
    "инициализация-весов": "инициализация-весов инициализации-весов",
    "затухание-весов": "затухание-весов затухания-весов",
    "регуляризация-весов": "регуляризация-весов регуляризации-весов",
    "л2-регуляризация": "л2-регуляризация л2-регуляризации",
    "л1-регуляризация": "л1-регуляризация л1-регуляризации",
    "клиппинг-градиентов": "клиппинг-градиентов клиппинга-градиентов",
    "обрезка-градиентов": "обрезка-градиентов обрезки-градиентов",
    "взрыв-градиентов": "взрыв-градиентов взрыва-градиентов",
    "затухание-градиентов": "затухание-градиентов затухания-градиентов",
    "скорость-обучения-расписание": "скорость-обучения-расписание",
    "расписание-обучения": "расписание-обучения расписания-обучения",
    "косинусное-затухание": "косинусное-затухание косинусного-затухания",
    "ступенчатое-затухание": "ступенчатое-затухание ступенчатого-затухания",
    "разогрев-обучения": "разогрев-обучения разогрева-обучения",
    "варм-ап": "варм-ап варм-апа варм-апом",
    "ранняя-остановка": "ранняя-остановка ранней-остановки ранние-остановки",
    "терпение-остановки": "терпение-остановки терпения-остановки",
    "мониторинг-валидации": "мониторинг-валидации мониторинга-валидации",
    "кривая-обучения": "кривая-обучения кривой-обучения кривые-обучения",
    "кривая-потерь": "кривая-потерь кривой-потерь кривые-потерь",
    "график-потерь": "график-потерь графика-потерь",
    "история-обучения": "история-обучения истории-обучения",
    "журнал-обучения": "журнал-обучения журнала-обучения",
    "логи-обучения": "логи-обучения логов-обучения",
    "прогресс-обучения": "прогресс-обучения прогресса-обучения",
    "завершение-обучения": "завершение-обучения завершения-обучения",
    "возобновление-обучения": "возобновление-обучения возобновления-обучения",
    "прерывание-обучения": "прерывание-обучения прерывания-обучения",
    "перезапуск-обучения": "перезапуск-обучения перезапуска-обучения",
    "полный-прогон": "полный-прогон полного-прогона",
    "пилотный-прогон": "пилотный-прогон пилотного-прогона",
    "дымовой-прогон": "дымовой-прогон дымового-прогона",
    "быстрый-прогон": "быстрый-прогон быстрого-прогона",
    "локальный-прогон": "локальный-прогон локального-прогона",
    "облачный-прогон": "облачный-прогон облачного-прогона",
    "облачная-среда": "облачная-среда облачной-среды",
    "вычислительная-среда": "вычислительная-среда вычислительной-среды",
    "ноутбучная-среда": "ноутбучная-среда ноутбучной-среды",
    "рабочая-среда": "рабочая-среда рабочей-среды",
    "среда-выполнения": "среда-выполнения среды-выполнения",
    "виртуальная-машина": "виртуальная-машина виртуальной-машины",
    "контейнерная-среда": "контейнерная-среда контейнерной-среды",
    "облачное-хранилище": "облачное-хранилище облачного-хранилища",
    "дисковое-пространство": "дисковое-пространство дискового-пространства",
    "свободное-место": "свободное-место свободного-места",
    "лимит-памяти": "лимит-памяти лимита-памяти",
    "лимит-времени": "лимит-времени лимита-времени",
    "квота-ресурсов": "квота-ресурсов квоты-ресурсов",
    "потребление-ресурсов": "потребление-ресурсов потребления-ресурсов",
    "оценка-ресурсов": "оценка-ресурсов оценки-ресурсов",
    "бюджет-времени": "бюджет-времени бюджета-времени",
    "бюджет-памяти": "бюджет-памяти бюджета-памяти",
    "бюджет-модели": "бюджет-модели бюджета-модели",
    "размер-модели-кибибайты": "размер-модели-кибибайты",
    "кибибайт": "кибибайт кибибайта кибибайты кибибайтов",
    "мибибайт": "мибибайт мибибайта мибибайты мибибайтов",
    "байт": "байт байта байты байтов байтовый",
    "бит": "бит бита биты битов битовый",
    "мегабайт": "мегабайт мегабайта мегабайты мегабайтов",
    "гигабайт": "гигабайт гигабайта гигабайты гигабайтов",
    "терабайт": "терабайт терабайта терабайты терабайтов",
    "миллисекунда": "миллисекунда миллисекунды миллисекунде миллисекунду",
    "микросекунда": "микросекунда микросекунды микросекунде микросекунду",
    "наносекунда": "наносекунда наносекунды наносекунде наносекунду",
    "секунда": "секунда секунды секунде секунду секунд",
    "минута": "минута минуты минуте минуту минут",
    "час": "час часа часу часом часы часов",
}
TECH_RU_FAMILIES.update(TECH_RU_EXTRA)

TECH_EN_TERMS = """
api apis sdk sdks cli clis gui url urls uri http https html css json yaml xml sql nosql orm crud
rest grpc jwt csrf xss cors cdn dns vpn proxy socket kernel driver firmware bios uefi gpu gpus cpu
cpus ram ssd nvme raid tar gzip zip base64 sha256 md5 uuid ulid localhost utf8 ipv4 ipv6 oauth
graphql restful webhook webhooks endpoint endpoints microservice microservices container containers
kubernetes docker postgres postgresql mysql sqlite mongodb redis nginx apache kafka rabbitmq
elasticsearch clickhouse prometheus grafana terraform ansible jenkins sentry datadog figma notion
jira trello slack discord telegram whatsapp youtube twitch spotify netflix chromium firefox webkit
gecko blink nodejs node react vue angular svelte vite webpack babel eslint prettier jest playwright
puppeteer pytest pandas numpy pytorch tensorflow onnx quantized quantization int8 float32 int32
uint8 boolean string integer database databases server servers client clients backend frontend
fullstack middleware framework frameworks library libraries package packages module modules plugin
plugins repository repositories commit commits branch branches merge merges rebase refactor
refactoring deployment deployments latency throughput concurrency parallelism distributed
containerization orchestration observability instrumentation benchmarking profiling debugging
integration integrations migration migrations replication partitioning sharding caching buffering
pagination throttling backpressure idempotency consistency availability durability scalability
reliability maintainability authentication authorization serialization deserialization normalization
tokenization tokenizer embedding embeddings gradient gradients optimizer inference checkpoint
checkpoints dataset datasets runtime transformer transformers attention softmax sigmoid relu
embedding logits tensor tensors matrix matrices vector vectors algorithm algorithms compiler
compiler interpreter debugger linter formatter parser lexer syntax semantic semantics bytecode
compression decompression encryption decryption hashing encoding decoding indexing ranking sorting
filtering validation verification calibration probability threshold precision recall metric metrics
feature features classifier classification regression function functions variable variables constant
constants parameter parameters hyperparameter hyperparameters epoch epochs batch batches layer layers
quantize quantized inference cache caches cached buffer buffers thread threads process processes
async await promise callback callbacks regex regexp parser stream streams pipeline pipelines
build builds builder bundle bundles bundler asset assets source sources target targets config
configs configuration configurations environment environments secret secrets token tokens
session sessions cookie cookies header headers payload payloads request requests response responses
status statuses error errors exception exceptions warning warnings log logs logging debug release
releases version versions update updates upgrade downgrade rollback patch patches hotfix feature
features bug bugs bugfix issue issues ticket tickets sprint backlog roadmap milestone branch tag tags
staging production development testing sandbox preview deploy deploys deployed deploying
pixel pixels viewport responsive layout layouts component components props state hook hooks
virtual dom render renderer rendering hydrate hydration bundle minify minified transpile transpiler
polyfill polyfills shim wireframe prototype mockup benchmark benchmarks latency memory disk storage
network networks firewall router gateway switch packet packets protocol protocols port ports ip tcp
udp ssh tls ssl certificate certificates key keys private public hash salt nonce cipher encrypt decrypt
tensorflow pytorch numpy pandas sklearn torchscript safetensors tensorboard colab notebook
kernels weights bias biases neuron neurons neural network networks activation dropout batchnorm
layernorm convolution convolutional recurrent transformer embedding tokenizer beam greedy sampling
temperature logit threshold precision recall f1 roc auc confusion matrix support specificity
sensitivity true false positive negative positives negatives rate ratio score scores loss losses
gradient learning rate scheduler optimizer momentum weight decay regularization augmentation
synthetic generator generated deterministic reproducibility seed seeds manifest hash checksum
llm llms rag embeddings vector database vectorstore langchain llmops prompt prompts prompting
typescript javascript rust golang kotlin swift scala elixir haskell clojure erlang
react vue svelte angular solidjs nextjs nuxt remix astro tailwindcss bootstrap
vite webpack rollup esbuild parcel swc babel eslint prettier stylelint
docker compose podman containerd kubernetes helm argocd istio envoy
postgres postgresql mysql mariadb sqlite oracle mongodb redis memcached
kafka rabbitmq nats pulsar prometheus grafana loki tempo jaeger opentelemetry
terraform pulumi ansible packer vagrant cloudformation
github gitlab bitbucket jira confluence notion obsidian
chatgpt chatgpts gpt gpt4 gpt5 gpt4o gpt-4 gpt-4o gpt-5 o1 o3 o4-mini
claude claudes sonnet opus haiku anthropic openai deepseek deepseek-r1 deepseek-v3
gemini geminis gemma llama llamas llama2 llama3 llama3-1 llama4 mistral mistrals mixtral
qwen qwq phi phi3 phi4 grok groks perplexity perplexity-ai copilot copilots
midjourney dall-e dall-e-3 sora runway pika stable-diffusion stablediffusion flux
huggingface hugging-face transformers-hub ollama vllm llama.cpp llama-cpp llamaindex langchain langgraph
chromadb pinecone weaviate qdrant milvus faiss vectorstore pgvector
mlflow weights-and-biases wandb comet ml ops mlops mlflow-tracking
pytorch lightning pytorch-lightning tensorflow-tf tensorflowjs tflite tensorrt onnxruntime
jax flax keras mxnet paddlepaddle mindspore
cuda cudnn rocm metal vulkan opencl tensorrt-llm triton cutlass flash-attention
hubspot salesforce notion-so figjam miro clickup asana linear
vercel netlify cloudflare heroku railway render fly-io flyio supabase firebase
planetscale neon prisma drizzle sequelize typeorm knex
rustlang golang golangci eslint-config prettier-config biome deno bun
react reactjs nextjs next-js remix-run sveltekit astro-build solid-start nuxtjs
vitejs esbuild swc turbo nx lerna pnpm yarn npm-cli
pythonic python3 rustc cargo crates pipenv poetry uv conda mamba
pytest-test tox nox coverage.py mypy pyright ruff flake8 black isort
playwright-test cypress puppeteer-test selenium webdriverio vitest
storybook chromatic tailwind css-modules sass scss less postcss autoprefixer
webpack5 rollup-plugin esbuild-loader swc-loader babel-loader
turborepo monorepo microfrontend micro-frontend module-federation
graphql-api rest-api grpc-api websocket websockets sse long-polling
oauth2 oauth-2 openid connect oidc saml ldap sso mfa totp
prometheus-alert alertmanager grafana-dashboard loki-logging tempo-tracing
opentelemetry otel jaeger-zipkin zipkin datadog-agent newrelic sentry-sdk
terraform-cloud pulumi-cdk aws-cdk cdk8s crossplane argocd fluxcd
github-actions gitlab-ci circleci travis-ci jenkinsfile drone-ci buildkite
dockerfile compose-file kubernetes-yaml helm-chart kustomize
istio-linkerd linkerd envoy-proxy haproxy traefik caddy nginx-ingress
kafka-streams rabbitmq-queue nats-jetstream pulsar-topic
clickhouse-db timescaledb cockroachdb yugabytedb duckdb
snowflake-bigquery bigquery redshift athena databricks
airflow dagster prefect temporal argo-workflows
grafana-oss kibana elastic-stack opensearch
s3-bucket cloudfront route53 cloudrun gke eks aks ecs fargate lambda
vertex-ai sagemaker azureml dataproc
mlflow-model model-registry feature-store feast
dvc git-lfs lakefs delta-lake iceberg-table hudi
ray-tune optuna hyperopt wandb-sweep
pytorch-profiler tensorboard-profiler onnx-graphsurgeon netron
safetensors-format gguf ggml awq gptq exl2 bitsandbytes peft lora qlora
vllm-serve tgi text-generation-inference ollama-serve lmstudio llama-server
whisper whisperx wav2vec2 bark tortoise tts-voice
clip siglip blip blip2 llava qwen-vl gemini-vision
sam sam2 yolo yolo11 detectron2 mmdetection opencv-python
stable-video hunyuan-cogvideox veo kling pika-labs
elevenlabs suno udio riffusion
midjourney-v6 flux-pro sdxl sd3 stable-cascade
notebooklm cursor windsurf zed continue-code codeium tabnine replit
vscode neovim jetbrains webstorm pycharm goland clion datagrip
postman-insomnia insomnia httpie curl wget
ffmpeg imagemagick gimp inkscape blender
"""

RARE_RU_FAMILIES = {
    "достопримечательность": "достопримечательность достопримечательности достопримечательностью",
    "высокопревосходительство": "высокопревосходительство высокопревосходительства",
    "усовершенствование": "усовершенствование усовершенствования усовершенствованием",
    "предопределённость": "предопределённость предопределённости предопределённостью",
    "неудовлетворённость": "неудовлетворённость неудовлетворённости неудовлетворённостью",
    "самосовершенствование": "самосовершенствование самосовершенствования самосовершенствованием",
    "взаимообусловленность": "взаимообусловленность взаимообусловленности",
    "конкурентоспособность": "конкурентоспособность конкурентоспособности конкурентоспособностью",
    "теплоэлектроцентраль": "теплоэлектроцентраль теплоэлектроцентрали теплоэлектроцентралью",
    "электромагнитный": "электромагнитный электромагнитная электромагнитное электромагнитные",
    "кристаллизоваться": "кристаллизоваться кристаллизуется кристаллизовался",
    "идентифицировать": "идентифицировать идентифицирует идентифицированный",
    "трансформироваться": "трансформироваться трансформируется трансформированный",
    "децентрализация": "децентрализация децентрализации децентрализацией",
    "переосмыслить": "переосмыслить переосмыслил переосмысленный",
    "проинтерпретировать": "проинтерпретировать проинтерпретировал проинтерпретированный",
    "переквалифицироваться": "переквалифицироваться переквалифицировался",
    "отрефлексировать": "отрефлексировать отрефлексировал отрефлексированный",
    "дезориентированный": "дезориентированный дезориентированная дезориентированное",
    "персонализированный": "персонализированный персонализированная персонализированное",
    "синхронизированный": "синхронизированный синхронизированная синхронизированное",
    "верифицированный": "верифицированный верифицированная верифицированное",
    "классифицированный": "классифицированный классифицированная классифицированное",
    "модифицированный": "модифицированный модифицированная модифицированное",
    "оптимизированный": "оптимизированный оптимизированная оптимизированное",
    "стандартизированный": "стандартизированный стандартизированная стандартизированное",
    "автоматизированный": "автоматизированный автоматизированная автоматизированное",
    "централизованный": "централизованный централизованная централизованное",
    "распределённый": "распределённый распределённая распределённое",
    "многофункциональный": "многофункциональный многофункциональная многофункциональное",
    "высокопроизводительный": "высокопроизводительный высокопроизводительная высокопроизводительное",
    "масштабируемый": "масштабируемый масштабируемая масштабируемое",
    "отказоустойчивый": "отказоустойчивый отказоустойчивая отказоустойчивое",
    "энергоэффективный": "энергоэффективный энергоэффективная энергоэффективное",
    "взаимозаменяемый": "взаимозаменяемый взаимозаменяемая взаимозаменяемое",
    "самодостаточный": "самодостаточный самодостаточная самодостаточное",
    "целеустремлённый": "целеустремлённый целеустремлённая целеустремлённое",
    "непротиворечивый": "непротиворечивый непротиворечивая непротиворечивое",
    "многоаспектный": "многоаспектный многоаспектная многоаспектное",
    "узкоспециализированный": "узкоспециализированный узкоспециализированная",
    "обусловленный": "обусловленный обусловленная обусловленное",
    "нижеследующий": "нижеследующий нижеследующая нижеследующее",
    "вышеуказанный": "вышеуказанный вышеуказанная вышеуказанное",
    "нижеподписавшийся": "нижеподписавшийся нижеподписавшаяся",
    "вышеназванный": "вышеназванный вышеназванная вышеназванное",
    "древнерусский": "древнерусский древнерусская древнерусское",
    "церковнославянский": "церковнославянский церковнославянская церковнославянское",
    "общеславянский": "общеславянский общеславянская общеславянское",
    "индоевропейский": "индоевропейский индоевропейская индоевропейское",
    "средиземноморский": "средиземноморский средиземноморская средиземноморское",
    "тихоокеанский": "тихоокеанский тихоокеанская тихоокеанское",
    "атлантический": "атлантический атлантическая атлантическое",
    "арктический": "арктический арктическая арктическое",
    "антарктический": "антарктический антарктическая антарктическое",
    "благоволение": "благоволение благоволения благоволением",
    "благосостояние": "благосостояние благосостояния благосостоянием",
    "мироощущение": "мироощущение мироощущения мироощущением",
    "мировоззрение": "мировоззрение мировоззрения мировоззрением",
    "чревоугодие": "чревоугодие чревоугодия чревоугодием",
    "великодушие": "великодушие великодушия великодушием",
    "чистосердечие": "чистосердечие чистосердечия",
    "добросовестность": "добросовестность добросовестности добросовестностью",
    "непосредственность": "непосредственность непосредственности непосредственностью",
    "неприкосновенность": "неприкосновенность неприкосновенности",
    "несовершеннолетний": "несовершеннолетний несовершеннолетняя несовершеннолетние",
    "высококвалифицированный": "высококвалифицированный высококвалифицированная",
    "научно-исследовательский": "научно-исследовательский научно-исследовательская",
    "военно-промышленный": "военно-промышленный военно-промышленная",
    "социально-экономический": "социально-экономический социально-экономическая",
    "административно-территориальный": "административно-территориальный административно-территориальная",
    "естественно-научный": "естественно-научный естественно-научная",
    "кто-то": "кто-то кого-то кому-то кем-то",
    "что-нибудь": "что-нибудь чего-нибудь чему-нибудь",
    "где-нибудь": "где-нибудь",
    "какой-либо": "какой-либо какая-либо какое-либо",
    "всё-таки": "всё-таки",
    "по-русски": "по-русски",
    "по-английски": "по-английски",
    "из-за": "из-за",
    "из-под": "из-под",
}

RARE_EN_TERMS = """
antidisestablishmentarianism floccinaucinihilipilification incomprehensibilities
uncharacteristically counterrevolutionaries electroencephalographically immunoelectrophoresis
microarchitectural overgeneralization interdisciplinary multidimensional counterintuitive
serendipitous quintessential idiosyncratic ubiquitous ephemeral esoteric obfuscation juxtaposition
quintessentially notwithstanding aforementioned henceforth thereinafter whereupon heretofore
inasmuch whatsoever nevertheless nonetheless notoriously unequivocally unquestionably
indiscriminately disproportionately incontrovertibly unsubstantiated unconscionable unfathomable
unprecedented straightforwardly thoroughfares architectonic chromatography spectrophotometer
photosynthesis bioluminescence cryptography steganography metamorphosis onomatopoeia
phosphorescence bioluminescent cryptographic telecommunication microcontroller superconductivity
semiconductor nanotechnology biotechnology neuroplasticity immunodeficiency electrocardiogram
gastroenterology ophthalmologist otolaryngologist anesthesiologist epidemiological pharmacological
psychophysiological anthropomorphism counterproductive deconstructionism denationalization
industrialization institutionalization internationalization microencapsulation oversimplification
particularization professionalization recontextualization reconceptualization
""".split()

BRANDS = {
    "Google": "Google google GOOGLE",
    "Apple": "Apple apple",
    "Microsoft": "Microsoft microsoft",
    "Amazon": "Amazon amazon",
    "Meta": "Meta",
    "Tesla": "Tesla tesla",
    "Nvidia": "Nvidia NVIDIA nvidia",
    "Intel": "Intel intel",
    "AMD": "AMD",
    "Qualcomm": "Qualcomm qualcomm",
    "Samsung": "Samsung samsung",
    "Xiaomi": "Xiaomi xiaomi",
    "Huawei": "Huawei huawei",
    "Sony": "Sony sony",
    "Nintendo": "Nintendo nintendo",
    "PlayStation": "PlayStation",
    "Xbox": "Xbox xbox",
    "Steam": "Steam",
    "Valve": "Valve",
    "Adobe": "Adobe adobe",
    "Oracle": "Oracle",
    "SAP": "SAP",
    "IBM": "IBM",
    "Cisco": "Cisco",
    "Dell": "Dell",
    "HP": "HP",
    "Lenovo": "Lenovo lenovo",
    "Asus": "Asus ASUS",
    "Acer": "Acer",
    "Logitech": "Logitech",
    "Razer": "Razer",
    "Corsair": "Corsair",
    "Airbnb": "Airbnb",
    "Uber": "Uber uber",
    "Booking": "Booking",
    "PayPal": "PayPal",
    "Visa": "Visa",
    "Mastercard": "Mastercard",
    "Stripe": "Stripe",
    "Shopify": "Shopify",
    "Spotify": "Spotify",
    "Netflix": "Netflix",
    "TikTok": "TikTok",
    "Instagram": "Instagram",
    "Facebook": "Facebook",
    "WhatsApp": "WhatsApp",
    "YouTube": "YouTube",
    "Twitter": "Twitter",
    "LinkedIn": "LinkedIn",
    "Reddit": "Reddit",
    "Pinterest": "Pinterest",
    "Snapchat": "Snapchat",
    "Discord": "Discord",
    "Telegram": "Telegram",
    "Wikipedia": "Wikipedia",
    "Yandex": "Yandex Яндекс",
    "Ozon": "Ozon Озон",
    "Wildberries": "Wildberries Вайлдберриз",
    "Avito": "Avito Авито",
    "Sber": "Sber Сбер Сбербанк",
    "Tinkoff": "Tinkoff Тинькофф",
    "VK": "VK ВКонтакте",
    "Kaspersky": "Kaspersky Касперский",
    "DrWeb": "DrWeb Dr.Web",
    "1C": "1C 1С",
    "MTS": "MTS МТС",
    "Beeline": "Beeline Билайн",
    "Megafon": "Megafon Мегафон",
    "Tele2": "Tele2",
    "Rostelecom": "Rostelecom Ростелеком",
    "YandexMarket": "ЯндексМаркет",
    "Gosuslugi": "Госуслуги",
    "Odnoklassniki": "Одноклассники",
    "Mail": "MailRu Mail.Ru",
    "Rambler": "Rambler",
    "iPhone": "iPhone",
    "iPad": "iPad",
    "MacBook": "MacBook macbook",
    "AirPods": "AirPods",
    "Galaxy": "Galaxy",
    "Pixel": "Pixel",
    "ThinkPad": "ThinkPad",
    "Surface": "Surface",
    "Windows": "Windows windows",
    "macOS": "macOS MacOS",
    "iOS": "iOS IOS",
    "Android": "Android android",
    "GitHub": "GitHub github",
    "GitLab": "GitLab gitlab",
    "OpenAI": "OpenAI",
    "ChatGPT": "ChatGPT",
    "Copilot": "Copilot",
    "Claude": "Claude",
    "Gemini": "Gemini",
    "DeepSeek": "DeepSeek",
    "StackOverflow": "StackOverflow",
    "Llama": "Llama llama",
    "Mistral": "Mistral mistral",
    "Qwen": "Qwen qwen",
    "Grok": "Grok grok",
    "Anthropic": "Anthropic anthropic",
    "Perplexity": "Perplexity perplexity",
    "HuggingFace": "HuggingFace",
    "Midjourney": "Midjourney midjourney",
    "StableDiffusion": "StableDiffusion",
    "Sora": "Sora",
    "Cursor": "Cursor",
    "Windsurf": "Windsurf",
    "Ollama": "Ollama ollama",
    "LangChain": "LangChain",
    "Hugging": "Hugging",
    "GigaChat": "GigaChat гигачат ГигаЧат",
    "Kandinsky": "Kandinsky Кандинский",
    "Alice": "Alice Алиса",
    "YandexGPT": "YandexGPT",
    "Notion": "Notion notion",
    "Figma": "Figma figma",
    "Slack": "Slack slack",
    "Discord": "Discord discord",
    "Telegram": "Telegram telegram",
    "WhatsApp": "WhatsApp whatsapp",
    "VKontakte": "VKontakte ВКонтакте",
    "Rutube": "Rutube Рутуб",
    "Kinopoisk": "Kinopoisk Кинопоиск",
}

MIXED_CURATED = """
Python-код Python-кода Python-коду API-ключ API-ключа API-ключи API-ключей
T9-расширение T9-расширения bug-репорт bug-репорта pull-реквест pull-реквеста
code-review code-review-ревью CI/CD SaaS-сервис IT-компания QA-инженер ML-модель ML-модели
AI-агент AI-агента DevOps-инженер macOS-приложение Wi-Fi-роутер e-mail e-mail-адрес
telegram-бот telegram-бота docker-контейнер docker-контейнера git-ветка git-ветки
npm-пакет npm-пакета JSON-файл JSON-файла URL-адрес URL-адреса HTML-страница HTML-страницы
SQL-запрос SQL-запроса HTTP-заголовок HTTP-заголовка VPN-сервер VPN-сервера
GPU-ускоритель GPU-ускорителя CPU-ядро CPU-ядра SSD-диск SSD-диска IP-адрес IP-адреса
ID-пользователя PDF-документ PDF-документа QR-код QR-кода
API-запрос API-запроса API-запросы SDK-клиент SDK-клиента CLI-утилита CLI-утилиты
JS-модуль JS-модуля TS-тип TS-типа CSS-стиль CSS-стиля DOM-узел DOM-узла
Git-коммит Git-коммита git-коммит git-коммита Git-ветка Git-ветки
Docker-образ Docker-образа Kubernetes-кластер Kubernetes-кластера
Linux-сервер Linux-сервера Windows-клиент Windows-клиента Android-приложение
iOS-приложение Telegram-канал Telegram-канала YouTube-канал YouTube-канала
Google-аккаунт Google-аккаунта GitHub-репозиторий GitHub-репозитория
OpenAI-модель OpenAI-модели ChatGPT-запрос ChatGPT-запроса
ML-пайплайн ML-пайплайна data-пайплайн data-пайплайна
pull-request pull-request-ревью merge-конфликт merge-конфликта hotfix-релиз hotfix-релиза
feature-флаг feature-флага feature-ветка feature-ветки release-ветка release-ветки
LLM-модель LLM-модели LLM-моделей AI-модель AI-модели AI-моделей
GPT-модель GPT-модели Claude-модель Claude-модели Gemini-модель Gemini-модели
DeepSeek-модель DeepSeek-модели Llama-модель Llama-модели Qwen-модель Qwen-модели
ChatGPT-запрос ChatGPT-запроса ChatGPT-ответ ChatGPT-ответа
YandexGPT-запрос YandexGPT-ответ GigaChat-запрос GigaChat-ответ
AI-агент AI-агенты AI-агентов агентный-режим agentic-режим
RAG-пайплайн RAG-система RAG-системы RAG-поиск
GPU-кластер GPU-кластера GPU-сервер GPU-сервера
ML-эксперимент ML-эксперимента ML-пайплайн ML-пайплайны
Data-инженер Data-инженера Data-инженеры Data-команда
prompt-инжиниринг prompt-инженер prompt-инженера prompt-инженеры
fine-tuning fine-tuned fine-tuner дообучение-модели
zero-shot few-shot chain-of-thought
token-окно token-окна token-лимит token-лимита
embedding-модель embedding-модели embedding-вектор embedding-векторы
vector-база vector-базы vector-поиск
inference-сервер inference-сервера inference-эндпоинт
checkpoint-файл checkpoint-файла checkpoint-формат
T4-GPU T4-ускоритель Colab-ноутбук Colab-среда
Drive-папка Drive-хранилище Google-Drive
JS-адаптер JS-адаптера JS-индекс JS-индекса
T9-словарь T9-словаря T9-словарей T9-движок T9-движка
""".split()

MIXED_FILES = """
package.json package-lock.json README.md readme.md CHANGELOG.md LICENSE.md .gitignore
.gitattributes build.js train.py evaluate.py export.py model.py config.json settings.json
manifest.json tsconfig.json pyproject.toml requirements.txt docker-compose.yml Dockerfile
index.html style.css main.js app.js server.js client.js index.ts App.tsx main.py train.py
predict.py utils.py __init__.py neural_lm.bin.gz model.onnx model.tflite weights.bin
data.json dataset.jsonl train.jsonl valid.jsonl test.jsonl metrics.json
neural-error-detector README.md build.py test_model.py run_pipeline.py check_all.py
src/index.js src/app.js src/engine/01.js src/content/07_suggestions.js
data/ru_dict.txt.gz data/en_dict.txt.gz data/ngrams.bin.gz data/neural_lm.bin.gz
scripts/train.sh scripts/train.py scripts/export.sh .github/workflows/ci.yml
""".split()

MIXED_ALNUM = """
T9 T9NL T9ED Web3 3D 4K 5G 6G 8K Wi-Fi Wi-Fi-роутер USB-C USB-A USB-3
utf-8 UTF-8 sha256 SHA-256 md5 base64 hex ascii unicode
v1.0 v1.2.3 v2.0 v3.14 v0.9.9 beta1 alpha2 rc1
ipv4 ipv6 IPv4 IPv6 http2 HTTP/2 HTTP/3
24/7 CI/CD A/B C++ C# .NET Node.js node.js Vue.js Next.js React.js
x86 x64 arm64 amd64 i386 armv7 win32 win64 linux-x64 darwin-arm64
100% 0.5 99.9% 2FA OAuth2 OAuth 2.0 TLS1.3
""".split()

IDENT_VERBS = """
get set parse handle load save update delete create check validate render compute build read write
send fetch clear reset apply detect resolve encode decode format normalize extract prepare collect
""".split()

IDENT_NOUNS = """
User Config File Token Data Item List Map Cache State Event Message Request Response Error Result
Model View Node Key Word Text Score Log Path Url Json Html Buffer Socket Image Audio Frame Panel
Header Footer Button Input Output Value Option Client Server Query Table Row Column Field Schema
Metric Report Bundle Script Module Plugin Filter Parser Vector Matrix Tensor Layer Batch Sample
""".split()

COMPOUND_STEMS = """
API SDK CLI HTTP HTTPS JSON YAML SQL REST GraphQL gRPC JWT OAuth CORS CDN DNS VPN SSH TLS HTML CSS
DOM URL Git Docker Kubernetes Python JavaScript TypeScript PyTorch TensorFlow WebAssembly Linux
macOS Windows Android iOS Telegram Discord Slack GitHub GitLab npm pip Rust Go Java Kotlin Swift
""".split()

COMPOUND_TAILS = """
ключ ключи ключа ключей файл файлы файла файлов запрос запросы запроса запросов сервер серверы
сервера серверов клиент клиенты клиента клиентов модуль модули модуля модулей пакет пакеты
пакета пакетов скрипт скрипты скрипта скриптов плагин плагины плагина плагинов контейнер
контейнеры контейнера контейнеров образ образы образа образов проект проекты проекта проектов
бот боты бота ботов аккаунт аккаунты аккаунта аккаунтов токен токены токена токенов лог логи
лога логов код кода кодов функция функции функций команда команды команд ошибка ошибки ошибок
задача задачи задач модель модели моделей сеть сети сетей поток потоки потоков буфер буферы
буфера буферов интерфейс интерфейсы интерфейса интерфейсов процесс процессы процесса процессов
сервис сервисы сервиса сервисов зависимость зависимости зависимостей сборка сборки сборок
версия версии версий ветка ветки веток релиз релизы релиза релизов коммит коммиты коммита
коммитов пайплайн пайплайна пайплайны пайплайнов датасет датасеты датасета датасетов
""".split()


def _make_family_entries(
    mapping: dict[str, str],
    category: str,
    language: str,
    prefix: str,
    subcategory: str = "",
    auto_case: bool = True,
) -> list[LexiconEntry]:
    out: list[LexiconEntry] = []
    for root, forms_str in mapping.items():
        root = root.rstrip("?")
        if not root:
            continue
        family = f"{category}:{language}:{prefix}{root}"
        forms = _words(forms_str)
        seen_forms: set[str] = set()
        for raw in forms:
            tok = _normalize(raw)
            candidates = [tok]
            if auto_case and tok.isalpha():
                if tok.islower() or tok.istitle():
                    candidates.extend([tok.lower(), tok.capitalize()])
            for cand in candidates:
                if cand in seen_forms:
                    continue
                if not _valid_token(cand):
                    continue
                seen_forms.add(cand)
                out.append(LexiconEntry(cand, family, category, language, subcategory))
    return out


def _make_term_entries(
    terms: Iterable[str],
    category: str,
    prefix: str,
    language: str | None = None,
    subcategory: str = "",
    acronyms: Iterable[str] = (),
) -> list[LexiconEntry]:
    out: list[LexiconEntry] = []
    acronym_set = set(acronyms)
    for term in terms:
        tok = _normalize(term)
        if not _valid_token(tok):
            continue
        lang = language or _script_language(tok)
        family = f"{category}:{lang}:{prefix}{tok.lower()}"
        variants = [tok]
        if tok.isalpha() and tok.islower():
            variants.extend([tok.capitalize()])
            if tok.upper() in acronym_set and len(tok) <= 5:
                variants.append(tok.upper())
        seen = set()
        for cand in variants:
            if cand in seen or not _valid_token(cand):
                continue
            seen.add(cand)
            out.append(LexiconEntry(cand, family, category, lang, subcategory))
    return out


def _make_brand_entries() -> list[LexiconEntry]:
    out: list[LexiconEntry] = []
    for brand, forms in BRANDS.items():
        if brand.endswith("?"):
            continue
        family = f"brands:real:{brand}"
        seen = set()
        for raw in _words(forms):
            tok = _normalize(raw)
            if tok in seen or not _valid_token(tok):
                continue
            seen.add(tok)
            lang = _script_language(tok)
            out.append(LexiconEntry(tok, family, "brands", lang, "real_brand"))
    return out


# Deterministic invented brand-like names.  They are intentionally NOT real
# trademarks: they model unknown but valid product names / OOV words.
INVENTED_PREFIXES = [
    "Zyl", "Kav", "Nex", "Trel", "Van", "Quib", "Pyr", "Lum", "Brim", "Solv",
    "Dek", "Mir", "Kor", "Vel", "Tes", "Nimb", "Orv", "Flux", "Zen", "Aur",
    "Bel", "Cor", "Dra", "Fen", "Gal", "Hel", "Ion", "Jor", "Kel", "Lyr",
]
INVENTED_MIDDLES = ["a", "o", "e", "i", "u", "or", "en", "al", "is", "an", "ar", "el", "ov", "un", "ir"]
INVENTED_SUFFIXES = [
    "ra", "to", "va", "do", "lo", "na", "ta", "la", "no", "ro", "ia", "ex", "ix", "um", "on", "is",
    "ek", "en", "ora", "ova", "era", "aro", "ira", "alo", "evo", "ino", "ary", "ify", "ora", "eon",
]
INVENTED_BRIDGES = ["", "n", "l", "r", "v", "m", "s", "t", "x", "k"]


def _make_invented_brands(tokens_target: int = 9000) -> list[LexiconEntry]:
    """Generate deterministic pronounceable invented brands.

    Families are grouped by (prefix, middle) so that all names sharing a
    syllable pattern stay in one split; test families have unseen patterns.
    Each base name yields a TitleCase and lowercase surface form.
    """
    out: list[LexiconEntry] = []
    seen_exact: set[str] = set()
    families: list[tuple[str, list[str]]] = []
    for p_idx, prefix in enumerate(INVENTED_PREFIXES):
        for m_idx, middle in enumerate(INVENTED_MIDDLES):
            family = f"brands:invented:{prefix}{middle}"
            names: list[str] = []
            # 16 base names per family -> 32 surface forms with casing.
            for k in range(16):
                suffix = INVENTED_SUFFIXES[(p_idx * 7 + m_idx * 5 + k * 3) % len(INVENTED_SUFFIXES)]
                bridge = INVENTED_BRIDGES[(p_idx * 3 + m_idx + k * 2) % len(INVENTED_BRIDGES)]
                # second suffix for half of the names to vary length/syllables
                extra = ""
                if k % 2 == 1:
                    extra = INVENTED_SUFFIXES[(p_idx + m_idx * 3 + k * 5) % len(INVENTED_SUFFIXES)]
                name = f"{prefix}{middle}{bridge}{suffix}{extra}"
                if len(name) > 20:
                    name = f"{prefix}{middle}{bridge}{suffix}"
                names.append(name)
            families.append((family, names))

    for family, names in families:
        for base in names:
            for form in (base[0].upper() + base[1:], base.lower()):
                if form in seen_exact or not _valid_token(form):
                    continue
                seen_exact.add(form)
                out.append(LexiconEntry(form, family, "brands", "en", "invented_brand"))
                if len(out) >= tokens_target:
                    return out
    return out


TECH_NAME_PREFIXES = [
    "Neuro", "Data", "Cloud", "Model", "Tensor", "Byte", "Code", "Dev", "Ops", "Vector",
    "Prompt", "Agent", "Graph", "Stream", "Query", "Stack", "Kernel", "Cache", "Flux", "Pulse",
    "Nexus", "Forge", "Grid", "Node", "Pilot", "Scope", "Sense", "Logic", "Sync", "Flow",
    "Mind", "Core", "Edge", "Mesh", "Link", "Wave", "Spark", "Eval", "Bench", "Metric",
    "Schema", "Token", "Embed", "Infer", "Train", "Test", "Deploy", "Scale", "Secure", "Hash",
    "Signal", "Layer", "Weight", "Grad", "Loss", "Batch", "Epoch", "Query", "Index", "Search",
    "Rank", "Predict", "Classify", "Detect", "Correct", "Parse", "Render", "Route", "Store", "Cache",
    "AI", "ML", "Open", "Smart", "Auto", "Micro", "Macro", "Hyper", "Meta", "Ultra",
    "Omni", "Poly", "Multi", "Inter", "Inner", "Outer", "Fast", "Quick", "Deep", "Wide",
    "Soft", "Hard", "Blue", "Green", "Red", "Black", "White", "Gold", "Silver", "Bright",
    "Prime", "True", "Pure", "Clean", "Sharp", "Swift", "Solid", "Lucid", "Crypto", "Quantum",
    "Neon", "Astra", "Nova", "Orbit", "Atlas", "Vertex", "Cipher", "Beacon", "Bridge", "Harbor",
]
TECH_NAME_SUFFIXES = [
    "Sync", "Mesh", "Flow", "Kit", "Hub", "Lite", "Pro", "Net", "Base", "Stack",
    "Engine", "Studio", "Bench", "Lab", "Core", "Pilot", "Guard", "Scope", "Deck", "Verse",
    "Forge", "Grid", "Node", "Pulse", "Spark", "Layer", "Loop", "Mind", "Path", "Wise",
    "Works", "Craft", "Logic", "Sense", "View", "Cast", "Shift", "Bridge", "Field", "Trace",
]


def _make_invented_tech_terms(tokens_target: int = 8000) -> list[LexiconEntry]:
    """Deterministic plausible product/library names (correct OOV tech terms).

    These expand technical vocabulary diversity without copying external
    corpora.  All names sharing a prefix stay in one split family.
    """
    out: list[LexiconEntry] = []
    seen: set[str] = set()
    for prefix in TECH_NAME_PREFIXES:
        family = f"technical:en:invented:{prefix.lower()}"
        for suffix in TECH_NAME_SUFFIXES:
            base = f"{prefix}{suffix}"
            if len(base) > 24:
                base = base[:24]
            for form in (base, base.lower()):
                if form in seen or not _valid_token(form):
                    continue
                seen.add(form)
                out.append(LexiconEntry(form, family, "technical", "en", "invented_tech_name"))
                if len(out) >= tokens_target:
                    return out
    return out


UNKNOWN_PREFIXES = [
    "Aer", "Belv", "Corv", "Drav", "Elv", "Ferr", "Grav", "Halv", "Istr", "Jorv",
    "Kelv", "Lorv", "Marv", "Norv", "Orv", "Pav", "Quor", "Rav", "Selv", "Torv",
    "Ulv", "Vey", "Wor", "Xav", "Yor", "Zelv", "Bran", "Cal", "Del", "Eld", "Fen", "Gal",
]
UNKNOWN_MIDDLES = ["a", "e", "i", "o", "u", "an", "en", "in", "on", "ar", "er", "or", "al", "el", "ia", "io"]
UNKNOWN_SUFFIXES = [
    "ka", "to", "va", "do", "lo", "na", "ta", "la", "no", "ro", "ia", "ex", "ix", "um",
    "on", "is", "ek", "ora", "ova", "era", "aro", "ira", "alo", "evo", "ino", "ary",
    "ella", "enna", "issa", "orra", "utto", "anni", "etto", "ardo", "erto", "ell",
    "ula", "ika", "ento", "aria",
]
UNKNOWN_BRIDGES = ["", "n", "l", "r", "v", "m", "s", "t", "x", "k", "d", "p"]

RU_UNKNOWN_PREFIXES = [
    "Аэр", "Бел", "Вел", "Гор", "Дар", "Ел", "Жар", "Зел", "Ир", "Кар",
    "Лор", "Мир", "Нор", "Ор", "Пел", "Рон", "Сел", "Тор", "Ур", "Фер",
    "Хал", "Цел", "Чар", "Шел", "Эр", "Юр", "Яр", "Нев", "Слав", "Влад",
    "Бран", "Вал",
]
RU_UNKNOWN_MIDDLES = ["а", "е", "и", "о", "у", "ан", "ен", "ин", "он", "ар", "ер", "ор", "ал", "ел", "я", "ю"]
RU_UNKNOWN_SUFFIXES = [
    "ка", "то", "ва", "до", "ло", "на", "та", "ла", "но", "ро", "ия", "ин", "ик",
    "он", "ис", "ек", "ора", "ова", "ера", "аро", "ира", "ало", "ево", "ино",
    "арь", "ель", "ист", "ник", "ец", "ыш", "ида", "ина", "ура", "енко", "юха",
]
RU_UNKNOWN_BRIDGES = ["", "н", "л", "р", "в", "м", "с", "т", "к", "д", "п"]


def _make_unknown_words(tokens_target: int = 14000) -> list[LexiconEntry]:
    """Deterministic valid-looking unknown names/terms (correct OOV tokens).

    They model names, brands and niche terms that are valid in user text but
    absent from the engine dictionaries.  Grouped into families by prefix and
    middle syllables so whole families stay in one split.  v3 expands the
    correct OOV pool substantially so dictionary membership is not a near-perfect
    label proxy.
    """
    out: list[LexiconEntry] = []
    seen: set[str] = set()

    def generate(
        prefixes: list[str],
        middles: list[str],
        suffixes: list[str],
        bridges: list[str],
        language: str,
        tag: str,
        target: int,
        names_per_family: int,
    ) -> None:
        families: list[tuple[str, list[str]]] = []
        for p_idx, prefix in enumerate(prefixes):
            for m_idx, middle in enumerate(middles):
                family = f"rare_valid:unknown:{tag}:{prefix}{middle}"
                names: list[str] = []
                for k in range(names_per_family):
                    suffix = suffixes[(p_idx * 7 + m_idx * 5 + k * 3) % len(suffixes)]
                    bridge = bridges[(p_idx * 3 + m_idx + k * 2) % len(bridges)]
                    extra = ""
                    if k % 2 == 1:
                        extra = suffixes[(p_idx + m_idx * 3 + k * 5 + 2) % len(suffixes)]
                    name = f"{prefix}{middle}{bridge}{suffix}{extra}"
                    if len(name) > 22:
                        name = f"{prefix}{middle}{bridge}{suffix}"
                    if len(name) > 32:
                        name = f"{prefix}{middle}{bridge}{suffix}"[:32]
                    names.append(name)
                families.append((family, names))
        count = 0
        for family, names in families:
            for base in names:
                forms = (base[0].upper() + base[1:], base.lower())
                for form in forms:
                    if form in seen or not _valid_token(form):
                        continue
                    seen.add(form)
                    out.append(LexiconEntry(form, family, "rare_valid", language, "unknown_word"))
                    count += 1
                    if count >= target:
                        return

    generate(UNKNOWN_PREFIXES, UNKNOWN_MIDDLES, UNKNOWN_SUFFIXES, UNKNOWN_BRIDGES, "en", "lat", 21000, 22)
    generate(RU_UNKNOWN_PREFIXES, RU_UNKNOWN_MIDDLES, RU_UNKNOWN_SUFFIXES, RU_UNKNOWN_BRIDGES, "ru", "cyr", 11000, 14)
    return out


def _make_mixed_entries() -> list[LexiconEntry]:
    out: list[LexiconEntry] = []
    seen: set[str] = set()

    def add(token: str, family: str, subcategory: str) -> None:
        tok = _normalize(token)
        if tok in seen or not _valid_token(tok):
            return
        seen.add(tok)
        lang = _script_language(tok)
        out.append(LexiconEntry(tok, family, "mixed", lang, subcategory))

    # Curated mixed tokens: each token is grouped by its first segment so that
    # related compounds stay in one split.
    for tok in MIXED_CURATED:
        tok = _normalize(tok)
        if not _valid_token(tok):
            continue
        root = tok.split("-")[0].casefold()
        family = f"mixed:curated:{root}"
        add(tok, family, "curated_mixed")
        if tok.isalpha() is False and tok.lower() != tok and any(ch.isupper() for ch in tok):
            # add a fully lowercase variant for hyphenated mixed compounds
            low = tok.lower()
            if low != tok and "-" in tok:
                add(low, family, "curated_mixed")

    for tok in MIXED_FILES:
        if not _valid_token(_normalize(tok)):
            continue
        add(tok, "mixed:files", "file_name")

    for tok in MIXED_ALNUM:
        if not _valid_token(_normalize(tok)):
            continue
        add(tok, "mixed:alnum", "alnum_code")

    # Generated CamelCase identifiers, grouped by verb prefix.
    for verb in IDENT_VERBS:
        family = f"mixed:ident:{verb}"
        for noun in IDENT_NOUNS:
            for sep in ("", "_"):
                if sep == "_" and (IDENT_VERBS.index(verb) + IDENT_NOUNS.index(noun)) % 5 != 0:
                    continue
                ident = f"{verb}{sep}{noun}" if sep == "" else f"{verb}_{noun}"
                add(ident, family, "identifier")
                add(ident.lower(), family, "identifier")

    # Generated RU/EN compounds (e.g. API-запрос, docker-контейнер).
    for stem in COMPOUND_STEMS:
        family = f"mixed:compound:{stem.casefold()}"
        for tail in COMPOUND_TAILS:
            # take a deterministic subset per stem to keep the lexicon compact
            add(f"{stem}-{tail}", family, "compound")
            if stem.isupper() and len(stem) <= 6:
                add(f"{stem.lower()}-{tail}", family, "compound")

    return out


def build_lexicon() -> list[LexiconEntry]:
    entries: list[LexiconEntry] = []
    entries.extend(_make_family_entries(COMMON_RU_FAMILIES, "common", "ru", ""))
    entries.extend(_make_family_entries(COMMON_EN_FAMILIES, "common", "en", ""))
    entries.extend(_make_family_entries(COMMON_RU_EXTRA_FAMILIES, "common", "ru", ""))
    entries.extend(_make_family_entries(COMMON_EN_EXTRA_FAMILIES, "common", "en", ""))

    # Colloquial tokens are listed as space-separated forms; each token family
    # groups its casing variants.
    for lang, blob in (("ru", COLLOQUIAL_RU), ("en", COLLOQUIAL_EN)):
        mapping = {}
        for tok in _words(blob):
            mapping[tok] = tok
        entries.extend(
            _make_family_entries(mapping, "colloquial", lang, "", subcategory="colloquial", auto_case=True)
        )

    entries.extend(_make_family_entries(TECH_RU_FAMILIES, "technical", "ru", ""))
    acronyms = {
        "api", "sdk", "cli", "gui", "url", "uri", "http", "https", "html", "css", "json", "yaml",
        "xml", "sql", "orm", "rest", "grpc", "jwt", "csrf", "xss", "cors", "cdn", "dns", "vpn",
        "gpu", "cpu", "ram", "ssd", "nvme", "raid", "tar", "zip", "md5", "uuid", "ulid", "oauth",
        "tcp", "udp", "ssh", "tls", "ssl", "ip", "f1", "roc", "auc", "dom", "bios", "uefi",
    }
    entries.extend(
        _make_term_entries(TECH_EN_TERMS, "technical", "", language="en", acronyms=acronyms)
    )
    entries.extend(_make_family_entries(RARE_RU_FAMILIES, "rare_valid", "ru", ""))
    entries.extend(
        _make_term_entries(RARE_EN_TERMS, "rare_valid", "", language="en", subcategory="rare_word")
    )
    entries.extend(_make_brand_entries())
    entries.extend(_make_invented_brands())
    entries.extend(_make_invented_tech_terms())
    entries.extend(_make_unknown_words())
    entries.extend(_make_mixed_entries())

    # Deduplicate exact tokens and ensure that a case-insensitive spelling can
    # belong to only one family (casing variants of one family are allowed).
    deduped: list[LexiconEntry] = []
    seen_exact: set[str] = set()
    owner_by_casefold: dict[str, str] = {}
    for e in entries:
        if e.token in seen_exact:
            continue
        if not _valid_token(e.token):
            continue
        cf = e.token.casefold()
        owner = owner_by_casefold.get(cf)
        if owner is not None and owner != e.family:
            continue
        owner_by_casefold[cf] = e.family
        seen_exact.add(e.token)
        deduped.append(e)
    return deduped


def lexicon_hash(entries: list[LexiconEntry] | None = None) -> str:
    entries = entries if entries is not None else build_lexicon()
    payload = "\n".join(
        f"{e.token}\t{e.family}\t{e.category}\t{e.language}\t{e.subcategory}" for e in entries
    )
    return stable_digest(LEXICON_VERSION, payload, size=32).hex()


if __name__ == "__main__":
    lex = build_lexicon()
    from collections import Counter

    print("entries:", len(lex), "families:", len({e.family for e in lex}))
    print(Counter(e.category for e in lex))
    print(Counter(e.language for e in lex))
    print("hash:", lexicon_hash(lex))
