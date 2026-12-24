// @generated from src/content/* — edit modules in src/content/ and run "node build.js assemble"
(function initContextualPunctuation(root){"use strict";const ruleIds=Object.freeze(["intro","conjunction","subordinate","contrast","enumerat\
ion","participle","adverbial","ellipsis","spaces","quotes","ranges","dash"]);const suppressionLimit=3;function ruleId(edit){return edit.category===
"typography"?edit.subtype:edit.category}const WORD_RE=/[а-яё]+(?:-[а-яё]+)*/giu;const SUBORDINATORS=new Set(["что","чтобы","чт\
об","как","когда","где","куда","откуда","почему","зачем","поскольку","хотя","пока","если",
"раз","ведь","который","которая","которое","которые","которого","которой","которому",
"которую","которым","котором","которых","которыми"]);const CONTRAST=new Set(["а","но","однако",
"зато"]);const START_INTROS=["к сожалению","к счастью","во-первых","во-вторых","в-третьих","та\
ким образом","другими словами","между прочим","кроме того","более того","честно говоря",
"короче говоря","в общем","кстати","по-моему","впрочем","безусловно"];const MID_INTROS=["к с\
ожалению","к счастью","во-первых","во-вторых","в-третьих","другими словами","между про\
чим","кроме того","более того","честно говоря","короче говоря","кстати","по-моему"];
const AMBIGUOUS_INTROS=new Set(["значит","конечно","кажется","наверное","может быть"]);const AMBIGUOUS_MID_INTROS=new Set(
["по-моему"]);const PRONOUNS=new Set(["я","ты","он","она","оно","мы","вы","они","это","всё","все","кто",
"кто-то","кто-нибудь","никто","каждый"]);const NON_PREDICATE=new Set(["это","ему","мне","тут","поэтому",
"почему","потом","или","что","чтобы","если","где","раз","пока"]);const DIRECTIVES=new Set(["скажи",
"скажите","подскажи","подскажите","объясни","объясните","сделай","сделайте","покажи",
"покажите"]);const NEED_SUBJECT=new Set(["в общем","таким образом","может быть"]);const WAIT_FOR_RIGHT=new Set(
["раз","пока","что","как"]);const NO_COMMA_BEFORE_RELATIVE=new Set(["уже","это","вот","тут","там","каждый",
"первый"]);const RELATIVE_PREPOSITIONS=new Set(["в","во","о","об","обо","на","с","со","к","ко"]);const COPULA_FREE_PREDICATES=new Set(
["прав","права","правы","готов","готова","готовы","устал","устала","устали","дома","здес\
ь","там","неправ","свободен","свободна"]);const PARTICIPLE_END=/(?:ющий|ющая|ющее|ющие|ивший|ывший|вший|авший|явший|емый|имая|имое|имые|анный|янный|енный|ённый|енный|тый|тая|тое|тые)$/iu;
const GERUND_END=/(?:вшись|ившись|ывшись|вши|ав|ив|ыв|аясь|яясь|ляя|дя|ря)$/iu;const GERUND_EXCLUSIONS=new Set(
["сегодня","завтра","вчера","всегда","тогда","иногда","нельзя","можно","нужно","куда",
"сюда","когда","прав","неправ"]);function fold(value){return String(value||"").toLocaleLowerCase("ru").replace(/ё/g,"е")}
function words(text){const out=[];WORD_RE.lastIndex=0;let m;while(m=WORD_RE.exec(text)){out.push({text:m[0],lower:fold(m[0]),start:m.index,end:m.
index+m[0].length})}return out}function hasSentenceBoundary(text,from,to){return/[.!?…;\n]/u.test(text.slice(from,to))}function safeText(text){
return!/(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|`[^`]*`|(?:^|\s)\/[\w/-]+)/iu.test(text)}function isCodeLikeText(text){return/[{}`]|=>|===?|!==?|<\/?[a-z][^>]*>|\b(?:echo|printf|grep|sed|awk|curl|wget|npm|npx|node|python|git|docker|kubectl|chmod|sudo)\b/i.
test(text)}function typographyFlags(options){const opts=options||{};if(opts.typography===false){return{spaces:false,quotes:false,ellipsis:false,
dash:false,ranges:false}}const nested=opts.typography&&typeof opts.typography==="object"?opts.typography:null;const read=(fullKey,shortKey)=>{
if(opts[fullKey]!==void 0)return opts[fullKey]!==false;if(nested&&nested[shortKey]!==void 0)return nested[shortKey]!==false;return true};return{
spaces:read("typographySpaces","spaces"),quotes:read("typographyQuotes","quotes"),ellipsis:read("typographyEllipsis","ellipsis"),dash:read("\
typographyDash","dash"),ranges:read("typographyRanges","ranges")}}function rangesOverlap(aStart,aEnd,bStart,bEnd){if(aStart===aEnd)return bStart<=
aStart&&aStart<=bEnd;if(bStart===bEnd)return aStart<=bStart&&bStart<=aEnd;return aStart<bEnd&&aEnd>bStart}function pushTypographyEdit(edits,text,start,end,replacement,reason,subtype){
if(start<0||end<start||end>text.length)return false;const original=text.slice(start,end);if(original===replacement)return false;for(const existing of edits){
if(rangesOverlap(start,end,existing.start,existing.end))return false}edits.push({start,end,original,replacement,reason,action:"apply",category:"\
typography",subtype});return true}function hasCalculatorContext(text){return/\d[ \t]*[+*/=][ \t]*\d|[+*/=][ \t]*\d/.test(text)}function appendTypographyEdits(source,edits,options,flags){
if(!flags)return;const atBoundary=Boolean(options&&options.atBoundary);if(flags.ellipsis){const re=/[ \t]*\.{3,}/g;let m;while((m=re.exec(source))!==
null){const start=m.index;const end=start+m[0].length;const next=source[end]||"";if(/\d/.test(next))continue;const replacement=/[A-Za-zА-Яа-яЁё]/.
test(next)?"… ":"…";pushTypographyEdit(edits,source,start,end,replacement,"Многоточие одним знаком","ellipsis")}}if(flags.
spaces){const closeRe=/[ \t]+([,.;:!?…»)\]])([ \t]*)/g;let m;while((m=closeRe.exec(source))!==null){const mark=m[1];const markIndex=m.index+
m[0].indexOf(mark);if(mark==="."&&(source[markIndex-1]==="."||source[markIndex+1]==="."))continue;if(mark==="…"&&source[markIndex+1]===".")
continue;const start=m.index;const end=start+m[0].length;const after=source[end]||"";const replacement=mark+(/[\p{L}\p{N}]/u.test(after)||/[«("'\[“„]/u.
test(after)?" ":"");pushTypographyEdit(edits,source,start,end,replacement,mark==="…"?"Пробел перед многоточием":"Про\
бел перед знаком препинания","spaces")}const openRe=/([«(\[])[ \t]+/g;while((m=openRe.exec(source))!==null){pushTypographyEdit(
edits,source,m.index,m.index+m[0].length,m[1],"Пробел после открывающей скобки или кавычки","spaces")}}
if(flags.quotes){const re=/"([^"\n]{1,200})"/g;let m;while((m=re.exec(source))!==null){const inner=m[1];if(!/[А-Яа-яЁё]/.test(inner))continue;
if(/[{}<>=/\\|;]/.test(inner))continue;if(/^\s|\s$/.test(inner))continue;const start=m.index;const end=start+m[0].length;const prev=start>0?
source[start-1]:"";const next=source[end]||"";if(/[\p{L}\p{N}_]/u.test(prev)||/[\p{L}\p{N}_]/u.test(next))continue;pushTypographyEdit(edits,
source,start,end,`«${inner}»`,"Кавычки-ёлочки","quotes")}}if(flags.ranges&&!hasCalculatorContext(source)){const re=/(?<![\p{L}\p{N}.,])(\d+)[ \t]+[-–—][ \t]+(\d+)(?![\p{N}])/gu;
let m;while((m=re.exec(source))!==null){const start=m.index;const end=start+m[0].length;const rest=source.slice(end);if(!atBoundary){if(!/^[ \t]+\p{L}/u.
test(rest))continue}else if(!(rest===""||/^[ \t]*$/.test(rest)||/^[ \t]+\p{L}/u.test(rest))){continue}pushTypographyEdit(edits,source,start,
end,`${m[1]}–${m[2]}`,"Короткое тире в диапазоне","ranges")}}if(flags.dash){const startRe=/(^|\n)([ \t]*)-[ \t]+/g;let m;
while((m=startRe.exec(source))!==null){const start=m.index+m[1].length;const end=m.index+m[0].length;pushTypographyEdit(edits,source,start,end,
"— ","Тире в начале реплики","dash")}if(atBoundary&&/^[ \t]*-[ \t]*$/.test(source)){const idx=source.indexOf("-");pushTypographyEdit(
edits,source,idx,source.length,"—","Тире в начале реплики","dash")}const dashRe=/(?<=\p{L})[ \t]+[-–][ \t]+(?=\p{L})/gu;
while((m=dashRe.exec(source))!==null){pushTypographyEdit(edits,source,m.index,m.index+m[0].length," — ","Тире между словами",
"dash")}}}function isVerb(word,opts){if(!word||NON_PREDICATE.has(word.lower))return false;if(DIRECTIVES.has(word.lower))return true;if(opts&&
typeof opts.isFiniteVerb==="function"){try{const verdict=opts.isFiniteVerb(word.lower);if(typeof verdict==="boolean")return verdict}catch(_){}}
return word.lower.length>=3&&/(?:ю|у|ешь|ишь|ет|ит|ут|ют|ат|ят|ем|им|ете|ите|лся|лась|лось|лись|л|ла|ло|ли|ся|сь)$/iu.
test(word.lower)}function hasPredicate(list,from,to,opts){for(let i=from;i<to;i+=1){const w=list[i];if(NON_PREDICATE.has(w.lower))continue;if(isVerb(
w,opts))return true}return false}function hasClausePredicate(list,from,to,opts){if(hasPredicate(list,from,to,opts))return true;for(let i=from;i<
to-1;i+=1){if(PRONOUNS.has(list[i].lower)&&(COPULA_FREE_PREDICATES.has(list[i+1].lower)||/(?:ть|ться)$/iu.test(list[i+1].lower)))return true}
return false}function isNominal(word,opts){if(!word||!opts||typeof opts.nominalReadings!=="function")return false;try{const readings=opts.nominalReadings(
word.text);return Array.isArray(readings)&&readings.some(r=>r&&r.pos==="noun")}catch(_){return false}}function isGerund(word,opts){if(!word||
GERUND_EXCLUSIONS.has(word.lower))return false;if(opts&&typeof opts.isGerund==="function"){try{return Boolean(opts.isGerund(word.text))}catch(_){}}
return GERUND_END.test(word.lower)}function addEdit(edits,text,start,end,replacement,reason,action,category){if(start<0||end<start||end>text.
length)return;const original=text.slice(start,end);if(original===replacement)return;edits.push({start,end,original,replacement,reason,action:action||
"apply",category})}function addComma(edits,text,position,reason,category){if(text[position]===",")return;if(position>0&&/[,;:!?…]/u.test(text[position-
1]))return;if(/,\s*$/u.test(text.slice(0,position)))return;addEdit(edits,text,position,position,",",reason,"apply",category)}function addCommaBeforeWord(edits,text,position,reason,category){
if(/,\s*$/u.test(text.slice(0,position)))return;let start=position;while(start>0&&/[ \t]/u.test(text[start-1]))start-=1;if(start===position||
start===0||/[.!?…;:—–]/u.test(text[start-1])){addComma(edits,text,position,reason,category);return}addEdit(edits,text,start,position,"\
, ",reason,"apply",category)}function analyze(text,options){const opts=options||{};const source=String(text||"");if(opts.punctuationMode==="\
off"||!source||!safeText(source))return{edits:[],suggestions:[]};const list=words(source);const edits=[];const suggestions=[];const addHint=(position,phrase,reason,category)=>{
suggestions.push({start:position,end:position,original:"",replacement:",",reason,action:"suggest",category,phrase})};if(list.length>=2&&list[0].
lower==="если"&&list[1].lower==="что"){if(list[2]&&/^(?:звони|пиши|напиши|скажи|позвони|сообщи|заходи|спрашивай)(?:те)?$/u.
test(list[2].lower)&&/^\s+$/u.test(source.slice(list[1].end,list[2].start))){addComma(edits,source,list[1].end,"Устойчивое сочетание «если ч\
то»","subordinate")}}for(const phrase of[...START_INTROS,...MID_INTROS,...AMBIGUOUS_INTROS]){const parts=phrase.split(" ");for(let i=0;i+
parts.length<=list.length;i+=1){let matches=true;for(let j=0;j<parts.length;j+=1)if(list[i+j].lower!==fold(parts[j]))matches=false;if(!matches)
continue;const first2=list[i];const last2=list[i+parts.length-1];const prefix=source.slice(0,first2.start);const atClauseStart=!prefix.trim()||
/[.!?…;:—–]\s*$/u.test(prefix);const endPos=last2.end;const next=source.slice(endPos);const hasFollowing=/^\s+\p{L}/u.test(next);const right=list[i+
parts.length];if(NEED_SUBJECT.has(phrase)&&!(right&&PRONOUNS.has(right.lower)))continue;if(!atClauseStart&&phrase==="кстати")continue;
if(!atClauseStart&&phrase==="по-моему"&&(!right||right.lower!=="не")){addHint(endPos,phrase,"Возможное наречие образа действия",
"intro");continue}const ambiguous=AMBIGUOUS_INTROS.has(fold(phrase));if(ambiguous){const canResolveAtClauseStart=["конечно","наверное",
"кажется","может быть"].includes(fold(phrase));if(atClauseStart&&canResolveAtClauseStart&&(hasFollowing||opts.atBoundary&&endPos===
source.length)){addComma(edits,source,endPos,`Вводное «${phrase}» в начале предложения`,"intro")}else if(hasFollowing||
opts.atBoundary&&endPos===source.length){addHint(endPos,phrase,`Вводное «${phrase}» неоднозначно`,"intro")}continue}if(atClauseStart&&
(hasFollowing||opts.atBoundary&&endPos===source.length)){addComma(edits,source,endPos,`Вводная конструкция «${phrase}» в \
начале предложения`,"intro")}else if(!atClauseStart&&MID_INTROS.includes(phrase)&&(hasFollowing||opts.atBoundary&&endPos===
source.length&&!AMBIGUOUS_MID_INTROS.has(fold(phrase)))){const before=list[i-1];if(before&&!hasSentenceBoundary(source,Math.max(0,before.start-
2),first2.start)){addCommaBeforeWord(edits,source,first2.start,`Вводная конструкция «${phrase}»`,"intro");addComma(edits,
source,endPos,`Закрытие вводной конструкции «${phrase}»`,"intro")}}else if(!atClauseStart&&AMBIGUOUS_MID_INTROS.
has(fold(phrase))&&(opts.atBoundary&&endPos===source.length||!hasFollowing&&endPos===source.length)){addHint(endPos,phrase,`Вводное «${phrase}\
» зависит от смысла`,"intro")}}}for(let i=1;i<list.length-1;i+=1){const current=list[i];const next=list[i+1];const next2=list[i+
2];if(hasSentenceBoundary(source,list[i-1].end,current.start))continue;let leftStart=i-1;while(leftStart>0&&!hasSentenceBoundary(source,list[leftStart-
1].end,list[leftStart].start))leftStart-=1;if(!hasPredicate(list,leftStart,i,opts))continue;const compound=current.lower==="потому"&&next.
lower==="что"||current.lower==="так"&&next.lower==="как"||current.lower==="так"&&next.lower==="что"||current.lower==="несмотр\
я"&&next.lower==="на"||["вместо","для"].includes(current.lower)&&next.lower==="того"&&next2&&next2.lower==="чтобы";if(!compound)
continue;if(current.lower==="так"&&list[i-1]&&["все","всё"].includes(list[i-1].lower))continue;let compoundEndIndex=i+1;if(current.
lower==="несмотря"){if(list[i+2]&&list[i+2].lower==="то"){compoundEndIndex=i+2;if(list[i+3]&&["что","чтобы"].includes(list[i+
3].lower))compoundEndIndex=i+3}}else if(["вместо","для"].includes(current.lower)){compoundEndIndex=i+2}const afterCompound=list[compoundEndIndex+
1];const compoundSpanEnd=afterCompound?afterCompound.start:source.length;if(/,/.test(source.slice(current.start,compoundSpanEnd)))continue;const afterIndex=[
"вместо","для"].includes(current.lower)?i+3:i+2;const hasRightPredicate=hasClausePredicate(list,afterIndex,Math.min(list.length,afterIndex+
7),opts);if(hasRightPredicate||opts.atBoundary&&afterIndex===list.length||current.lower==="несмотря"&&afterIndex<list.length){addCommaBeforeWord(
edits,source,current.start,`Составной союз «${current.text}»`,"conjunction")}}for(let i=1;i<list.length;i+=1){const current=list[i];
const previous=list[i-1];if(hasSentenceBoundary(source,previous.end,current.start))continue;if(current.lower==="как"&&list[i+1]&&list[i+1].
lower==="будто"){continue}if(current.lower==="как"&&previous.lower==="так"&&list[i-2]&&["все","всё"].includes(list[i-2].lower)&&
list[i+1]){addCommaBeforeWord(edits,source,current.start,"Сравнительный оборот «так, как»","conjunction");continue}
if(SUBORDINATORS.has(current.lower)){if(current.lower==="что"&&["потому","то","так"].includes(previous.lower)||current.lower===
"как"&&previous.lower==="так"||current.lower==="чтобы"&&previous.lower==="того"&&list[i-2]&&["вместо","для"].includes(
list[i-2].lower)||current.lower==="что"&&previous.lower==="то"&&list[i-2]&&list[i-2].lower==="несмотря")continue;const leftStart=(()=>{
let k=i-1;while(k>0&&!hasSentenceBoundary(source,list[k-1].end,list[k].start))k-=1;return k})();const priorVerb=hasPredicate(list,leftStart,
i,opts);const next=list[i+1];let end=i+1;while(end<list.length&&end<=i+6&&!hasSentenceBoundary(source,list[end-1].end,list[end].start))end++;
const subject=end>i+1&&PRONOUNS.has(next.lower);if(current.lower==="раз"&&(!subject||!isVerb(previous,opts)))continue;if(current.lower===
"пока"&&!subject&&!(next&&/^(?:жд|жда|подожд|дожд)/u.test(previous.lower)&&isVerb(next,opts)))continue;if(current.lower===
"что"&&next&&["угодно","попало","придется"].includes(next.lower))continue;const acronymSubject=current.lower==="что"&&
opts.atBoundary&&/^\s+[A-Z]{2,}\d*$/u.test(source.slice(current.end));const followingVerb=acronymSubject||next&&(hasClausePredicate(list,i+1,
end,opts)||subject&&opts.atBoundary&&end===list.length&&WAIT_FOR_RIGHT.has(current.lower));const clearHowClause=current.lower!=="как"||next&&
(PRONOUNS.has(next.lower)||/(?:ть|ться)$/iu.test(next.lower));const fixedComplement=current.lower==="что"&&["есть","было","\
будет"].includes(previous.lower)||current.lower.startsWith("котор")&&["уже","это","вот","тут","там"].includes(previous.
lower);const fixedPurpose=current.lower==="чтобы"&&["только","лишь"].includes(previous.lower);const hasBoundaryContext=opts.atBoundary&&
i===list.length-1&&!WAIT_FOR_RIGHT.has(current.lower);const thoughtClause=opts.atBoundary&&current.lower==="что"&&end>i+1&&/^(?:думаю|думаем|полагаю|полагаем)$/u.
test(previous.lower)&&/^(?:сегодня|завтра|вчера|скоро|уже|теперь)$/u.test(next.lower);const relativeForm=current.
lower.startsWith("котор")&&!NO_COMMA_BEFORE_RELATIVE.has(previous.lower);const relativeAtBoundary=relativeForm&&opts.atBoundary&&i===list.
length-1&&!RELATIVE_PREPOSITIONS.has(previous.lower);const relativeWithRightContext=relativeForm&&followingVerb;if((priorVerb&&clearHowClause&&
(followingVerb||thoughtClause||hasBoundaryContext)||relativeAtBoundary||relativeWithRightContext)&&!fixedComplement&&!fixedPurpose&&!(current.
lower==="что"&&previous.lower==="если")){const commaPos=current.lower.startsWith("котор")&&RELATIVE_PREPOSITIONS.has(previous.lower)?
previous.start:current.start;addCommaBeforeWord(edits,source,commaPos,`Придаточное начинается с «${current.text}»`,"\
subordinate")}}if(CONTRAST.has(current.lower)){const leftStart=(()=>{let k=i-1;while(k>0&&!hasSentenceBoundary(source,list[k-1].end,list[k].
start))k-=1;return k})();const rightEnd=Math.min(list.length,i+7);if(hasPredicate(list,leftStart,i,opts)&&(hasClausePredicate(list,i+1,rightEnd,
opts)||opts.atBoundary&&i===list.length-1)){addCommaBeforeWord(edits,source,current.start,`Противительный союз «${current.
text}» между частями предложения`,"contrast")}}}if(list.length>=3&&/^(если|когда|хотя|пока|раз|где|как)$/iu.
test(list[0].lower)){for(let i=2;i<list.length-1;i+=1){if(hasSentenceBoundary(source,list[i-1].end,list[i].start))break;if(!PRONOUNS.has(list[i].
lower))continue;if(hasPredicate(list,1,i,opts)&&hasClausePredicate(list,i,Math.min(list.length,i+6),opts)){addCommaBeforeWord(edits,source,list[i].
start,"Граница придаточной и главной частей","subordinate");break}}}if(opts&&typeof opts.nominalReadings==="\
function"){for(let i=2;i+2<list.length;i+=1){const verb=list[i-1];const nouns=list.slice(i,i+3);if(!isVerb(verb,opts)||!nouns.every(w=>isNominal(
w,opts)))continue;if(hasSentenceBoundary(source,verb.end,nouns[0].start)||nouns.some((w,j)=>j>0&&hasSentenceBoundary(source,nouns[j-1].end,w.
start)))continue;let compatible=false;try{compatible=typeof opts.nominalListCompatible==="function"&&opts.nominalListCompatible(nouns.map(w=>w.
text))}catch(_){}if(!compatible)continue;addCommaBeforeWord(edits,source,nouns[1].start,"Морфологически согласованное перечисление",
"enumeration");addCommaBeforeWord(edits,source,nouns[2].start,"Морфологически согласованное перечисление",
"enumeration")}}for(let i=0;i<list.length-1;i+=1){const w=list[i];if(PARTICIPLE_END.test(w.lower)&&list[i-1]&&!hasSentenceBoundary(source,list[i-
1].end,w.start)){let end=i+2;while(end<list.length&&end<=i+6&&!hasSentenceBoundary(source,list[end-1].end,list[end].start)&&!isVerb(list[end],
opts))end+=1;if(end<list.length&&end>i+1&&isVerb(list[end],opts)){addCommaBeforeWord(edits,source,w.start,"Причастный оборот после определяе\
мого слова","participle");addCommaBeforeWord(edits,source,list[end].start,"Граница причастного оборота","p\
articiple")}}if(w.lower.length>=4&&isGerund(w,opts)){if(i>0&&list[i-1].lower==="не"&&isVerb(list[i-2],opts)){addCommaBeforeWord(edits,source,
list[i-1].start,"Устойчивый деепричастный оборот","adverbial")}else if(i>0&&PRONOUNS.has(list[i-1].lower)&&i+1<
list.length&&isVerb(list[i+1],opts)){addCommaBeforeWord(edits,source,w.start,"Деепричастный оборот в середине предложения",
"adverbial");addCommaBeforeWord(edits,source,list[i+1].start,"Граница деепричастного оборота","adverbial")}else if(i===
0&&i+2<list.length){let subjectIdx=i+1;while(subjectIdx<list.length&&subjectIdx<=i+4&&!hasSentenceBoundary(source,list[subjectIdx-1].end,list[subjectIdx].
start)&&!PRONOUNS.has(list[subjectIdx].lower))subjectIdx+=1;if(subjectIdx<list.length&&PRONOUNS.has(list[subjectIdx].lower)&&hasClausePredicate(
list,subjectIdx,Math.min(list.length,subjectIdx+6),opts)){addCommaBeforeWord(edits,source,list[subjectIdx].start,"Деепричастный оборот перед\
 основной частью","adverbial")}}}}const first=list[0];if(first&&["привет","здравствуйте","добрый","доб\
рое"].includes(first.lower)&&list[1]){const afterGreeting=first.lower.startsWith("доб")&&list[1]?list[1]:first;if(!source.slice(afterGreeting.
end).startsWith(",")){addHint(afterGreeting.end,afterGreeting.text,"Запятая после приветствия зависит от обращения и продолжения",
"greeting")}}if(list.length>=2&&first&&/^[А-ЯЁ]/u.test(first.text)&&!isVerb(first,opts)&&PRONOUNS.has(fold(list[1].lower))){addHint(first.
end,first.text,"Имя может быть обращением или подлежащим","vocative")}if(/(?:завтра|сегодня|в москве|на улице)\s+(?:в десять|на т\p{L}*|напротив)(?=\s|$)/iu.
test(source)){const m=source.match(/(?:в десять|на т\p{L}*|напротив)/iu);if(m&&m.index!==void 0)addHint(m.index,m[0],"Уточ\
нение может обособляться по смыслу","clarification")}if(list.length>=2&&/[?]$/u.test(source.trim())){}else if(list.
length>=2&&/^(?:ты|вы|кто|что|где|когда|почему|зачем)(?=\s|$)/iu.test(source.trim())){addHint(source.length,source.
trim(),"Вопросительная интонация не определяется надёжно по тексту","question")}const extended=!opts.
punctuationMode||opts.punctuationMode==="extended";if(extended&&!isCodeLikeText(source)){appendTypographyEdits(source,edits,opts,typographyFlags(
opts))}edits.sort((a,b)=>a.start-b.start||a.end-b.end);const unique=[];let last=-1;for(const edit of edits){if(opts.punctuationMode==="caref\
ul"&&!["intro","contrast"].includes(edit.category))continue;if(opts.skipRule&&opts.skipRule(ruleId(edit)))continue;if(edit.start===last)continue;
unique.push(edit);last=edit.start}return{edits:unique,suggestions:extended?suggestions:[]}}function apply(text,options){const result=analyze(
text,options);let value=String(text||"");for(let i=result.edits.length-1;i>=0;i-=1){const edit=result.edits[i];value=value.slice(0,edit.start)+
edit.replacement+value.slice(edit.end)}return{text:value,edits:result.edits,suggestions:result.suggestions}}function findAtBoundary(prefix,options){
const source=String(prefix||"");const result=analyze(source,Object.assign({},options,{atBoundary:true}));const closingIntro=result.edits.find(
item=>item.category==="intro"&&item.reason.startsWith("Закрытие вводной конструкции"));if(closingIntro){const openingIntro=result.
edits.filter(item=>item.category==="intro"&&!item.reason.startsWith("Закрытие вводной конструкции")&&item.start<closingIntro.
start).pop();if(openingIntro){const introReplacement=openingIntro.replacement+source.slice(openingIntro.end,closingIntro.start)+closingIntro.
replacement;const replacement=introReplacement+source.slice(closingIntro.end);return{components:[openingIntro,closingIntro],start:openingIntro.
start,end:source.length,replaceLen:source.length-openingIntro.start,replacement,originalSlice:source.slice(openingIntro.start),displayFrom:source.
slice(openingIntro.end,closingIntro.start),displayTo:introReplacement,reason:openingIntro.reason,action:"apply",category:"intro"}}}const typographyEdits=result.
edits.filter(item=>item.category==="typography");if(typographyEdits.length>0){const relevant=result.edits.slice().sort((a,b)=>a.start-b.start||
a.end-b.end);let firstStart=source.length;for(const item of relevant)firstStart=Math.min(firstStart,item.start);let value=source.slice(firstStart);
for(let i=relevant.length-1;i>=0;i-=1){const item=relevant[i];const relStart=item.start-firstStart;const relEnd=item.end-firstStart;if(relStart<
0||relEnd<relStart||relEnd>value.length)continue;value=value.slice(0,relStart)+item.replacement+value.slice(relEnd)}const primary=typographyEdits[typographyEdits.
length-1];return{components:relevant,start:firstStart,end:source.length,replaceLen:source.length-firstStart,replacement:value,originalSlice:source.
slice(firstStart),displayFrom:source.slice(firstStart),displayTo:value,reason:primary.reason,action:"apply",category:"typography",subtype:primary.
subtype}}const edit=result.edits.find(item=>item.end===source.length||item.start===source.length);if(edit){return{start:edit.start,end:edit.
end,replaceLen:source.length-edit.start,replacement:source.slice(edit.start,edit.start)+edit.replacement,originalSlice:source.slice(edit.start),
displayFrom:source.slice(edit.start),displayTo:edit.replacement,reason:edit.reason,action:edit.action,category:edit.category}}const hint=result.
suggestions.find(item=>item.end===source.length);if(hint)return Object.assign({},hint,{replaceLen:0});const prior=result.edits.filter(item=>item.
start<source.length).pop();if(prior&&!hasSentenceBoundary(source,prior.end,source.length)){return{start:prior.start,end:source.length,replaceLen:source.
length-prior.start,replacement:prior.replacement+source.slice(prior.end),originalSlice:source.slice(prior.start),displayFrom:source.slice(prior.
start),displayTo:source.slice(prior.start,prior.end)+prior.replacement,reason:prior.reason,action:prior.action,category:prior.category}}return null}
root.T9_PUNCTUATION_RULES={analyze,apply,findAtBoundary,ruleId,ruleIds,suppressionLimit};if(typeof module!=="undefined"&&module.exports)module.
exports=root.T9_PUNCTUATION_RULES})(typeof globalThis!=="undefined"?globalThis:this);(function initializeContent(){"use strict";if(globalThis.
__RU_T9_INITIALIZED__){return}function isTinyOrHiddenSubframe(){if(typeof window==="undefined")return false;let isSubframe=false;try{if(window.
top&&window.self&&window.self!==window.top){isSubframe=true}else if(window.top&&window!==window.top){isSubframe=true}else if(window.frameElement){
isSubframe=true}}catch(_){isSubframe=true}if(!isSubframe)return false;const MIN_IFRAME_W=50;const MIN_IFRAME_H=20;const iw=Number(window.innerWidth);
const ih=Number(window.innerHeight);if(Number.isFinite(iw)&&Number.isFinite(ih)&&(iw<MIN_IFRAME_W||ih<MIN_IFRAME_H)){return true}try{const fe=window.
frameElement;if(fe){if(fe.hidden||typeof fe.getAttribute==="function"&&fe.getAttribute("aria-hidden")==="true"){return true}for(let ancestor=fe,
visited=0;ancestor&&visited<128;ancestor=ancestor.parentElement,visited+=1){const st=ancestor.ownerDocument?.defaultView?.getComputedStyle?.(
ancestor)||ancestor.style;if(ancestor.hidden||ancestor.getAttribute?.("aria-hidden")==="true"||ancestor.getAttribute?.("data-t9-ignore")==="\
true"||ancestor.getAttribute?.("inert")!=null||st?.display==="none"||st?.visibility==="hidden"||st?.visibility==="collapse"||st?.contentVisibility===
"hidden"||st?.opacity!==""&&st?.opacity!=null&&Number(st.opacity)===0)return true}if(typeof fe.getBoundingClientRect==="function"){const rect=fe.
getBoundingClientRect();if(rect&&(rect.width<MIN_IFRAME_W||rect.height<MIN_IFRAME_H)){return true}}}}catch(_){}return false}if(isTinyOrHiddenSubframe()){
if(globalThis.__RU_T9_SKIPPED_SUBFRAME__)return;globalThis.__RU_T9_SKIPPED_SUBFRAME__=true;window.addEventListener("resize",function checkFrameSize(){
if(isTinyOrHiddenSubframe())return;window.removeEventListener("resize",checkFrameSize);delete globalThis.__RU_T9_SKIPPED_SUBFRAME__;initializeContent()});
return}globalThis.__RU_T9_INITIALIZED__=true;const MAX_LIMIT=8;const HOST_ID="ru-t9-extension-host";const REGISTRY=globalThis.T9_LANGUAGE_REGISTRY&&
typeof globalThis.T9_LANGUAGE_REGISTRY==="object"?globalThis.T9_LANGUAGE_REGISTRY:null;const SETTINGS_MOD=globalThis.T9_SETTINGS&&typeof globalThis.
T9_SETTINGS==="object"?globalThis.T9_SETTINGS:null;const EMOJI_MAP=globalThis.RU_T9_EMOJI_MAP&&typeof globalThis.RU_T9_EMOJI_MAP==="object"?
globalThis.RU_T9_EMOJI_MAP:{};const DEFAULT_ENABLED_LANGUAGES=REGISTRY?REGISTRY.defaultEnabledLanguages.slice():["ru","en"];const DEFAULT_SETTINGS=SETTINGS_MOD?
SETTINGS_MOD.DEFAULT_SETTINGS:{enabled:true,disabledSites:[],allowedSites:[],siteFilterMode:"blacklist",autocorrectTypos:true,autocorrectAggressiveness:"\
normal",minPrefixLength:1,minAutocorrectLength:3,backspaceUndoEnabled:true,learnOnUndo:true,adaptiveAutocorrect:true,keyboardProximity:true,
yoMode:"force",hyphenSupport:true,doubleSpaceDot:true,autoCapitalize:true,smartRussianCommas:true,typographySpaces:true,typographyQuotes:true,
typographyEllipsis:true,typographyDash:true,typographyRanges:true,ignoreUppercase:true,ignoreWordsWithDigits:true,ignoreUrlsAndTags:true,protectSlang:true,
showSuggestions:true,maxSuggestions:5,popupDelayMs:0,bigramSuggestions:true,semanticRerank:true,neuralRerank:true,ghostCompose:true,siteStyleAdaptation:true,
sessionVocabulary:true,emojiSuggestions:true,selectionToolbarEnabled:true,inlineCalculatorEnabled:true,acceptKey:"tab",digitSelectionMode:"a\
lt_digits",insertSpaceAfterAccept:true,layoutHotkey:"Alt+R",pauseTabHotkey:"Alt+Shift+T",enabledLanguages:DEFAULT_ENABLED_LANGUAGES.slice(),
priorityLanguage:"auto",autocorrectLayout:true,layoutDirection:"both",translitSuggestions:true,theme:"auto",popupLayout:"ghost",popupPlacement:"\
below",popupFontSize:13,popupDensity:"normal",popupRadius:12,popupOpacity:90,popupBlur:true,accentColor:"#2563eb",showKeyHints:true,showAutocorrectToast:true,
toastDurationMs:1200,typingSpeedEnabled:true,learningEnabled:true,autoLearnThreshold:2,snippetsEnabled:true,snippetTriggerMode:"space",disableInCodeEditors:true,
disableInContentEditable:false,debug:false};let WORD_CHAR_RE=/^[a-zA-Zа-яА-ЯёЁ]/;let PURE_WORD_RE=/^[a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*$/;
let LOWERCASE_LETTER_RE=/^[a-zа-яё]$/;let WORD_TAIL_RE=/^(?:[a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*|[-'][a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*)/;
let AFTER_SPACE_WORD_RE=/([a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*)[ \t]$/;let AFTER_COMMA_SPACE_RE=/([a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*),[ \t]$/;
let PREV_WORD_RE=/([a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*)[ \t]+$/;let TOPIC_WORD_EXTRACT_RE=/[a-zA-Zа-яА-ЯёЁ]{4,}(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*/g;
let HAS_APOSTROPHE=true;function rebuildLanguagePatterns(){const activeLangs=REGISTRY?REGISTRY.getActiveLanguages(settings.enabledLanguages):
null;const patterns=REGISTRY?REGISTRY.buildCombinedPatterns(activeLangs):null;const lowerCls=patterns?patterns.lowerClass:"a-zа-яё";const baseCls=patterns?
patterns.bothClass:"a-zA-Zа-яА-ЯёЁ";const cls=settings.ignoreWordsWithDigits?baseCls:`${baseCls}0-9`;HAS_APOSTROPHE=patterns?Boolean(patterns.
hasApostrophe):true;WORD_CHAR_RE=patterns?patterns.letterStartRe:new RegExp(`^[${baseCls}]`);LOWERCASE_LETTER_RE=patterns?patterns.singleLowerLetterRe:
new RegExp(`^[${lowerCls}]$`);const joinCls=settings.hyphenSupport?HAS_APOSTROPHE?"[-']":"-":HAS_APOSTROPHE?"'":"";if(joinCls){PURE_WORD_RE=
new RegExp(`^[${cls}]+(?:${joinCls}[${cls}]+)*$`);WORD_TAIL_RE=new RegExp(`^(?:[${cls}]+(?:${joinCls}[${cls}]+)*|${joinCls}[${cls}]+(?:${joinCls}\
[${cls}]+)*)`);AFTER_SPACE_WORD_RE=new RegExp(`([${cls}]+(?:${joinCls}[${cls}]+)*)[ \\t]$`);AFTER_COMMA_SPACE_RE=new RegExp(`([${cls}]+(?:${joinCls}\
[${cls}]+)*),[ \\t]$`);PREV_WORD_RE=new RegExp(`([${cls}]+(?:${joinCls}[${cls}]+)*)[ \\t]+$`);TOPIC_WORD_EXTRACT_RE=new RegExp(`[${baseCls}]\
+(?:${joinCls}[${baseCls}]+)*`,"g")}else{PURE_WORD_RE=new RegExp(`^[${cls}]+$`);WORD_TAIL_RE=new RegExp(`^[${cls}]+`);AFTER_SPACE_WORD_RE=new RegExp(
`([${cls}]+)[ \\t]$`);AFTER_COMMA_SPACE_RE=new RegExp(`([${cls}]+),[ \\t]$`);PREV_WORD_RE=new RegExp(`([${cls}]+)[ \\t]+$`);TOPIC_WORD_EXTRACT_RE=
new RegExp(`[${baseCls}]+`,"g")}}const AUTOCORRECT_TRIGGERS=new Set([" ",".",",","!","?",";",":"]);const EN_TO_RU_LAYOUT_PUNCT_TRIGGERS=new Set(
[",",".",";",":"]);const SLASH_COMMAND_RE=/^\/[a-zA-Zа-яА-ЯёЁ0-9_-]+$/;const EMOJI_SHORTCODE_RE=/^:[a-zA-Z0-9_+-]+:?$/;const SHIFTED_EN_TO_RU_UPPER_SET=new Set(
["{","}",":",'"',"<",">","~"]);const EN_TO_RU_LAYOUT_CHARS_RE=/^[a-zA-Z\[\]{};:'",.<>`~]+$/;const EN_TO_RU_LAYOUT_PUNCT_RE=/[\[\]{};:'",.<>`~]/;
const EN_TO_RU_DOMAIN_EXT_RE=/\.(?:com|org|net|ru|io|dev|app|gov|edu|co|uk|de|fr|me|tv|ai|gg|js|ts|jsx|tsx|py|go|rs|rb|php|java|cpp|hpp|css|html|xml|json|yaml|yml|md|txt|csv|pdf|png|jpg|jpeg|gif|svg|webp|mp3|mp4|zip|gz|tar|exe|dll|sh|bat|ps1|log|env|ini|cfg)$/i;
const EN_COMMON_ONSET_RE=/^(?:bl|br|ch|cl|cr|dr|dw|fl|fr|gh|gl|gr|kn|ph|pl|pr|ps|qu|sc|sh|sk|sl|sm|sn|sp|sq|st|sw|th|tr|tw|wh|wr)/i;const FAST_TYPING_ASYNC_MAX_AFTER=24;
const SMART_PUNCT_WITH_SPACE=new Set([",",".","!","?",":",";"]);const SMART_PUNCT_NO_SPACE=new Set([")","]","»"]);const SENSITIVE_NAME_ID_RE=/(captcha|otp|cvv|cvc|one[-_]?time[-_]?code|cc[-_]?(?:num|number|exp|csc|cvv|cvc)|card[-_]?num(?:ber)?|pass(?:word|wd|code)|(?:^|[^a-z])(?:user[-_]?)?(?:login|username|user[-_]name|e[-_]?mail)(?:$|[^a-z]|address|addr|input|field|box|id|name)(?![-_]?(?:body|message|msg|subject|content|compose)(?:$|[^a-z])))/i;
const SENSITIVE_AUTOCOMPLETE_RE=/^(?:cc-.+|one-time-code|current-password|new-password|username|email)$/i;const INLINE_VOID_TAGS=new Set(["I\
MG","SVG","VIDEO","AUDIO","CANVAS","IFRAME","INPUT","TEXTAREA","SELECT","BUTTON","HR"]);const FALLBACK_EN_TO_RU={q:"й",w:"ц",e:"у",r:"к",
t:"е",y:"н",u:"г",i:"ш",o:"щ",p:"з","[":"х","]":"ъ",a:"ф",s:"ы",d:"в",f:"а",g:"п",h:"р",j:"о",k:"л",l:"д",";":"ж","'":"э",
z:"я",x:"ч",c:"с",v:"м",b:"и",n:"т",m:"ь",",":"б",".":"ю","`":"ё",Q:"Й",W:"Ц",E:"У",R:"К",T:"Е",Y:"Н",U:"Г",I:"Ш",O:"Щ",P:"\
З","{":"Х","}":"Ъ",A:"Ф",S:"Ы",D:"В",F:"А",G:"П",H:"Р",J:"О",K:"Л",L:"Д",":":"Ж",'"':"Э",Z:"Я",X:"Ч",C:"С",V:"М",B:"И",N:"\
Т",M:"Ь","<":"Б",">":"Ю","~":"Ё"};const FALLBACK_RU_TO_EN=Object.fromEntries(Object.entries(FALLBACK_EN_TO_RU).map(([en,ru])=>[ru,en]));
const BLOCK_TAGS=new Set(["ADDRESS","ARTICLE","ASIDE","BLOCKQUOTE","BR","DD","DIV","DL","DT","FIELDSET","FIGCAPTION","FIGURE","FOOTER","FORM",
"H1","H2","H3","H4","H5","H6","HEADER","HR","LI","MAIN","NAV","OL","P","PRE","SECTION","TABLE","TD","TH","TR","UL"]);const CODE_EDITOR_SELECTOR="\
.monaco-editor, .CodeMirror, .cm-editor, .ace_editor, pre, code";const RICH_TEXT_EDITOR_SELECTOR='.ql-editor, .ProseMirror, .DraftEditor-roo\
t, [data-slate-editor="true"], [data-lexical-editor="true"], rich-textarea';const MIRROR_STYLE_PROPS=["direction","width","paddingTop","padd\
ingRight","paddingBottom","paddingLeft","borderTopWidth","borderRightWidth","borderBottomWidth","borderLeftWidth","fontStyle","fontVariant",
"fontWeight","fontStretch","fontSize","fontFamily","lineHeight","letterSpacing","wordSpacing","textAlign","textTransform","textIndent","tabS\
ize"];let hostEl=null;let shadowRoot=null;let popupEl=null;let listEl=null;let emojiBtnEl=null;let emojiOnlyLabelEl=null;let hintEl=null;let latencyEl=null;
let mirrorEl=null;let mirrorTextNode=null;let mirrorMarkerEl=null;let mirrorStyleCache=null;let lastRenderedKey="";let toastEl=null;let toastTextEl=null;
let toastUndoBtnEl=null;let toastNeverBtnEl=null;let toastTimer=null;let toastHovered=false;let popupDelayTimer=null;let selToolbarEl=null;let selToolbarOpen=false;
let selToolbarTarget=null;let selToolbarInfo=null;let selToolbarRequestId=0;let punctPreviewEl=null;let punctPreviewTextEl=null;let punctPreviewTitleEl=null;
let punctPreviewListEl=null;let selPunctuationPreview=null;let activeTarget=null;let suggestions=[];let suggestionSources=[];let selectedIndex=0;
let lastRenderedPrefix="";let isOpen=false;let currentMode="prefix";let currentEmoji=null;let currentAutocorrect=null;let currentAutocorrectReason=null;
let currentTranslitWord=null;let currentMidWordFix=null;let currentIsMidWord=false;let dismissedSignature=null;let undoneSignature=null;let punctuationUndoCounts={};
let punctuationExceptions=new WeakMap;let lastAutocorrect=null;let lastAcceptedSuggestion=null;let lastAutoInsertedSpace=null;let lastCommittedTokenSig=null;
let contextScopeEl=null;let sessionTopicWords=[];let topicCacheState={el:null,len:-1,contextKey:"",at:0,words:[]};let sessionVocabMap=null;let sessionVocabScanState={
at:0,el:null,fieldLen:-1};const SESSION_VOCAB_SKIP_TAGS=new Set(["SCRIPT","STYLE","NOSCRIPT","TEMPLATE","SVG","MATH","CANVAS","IFRAME","INPU\
T","TEXTAREA","SELECT","OPTION","BUTTON","HEAD","META","LINK"]);const TOPIC_STOP_WORDS=new Set(["было","была","были","будет",
"будут","буду","будешь","быть","есть","меня","тебя","тебе","себя","себе","него","неё","нее",
"ними","нами","вами","этого","этот","этой","этом","этим","этих","того","тому","тем","того",
"очень","просто","только","более","менее","даже","если","хотя","чтобы","чтоб","когда","\
тогда","пока","после","перед","через","между","около","потом","затем","здесь","туда","с\
юда","куда","откуда","везде","нигде","всегда","никогда","можно","нужно","надо","нельзя",
"может","могут","хочу","хочет","хотят","знаю","знает","думаю","скажу","сказал","говорю",
"вижу","будто","вдруг","почти","совсем","вообще","конечно","наверное","наверно","кстати",
"ладно","привет","пожалуйста","спасибо","извини","извините","хорошо","нормально","к\
акой","какая","какое","какие","который","которая","которое","которые","такой","такая",
"такое","такие","свой","своя","своё","свое","свои","весь","всякое","всего","всем","всех",
"каждый","любой","другой","иной","почему","зачем","сколько","много","мало","больше","м\
еньше","лучше","хуже","один","одна","одно","одни","дважды","многое","немного","чуть","t\
his","that","with","from","have","been","will","would","could","should","there","their","they","them","then","than","when","where","what","w\
hich","while","were","just","only","very","really","also","even","more","most","some","many","much","such","other","about","into","over","af\
ter","before","because","though","although","since","until","here","your","yours","ours","mine","does","didn","dont","don't","didn't","want",
"need","know","think","good","well","fine","okay","please","thanks","thank","hello"]);let lastCompletedByT9Sig=null;let latestRequestId=0;let latestAutocorrectRequestId=0;
let pendingAutoTrigger=null;let layoutEpoch=0;let autocorrectLogSeq=0;let selectionActionSeq=0;let pendingLatencySumMs=0;let pendingLatencyCount=0;
let pendingLatencySamples=[];let latencyFlushTimer=null;let activeUsagePopup=null;let pendingLateEditChecks=[];const LATE_EDIT_WINDOW_MS=1e4;
const MAX_PENDING_LATE_EDITS=16;let runtimeActivated=false;let settingsSyncInitialized=false;let settingsReady=false;let pendingPolicyRefresh=false;
let ignoreScrollUntil=0;let scrollRepositionRaf=0;let isProgrammaticEdit=false;let isTabPaused=false;let exactSnippetsMap=new Map;let snippetsMap=new Map;
let ignoredWordsSet=new Set;let sessionIgnoredWordsSet=new Set;let topSitePolicy={resolved:false,allowed:true,topAllowed:true,frameAllowed:true,
fetching:false,seq:0};let lastKnownHref=typeof window!=="undefined"&&window.location?String(window.location.href||""):"";let activeAttrObserver=null;
let observedTargetEl=null;let settings=SETTINGS_MOD?SETTINGS_MOD.mergeSettings({}):{...DEFAULT_SETTINGS};function isSubframeWindow(){if(typeof window===
"undefined")return false;try{if(window.top&&window.self&&window.self!==window.top)return true;if(window.top&&window!==window.top)return true;
if(window.frameElement)return true}catch(_){return true}return false}function stopWatchingTargetAttributes(){observedTargetEl=null;if(activeAttrObserver){
try{activeAttrObserver.disconnect()}catch(_){}}}function watchTargetAttributes(el){if(typeof MutationObserver!=="function")return;if(!el||el.
nodeType!==1){stopWatchingTargetAttributes();return}if(observedTargetEl===el)return;stopWatchingTargetAttributes();if(!activeAttrObserver){activeAttrObserver=
new MutationObserver(()=>{if(!observedTargetEl)return;mirrorStyleCache=null;resetContextPrivacyState(observedTargetEl);const stillEligible=resolveEditableTarget(
observedTargetEl);if(!stillEligible||!isExtensionActiveOnSite(observedTargetEl)){resetRuntimeState()}else if(isOpen&&activeTarget?.el===observedTargetEl){
scheduleReposition()}})}try{const attributeFilter=["type","autocomplete","inputmode","name","id","style","class","wrap","readonly","disabled",
"contenteditable","data-t9-ignore","data-private","data-sensitive","spellcheck","autocorrect","data-gramm","aria-disabled","aria-readonly","\
aria-hidden","hidden","inert","placeholder","aria-label","title","data-testid"];activeAttrObserver.observe(el,{attributes:true,attributeFilter,
subtree:isContentEditableEl(el)});let ancestor=contextParent(el);for(let visited=0;ancestor&&visited<128;ancestor=contextParent(ancestor),visited+=
1){activeAttrObserver.observe(ancestor,{attributes:true,attributeFilter})}observedTargetEl=el}catch(_){observedTargetEl=null}}function checkSpaNavigation(){
if(typeof window==="undefined"||!window.location)return false;const curHref=String(window.location.href||"");if(curHref===lastKnownHref)return false;
lastKnownHref=curHref;resetRuntimeState();if(isSubframeWindow()){topSitePolicy.resolved=false;refreshTopSitePolicy(true)}return true}function debugLog(message){
if(settings.debug)console.info("[T9]",message)}function normalizeSettings(raw){if(SETTINGS_MOD){return SETTINGS_MOD.mergeSettings(raw)}return{
...DEFAULT_SETTINGS,...raw||{}}}function rebuildIgnoredWordsSet(rawIgnored){const next=new Set(sessionIgnoredWordsSet);if(rawIgnored&&typeof rawIgnored===
"object"&&!Array.isArray(rawIgnored)){const keys=Object.keys(rawIgnored);for(let i=0;i<keys.length;i+=1){const entry=rawIgnored[keys[i]];const w=entry&&
typeof entry.word==="string"?entry.word.trim().toLowerCase():keys[i].trim().toLowerCase();if(w)next.add(w)}}ignoredWordsSet=next}function rebuildSnippetsMap(rawSnippets){
const nextExact=new Map;const nextLower=new Map;if(rawSnippets&&typeof rawSnippets==="object"&&!Array.isArray(rawSnippets)){const keys=Object.
keys(rawSnippets);for(let i=0;i<keys.length;i+=1){const item=rawSnippets[keys[i]];if(!item||typeof item.trigger!=="string"||typeof item.expansion!==
"string"){continue}const rawTrig=item.trigger.trim();if(!rawTrig||!item.expansion)continue;const rec={trigger:rawTrig,expansion:item.expansion,
caseSensitive:item.caseSensitive===true};if(rec.caseSensitive){nextExact.set(rawTrig,rec)}else{nextLower.set(rawTrig.toLowerCase(),rec)}}}exactSnippetsMap=
nextExact;snippetsMap=nextLower}function getSiteKeyFromUrl(rawUrl){if(!rawUrl)return"";try{const url=new URL(rawUrl);if(url.protocol==="http\
:"||url.protocol==="https:"){return url.hostname.toLowerCase().replace(/^www\./,"")}if(url.protocol==="file:"){return"local-file"}return""}catch(_){
return""}}function getOwnSiteKey(){if(typeof window==="undefined"||!window.location)return"";return getSiteKeyFromUrl(window.location.href)}
function getAncestorSiteKeysInfo(){const keys=[];const seen=new Set;let topVerifiedSync=!isSubframeWindow();const pushKey=rawUrl=>{const k=getSiteKeyFromUrl(
rawUrl);if(k&&!seen.has(k)){seen.add(k);keys.push(k)}return k};if(typeof window!=="undefined"&&window.location){const ao=window.location.ancestorOrigins;
if(ao&&ao.length>0){topVerifiedSync=true;for(let i=ao.length-1;i>=0;i-=1){pushKey(ao[i])}}if(!topVerifiedSync){try{if(window.top&&window.top.
location&&window.top.location.href){const topKey=pushKey(window.top.location.href);if(topKey)topVerifiedSync=true}}catch(_){}}}if(typeof document!==
"undefined"&&document.referrer){pushKey(document.referrer)}return{keys,topVerifiedSync}}function getCurrentSiteKey(){const direct=getOwnSiteKey();
if(direct)return direct;const anc=getAncestorSiteKeysInfo();return anc.keys.length>0?anc.keys[0]:""}function isSandboxTestEl(el){if(!el||el.
nodeType!==1)return false;return Boolean(el.closest&&el.closest('[data-t9-sandbox="true"]'))}function matchesAnySitePattern(siteKey,patterns){
if(!siteKey||!Array.isArray(patterns))return false;for(let i=0;i<patterns.length;i+=1){if(SETTINGS_MOD){if(SETTINGS_MOD.matchSitePattern(siteKey,
patterns[i]))return true}else if(siteKey===patterns[i]){return true}}return false}function isSingleSiteKeyAllowed(siteKey){if(settings.siteFilterMode===
"whitelist"){if(!siteKey)return false;return matchesAnySitePattern(siteKey,settings.allowedSites)}if(siteKey&&matchesAnySitePattern(siteKey,
settings.disabledSites)){return false}return true}function hasActiveSiteRestrictions(){return settings.siteFilterMode==="whitelist"||Array.isArray(
settings.disabledSites)&&settings.disabledSites.length>0}function refreshTopSitePolicy(force){if(!isSubframeWindow())return;if(topSitePolicy.
fetching&&!force)return;const seq=++topSitePolicy.seq;topSitePolicy.fetching=true;sendBackgroundMessage({type:"T9_GET_SITE_POLICY"},res=>{if(seq!==
topSitePolicy.seq)return;topSitePolicy.fetching=false;if(res&&res.ok){topSitePolicy.resolved=true;topSitePolicy.allowed=Boolean(res.allowed);
topSitePolicy.topAllowed=Boolean(res.topAllowed);topSitePolicy.frameAllowed=Boolean(res.frameAllowed);if(!topSitePolicy.allowed){pendingPolicyRefresh=
false;resetRuntimeState()}else{refreshFocusedAfterPolicy()}}})}function refreshFocusedAfterPolicy(){if(!settingsReady||!pendingPolicyRefresh)
return;pendingPolicyRefresh=false;requestAnimationFrame(()=>{const target=resolveEditableTarget(getDeepActiveElement());if(target&&isTargetFocused(
target)&&isExtensionActiveOnSite(target.el)){updateForTarget(target,{ignoreDismissed:true})}})}function isExtensionActiveOnSite(targetEl){if(!settingsReady){
if(targetEl)pendingPolicyRefresh=true;return false}if(!settings.enabled||isTabPaused||isTinyOrHiddenSubframe())return false;if(targetEl&&isPrivateContextBranch(
targetEl))return false;if(targetEl&&targetEl.closest&&targetEl.closest('[data-t9-ignore="true"]')){return false}if(typeof window!=="undefine\
d"&&window.location&&(window.location.protocol==="moz-extension:"||window.location.protocol==="chrome-extension:")){return isSandboxTestEl(targetEl)}
const ownKey=getOwnSiteKey();if(!isSubframeWindow()){return isSingleSiteKeyAllowed(ownKey)}if(ownKey&&!isSingleSiteKeyAllowed(ownKey)){return false}
const anc=getAncestorSiteKeysInfo();for(let i=0;i<anc.keys.length;i+=1){if(!isSingleSiteKeyAllowed(anc.keys[i])){return false}}if(topSitePolicy.
resolved){if(!topSitePolicy.allowed)return false;return true}refreshTopSitePolicy(false);if(topSitePolicy.resolved)return topSitePolicy.allowed;
if(!anc.topVerifiedSync){if(targetEl)pendingPolicyRefresh=true;return false}if(hasActiveSiteRestrictions()){if(anc.topVerifiedSync){if(!ownKey&&
settings.siteFilterMode==="whitelist"&&anc.keys.length===0){return false}return true}return false}return true}function resetRuntimeState(){pendingContinuation=
null;latestRequestId+=1;layoutEpoch+=1;latestAutocorrectRequestId+=1;pendingAutoTrigger=null;mirrorStyleCache=null;stopWatchingTargetAttributes();
if(popupDelayTimer){clearTimeout(popupDelayTimer);popupDelayTimer=null}if(scrollRepositionRaf&&typeof cancelAnimationFrame==="function"){cancelAnimationFrame(
scrollRepositionRaf)}scrollRepositionRaf=0;dismissedSignature=null;undoneSignature=null;lastAutocorrect=null;lastAcceptedSuggestion=null;lastAutoInsertedSpace=
null;lastCommittedTokenSig=null;lastCompletedByT9Sig=null;pendingLateEditChecks=[];resetContextPrivacyState();hidePopup(true);hideAutocorrectToast(
true);hideSelectionToolbar(true)}function initSettingsSync(){if(settingsSyncInitialized)return;settingsSyncInitialized=true;if(typeof chrome===
"undefined"||!chrome.storage||!chrome.storage.local){return}try{chrome.storage.local.get({...DEFAULT_SETTINGS,userSnippets:{},ignoredWords:{},
punctuationUndoCounts:{}},items=>{if(chrome.runtime&&chrome.runtime.lastError)return;punctuationUndoCounts=items.punctuationUndoCounts||{};settings=
normalizeSettings(items);settingsReady=true;rebuildLanguagePatterns();rebuildSnippetsMap(items?items.userSnippets:{});rebuildIgnoredWordsSet(
items?items.ignoredWords:{});applyThemeAttributes();if(isSubframeWindow()){topSitePolicy.resolved=false;refreshTopSitePolicy(true)}if(!isExtensionActiveOnSite(
activeTarget?activeTarget.el:null)){resetRuntimeState()}refreshFocusedAfterPolicy()})}catch(_){}if(chrome.storage.onChanged&&typeof chrome.storage.
onChanged.addListener==="function"){chrome.storage.onChanged.addListener((changes,areaName)=>{if(areaName!=="local")return;if(changes.typingSpeedEnabled||
changes.enabled||changes.typingStats&&!Object.keys(changes.typingStats.newValue?.daily||{}).length){resetSpeedTracking()}const patch={};const keys=Object.
keys(changes);let sitePolicyChanged=false;for(let i=0;i<keys.length;i+=1){const k=keys[i];if(k==="punctuationUndoCounts"){punctuationUndoCounts=
changes[k].newValue||{};if(!Object.keys(punctuationUndoCounts).length)punctuationExceptions=new WeakMap}else if(k==="userSnippets"){rebuildSnippetsMap(
changes.userSnippets.newValue)}else if(k==="ignoredWords"){rebuildIgnoredWordsSet(changes.ignoredWords.newValue)}else{if(k==="disabledSites"||
k==="allowedSites"||k==="siteFilterMode"||k==="enabled"){sitePolicyChanged=true}patch[k]=changes[k].newValue}}settings=normalizeSettings({...settings,
...patch});if(changes.sessionVocabulary||sitePolicyChanged||changes.disableInCodeEditors||changes.disableInContentEditable)resetContextPrivacyState();
rebuildLanguagePatterns();applyThemeAttributes();if(sitePolicyChanged&&isSubframeWindow()){topSitePolicy.resolved=false;refreshTopSitePolicy(
true)}if(!isExtensionActiveOnSite(activeTarget?activeTarget.el:null)){resetRuntimeState()}else{if(!settings.selectionToolbarEnabled){hideSelectionToolbar(
true)}if(!settings.showSuggestions){hidePopup(true)}else if(isOpen&&activeTarget){positionPopup(activeTarget,null)}}})}}function hexToRgbaSafe(hex,alpha){
if(SETTINGS_MOD&&typeof SETTINGS_MOD.hexToRgba==="function"){return SETTINGS_MOD.hexToRgba(hex,alpha)}return`rgba(37, 99, 235, ${alpha})`}function isDarkVisualTheme(){
if(settings.theme==="dark")return true;if(settings.theme==="light")return false;return typeof window!=="undefined"&&typeof window.matchMedia===
"function"&&window.matchMedia("(prefers-color-scheme: dark)").matches}function applyThemeAttributes(){const accent=settings.accentColor||"#2\
563eb";const alpha=Math.min(1,Math.max(.5,(Number(settings.popupOpacity)||90)/100));const dark=isDarkVisualTheme();const bgColor=dark?`rgba(\
24, 33, 49, ${alpha})`:`rgba(255, 255, 255, ${alpha})`;const toastBg=dark?`rgba(24, 33, 49, ${Math.max(.86,alpha)})`:`rgba(255, 255, 255, ${Math.
max(.88,alpha)})`;if(popupEl){popupEl.setAttribute("data-theme",settings.theme);popupEl.setAttribute("data-layout",settings.popupLayout);if(settings.
popupLayout!=="ghost"){popupEl.removeAttribute("data-ghost-mode")}popupEl.setAttribute("data-density",settings.popupDensity);popupEl.style.setProperty(
"--t9-font-size",`${settings.popupFontSize}px`);popupEl.style.setProperty("--t9-radius",`${settings.popupRadius}px`);popupEl.style.setProperty(
"--t9-bg",bgColor);popupEl.style.setProperty("--t9-ghost-chip-bg",dark?`rgba(18, 25, 38, ${Math.min(.84,Math.max(.45,alpha*.8))})`:`rgba(255\
, 255, 255, ${Math.min(.86,Math.max(.45,alpha*.82))})`);popupEl.style.setProperty("--t9-backdrop",settings.popupBlur?"blur(14px) saturate(16\
0%)":"none");popupEl.style.setProperty("--t9-active-text",accent);popupEl.style.setProperty("--t9-active-bg",hexToRgbaSafe(accent,dark?.24:.12));
popupEl.style.setProperty("--t9-badge-bg",hexToRgbaSafe(accent,dark?.2:.1));popupEl.style.setProperty("--t9-badge-border",hexToRgbaSafe(accent,
.34));popupEl.style.setProperty("--t9-badge-text",dark?"#e2e8f0":accent)}if(toastEl){toastEl.setAttribute("data-theme",settings.theme);toastEl.
style.setProperty("--toast-bg",toastBg);toastEl.style.setProperty("--toast-dot",accent);toastEl.style.setProperty("--toast-border",hexToRgbaSafe(
accent,.4));toastEl.style.setProperty("--t9-backdrop",settings.popupBlur?"blur(12px) saturate(150%)":"none")}if(selToolbarEl){selToolbarEl.setAttribute(
"data-theme",settings.theme);selToolbarEl.style.setProperty("--t9-sel-bg",toastBg);selToolbarEl.style.setProperty("--t9-sel-accent",accent);
selToolbarEl.style.setProperty("--t9-sel-hover",hexToRgbaSafe(accent,dark?.24:.12));selToolbarEl.style.setProperty("--t9-backdrop",settings.
popupBlur?"blur(14px) saturate(160%)":"none")}if(punctPreviewEl){punctPreviewEl.setAttribute("data-theme",settings.theme);punctPreviewEl.style.
setProperty("--t9-sel-bg",toastBg);punctPreviewEl.style.setProperty("--t9-sel-accent",accent);punctPreviewEl.style.setProperty("--t9-sel-hov\
er",hexToRgbaSafe(accent,dark?.24:.12));punctPreviewEl.style.setProperty("--t9-sel-border",dark?"rgba(148, 163, 184, 0.24)":"rgba(15, 23, 42\
, 0.14)");punctPreviewEl.style.setProperty("--t9-sel-text",dark?"#f1f5f9":"#0f172a");punctPreviewEl.style.setProperty("--t9-sel-divider",dark?
"rgba(148, 163, 184, 0.18)":"rgba(15, 23, 42, 0.1)");punctPreviewEl.style.setProperty("--t9-backdrop",settings.popupBlur?"blur(14px) saturat\
e(160%)":"none")}}function getDeepActiveElement(){let current=document.activeElement;while(current&&current.shadowRoot&&current.shadowRoot.activeElement){
current=current.shadowRoot.activeElement}return current}function isFromOwnHost(event){if(!hostEl)return false;if(event.target===hostEl)return true;
if(typeof event.composedPath==="function"){return event.composedPath().includes(hostEl)}return false}function getEventTarget(event){if(typeof event.
composedPath==="function"){const path=event.composedPath();if(path.length>0&&path[0]&&path[0].nodeType===1){return path[0]}}return event.target}
function getSelectionForNode(node){if(node&&typeof node.getRootNode==="function"){try{const rootNode=node.getRootNode();if(rootNode&&typeof rootNode.
getSelection==="function"){return rootNode.getSelection()}}catch(_){}}return typeof window.getSelection==="function"?window.getSelection():null}
function isInsideCodeEditor(el){if(!el||typeof el.closest!=="function")return false;if(el.closest(CODE_EDITOR_SELECTOR))return true;const cls=typeof el.
className==="string"?el.className:"";return/\b(inputarea|ace_text-input|cm-content)\b/.test(cls)}function isRichTextEditableEl(el){if(!el||el.
nodeType!==1||typeof el.getAttribute!=="function")return false;if(!isContentEditableEl(el))return false;const role=(el.getAttribute("role")||
"").trim().toLowerCase();if(role==="textbox")return true;if((el.getAttribute("aria-multiline")||"").trim().toLowerCase()==="true")return true;
if(typeof el.closest==="function"&&el.closest(RICH_TEXT_EDITOR_SELECTOR))return true;return false}function isSensitiveField(el){if(!el||el.nodeType!==
1||typeof el.getAttribute!=="function")return false;const attrType=(el.getAttribute("type")||"").trim().toLowerCase();const propType=(el.type||
"").toLowerCase();if(attrType==="password"||propType==="password"){return true}const inputMode=(el.getAttribute("inputmode")||"").trim().toLowerCase();
if(inputMode==="numeric"||inputMode==="tel"||inputMode==="decimal"){return true}const tag=(el.tagName||"").toUpperCase();const richTextEditable=isRichTextEditableEl(
el);const editableField=tag==="INPUT"||tag==="TEXTAREA"||isContentEditableEl(el)||el.getAttribute("role")==="textbox";const autocorrectAttr=(el.
getAttribute("autocorrect")||"").trim().toLowerCase();if(autocorrectAttr==="off"&&editableField&&!richTextEditable){return true}const spellcheckAttr=(el.
getAttribute("spellcheck")||"").trim().toLowerCase();if(spellcheckAttr==="false"&&editableField&&!richTextEditable){return true}const grammAttr=(el.
getAttribute("data-gramm")||"").trim().toLowerCase();if(grammAttr==="false"&&editableField&&!richTextEditable&&tag!=="TEXTAREA"){return true}
const autocomplete=(el.getAttribute("autocomplete")||"").trim().toLowerCase();if(autocomplete){const tokens=autocomplete.split(/\s+/);for(let i=0;i<
tokens.length;i+=1){if(SENSITIVE_AUTOCOMPLETE_RE.test(tokens[i])){return true}}}const nameAttr=(el.getAttribute("name")||el.name||"").replace(
/([a-z0-9])([A-Z])/g,"$1_$2");const idAttr=(el.getAttribute("id")||el.id||"").replace(/([a-z0-9])([A-Z])/g,"$1_$2");if(SENSITIVE_NAME_ID_RE.
test(nameAttr)||SENSITIVE_NAME_ID_RE.test(idAttr)){return true}if(el.getAttribute("data-private")==="true"||el.getAttribute("data-sensitive")===
"true")return true;const hintRe=/(?:\b(?:password|passphrase|passcode|otp|captcha|cvv|cvc|pin)(?:[_-]|\b)|\b(?:one[ _-]?time|verification|security|auth(?:entication)?|access|recovery)[ _-]+(?:code|pin)\b|парол[ьяюе]|пин[- ]?код|код (?:подтверждения|проверки|доступа|безопасности)|одноразов[а-яё]* код)/i;
for(const attr of["name","id","placeholder","aria-label","title","data-testid"]){const hint=String(el.getAttribute(attr)||"").replace(/([a-z0-9])([A-Z])/g,
"$1_$2");if(hintRe.test(hint))return true}return false}function contextParent(el){if(el.parentElement)return el.parentElement;const root=typeof el.
getRootNode==="function"?el.getRootNode():null;return root&&root.host&&root.host!==el?root.host:null}function isHiddenContextElement(el){if(!el||
el.nodeType!==1)return false;const attr=name=>String(el.getAttribute?.(name)||"").trim().toLowerCase();if(el.hidden||el.getAttribute?.("hidd\
en")!=null||el.getAttribute?.("inert")!=null||attr("aria-hidden")==="true"||attr("data-t9-ignore")==="true")return true;const tag=(el.tagName||
"").toUpperCase();if((tag==="DETAILS"||tag==="DIALOG")&&el.open!==true&&el.getAttribute?.("open")==null)return true;if(el.getAttribute?.("po\
pover")!=null){try{if(!el.matches?.(":popover-open"))return true}catch(_){return true}}const hiddenStyle=style=>{if(!style)return false;return style.
display==="none"||style.visibility==="hidden"||style.visibility==="collapse"||style.contentVisibility==="hidden"||style.opacity!==""&&style.
opacity!=null&&Number(style.opacity)===0||/opacity\(\s*0(?:\.0+)?%?\s*\)/i.test(style.filter||"")||/^rect\(\s*0(?:px)?(?:\s*,?\s*0(?:px)?){3}\s*\)$/i.
test(style.clip||"")||/^inset\(50%(?:\s+50%){0,3}\)$/i.test(style.clipPath||"")};if(hiddenStyle(el.style))return true;try{const view=el.ownerDocument?.
defaultView||(typeof window!=="undefined"?window:null);if(typeof view?.getComputedStyle==="function"&&hiddenStyle(view.getComputedStyle(el)))
return true}catch(_){return true}return false}function isPrivateContextBranch(node){let el=node&&node.nodeType===3?node.parentElement:node;let visited=0;
while(el&&el.nodeType===1&&visited<128){if(isHiddenContextElement(el)||isSensitiveField(el))return true;el=contextParent(el);visited+=1}return Boolean(
el&&el.nodeType===1)}function isContextSelectionAllowed(root){const selection=getSelectionForNode(root);if(!selection||!selection.rangeCount||
typeof selection.getRangeAt!=="function")return true;const range=selection.getRangeAt(0);for(const node of[range.startContainer,range.endContainer]){
if(!node||node!==root&&!root.contains?.(node))continue;let el=node.nodeType===3?node.parentElement:node;while(el&&el!==root){if(isHiddenContextElement(
el)||isSensitiveField(el)||String(el.getAttribute?.("contenteditable")||"").toLowerCase()==="false")return false;el=contextParent(el)}}if(selection.
isCollapsed||range.collapsed)return true;let visited=0;const stack=[{node:root,child:0}];while(stack.length&&visited<400){const frame=stack[stack.
length-1];const children=frame.node.childNodes;if(!children||frame.child>=children.length){stack.pop();continue}const child=children[frame.child++];
visited+=1;if(!child||child.nodeType!==1)continue;try{if(typeof range.intersectsNode==="function"&&!range.intersectsNode(child))continue}catch(_){
return false}if(isHiddenContextElement(child)||isSensitiveField(child)||String(child.getAttribute?.("contenteditable")||"").toLowerCase()===
"false")return false;stack.push({node:child,child:0})}return stack.length===0}function isContextTargetAllowed(target){if(!target||!target.el||
!target.el.isConnected||!isExtensionActiveOnSite(target.el))return false;const current=resolveEditableTarget(target.el);return Boolean(current&&
current.kind===target.kind&&current.el===target.el)}function isEligibleInputEl(el){if(!el||el.nodeType!==1)return false;if(el.disabled||el.readOnly)
return false;if(el.closest&&el.closest('[data-t9-ignore="true"]'))return false;if(settings.disableInCodeEditors&&isInsideCodeEditor(el))return false;
if(isPrivateContextBranch(el))return false;const tag=(el.tagName||"").toUpperCase();if(tag==="TEXTAREA"){return true}if(tag==="INPUT"){const propType=(el.
type||"").toLowerCase();return propType==="text"||propType==="search"}return false}function isContentEditableEl(el){if(!el||el.nodeType!==1)
return false;if(el.isContentEditable)return true;const ceAttr=el.getAttribute("contenteditable");if(ceAttr!==null&&ceAttr.toLowerCase()!=="f\
alse"){return true}return false}function resolveEditableTarget(node){if(!node)return null;let el=node.nodeType===3?node.parentElement:node;if(!el||
el.nodeType!==1)return null;if(isPrivateContextBranch(el))return null;if(isEligibleInputEl(el)){return{kind:"input",el}}if(isContentEditableEl(
el)){if(settings.disableInContentEditable)return null;let root=el;while(root.parentElement&&isContentEditableEl(root.parentElement)){root=root.
parentElement}if(settings.disableInCodeEditors&&(isInsideCodeEditor(root)||isInsideCodeEditor(el))||isPrivateContextBranch(root)||!isContextSelectionAllowed(
root)){return null}if(root.getAttribute("aria-disabled")==="true"||root.getAttribute("aria-readonly")==="true"){return null}return{kind:"con\
tenteditable",el:root}}if(el.getAttribute("role")==="textbox"&&!(settings.disableInCodeEditors&&isInsideCodeEditor(el))&&!isSensitiveField(el)){
if(isContentEditableEl(el)&&!settings.disableInContentEditable){return{kind:"contenteditable",el}}}return null}function resolveEventEditableTarget(node){
if(node&&isPrivateContextBranch(node))return null;return resolveEditableTarget(node)||resolveEditableTarget(getDeepActiveElement())}function isTargetFocused(target){
if(!isContextTargetAllowed(target))return false;const active=getDeepActiveElement();if(!active)return false;if(target.kind==="input"){return active===
target.el}return active===target.el||typeof target.el.contains==="function"&&target.el.contains(active)}function isAllUppercaseToken(token){
if(!token||token.length<2)return false;return token===token.toUpperCase()&&token!==token.toLowerCase()}function tryParseLayoutPunctToken(rawChunk,caretEnd){
if(!settings.autocorrectLayout||settings.layoutDirection==="ru_to_en")return null;if(Array.isArray(settings.enabledLanguages)&&settings.enabledLanguages.
length>0&&!settings.enabledLanguages.includes("ru")){return null}const token=rawChunk.replace(/^[(\s«!?]+/,"");if(token.length<Math.max(settings.
minPrefixLength,3))return null;if(!EN_TO_RU_LAYOUT_CHARS_RE.test(token))return null;if(!/[a-zA-Z]/.test(token)||!EN_TO_RU_LAYOUT_PUNCT_RE.test(
token))return null;if(PURE_WORD_RE.test(token))return null;if(/[bt]i[.,]$/i.test(token))return null;if(settings.ignoreUrlsAndTags&&(/^https?:/i.
test(token)||/^www\./i.test(token)||EN_TO_RU_DOMAIN_EXT_RE.test(token)||SLASH_COMMAND_RE.test(token)||EMOJI_SHORTCODE_RE.test(token))){return null}
if(/^[\[{"']/.test(token)&&!EN_TO_RU_LAYOUT_PUNCT_RE.test(token.slice(1))){const tail=token.slice(1);const nonEnglishLooking=!/[aeiouy]/i.test(
tail)||/^j[^aeiouy]/i.test(tail)||/^[^aeiouy]{2}/i.test(tail)&&!EN_COMMON_ONSET_RE.test(tail)||/[bcdfghjklmnpqrstvwxz]{4,}/i.test(tail);if(!nonEnglishLooking){
return null}}let mappedRu="";for(let i=0;i<token.length;i+=1){const ch=token[i];const ru=FALLBACK_EN_TO_RU[ch];if(!ru)return null;mappedRu+=
ru}if(/^[ъь]/i.test(mappedRu)||/[ъьщ]{2,}/i.test(mappedRu)){return null}const ruVowels=(mappedRu.match(/[аеёиоуыэюя]/gi)||[]).
length;if(ruVowels<1||mappedRu.length>4&&ruVowels/mappedRu.length<.16){return null}const blockedCaps=settings.ignoreUppercase&&isAllUppercaseToken(
token);return{prefix:token,start:caretEnd-token.length,end:caretEnd,canAutocorrect:token.length>=settings.minAutocorrectLength&&!blockedCaps,
isLayoutPunct:true}}function parseChunkToToken(rawChunk,caretEnd,allowLayoutPunct=false){if(!rawChunk)return null;if(settings.ignoreUrlsAndTags&&
(SLASH_COMMAND_RE.test(rawChunk)||EMOJI_SHORTCODE_RE.test(rawChunk))){return null}if(allowLayoutPunct){const layoutToken=tryParseLayoutPunctToken(
rawChunk,caretEnd);if(layoutToken)return layoutToken}let token=rawChunk;const sepRe=settings.hyphenSupport?HAS_APOSTROPHE?/(?:^|.*[,;!?(\["«{])([^,;!?(\["«{]+)$/:
/(?:^|.*[,;!?(\["'«{])([^,;!?(\["'«{]+)$/:HAS_APOSTROPHE?/(?:^|.*[,;!?(\["«{\-])([^,;!?(\["«{\-]+)$/:/(?:^|.*[,;!?(\["'«{\-])([^,;!?(\["'«{\-]+)$/;
const sepMatch=token.match(sepRe);if(sepMatch){token=sepMatch[1]}if(HAS_APOSTROPHE&&token){token=token.replace(/^'+/,"")}if(!token)return null;
if(settings.ignoreUrlsAndTags&&(/^(@|#|http)/i.test(token)||/[./\\:@#]/.test(token))){return null}if(settings.ignoreWordsWithDigits&&/\d/.test(
token)){return null}if(!PURE_WORD_RE.test(token)||token.length<settings.minPrefixLength){return null}const blockedCaps=settings.ignoreUppercase&&
isAllUppercaseToken(token);return{prefix:token,start:caretEnd-token.length,end:caretEnd,canAutocorrect:token.length>=settings.minAutocorrectLength&&
!blockedCaps}}function extractWordTailAfter(afterText){if(!afterText)return"";const match=afterText.match(WORD_TAIL_RE);return match?match[0]:
""}function matchSnippetForChunk(rawChunk){if(!settings.snippetsEnabled||snippetsMap.size===0&&exactSnippetsMap.size===0||!rawChunk){return null}
const strippedOpen=rawChunk.replace(/^[("'«\[{]+/,"");if(strippedOpen){if(exactSnippetsMap.has(strippedOpen)){const snip=exactSnippetsMap.get(
strippedOpen);return{rawTrigger:strippedOpen,triggerStartOffsetFromEnd:strippedOpen.length,expansion:snip.expansion,caseSensitive:true}}const lowerExact=strippedOpen.
toLowerCase();if(snippetsMap.has(lowerExact)){const snip=snippetsMap.get(lowerExact);return{rawTrigger:strippedOpen,triggerStartOffsetFromEnd:strippedOpen.
length,expansion:snip.expansion,caseSensitive:false}}}const sepMatch=strippedOpen.match(/(?:^|.*[,;!?(\["'«{])([^,;!?(\["'«{]+)$/);const tail=sepMatch?
sepMatch[1]:"";if(tail){if(exactSnippetsMap.has(tail)){const snip=exactSnippetsMap.get(tail);return{rawTrigger:tail,triggerStartOffsetFromEnd:tail.
length,expansion:snip.expansion,caseSensitive:true}}const lowerTail=tail.toLowerCase();if(snippetsMap.has(lowerTail)){const snip=snippetsMap.
get(lowerTail);return{rawTrigger:tail,triggerStartOffsetFromEnd:tail.length,expansion:snip.expansion,caseSensitive:false}}}return null}function formatSnippetExpansion(expansion,rawTrigger,caseSensitive){
if(!expansion||!rawTrigger||caseSensitive)return expansion;const first=rawTrigger[0];if(first&&first===first.toUpperCase()&&first!==first.toLowerCase()){
return expansion[0].toUpperCase()+expansion.slice(1)}return expansion}function extractPrevContext(beforeCurrent){const empty={prevWord:null,
prev2Word:null,prev3Word:null,prev4Word:null,leftContext:[],prevPunct:"",prevClauseWord:null,isBOS:false};if(!beforeCurrent){return{...empty,
isBOS:true}}const trimmedRight=beforeCurrent.replace(/[ \t]+$/,"");if(!trimmedRight||/[\r\n]$/.test(trimmedRight)||/[.!?…]$/.test(trimmedRight)){
return{...empty,isBOS:true}}const punctMatch=trimmedRight.match(/([,;:]+)$/);if(punctMatch){const prevPunct=punctMatch[1].slice(-1);const beforePunct=trimmedRight.
slice(0,trimmedRight.length-punctMatch[1].length);let prevClauseWord=null;const clauseWords=[];let clauseCursor=beforePunct;for(let step=0;step<
6;step+=1){const m=clauseCursor.match(PREV_WORD_RE);if(!m)break;const wEnd=m.index+m[1].length;if(step>0){const gap=clauseCursor.slice(wEnd);
if(/[.!?;:\n\r]/.test(gap))break}const rawChunk=clauseCursor.slice(0,wEnd).match(/([^\s]+)$/);const parsed=rawChunk?parseChunkToToken(rawChunk[1],
wEnd):null;if(!parsed||!parsed.prefix)break;clauseWords.push(parsed.prefix);clauseCursor=clauseCursor.slice(0,Math.max(0,parsed.start))}if(clauseWords.
length>0){prevClauseWord=clauseWords[0]}return{...empty,leftContext:clauseWords.reverse(),prevPunct,prevClauseWord,isBOS:false}}const words=[];
let cursorText=beforeCurrent;for(let step=0;step<8;step+=1){const m=cursorText.match(PREV_WORD_RE);if(!m)break;const wEnd=m.index+m[1].length;
if(step>0){const gap=cursorText.slice(wEnd);if(/[.!?;:\n\r]/.test(gap))break;if(/,/.test(gap)){if(words.length<=4){break}break}}const rawChunk=cursorText.
slice(0,wEnd).match(/([^\s]+)$/);const parsed=rawChunk?parseChunkToToken(rawChunk[1],wEnd):null;if(!parsed||!parsed.prefix)break;words.push(
parsed.prefix);cursorText=cursorText.slice(0,Math.max(0,parsed.start))}return{prevWord:words[0]||null,prev2Word:words[1]||null,prev3Word:words[2]||
null,prev4Word:words[3]||null,leftContext:words.slice().reverse(),prevPunct:"",prevClauseWord:null,isBOS:words.length===0}}function extractPrevTwoWords(beforeCurrent){
return extractPrevContext(beforeCurrent)}function resetContextPrivacyState(nextScope=null){contextScopeEl=nextScope;sessionTopicWords=[];topicCacheState=
{el:null,len:-1,contextKey:"",at:0,words:[]};if(sessionVocabMap)sessionVocabMap.clear();sessionVocabScanState={at:0,el:null,fieldLen:-1}}function ensureContextScope(target){
if(!isContextTargetAllowed(target)){resetContextPrivacyState();return false}if(contextScopeEl!==target.el)resetContextPrivacyState(target.el);
return true}function recordSessionTopicWord(rawWord,target=resolveEditableTarget(getDeepActiveElement())){if(!ensureContextScope(target))return;
const w=String(rawWord||"").trim().toLowerCase();if(!w||w.length<4||/\d/.test(w)||!PURE_WORD_RE.test(w))return;if(ignoredWordsSet.has(w)||TOPIC_STOP_WORDS.
has(w))return;const next=[w];for(let i=0;i<sessionTopicWords.length&&next.length<24;i+=1){if(sessionTopicWords[i]!==w)next.push(sessionTopicWords[i])}
sessionTopicWords=next;topicCacheState.at=0}function collectTopicWords(target,excludeLower,contextKey){if(!ensureContextScope(target))return[];
let fullText="";let caret=0;if(target.kind==="input"){fullText=target.el.value||"";caret=typeof target.el.selectionStart==="number"?target.el.
selectionStart:fullText.length}else{fullText=boundedVisibleEditableText(target.el,2500);caret=fullText.length}const len=fullText.length;const ctxKey=contextKey!==
void 0?String(contextKey):String(Math.floor(caret/32));const now=performance.now();const winStart=Math.max(0,caret-2500);const winEnd=Math.min(
len,caret+2500);const windowText=fullText.slice(winStart,winEnd);let contentTag=2166136261;for(let i=0;i<windowText.length;i+=1)contentTag=Math.
imul(contentTag^windowText.charCodeAt(i),16777619);let baseList;if(target.kind==="input"&&topicCacheState.el===target.el&&topicCacheState.contextKey===
ctxKey&&topicCacheState.len===len&&topicCacheState.caret===caret&&topicCacheState.contentTag===contentTag&&now-topicCacheState.at<1500){baseList=
topicCacheState.words}else{const counts=new Map;const lastPos=new Map;const beforeSeq=[];if(windowText){TOPIC_WORD_EXTRACT_RE.lastIndex=0;let m;
while((m=TOPIC_WORD_EXTRACT_RE.exec(windowText))!==null){const w=m[0].toLowerCase();if(w.length<4||ignoredWordsSet.has(w)||TOPIC_STOP_WORDS.
has(w))continue;const absStart=winStart+m.index;const absEnd=absStart+w.length;if(target.kind==="input"&&caret>=absStart&&caret<=absEnd){continue}
counts.set(w,(counts.get(w)||0)+1);lastPos.set(w,m.index);if(absEnd<=caret){beforeSeq.push(w)}}}const combined=[];const seen=new Set;for(let i=beforeSeq.
length-1;i>=0&&combined.length<20;i-=1){const w=beforeSeq[i];if(!seen.has(w)){seen.add(w);combined.push(w)}}const scored=[];for(const[w,cnt]of counts.
entries()){if(seen.has(w))continue;const dist=Math.abs(caret-winStart-(lastPos.get(w)||0));const recency=Math.max(0,1-dist/2500);scored.push(
{word:w,score:cnt*2+recency})}scored.sort((a,b)=>b.score-a.score);for(let i=0;i<scored.length&&combined.length<24;i+=1){const w=scored[i].word;
if(!seen.has(w)){seen.add(w);combined.push(w)}}for(let i=0;i<sessionTopicWords.length&&combined.length<32;i+=1){const w=sessionTopicWords[i];
if(!seen.has(w)&&!ignoredWordsSet.has(w)&&!TOPIC_STOP_WORDS.has(w)){seen.add(w);combined.push(w)}}topicCacheState=target.kind==="input"?{el:target.
el,len,caret,contextKey:ctxKey,contentTag,at:now,words:combined}:{el:null,len:-1,contextKey:"",at:0,words:[]};baseList=combined}if(!excludeLower)
return baseList.slice();const out=[];for(let i=0;i<baseList.length;i+=1){if(baseList[i]!==excludeLower){out.push(baseList[i])}}return out}function isSessionVocabSkippedElement(el){
if(!el||el.nodeType!==1)return false;if(el===hostEl||el.id===HOST_ID)return true;const tag=(el.tagName||"").toUpperCase();if(SESSION_VOCAB_SKIP_TAGS.
has(tag))return true;if(isHiddenContextElement(el)||isSensitiveField(el))return true;if(typeof el.getAttribute==="function"){const ce=el.getAttribute(
"contenteditable");if(ce!==null)return true}return Boolean(el.isContentEditable)}function walkVisibleContextText(root,maxChars,maxNodes,perNodeCap,reverse,skipElement,visitText){
if(!root||isPrivateContextBranch(root))return;let scannedChars=0;let visitedNodes=0;const stack=[{node:root,entered:false,child:0}];while(stack.
length&&scannedChars<maxChars&&visitedNodes<maxNodes){const frame=stack[stack.length-1];const node=frame.node;if(!frame.entered){visitedNodes+=
1;frame.entered=true;if(node.nodeType===3){const txt=node.data||"";const take=Math.min(txt.length,perNodeCap,maxChars-scannedChars);if(take){
scannedChars+=take;const slice=reverse?txt.slice(-take):txt.slice(0,take);visitText(slice)}stack.pop();continue}if(node.nodeType!==1||skipElement(
node,node===root)){stack.pop();continue}frame.child=reverse?(node.childNodes?.length||0)-1:0}const children=node.childNodes;if(!children||frame.
child<0||frame.child>=children.length){stack.pop();continue}const child=children[frame.child];frame.child+=reverse?-1:1;if(child)stack.push(
{node:child,entered:false,child:0})}}function boundedVisibleEditableText(root,maxChars){const pieces=[];walkVisibleContextText(root,maxChars,
400,maxChars,true,(el,isRoot)=>{if(isRoot)return false;const tag=(el.tagName||"").toUpperCase();return SESSION_VOCAB_SKIP_TAGS.has(tag)||isHiddenContextElement(
el)||isSensitiveField(el)||String(el.getAttribute?.("contenteditable")||"").toLowerCase()==="false"},txt=>pieces.push(txt));return pieces.reverse().
join(" ").slice(-maxChars)}function addRawTextToSessionVocab(rawText,tempCounts,nowMs,skipCaretWordRange){if(!rawText)return;const tokenRe=/[a-zA-Zа-яА-ЯёЁ0-9@._:/-]+/g;
let m;while((m=tokenRe.exec(rawText))!==null){const chunk=m[0];if(skipCaretWordRange&&m.index<=skipCaretWordRange.caret&&m.index+chunk.length>=
skipCaretWordRange.caret){continue}if(chunk.length<3||chunk.length>28)continue;if(/@|:\/\/|\.[a-z]{2,4}$/i.test(chunk))continue;if(/\d/.test(
chunk))continue;const clean=chunk.replace(/^[^a-zA-Zа-яА-ЯёЁ]+|[^a-zA-Zа-яА-ЯёЁ]+$/g,"");if(clean.length<3||clean.length>28)continue;
if(!PURE_WORD_RE.test(clean))continue;const lower=clean.toLowerCase();if(ignoredWordsSet.has(lower)||TOPIC_STOP_WORDS.has(lower))continue;const isAllUpper=clean.
length>=2&&clean===clean.toUpperCase()&&clean!==lower;if(isAllUpper)continue;const norm=lower.indexOf("ё")!==-1?lower.replace(/ё/g,"е"):lower;
const hasInnerUpper=/[a-zа-яё][A-ZА-ЯЁ]/.test(clean);const isTitleCase=/^[A-ZА-ЯЁ][a-zа-яё]{2,}$/.test(clean);const prevChar=m.index>
0?rawText.slice(Math.max(0,m.index-3),m.index):"";const isAfterSentenceEnd=m.index===0||/[.!?…\r\n]\s*$/.test(prevChar);const isMidSentenceProper=hasInnerUpper||
isTitleCase&&!isAfterSentenceEnd;const prev=tempCounts.get(norm);if(prev){prev.count+=1;prev.lastSeenAt=nowMs;if(hasInnerUpper||isMidSentenceProper&&
!prev.isProper){prev.word=clean;prev.isProper=true}}else{tempCounts.set(norm,{word:isMidSentenceProper?clean:lower,norm,count:1,isProper:isMidSentenceProper,
isCamel:hasInnerUpper,lastSeenAt:nowMs})}}}function scanPageSessionVocabulary(target){if(settings.sessionVocabulary===false){if(sessionVocabMap&&
sessionVocabMap.size>0)sessionVocabMap.clear();return}if(!ensureContextScope(target))return;const now=performance.now();const fieldText=target.
kind==="input"?target.el.value||"":boundedVisibleEditableText(target.el,2e3);const fieldLen=fieldText.length;const tempCounts=new Map;const nowMs=Date.
now();if(typeof document!=="undefined"&&document.body){walkVisibleContextText(document.body,12e3,400,1500,false,el=>isSessionVocabSkippedElement(
el),slice=>addRawTextToSessionVocab(slice,tempCounts,nowMs,null))}if(fieldText){const caret=target.kind==="input"&&typeof target.el.selectionStart===
"number"?target.el.selectionStart:fieldText.length;const winStart=Math.max(0,caret-2e3);const winEnd=Math.min(fieldText.length,caret+1e3);const slice=fieldText.
slice(winStart,winEnd);addRawTextToSessionVocab(slice,tempCounts,nowMs,{caret:caret-winStart})}const ranked=[];for(const rec of tempCounts.values()){
if(!rec.isProper&&!rec.isCamel&&rec.count<2)continue;if(rec.norm.length<4&&!rec.isProper&&!rec.isCamel)continue;const weight=rec.count*2+(rec.
isCamel?8:0)+(rec.isProper?5:0);ranked.push({rec,weight})}ranked.sort((a,b)=>b.weight-a.weight);const nextMap=new Map;for(let i=0;i<ranked.length&&
nextMap.size<160;i+=1){const r=ranked[i].rec;nextMap.set(r.norm,r)}sessionVocabMap=nextMap;sessionVocabScanState={at:now,el:target.el,fieldLen}}
function getRelevantSessionWords(target,queryToken,mode){if(settings.sessionVocabulary===false)return[];if(!ensureContextScope(target))return[];
scanPageSessionVocabulary(target);if(!sessionVocabMap||sessionVocabMap.size===0)return[];const out=[];const qLower=queryToken?String(queryToken).
trim().toLowerCase():"";const qNorm=qLower.indexOf("ё")!==-1?qLower.replace(/ё/g,"е"):qLower;if(mode==="prefix"&&qNorm){const ch0=qNorm[0];
for(const rec of sessionVocabMap.values()){if(rec.norm[0]===ch0&&rec.norm.startsWith(qNorm)){out.push({word:rec.word,count:rec.count,isProper:rec.
isProper});if(out.length>=16)break}}return out}if(mode==="autocorrect"&&qNorm){const qLen=qNorm.length;for(const rec of sessionVocabMap.values()){
if(Math.abs(rec.norm.length-qLen)<=1&&(rec.norm===qNorm||rec.norm[0]===qNorm[0])){out.push({word:rec.word,count:rec.count,isProper:rec.isProper});
if(out.length>=16)break}}return out}if(mode==="next"){for(const rec of sessionVocabMap.values()){out.push({word:rec.word,count:rec.count,isProper:rec.
isProper});if(out.length>=8)break}return out}return out}function formatCalcNumber(num,maxDecimals=6){if(!Number.isFinite(num))return"";const rounded=Object.
is(num,-0)?0:Number(num.toFixed(maxDecimals));if(!Number.isFinite(rounded))return"";if(Math.abs(rounded)>=1e15||rounded!==0&&Math.abs(rounded)<
1e-9){return String(rounded)}const fixed=rounded.toFixed(maxDecimals);return fixed.replace(/\.?0+$/,"")}function evalArithmeticCore(rawExpr,opts={}){
const allowSingleNumber=Boolean(opts.allowSingleNumber);let expr=String(rawExpr||"").trim();if(!expr||expr.length>96)return null;expr=expr.replace(
/[×·]/g,"*").replace(/[÷]/g,"/").replace(/[–—−]/g,"-").replace(/(\d),(\d)/g,"$1.$2");const pctOfMatch=expr.match(/^(.+?)%\s*(?:от|of)\s+(.+)$/i);
if(pctOfMatch){const leftVal=evalArithmeticCore(pctOfMatch[1],{allowSingleNumber:true});const rightVal=evalArithmeticCore(pctOfMatch[2],{allowSingleNumber:true});
if(!leftVal||!rightVal)return null;const val=leftVal.value/100*rightVal.value;if(!Number.isFinite(val))return null;return{value:val,text:formatCalcNumber(
val,6),hasOp:true,cleanExpr:expr}}const tokens=[];let i=0;while(i<expr.length){const ch=expr[i];if(/\s/.test(ch)){i+=1;continue}if(ch>="0"&&
ch<="9"||ch==="."){let numStr="";let dots=0;while(i<expr.length&&(expr[i]>="0"&&expr[i]<="9"||expr[i]===".")){if(expr[i]==="."){dots+=1;if(dots>
1)return null}numStr+=expr[i];i+=1}if(numStr===".")return null;const num=Number(numStr);if(!Number.isFinite(num))return null;tokens.push({type:"\
num",value:num});continue}if("+-*/^()%".indexOf(ch)!==-1){tokens.push({type:"op",value:ch});i+=1;continue}return null}if(tokens.length===0)return null;
let pos=0;let hasOp=false;let depth=0;function peek(){return pos<tokens.length?tokens[pos]:null}function consume(){const t=tokens[pos];pos+=
1;return t}function parseExpr(){if(depth>32)return null;depth+=1;const res=parseAddSub();depth-=1;return res}function parseAddSub(){let left=parseMulDiv();
if(!left)return null;while(peek()&&peek().type==="op"&&(peek().value==="+"||peek().value==="-")){const op=consume().value;hasOp=true;const right=parseMulDiv();
if(!right)return null;let rVal=right.value;if(right.isPercent){rVal=left.value*(rVal/100)}const nextVal=op==="+"?left.value+rVal:left.value-
rVal;if(!Number.isFinite(nextVal))return null;left={value:nextVal,isPercent:false}}return left}function resolvePct(node){return node.isPercent?
node.value/100:node.value}function parseMulDiv(){let left=parsePow();if(!left)return null;while(peek()&&peek().type==="op"&&(peek().value===
"*"||peek().value==="/")){const op=consume().value;hasOp=true;const right=parsePow();if(!right)return null;const lv=resolvePct(left);const rv=resolvePct(
right);if(op==="/"&&rv===0)return null;const nextVal=op==="*"?lv*rv:lv/rv;if(!Number.isFinite(nextVal))return null;left={value:nextVal,isPercent:false}}
return left}function parsePow(){const left=parseUnary();if(!left)return null;if(peek()&&peek().type==="op"&&peek().value==="^"){consume();hasOp=
true;const right=parsePow();if(!right)return null;const nextVal=Math.pow(resolvePct(left),resolvePct(right));if(!Number.isFinite(nextVal))return null;
return{value:nextVal,isPercent:false}}return left}function parseUnary(){if(peek()&&peek().type==="op"&&(peek().value==="+"||peek().value==="\
-")){const op=consume().value;hasOp=true;const inner=parseUnary();if(!inner)return null;return{value:op==="-"?-inner.value:inner.value,isPercent:inner.
isPercent}}return parsePostfix()}function parsePostfix(){const node=parsePrimary();if(!node)return null;if(peek()&&peek().type==="op"&&peek().
value==="%"){consume();hasOp=true;return{value:node.value,isPercent:true}}return node}function parsePrimary(){const tok=peek();if(!tok)return null;
if(tok.type==="num"){consume();return{value:tok.value,isPercent:false}}if(tok.type==="op"&&tok.value==="("){consume();const inner=parseExpr();
if(!inner||!peek()||peek().type!=="op"||peek().value!==")"){return null}consume();return{value:resolvePct(inner),isPercent:false}}return null}
const parsed=parseExpr();if(!parsed||pos!==tokens.length)return null;if(!allowSingleNumber&&!hasOp)return null;const finalVal=parsed.isPercent?
parsed.value/100:parsed.value;if(!Number.isFinite(finalVal))return null;return{value:finalVal,text:formatCalcNumber(finalVal,6),hasOp,cleanExpr:expr}}
const UNIT_CATALOG=(function buildUnitCatalog(){const byKey=Object.create(null);function reg(cat,factor,ruForms,enForms,aliases){const def={
cat,factor,ruForms,enForms};for(let i=0;i<aliases.length;i+=1){const k=aliases[i].toLowerCase();if(!byKey[k])byKey[k]=[];byKey[k].push(def)}}
reg("length",.001,["мм","мм","мм","мм"],["mm","mm"],["мм","миллиметр","миллиметра","миллиметров","ми\
ллиметры","mm"]);reg("length",.01,["см","см","см","см"],["cm","cm"],["см","сантиметр","сантиметра","сан\
тиметров","сантиметры","cm"]);reg("length",.1,["дм","дм","дм","дм"],["dm","dm"],["дм","dm"]);reg("length",1,["м",
"м","м","м"],["m","m"],["м","метр","метра","метров","метры","m","meter","meters","metre","metres"]);reg("length",1e3,
["км","км","км","км"],["km","km"],["км","километр","километра","километров","километры","km","\
kilometer","kilometers"]);reg("length",1609.344,["миля","мили","миль","миль"],["mi","mi"],["миля","мили","миль",
"mi","mile","miles"]);reg("length",.9144,["ярд","ярда","ярдов","ярда"],["yd","yd"],["ярд","ярда","ярдов","ярды",
"yd","yard","yards"]);reg("length",.3048,["фут","фута","футов","фута"],["ft","ft"],["фут","фута","футов","футы",
"ft","foot","feet"]);reg("length",.0254,["дюйм","дюйма","дюймов","дюйма"],["in","in"],["дюйм","дюйма","дюймов",
"дюймы","in","inch","inches"]);reg("mass",.001,["мг","мг","мг","мг"],["mg","mg"],["мг","миллиграмм","миллиграмма",
"миллиграммов","миллиграммы","mg"]);reg("mass",1,["г","г","г","г"],["g","g"],["г","гр","грамм","грамма",
"граммов","граммы","g","gram","grams"]);reg("mass",1e3,["кг","кг","кг","кг"],["kg","kg"],["кг","килограмм","\
килограмма","килограммов","килограммы","kg","kilogram","kilograms"]);reg("mass",1e6,["т","т","т","т"],["t",
"t"],["т","тонна","тонны","тонн","t","ton","tons"]);reg("mass",453.59237,["фунт","фунта","фунтов","фунта"],
["lb","lbs"],["фунт","фунта","фунтов","фунты","lb","lbs","pound","pounds"]);reg("mass",28.349523125,["унция","унции",
"унций","унции"],["oz","oz"],["унция","унции","унций","oz","ounce","ounces"]);reg("temp","c",["°C","°C","°C","°C"],
["°C","°C"],["c","°c","с","°с","цельсий","цельсия","celsius"]);reg("temp","f",["°F","°F","°F","°F"],["°F","°F"],["\
f","°f","ф","°ф","фаренгейт","фаренгейта","fahrenheit"]);reg("temp","k",["K","K","K","K"],["K","K"],["k","°k","к","\
кельвин","кельвина","kelvin"]);reg("data",1,["бит","бита","бит","бит"],["bit","bits"],["бит","бита","бито\
в","биты","bit","bits"]);reg("data",8,["Б","Б","Б","Б"],["B","B"],["б","байт","байта","байтов","байты","b","by\
te","bytes"]);reg("data",8192,["КБ","КБ","КБ","КБ"],["KB","KB"],["кб","кбайт","kb"]);reg("data",8388608,["МБ","МБ","МБ",
"МБ"],["MB","MB"],["мб","мбайт","mb"]);reg("data",8589934592,["ГБ","ГБ","ГБ","ГБ"],["GB","GB"],["гб","гбайт","gb"]);
reg("data",8796093022208,["ТБ","ТБ","ТБ","ТБ"],["TB","TB"],["тб","тбайт","tb"]);reg("time",.001,["мс","мс","мс","мс"],
["ms","ms"],["мс","ms"]);reg("time",1,["сек","сек","сек","сек"],["s","s"],["с","сек","секунда","секунды","се\
кунд","s","sec","secs","second","seconds"]);reg("time",60,["мин","мин","мин","мин"],["min","min"],["мин","минута","\
минуты","минут","m","min","mins","minute","minutes"]);reg("time",3600,["ч","ч","ч","ч"],["h","h"],["ч","час","часа","\
часов","часы","h","hr","hrs","hour","hours"]);reg("time",86400,["дн","дн","дн","дн"],["d","d"],["д","дн","день","дня",
"дней","дни","сут","суток","d","day","days"]);reg("time",604800,["нед","нед","нед","нед"],["w","w"],["нед","не\
деля","недели","недель","w","wk","week","weeks"]);reg("speed",1,["м/с","м/с","м/с","м/с"],["m/s","m/s"],["м/с","m/\
s","mps"]);reg("speed",1/3.6,["км/ч","км/ч","км/ч","км/ч"],["km/h","km/h"],["км/ч","km/h","kmh","kph"]);reg("speed",1609.344/
3600,["миль/ч","миль/ч","миль/ч","миль/ч"],["mph","mph"],["миль/ч","mph"]);reg("speed",1852/3600,["узел","узла",
"узлов","узла"],["kt","kt"],["узел","узла","узлов","узлы","узл","kt","kts","knot","knots"]);reg("volume",1,["мл",
"мл","мл","мл"],["ml","ml"],["мл","ml"]);reg("volume",1e3,["л","л","л","л"],["l","l"],["л","литр","литра","литров",
"литры","l","liter","liters","litre","litres"]);reg("volume",3785.411784,["галлон","галлона","галлонов","галлона"],
["gal","gal"],["галлон","галлона","галлонов","галлоны","gal","gallon","gallons"]);reg("area",1e-4,["см²","см²",
"см²","см²"],["cm²","cm²"],["см2","см²","cm2","cm²"]);reg("area",1,["м²","м²","м²","м²"],["m²","m²"],["м2","м²","\
m2","m²"]);reg("area",100,["сотка","сотки","соток","сотки"],["are","are"],["сотка","сотки","соток"]);reg(
"area",1e4,["га","га","га","га"],["ha","ha"],["га","гектар","гектара","гектаров","гектары","ha","hecta\
re","hectares"]);reg("area",1e6,["км²","км²","км²","км²"],["km²","km²"],["км2","км²","km2","km²"]);return byKey})();function formatUnitSuffix(def,num,useRu){
if(!useRu){return Math.abs(num)===1?def.enForms[0]:def.enForms[1]}const forms=def.ruForms;if(!Number.isInteger(num)){return forms[3]||forms[1]}
const abs=Math.abs(Math.round(num));const mod100=abs%100;const mod10=abs%10;if(mod100>=11&&mod100<=14)return forms[2];if(mod10===1)return forms[0];
if(mod10>=2&&mod10<=4)return forms[1];return forms[2]}function convertTempValue(val,fromCode,toCode){let celsius=val;if(fromCode==="f")celsius=
(val-32)*(5/9);else if(fromCode==="k")celsius=val-273.15;if(toCode==="c")return celsius;if(toCode==="f")return celsius*(9/5)+32;if(toCode===
"k")return celsius+273.15;return NaN}function evalUnitConversion(rawExpr){const cleaned=String(rawExpr||"").trim().replace(/°\s+/g,"°");if(!cleaned||
cleaned.length>96)return null;const splitMatch=cleaned.match(/^(.+?)\s+(в|to|in|->)\s+([a-zа-яё°²0-9/]+)$/i);if(!splitMatch)return null;
const lhs=splitMatch[1].trim();const connector=splitMatch[2].toLowerCase();const dstRaw=splitMatch[3].trim();const dstDefs=UNIT_CATALOG[dstRaw.
toLowerCase()];if(!dstDefs||dstDefs.length===0)return null;const useRu=connector==="в"||/[а-яё]/i.test(dstRaw)||/[а-яё]/i.test(lhs);const partRe=/([+-]?\d+(?:[.,]\d+)?)\s*([a-zа-яё°²0-9/]+)/gi;
const parts=[];let consumed="";let pm;while((pm=partRe.exec(lhs))!==null){parts.push({num:Number(pm[1].replace(",",".")),unit:pm[2].toLowerCase()});
consumed+=pm[0]}const lhsNoSpaces=lhs.replace(/\s+/g,"");const consumedNoSpaces=consumed.replace(/\s+/g,"");if(parts.length>=2&&lhsNoSpaces===
consumedNoSpaces){for(let d=0;d<dstDefs.length;d+=1){const dstDef=dstDefs[d];if(dstDef.cat==="temp")continue;let baseSum=0;let allOk=true;for(let p=0;p<
parts.length;p+=1){const pDefs=UNIT_CATALOG[parts[p].unit];const matchDef=pDefs?pDefs.find(u=>u.cat===dstDef.cat):null;if(!matchDef||!Number.
isFinite(parts[p].num)){allOk=false;break}baseSum+=parts[p].num*matchDef.factor}if(allOk){const outVal2=baseSum/dstDef.factor;if(!Number.isFinite(
outVal2))return null;const decimals2=outVal2!==0&&Math.abs(outVal2)<.01?4:2;const numText2=formatCalcNumber(outVal2,decimals2);const outNum2=Number(
numText2);const valueText2=`${numText2} ${formatUnitSuffix(dstDef,outNum2,useRu)}`;return{valueText:valueText2,withExprText:`${lhs} = ${valueText2}`,
kind:"convert"}}}return null}const singleMatch=lhs.match(/^(.+?)\s*([a-zа-яё°²]+(?:\/[a-zа-яё]+|[2²])?)$/i);if(!singleMatch)return null;
const numExpr=singleMatch[1].trim();const srcUnitRaw=singleMatch[2].trim().toLowerCase();const srcDefs=UNIT_CATALOG[srcUnitRaw];if(!srcDefs||
srcDefs.length===0)return null;const numRes=evalArithmeticCore(numExpr,{allowSingleNumber:true});if(!numRes)return null;let matchedSrc=null;
let matchedDst=null;for(let s=0;s<srcDefs.length&&!matchedDst;s+=1){for(let d=0;d<dstDefs.length;d+=1){if(srcDefs[s].cat===dstDefs[d].cat){matchedSrc=
srcDefs[s];matchedDst=dstDefs[d];break}}}if(!matchedSrc||!matchedDst)return null;const outVal=matchedDst.cat==="temp"?convertTempValue(numRes.
value,matchedSrc.factor,matchedDst.factor):numRes.value*matchedSrc.factor/matchedDst.factor;if(!Number.isFinite(outVal))return null;const decimals=outVal!==
0&&Math.abs(outVal)<.01?4:2;const numText=formatCalcNumber(outVal,decimals);const outNum=Number(numText);const valueText=`${numText} ${formatUnitSuffix(
matchedDst,outNum,useRu)}`;return{valueText,withExprText:`${lhs} = ${valueText}`,kind:"convert"}}function evalInlineCalc(rawExpr){const trimmed=String(
rawExpr||"").trim();if(!trimmed||trimmed.length>96)return null;const conv=evalUnitConversion(trimmed);if(conv)return conv;const arith=evalArithmeticCore(
trimmed,{allowSingleNumber:false});if(!arith)return null;return{valueText:arith.text,withExprText:`${trimmed} = ${arith.text}`,kind:"calc"}}
function extractInlineCalcFromLine(beforeText,caretEnd,el){if(!settings.inlineCalculatorEnabled)return null;if(!beforeText||!el||isSensitiveField(
el)||isInsideCodeEditor(el))return null;const lastNl=Math.max(beforeText.lastIndexOf("\n"),beforeText.lastIndexOf("\r"));const lineStart=lastNl+
1;const line=beforeText.slice(lineStart);const eqIdx=line.lastIndexOf("=");if(eqIdx===-1)return null;if(eqIdx>0&&!/\s/.test(line[eqIdx-1]))return null;
const expr=line.slice(eqIdx+1);if(!expr||!expr.trim()||expr.length>96)return null;if(/^\s*=/.test(expr))return null;const calcResult=evalInlineCalc(
expr);if(!calcResult)return null;const rawToken=line.slice(eqIdx);return{start:caretEnd-rawToken.length,end:caretEnd,rawToken,calcResult}}function getInputTokenBeforeCursor(el){
if(!isEligibleInputEl(el))return null;if(typeof el.selectionStart!=="number"||typeof el.selectionEnd!=="number"){return null}if(el.selectionStart!==
el.selectionEnd){return null}const caret=el.selectionStart;const value=el.value||"";const before=value.slice(0,caret);const after=value.slice(
caret);const afterTail=extractWordTailAfter(after);const isMidWord=afterTail.length>0;if(!isMidWord){const calc=extractInlineCalcFromLine(before,
caret,el);if(calc){return{mode:"calc",prefix:calc.rawToken,fullWord:calc.rawToken,isMidWord:false,prevWord:null,prev2Word:null,start:calc.start,
end:calc.end,canAutocorrect:false,snippet:null,calcResult:calc.calcResult}}}if(!isMidWord){const afterSpaceMatch=before.match(AFTER_SPACE_WORD_RE);
if(afterSpaceMatch){const ctxPrev=extractPrevContext(before);if(ctxPrev.prevWord){return{mode:"next",prefix:"",fullWord:"",isMidWord:false,prevWord:ctxPrev.
prevWord,prev2Word:ctxPrev.prev2Word,prev3Word:ctxPrev.prev3Word,prev4Word:ctxPrev.prev4Word,leftContext:ctxPrev.leftContext,prevPunct:"",prevClauseWord:null,
isBOS:false,start:caret,end:caret,canAutocorrect:false,snippet:null}}}const afterCommaMatch=before.match(AFTER_COMMA_SPACE_RE);if(afterCommaMatch){
const ctxComma=extractPrevContext(before);if(ctxComma.prevPunct===","){return{mode:"next",prefix:"",fullWord:"",isMidWord:false,prevWord:"",
prev2Word:null,prev3Word:null,prev4Word:null,leftContext:ctxComma.leftContext,prevPunct:",",prevClauseWord:ctxComma.prevClauseWord,isBOS:false,
start:caret,end:caret,canAutocorrect:false,snippet:null}}}}const chunkMatch=before.match(/([^\s]+)$/);if(!chunkMatch)return null;const snippet=!isMidWord?
matchSnippetForChunk(chunkMatch[1],before):null;const parsed=parseChunkToToken(chunkMatch[1],caret,true);if(!parsed&&!snippet)return null;if(snippet){
return{mode:"snippet",prefix:snippet.rawTrigger,fullWord:snippet.rawTrigger,isMidWord:false,prevWord:null,prev2Word:null,start:caret-snippet.
triggerStartOffsetFromEnd,end:caret,canAutocorrect:false,snippet}}const prefixStart=parsed.start;const beforeCurrent=before.slice(0,prefixStart);
const prevCtx=extractPrevContext(beforeCurrent);const wordEnd=isMidWord?caret+afterTail.length:parsed.end;const fullWord=isMidWord?parsed.prefix+
afterTail:parsed.prefix;return{mode:"prefix",prefix:parsed.prefix,fullWord,isMidWord,prevWord:prevCtx.prevWord,prev2Word:prevCtx.prev2Word,prev3Word:prevCtx.
prev3Word,prev4Word:prevCtx.prev4Word,leftContext:prevCtx.leftContext,prevPunct:prevCtx.prevPunct,prevClauseWord:prevCtx.prevClauseWord,isBOS:prevCtx.
isBOS,start:parsed.start,end:wordEnd,canAutocorrect:!isMidWord&&parsed.canAutocorrect,isLayoutPunct:Boolean(parsed.isLayoutPunct),snippet}}function isBlockBoundary(node,root){
if(!node||node===root||node.nodeType!==1)return false;const tag=(node.tagName||"").toUpperCase();return BLOCK_TAGS.has(tag)||INLINE_VOID_TAGS.
has(tag)||isHiddenContextElement(node)||isSensitiveField(node)||String(node.getAttribute?.("contenteditable")||"").toLowerCase()==="false"}function findPreviousTextNodeInBlock(node,root){
let cur=node;while(cur&&cur!==root){let sib=cur.previousSibling;while(sib){if(sib.nodeType===3){if(sib.data&&sib.data.length>0)return sib;sib=
sib.previousSibling;continue}if(isBlockBoundary(sib,root)){return null}if(sib.nodeType===1){const deepest=findLastTextDescendant(sib,root);if(deepest===
false)return null;if(deepest)return deepest}sib=sib.previousSibling}cur=cur.parentNode;if(isBlockBoundary(cur,root)){return null}}return null}
function findLastTextDescendant(node,root){if(node.nodeType===3){return node.data&&node.data.length>0?node:null}if(isBlockBoundary(node,root)){
return false}const children=node.childNodes;for(let i=children.length-1;i>=0;i-=1){const res=findLastTextDescendant(children[i],root);if(res===
false)return false;if(res)return res}return null}function findNextTextNodeInBlock(node,root){let cur=node;while(cur&&cur!==root){let sib=cur.
nextSibling;while(sib){if(sib.nodeType===3){if(sib.data&&sib.data.length>0)return sib;sib=sib.nextSibling;continue}if(isBlockBoundary(sib,root)){
return null}if(sib.nodeType===1){const first=findFirstTextDescendant(sib,root);if(first===false)return null;if(first)return first}sib=sib.nextSibling}
cur=cur.parentNode;if(isBlockBoundary(cur,root)){return null}}return null}function findFirstTextDescendant(node,root){if(node.nodeType===3){
return node.data&&node.data.length>0?node:null}if(isBlockBoundary(node,root)){return false}const children=node.childNodes;for(let i=0;i<children.
length;i+=1){const res=findFirstTextDescendant(children[i],root);if(res===false)return false;if(res)return res}return null}function getCharAfterCaret(root,caretRange){
if(isPrivateContextBranch(caretRange.endContainer))return"";const container=caretRange.endContainer;const offset=caretRange.endOffset;if(container.
nodeType===3){if(offset<container.data.length){return container.data[offset]}const nextText=findNextTextNodeInBlock(container,root);return nextText?
nextText.data[0]:""}if(container.nodeType===1){const children=container.childNodes;for(let i=offset;i<children.length;i+=1){const res=findFirstTextDescendant(
children[i],root);if(res===false)return"";if(res)return res.data[0]}const nextText=findNextTextNodeInBlock(container,root);return nextText?nextText.
data[0]:""}return""}function collectBackwardSegments(root,caretRange,maxChars,maxSpaces=3){const segments=[];if(isPrivateContextBranch(caretRange.
startContainer))return segments;let collectedLen=0;let curNode=null;let curEndOffset=0;const startContainer=caretRange.startContainer;const startOffset=caretRange.
startOffset;if(startContainer.nodeType===3){curNode=startContainer;curEndOffset=startOffset}else if(startContainer.nodeType===1){if(startOffset>
0){const prevChild=startContainer.childNodes[startOffset-1];const lastText=findLastTextDescendant(prevChild,root);if(lastText&&lastText!==false){
curNode=lastText;curEndOffset=lastText.data.length}else if(lastText===null){curNode=findPreviousTextNodeInBlock(prevChild,root);curEndOffset=
curNode?curNode.data.length:0}}else{curNode=findPreviousTextNodeInBlock(startContainer,root);curEndOffset=curNode?curNode.data.length:0}}let spaceCount=0;
while(curNode&&collectedLen<maxChars){if(curEndOffset>0){const start=Math.max(0,curEndOffset-(maxChars-collectedLen));const slice=curNode.data.
slice(start,curEndOffset);segments.unshift({node:curNode,start,end:curEndOffset,text:slice});collectedLen+=slice.length;const matches=slice.
match(/[\s\u00A0]/g);if(matches){spaceCount+=matches.length;if(spaceCount>=maxSpaces||collectedLen>=maxChars){break}}}curNode=findPreviousTextNodeInBlock(
curNode,root);curEndOffset=curNode?curNode.data.length:0}return segments}function collectForwardSegments(root,caretRange,maxChars){const segments=[];
if(isPrivateContextBranch(caretRange.endContainer))return segments;let collectedLen=0;let curNode=null;let curStartOffset=0;const endContainer=caretRange.
endContainer;const endOffset=caretRange.endOffset;if(endContainer.nodeType===3){curNode=endContainer;curStartOffset=endOffset}else if(endContainer.
nodeType===1){const children=endContainer.childNodes;if(endOffset<children.length){const nextChild=children[endOffset];const firstText=findFirstTextDescendant(
nextChild,root);if(firstText&&firstText!==false){curNode=firstText;curStartOffset=0}else if(firstText===null){curNode=findNextTextNodeInBlock(
nextChild,root);curStartOffset=0}}else{curNode=findNextTextNodeInBlock(endContainer,root);curStartOffset=0}}while(curNode&&collectedLen<maxChars){
if(curStartOffset<curNode.data.length){const end=Math.min(curNode.data.length,curStartOffset+maxChars-collectedLen);const slice=curNode.data.
slice(curStartOffset,end);segments.push({node:curNode,start:curStartOffset,end,text:slice});collectedLen+=slice.length;if(/[\s\u200B-\u200D\uFEFF]/.
test(slice)){break}}curNode=findNextTextNodeInBlock(curNode,root);curStartOffset=0}return segments}function buildRangeForSuffix(segments,caretRange,charCount){
let remaining=charCount;let startNode=null;let startOffset=0;for(let i=segments.length-1;i>=0;i-=1){const seg=segments[i];if(seg.text.length>=
remaining){startNode=seg.node;startOffset=seg.end-remaining;remaining=0;break}remaining-=seg.text.length}if(!startNode||remaining>0)return null;
const range=document.createRange();range.setStart(startNode,startOffset);range.setEnd(caretRange.startContainer,caretRange.startOffset);return range}
function buildRangeForWordSpan(backSegments,forwardSegments,caretRange,beforeLen,afterLen){const startRange=buildRangeForSuffix(backSegments,
caretRange,beforeLen);if(!startRange)return null;if(afterLen<=0)return startRange;let remaining=afterLen;let endNode=null;let endOffset=0;for(let i=0;i<
forwardSegments.length;i+=1){const seg=forwardSegments[i];if(seg.text.length>=remaining){endNode=seg.node;endOffset=seg.start+remaining;remaining=
0;break}remaining-=seg.text.length}if(!endNode||remaining>0)return null;const spanRange=document.createRange();spanRange.setStart(startRange.
startContainer,startRange.startOffset);spanRange.setEnd(endNode,endOffset);return spanRange}function editorRange(root,sel){const range=sel.getRangeAt(
0);const{startContainer,startOffset}=range;if(!range.collapsed||startContainer.nodeType!==1||!startOffset||!root.classList?.contains("ProseM\
irror"))return range;const text=startContainer.childNodes[startOffset-1];if(text?.nodeType!==3||!text.length)return range;const caret=range.
cloneRange();caret.setStart(text,text.length);caret.collapse(true);return caret}function getContentEditableTokenBeforeCursor(root){const sel=getSelectionForNode(
root);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return null;const caretRange=editorRange(root,sel);if(!root.contains(caretRange.startContainer))
return null;const forwardSegments=collectForwardSegments(root,caretRange,64);const forwardText=forwardSegments.map(s=>s.text).join("").replace(
/[\u200B-\u200D\uFEFF]/g," ").replace(/\u00A0/g," ");const afterTail=extractWordTailAfter(forwardText);if(forwardText.length>=64&&afterTail.
length===forwardText.length)return null;const isMidWord=afterTail.length>0;const segments=collectBackwardSegments(root,caretRange,192,settings.
inlineCalculatorEnabled?12:6);if(segments.length===0)return null;const fullText=segments.map(s=>s.text).join("");const cleanText=fullText.replace(
/[\u200B-\u200D\uFEFF]/g," ").replace(/\u00A0/g," ");if(fullText.length>=192&&!/\s/.test(cleanText))return null;if(!isMidWord){const calc=extractInlineCalcFromLine(
cleanText,fullText.length,root);if(calc){const calcRange=buildRangeForSuffix(segments,caretRange,calc.rawToken.length);if(calcRange&&calcRange.
toString().replace(/\u00A0/g," ")===calc.rawToken){return{mode:"calc",prefix:calc.rawToken,fullWord:calc.rawToken,isMidWord:false,prevWord:null,
prev2Word:null,start:calc.start,end:calc.end,canAutocorrect:false,snippet:null,calcResult:calc.calcResult,wordRange:calcRange,blockSignatureText:cleanText.
slice(-32)}}}}if(!isMidWord){const afterSpaceMatch=cleanText.match(AFTER_SPACE_WORD_RE);if(afterSpaceMatch){const ctxPrev=extractPrevContext(
cleanText);if(ctxPrev.prevWord){const emptyRange=caretRange.cloneRange();emptyRange.collapse(true);return{mode:"next",prefix:"",fullWord:"",
isMidWord:false,prevWord:ctxPrev.prevWord,prev2Word:ctxPrev.prev2Word,prev3Word:ctxPrev.prev3Word,prev4Word:ctxPrev.prev4Word,leftContext:ctxPrev.
leftContext,prevPunct:"",prevClauseWord:null,isBOS:false,start:fullText.length,end:fullText.length,canAutocorrect:false,snippet:null,wordRange:emptyRange,
blockSignatureText:cleanText.slice(-32)}}}const afterCommaMatch=cleanText.match(AFTER_COMMA_SPACE_RE);if(afterCommaMatch){const ctxComma=extractPrevContext(
cleanText);if(ctxComma.prevPunct===","){const emptyRange=caretRange.cloneRange();emptyRange.collapse(true);return{mode:"next",prefix:"",fullWord:"",
isMidWord:false,prevWord:"",prev2Word:null,prev3Word:null,prev4Word:null,leftContext:ctxComma.leftContext,prevPunct:",",prevClauseWord:ctxComma.
prevClauseWord,isBOS:false,start:fullText.length,end:fullText.length,canAutocorrect:false,snippet:null,wordRange:emptyRange,blockSignatureText:cleanText.
slice(-32)}}}}const chunkMatch=cleanText.match(/([^\s]+)$/);if(!chunkMatch)return null;const snippet=!isMidWord?matchSnippetForChunk(chunkMatch[1],
cleanText):null;const parsed=parseChunkToToken(chunkMatch[1],fullText.length,true);if(!parsed&&!snippet)return null;if(snippet){const snipRange=buildRangeForSuffix(
segments,caretRange,snippet.triggerStartOffsetFromEnd);const rawSnipText=snipRange?snipRange.toString().replace(/[\u200B-\u200D\uFEFF]/g,"").
replace(/\u00A0/g," "):"";if(!snipRange||rawSnipText!==snippet.rawTrigger)return null;return{mode:"snippet",prefix:snippet.rawTrigger,fullWord:snippet.
rawTrigger,isMidWord:false,prevWord:null,prev2Word:null,start:fullText.length-snippet.triggerStartOffsetFromEnd,end:fullText.length,canAutocorrect:false,
snippet,wordRange:snipRange,blockSignatureText:cleanText.slice(-32)}}const wordRange=buildRangeForWordSpan(segments,forwardSegments,caretRange,
parsed.prefix.length,afterTail.length);if(!wordRange)return null;const expectedSpanText=parsed.prefix+afterTail;const rawSpanText=wordRange.
toString().replace(/[\u200B-\u200D\uFEFF]/g,"").replace(/\u00A0/g," ");if(rawSpanText!==expectedSpanText){return null}const beforeCurrent=cleanText.
slice(0,cleanText.length-parsed.prefix.length);const prevCtx=extractPrevContext(beforeCurrent);return{mode:"prefix",prefix:parsed.prefix,fullWord:expectedSpanText,
isMidWord,prevWord:prevCtx.prevWord,prev2Word:prevCtx.prev2Word,prev3Word:prevCtx.prev3Word,prev4Word:prevCtx.prev4Word,leftContext:prevCtx.
leftContext,prevPunct:prevCtx.prevPunct,prevClauseWord:prevCtx.prevClauseWord,isBOS:prevCtx.isBOS,start:parsed.start,end:parsed.end+afterTail.
length,canAutocorrect:!isMidWord&&parsed.canAutocorrect,isLayoutPunct:Boolean(parsed.isLayoutPunct),snippet,wordRange,blockSignatureText:cleanText.
slice(-32)}}function getTokenBeforeCursor(target){if(!isContextTargetAllowed(target))return null;if(target.kind==="input"){return getInputTokenBeforeCursor(
target.el)}return getContentEditableTokenBeforeCursor(target.el)}function applyCase(word,prefix){if(!word||!prefix)return word;const first=prefix[0];
const isEnToRuLayout=/[а-яёА-ЯЁ]/.test(word)&&EN_TO_RU_LAYOUT_CHARS_RE.test(prefix);if(isEnToRuLayout){let hasUpper=false;let hasLowerLetter=false;
let hasLowerPunct=false;for(let i=0;i<prefix.length;i+=1){const ch=prefix[i];if(ch>="A"&&ch<="Z"||SHIFTED_EN_TO_RU_UPPER_SET.has(ch)){hasUpper=
true}else if(ch>="a"&&ch<="z"){hasLowerLetter=true}else if(EN_TO_RU_LAYOUT_PUNCT_RE.test(ch)){hasLowerPunct=true}}if(prefix.length>=2&&hasUpper&&
!hasLowerLetter&&(!hasLowerPunct||/[A-Z]{2,}/.test(prefix.replace(/[^A-Za-z]/g,"")))){return word.toUpperCase()}if(first>="A"&&first<="Z"||SHIFTED_EN_TO_RU_UPPER_SET.
has(first)){return word[0].toUpperCase()+word.slice(1)}return word}const isAllUpper=prefix.length>=2&&prefix===prefix.toUpperCase()&&prefix!==
prefix.toLowerCase();if(isAllUpper){return word.toUpperCase()}if(first===first.toUpperCase()&&first!==first.toLowerCase()){return word[0].toUpperCase()+
word.slice(1)}return word}function getFieldSignature(target,wordInfo){const tag=wordInfo.mode==="next"?`next:${wordInfo.prevWord||""}:${wordInfo.
prevPunct||""}:${wordInfo.prevClauseWord||""}`:`${wordInfo.prefix}|${wordInfo.fullWord||""}`;if(target.kind==="input"){return`in:${wordInfo.
start}:${wordInfo.end}:${tag}`}return`ce:${wordInfo.blockSignatureText}:${tag}`}function previewOnly(el){return Boolean(el&&el.closest&&el.closest(
'[data-slate-editor="true"]'))}function canReplaceRange(root,range){return!previewOnly(root)&&range&&root.contains(range.startContainer)&&(range.
collapsed||range.startContainer===range.endContainer&&range.startContainer.nodeType===3)}function canReplaceInput(el,replacement,start,end){
return!(el.maxLength>=0&&el.value.length-(end-start)+replacement.length>el.maxLength)}function dispatchInputEvent(el,data,inputType){try{el.
dispatchEvent(new InputEvent("input",{bubbles:true,composed:true,cancelable:false,inputType:inputType||"insertReplacementText",data:data||""}))}catch(_){
el.dispatchEvent(new Event("input",{bubbles:true,composed:true}))}}const inputHistory=new WeakMap;function restoreInputSelection(el,type){const edit=inputHistory.
get(el);if(!edit)return;if(type==="historyUndo"&&el.value===edit.before){el.setSelectionRange(edit.start,edit.end,edit.direction)}else if(type===
"historyRedo"&&el.value===edit.after){el.setSelectionRange(edit.caret,edit.caret)}else{inputHistory.delete(el)}}function replaceInputFieldText(el,replacement,start,end,nextCaretOverride){
if(!canReplaceInput(el,replacement,start,end))return false;isProgrammaticEdit=true;try{const tag=(el.tagName||"").toUpperCase();const proto=tag===
"TEXTAREA"&&typeof HTMLTextAreaElement!=="undefined"?HTMLTextAreaElement.prototype:typeof HTMLInputElement!=="undefined"?HTMLInputElement.prototype:
null;const currentVal=el.value||"";const nextVal=currentVal.slice(0,start)+replacement+currentVal.slice(end);const nextCaret=typeof nextCaretOverride===
"number"&&Number.isFinite(nextCaretOverride)?Math.max(0,Math.min(nextVal.length,nextCaretOverride)):start+replacement.length;const command=replacement?
"insertText":"delete";if(typeof document.execCommand==="function"&&typeof document.queryCommandSupported==="function"&&document.queryCommandSupported(
command)&&typeof el.setSelectionRange==="function"&&isTargetFocused({kind:"input",el})){const edit={before:currentVal,after:nextVal,caret:nextCaret,
start:el.selectionStart,end:el.selectionEnd,direction:el.selectionDirection};let selectionSet=false;try{el.setSelectionRange(start,end);selectionSet=
true}catch(_){}if(selectionSet){let handled=false;try{handled=document.execCommand(command,false,replacement)}catch(_){}if(el.value===nextVal){
inputHistory.set(el,edit);try{el.setSelectionRange(nextCaret,nextCaret)}catch(_){}return true}if(handled||el.value!==currentVal)return false}}
let usedNativeSetter=false;if(proto){try{const descriptor=Object.getOwnPropertyDescriptor(proto,"value");if(descriptor&&typeof descriptor.set===
"function"){descriptor.set.call(el,nextVal);usedNativeSetter=true}}catch(_){usedNativeSetter=false}}if(!usedNativeSetter){if(typeof el.setRangeText===
"function"){el.setRangeText(replacement,start,end,"end")}else{el.value=nextVal}}if(typeof el.setSelectionRange==="function"){try{el.setSelectionRange(
nextCaret,nextCaret)}catch(_){el.selectionStart=nextCaret;el.selectionEnd=nextCaret}}else{el.selectionStart=nextCaret;el.selectionEnd=nextCaret}
dispatchInputEvent(el,replacement,"insertReplacementText");return el.value===nextVal}finally{isProgrammaticEdit=false}}function replaceContentEditableText(root,wordRange,replacement){
if(!canReplaceRange(root,wordRange))return false;if(!isTargetFocused({kind:"contenteditable",el:root})){root.focus({preventScroll:true})}const sel=getSelectionForNode(
root);if(!sel)return false;isProgrammaticEdit=true;try{const beforeSnapshot=root.textContent;const stripZeroWidth=s=>String(s||"").replace(/[\u200B-\u200D\uFEFF]/g,
"");const beforeNorm=stripZeroWidth(beforeSnapshot);const rangeNorm=stripZeroWidth(wordRange.toString());const replNorm=stripZeroWidth(replacement);
if(root.classList?.contains("ql-editor")&&!wordRange.collapsed&&typeof StaticRange==="function"&&typeof InputEvent==="function"){const{startContainer,
startOffset,endContainer,endOffset}=wordRange;const range=new StaticRange({startContainer,startOffset,endContainer,endOffset});const event=new InputEvent(
"beforeinput",{bubbles:true,cancelable:true,composed:true,inputType:"insertReplacementText",data:replacement,targetRanges:[range]});if(event.
getTargetRanges?.().length){const allowed=root.dispatchEvent(event);if(!allowed||root.textContent!==beforeSnapshot){return root.textContent!==
beforeSnapshot}}}sel.removeAllRanges();sel.addRange(wordRange);let executed=false;if(typeof document.execCommand==="function"){try{executed=
document.execCommand("insertText",false,replacement)}catch(_){executed=false}}const afterExecNorm=stripZeroWidth(root.textContent);if(executed&&
afterExecNorm===beforeNorm&&rangeNorm!==replNorm){executed=false}let editorHandledItself=!executed&&afterExecNorm!==beforeNorm;if(!executed&&
!editorHandledItself&&typeof InputEvent==="function"){const tryDispatchBeforeInput=inputType=>{try{const biEv=new InputEvent("beforeinput",{
bubbles:true,cancelable:true,inputType,data:replacement});try{Object.defineProperty(biEv,"getTargetRanges",{value:()=>[wordRange],configurable:true})}catch(_){}
const notCanceled=root.dispatchEvent(biEv);if(!notCanceled||stripZeroWidth(root.textContent)!==beforeNorm){return true}}catch(_){}return false};
editorHandledItself=tryDispatchBeforeInput("insertReplacementText")||tryDispatchBeforeInput("insertText")}if(!executed&&!editorHandledItself&&
typeof ClipboardEvent==="function"&&typeof DataTransfer==="function"){try{const dt=new DataTransfer;dt.setData("text/plain",replacement);const pasteEv=new ClipboardEvent(
"paste",{bubbles:true,cancelable:true,clipboardData:dt});const notCanceled=root.dispatchEvent(pasteEv);if(!notCanceled||stripZeroWidth(root.
textContent)!==beforeNorm){editorHandledItself=true}}catch(_){}}if(!executed&&!editorHandledItself){wordRange.deleteContents();const textNode=document.
createTextNode(replacement);wordRange.insertNode(textNode);wordRange.setStartAfter(textNode);wordRange.collapse(true);sel.removeAllRanges();
sel.addRange(wordRange);dispatchInputEvent(root,replacement,"insertText")}else if(sel.rangeCount>0&&!sel.isCollapsed&&typeof sel.collapseToEnd===
"function"){sel.collapseToEnd()}}finally{isProgrammaticEdit=false}return true}const protectedLabels=new Map;let protectedSlotSequence=0;let protectedRevision=0;
let protectedSelectionIndex=-1;let protectedAltExpanded=false;let protectedAltTimer=null;let privateDisplayFrame=null;let privateDisplayPort=null;
let privateDisplayUrl="";let privateDisplayReady=false;let privateDisplayPainted=-1;let protectedPaintSerial=0;let paintedProtectedSerial=-1;
let privateDisplayHasLabels=false;let pendingProtectedSlots=new Set;let paintedProtectedSlots=new Set;const privateRowIndex=new WeakMap;const privateAction=new WeakMap;
let protectedMeasureContext=null;function markProtectedRevision(){protectedRevision+=1;hideProtectedDisplayImmediately();if(popupEl)popupEl.
setAttribute("data-t9-privacy-revision",String(protectedRevision))}function hideProtectedDisplayImmediately(){if(privateDisplayFrame)privateDisplayFrame.
style.visibility="hidden";privateDisplayPainted=-1;paintedProtectedSerial=-1;paintedProtectedSlots.clear();if(popupEl)popupEl.setAttribute("\
data-t9-privacy-ready","false")}function resetProtectedDisplay(){hideProtectedDisplayImmediately();if(privateDisplayPort)privateDisplayPort.
close();if(privateDisplayFrame&&privateDisplayFrame.parentNode)privateDisplayFrame.parentNode.removeChild(privateDisplayFrame);privateDisplayPort=
null;privateDisplayFrame=null;privateDisplayReady=false;privateDisplayHasLabels=false;protectedLabels.clear();markProtectedRevision()}function mountProtectedDisplay(){
if(!chrome.runtime||typeof chrome.runtime.getURL!=="function"||typeof MessageChannel!=="function")return;const url=chrome.runtime.getURL("pr\
ivacy-display.html");const origin=/^(?:chrome-extension|moz-extension):\/\/[^/]+(?=\/)/i.exec(url)?.[0];if(!origin)return;const frame=document.
createElement("iframe");frame.className="t9-private-display";frame.setAttribute("aria-label","Защищённое отображение Т9");
frame.setAttribute("tabindex","-1");frame.setAttribute("sandbox","allow-scripts allow-same-origin");frame.style.cssText="position:fixed;top:\
0;left:0;width:100vw;height:100vh;max-width:none;max-height:none;display:block;visibility:hidden;background:transparent;border:0;margin:0;pa\
dding:0;pointer-events:none;z-index:2147483647;";privateDisplayFrame=frame;privateDisplayUrl=url;frame.addEventListener("load",event=>{if(event.
isTrusted===false||frame!==privateDisplayFrame)return;if(privateDisplayPort)privateDisplayPort.close();privateDisplayPort=null;privateDisplayReady=
false;hideProtectedDisplayImmediately();if(!protectedFrameIntact()||!frame.contentWindow)return;try{const channel=new MessageChannel;privateDisplayPort=
channel.port1;channel.port1.onmessage=({data})=>{if(privateDisplayPort!==channel.port1||frame!==privateDisplayFrame||!data)return;if(data.kind===
"ready"){privateDisplayReady=true;paintProtectedDisplay()}else if(data.kind==="painted"&&data.revision===protectedRevision&&privateDisplayReady){
if(data.serial!==protectedPaintSerial||!protectedFrameIntact())return;privateDisplayPainted=data.revision;paintedProtectedSerial=data.serial;
paintedProtectedSlots=new Set(pendingProtectedSlots);if(popupEl)popupEl.setAttribute("data-t9-privacy-ready",privateDisplayHasLabels?"true":
"false");frame.style.visibility=privateDisplayHasLabels?"visible":"hidden"}};channel.port1.start();frame.contentWindow.postMessage({kind:"t9\
-protected-view-bind"},origin,[channel.port2])}catch(_){privateDisplayReady=false;hideProtectedDisplayImmediately()}});frame.setAttribute("s\
rc",url);shadowRoot.appendChild(frame)}function protectedFrameIntact(){const frame=privateDisplayFrame;return Boolean(frame&&frame.isConnected&&
frame.parentNode===shadowRoot&&frame.getAttribute("src")===privateDisplayUrl&&frame.getAttribute("srcdoc")===null&&frame.getAttribute("sandb\
ox")==="allow-scripts allow-same-origin")}function protectedSuggestionViewReady(index=selectedIndex){const row=listEl&&Array.from(listEl.children||
[]).find(el=>privateRowIndex.get(el)===index);const container=suggestions.length?row:emojiOnlyLabelEl;return Boolean(container&&protectedViewReady(
container))}function protectedViewReady(container=null){if(!privateDisplayReady||privateDisplayPainted!==protectedRevision||paintedProtectedSerial!==
protectedPaintSerial||!privateDisplayHasLabels||!protectedFrameIntact()||privateDisplayFrame.style.visibility!=="visible")return false;const box=privateDisplayFrame.
getBoundingClientRect();if(!box||box.width<=0||box.height<=0)return false;if(container&&!Array.from(protectedLabels).some(([el,record])=>(el===
container||container.contains(el))&&paintedProtectedSlots.has(record.slot)))return false;const style=window.getComputedStyle(privateDisplayFrame);
return style.display!=="none"&&style.visibility!=="hidden"&&style.opacity!=="0"}function clearProtectedLabelsWithin(container){if(!container)
return;let changed=false;for(const[el]of protectedLabels){if(el!==container&&!(container.contains&&container.contains(el)))continue;protectedLabels.
delete(el);el.textContent="";el.removeAttribute("data-t9-private-slot");el.removeAttribute("data-t9-private-multiline");el.classList.remove(
"t9-private-slot");if(el.style)el.style.width="";changed=true}if(changed)markProtectedRevision()}function setProtectedText(el,value,multiline=false){
if(!el)return;const text=String(value||"").slice(0,1e4);const previous=protectedLabels.get(el);if(previous&&previous.text===text&&previous.multiline===
multiline)return;const slot=previous?previous.slot:++protectedSlotSequence;protectedLabels.set(el,{slot,text,multiline});el.setAttribute("da\
ta-t9-private-slot",String(slot));if(multiline)el.setAttribute("data-t9-private-multiline","true");el.classList.add("t9-private-slot");el.textContent=
" ";markProtectedRevision()}function clearMirrorText(){if(!mirrorEl)return;if(mirrorTextNode&&mirrorTextNode.parentNode===mirrorEl){mirrorTextNode.
nodeValue="";if(mirrorMarkerEl)mirrorMarkerEl.textContent=""}else{mirrorEl.textContent="";if(mirrorMarkerEl){mirrorMarkerEl.textContent="";mirrorEl.
appendChild(mirrorMarkerEl)}}}function labelTypography(el){const css=window.getComputedStyle(el);const size=Math.max(4,Math.min(100,parseFloat(
css.fontSize)||Number(settings.popupFontSize)||13));const mono=String(css.fontFamily||"").toLowerCase().split(",").some(f=>f.trim()==="monos\
pace");const weight=/^(?:[1-9]00|normal|bold)$/.test(css.fontWeight)?css.fontWeight:"400";return{fontFamily:mono?"monospace":"sans-serif",fontSize:size,
fontWeight:weight,fontStyle:["italic","oblique"].includes(css.fontStyle)?css.fontStyle:"normal",lineHeight:parseFloat(css.lineHeight)||size*
1.35,letterSpacing:parseFloat(css.letterSpacing)||0,wordSpacing:parseFloat(css.wordSpacing)||0,direction:css.direction||"ltr",textAlign:css.
textAlign||"left",color:css.color||"#1e293b",css}}function textWidth(text,typography){if(!protectedMeasureContext){const canvas=document.createElement(
"canvas");if(typeof canvas.getContext==="function")protectedMeasureContext=canvas.getContext("2d")}let measured=Array.from(text).length*typography.
fontSize*.58;if(protectedMeasureContext){protectedMeasureContext.font=`${typography.fontStyle} ${typography.fontWeight} ${typography.fontSize}\
px ${typography.fontFamily}`;measured=protectedMeasureContext.measureText(text).width}return Math.max(0,measured+Array.from(text).length*typography.
letterSpacing+(text.match(/ /g)||[]).length*typography.wordSpacing)}function protectedArrow(el){return popupEl&&popupEl.getAttribute("data-l\
ayout")==="ghost"&&popupEl.getAttribute("data-ghost-mode")==="chip"&&(el.classList.contains("t9-autocorrect-word")||el.classList.contains("t\
9-replace-word"))}function measureProtectedLabels(){for(const[el,record]of protectedLabels){if(!el.isConnected)continue;const typography=labelTypography(
el);if(record.multiline){const available=Math.max(60,el.clientWidth-(parseFloat(typography.css.paddingLeft)||0)-(parseFloat(typography.css.paddingRight)||
0)||300);const rows=record.text.split("\n").reduce((n,line)=>n+Math.max(1,Math.ceil(textWidth(line,typography)/available)),0);el.textContent=
" \n".repeat(Math.min(rows,500)-1)+" "}else{const width=2*Math.ceil((textWidth(record.text,typography)+(protectedArrow(el)?textWidth("→ ",
typography):0))/2);el.style.width=`${Math.max(1,width)}px`}}}function labelIsOpen(el){if(popupEl&&(el===popupEl||popupEl.contains(el)))return popupEl.
classList.contains("is-open");if(toastEl&&(el===toastEl||toastEl.contains(el)))return toastEl.classList.contains("is-visible");if(punctPreviewEl&&
(el===punctPreviewEl||punctPreviewEl.contains(el)))return punctPreviewEl.classList.contains("is-open");return false}function paintProtectedDisplay(){
if(!privateDisplayReady||!privateDisplayPort||!protectedFrameIntact())return;const labels=[];for(const[el,record]of protectedLabels){if(!el.
isConnected||!record.text||!labelIsOpen(el)||el.hidden)continue;const rect=el.getBoundingClientRect();if(!rect||rect.width<=0||rect.height<=
0)continue;const typography=labelTypography(el);let clipLeft=Math.max(0,rect.left),clipTop=Math.max(0,rect.top);let clipRight=Math.min(window.
innerWidth,rect.right??rect.left+rect.width),clipBottom=Math.min(window.innerHeight,rect.bottom??rect.top+rect.height);let opacity=1;let visible=true;
for(let node=el;node&&node!==hostEl;node=node.parentElement){const css=node===el?typography.css:window.getComputedStyle(node);if(node.hidden||
css.display==="none"||css.visibility==="hidden"){visible=false;break}const waitingPopup=node===popupEl&&popupEl.getAttribute("data-t9-privac\
y-ready")==="false";if(!waitingPopup&&css.opacity!==void 0&&css.opacity!=="")opacity*=Number(css.opacity)||0;if(node!==el&&(css.overflowX&&css.
overflowX!=="visible"||css.overflowY&&css.overflowY!=="visible")){const box=node.getBoundingClientRect();if(css.overflowX&&css.overflowX!=="\
visible"){clipLeft=Math.max(clipLeft,box.left);clipRight=Math.min(clipRight,box.right)}if(css.overflowY&&css.overflowY!=="visible"){clipTop=
Math.max(clipTop,box.top);clipBottom=Math.min(clipBottom,box.bottom)}}}if(!visible||clipRight<=clipLeft||clipBottom<=clipTop||opacity<=.001)
continue;const sx=el.offsetWidth?rect.width/el.offsetWidth:1;const sy=el.offsetHeight?rect.height/el.offsetHeight:1;let left=rect.left,top=rect.
top,width=rect.width,height=rect.height;if(record.multiline){const pL=parseFloat(typography.css.paddingLeft)||0,pR=parseFloat(typography.css.
paddingRight)||0;const pT=parseFloat(typography.css.paddingTop)||0;left+=pL*sx;top+=(pT-(el.scrollTop||0))*sy;width=Math.max(1,width-(pL+pR)*
sx);height=Math.max(height,(el.scrollHeight||rect.height)*sy)}labels.push({slot:record.slot,text:record.text,left,top,width,height,clipLeft,
clipTop,clipWidth:clipRight-clipLeft,clipHeight:clipBottom-clipTop,fontFamily:typography.fontFamily,fontSize:typography.fontSize*sy,fontWeight:typography.
fontWeight,fontStyle:typography.fontStyle,lineHeight:typography.lineHeight*sy,letterSpacing:typography.letterSpacing*sx,wordSpacing:typography.
wordSpacing*sx,color:typography.color,direction:typography.direction,textAlign:typography.textAlign,opacity,multiline:record.multiline,arrow:protectedArrow(
el)})}privateDisplayHasLabels=labels.length>0;pendingProtectedSlots=new Set(labels.map(label=>label.slot));if(!privateDisplayHasLabels)privateDisplayFrame.
style.visibility="hidden";try{const serial=++protectedPaintSerial;privateDisplayPort.postMessage({kind:"paint",revision:protectedRevision,serial,
labels,announcement:isOpen&&suggestions[selectedIndex]?suggestions[selectedIndex]:""})}catch(_){privateDisplayReady=false;hideProtectedDisplayImmediately()}}
function ensurePopup(){if(popupEl&&hostEl&&hostEl.isConnected){return true}const mountRoot=document.documentElement||document.body;if(!mountRoot){
return false}resetProtectedDisplay();hostEl=document.createElement("div");{hostEl.id=HOST_ID;hostEl.style.cssText="position: fixed !importan\
t;top: 0 !important;left: 0 !important;width: 0 !important;height: 0 !important;overflow: visible !important;z-index: 2147483647 !important;\
pointer-events: none !important;margin: 0 !important;padding: 0 !important;border: 0 !important;";mountRoot.appendChild(hostEl)}shadowRoot=hostEl.
attachShadow({mode:"open"});shadowRoot.textContent="";const style=document.createElement("style");style.textContent=`
      :host {
        all: initial;
      }
      *, *::before, *::after {
        box-sizing: border-box;
      }
      .t9-mirror {
        position: fixed;
        top: -9999px;
        left: -9999px;
        visibility: hidden;
        pointer-events: none;
        overflow: hidden;
        border-style: solid;
      }
      .t9-private-slot { display: inline-block; vertical-align: baseline; white-space: pre; }
      .t9-private-slot[data-t9-private-multiline="true"] { display: block; white-space: pre-wrap; }
      .t9-private-slot::before { content: none !important; }
      .t9-popup[data-t9-privacy-ready="false"] { opacity: 0 !important; pointer-events: none !important; }
      .t9-popup, .t9-popup.is-open, .t9-punct-preview, .t9-punct-preview.is-open, .t9-toast, .t9-toast.is-visible { transition: none !import\
ant; }
      .t9-popup {
        --t9-bg: rgba(255, 255, 255, 0.9);
        --t9-text: #0f172a;
        --t9-muted: #64748b;
        --t9-border: rgba(15, 23, 42, 0.11);
        --t9-shadow: 0 12px 32px rgba(15, 23, 42, 0.14), 0 2px 8px rgba(15, 23, 42, 0.06);
        --t9-item-text: #1e293b;
        --t9-hover-bg: rgba(15, 23, 42, 0.05);
        --t9-active-bg: rgba(37, 99, 235, 0.11);
        --t9-active-text: #1d4ed8;
        --t9-auto-bg: rgba(16, 185, 129, 0.12);
        --t9-auto-active-bg: rgba(16, 185, 129, 0.22);
        --t9-auto-text: #065f46;
        --t9-auto-border: #10b981;
        --t9-badge-bg: rgba(29, 78, 216, 0.09);
        --t9-badge-border: rgba(29, 78, 216, 0.26);
        --t9-badge-text: #1d4ed8;
        --t9-key-bg: rgba(15, 23, 42, 0.06);
        --t9-key-text: #64748b;
        --t9-emoji-bg: rgba(248, 250, 252, 0.85);
        --t9-emoji-hover: rgba(226, 232, 240, 0.9);
        --t9-footer-border: rgba(15, 23, 42, 0.08);
        --t9-latency: #0f766e;
        --t9-font-size: 13px;
        --t9-radius: 12px;
        --t9-backdrop: blur(14px) saturate(160%);
        --t9-item-pad: 5px 8px;

        position: fixed;
        top: 0;
        left: 0;
        min-width: 244px;
        max-width: 340px;
        padding: 5px;
        border-radius: var(--t9-radius);
        background: var(--t9-bg);
        color: var(--t9-text);
        border: 1px solid var(--t9-border);
        box-shadow: var(--t9-shadow);
        backdrop-filter: var(--t9-backdrop);
        -webkit-backdrop-filter: var(--t9-backdrop);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: var(--t9-font-size);
        line-height: 1.35;
        pointer-events: none;
        user-select: none;
        visibility: hidden;
        opacity: 0;
        transform: translateY(-4px) scale(0.985);
        transition: opacity 120ms ease, transform 120ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 120ms;
      }
      .t9-popup[data-density="compact"] {
        --t9-item-pad: 3px 6px;
        padding: 4px;
      }
      .t9-popup[data-density="large"] {
        --t9-item-pad: 7px 11px;
        padding: 6px;
      }
      .t9-popup[data-layout="horizontal"] {
        min-width: 180px;
        max-width: 560px;
      }
      .t9-popup[data-layout="horizontal"] .t9-list {
        flex-direction: row;
        flex-wrap: wrap;
        gap: 4px;
      }
      .t9-popup[data-layout="horizontal"] .t9-item {
        border-left-width: 1px;
        border: 1px solid transparent;
      }
      .t9-popup[data-layout="horizontal"] .t9-item.is-autocorrect {
        border-color: var(--t9-auto-border);
      }
      .t9-popup[data-layout="horizontal"] .t9-item .t9-badge {
        display: none;
      }
      .t9-popup[data-layout="horizontal"] .t9-item.is-autocorrect .t9-badge {
        display: inline-block;
      }
      .t9-popup[data-layout="ghost"] {
        background: transparent;
        border: none;
        box-shadow: none;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
        padding: 0;
        min-width: 0;
        max-width: none;
        transform: none;
        transition: none;
      }
      .t9-popup[data-layout="ghost"].is-open {
        transform: none;
        transition: none;
      }
      .t9-popup[data-layout="ghost"] .t9-footer,
      .t9-popup[data-layout="ghost"] .t9-item:not(.is-active),
      .t9-popup[data-layout="ghost"] .t9-num {
        display: none;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-main {
        align-items: baseline;
        gap: 4px;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-list {
        gap: 0;
        flex: 0 1 auto;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item.is-active {
        background: transparent !important;
        border: none !important;
        padding: 0 !important;
        gap: 6px;
        align-items: baseline;
        color: var(--t9-ghost-color, var(--t9-muted));
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item-left {
        gap: 0;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-prefix {
        display: none;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-word,
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-rest,
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-rest-tail {
        font-family: var(--t9-ghost-font, inherit);
        font-size: var(--t9-ghost-size, var(--t9-font-size));
        font-weight: var(--t9-ghost-weight, 400);
        font-style: var(--t9-ghost-style, normal);
        letter-spacing: var(--t9-ghost-spacing, normal);
        line-height: var(--t9-ghost-lh, 1.35);
        color: var(--t9-ghost-color, var(--t9-muted));
        opacity: 0.44;
        white-space: pre;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-rest-tail {
        opacity: 0.27;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item-right {
        gap: 2px;
      }
      .t9-popup[data-ghost-mode="inline"][data-narrow="true"] .t9-item-right {
        display: none;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-badge {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: 10px;
        padding: 1px 5px;
        border-radius: 5px;
        opacity: 0.58;
        line-height: 1.25;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item-ignore {
        opacity: 0;
        width: 0;
        height: 16px;
        padding: 0;
        margin: 0;
        overflow: hidden;
        transition: opacity 90ms ease, width 90ms ease;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-item.is-active:hover .t9-item-ignore {
        opacity: 0.78;
        width: 18px;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="inline"] .t9-emoji-btn {
        padding: 2px 6px;
        min-width: 0;
        border-radius: 7px;
        opacity: 0.78;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] {
        background: var(--t9-ghost-chip-bg, rgba(255, 255, 255, 0.7));
        backdrop-filter: var(--t9-backdrop);
        -webkit-backdrop-filter: var(--t9-backdrop);
        border: 1px solid var(--t9-border);
        border-radius: 999px;
        padding: 3px 10px;
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-main {
        align-items: center;
        gap: 6px;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item.is-active {
        background: transparent !important;
        border: none !important;
        padding: 0 !important;
        gap: 6px;
        color: var(--t9-text);
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item.is-active.is-autocorrect .t9-autocorrect-word::before {
        content: "→ ";
        opacity: 0.65;
      }
      .t9-replace-word {
        font-weight: 600;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item.is-active .t9-replace-word::before {
        content: "→ ";
        opacity: 0.6;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-badge {
        font-size: 10px;
        padding: 1px 6px;
        opacity: 0.85;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item-ignore {
        opacity: 0.45;
      }
      .t9-popup[data-layout="ghost"][data-ghost-mode="chip"] .t9-item.is-active:hover .t9-item-ignore {
        opacity: 1;
      }
      .t9-popup[data-placement="top"] {
        transform: translateY(4px) scale(0.985);
      }
      .t9-popup.is-measuring {
        visibility: hidden;
        opacity: 0;
        transition: none !important;
      }
      .t9-popup.is-open {
        visibility: visible;
        opacity: 1;
        pointer-events: auto;
        transform: translateY(0) scale(1);
        transition: opacity 120ms ease, transform 120ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 0s;
      }
      .t9-main {
        display: flex;
        align-items: stretch;
        gap: 5px;
      }
      .t9-list {
        list-style: none;
        margin: 0;
        padding: 0;
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .t9-emoji-only {
        flex: 1;
        display: flex;
        align-items: center;
        padding: 4px 8px;
        font-size: 12px;
        color: var(--t9-muted);
      }
      .t9-emoji-only[hidden] {
        display: none;
      }
      .t9-emoji-btn {
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        min-width: 46px;
        padding: 4px 7px;
        border-radius: 9px;
        border: 1px solid var(--t9-border);
        background: var(--t9-emoji-bg);
        color: var(--t9-text);
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 90ms ease, transform 90ms ease;
      }
      .t9-emoji-btn:hover {
        background: var(--t9-emoji-hover);
        transform: translateY(-1px);
      }
      .t9-emoji-btn[hidden] {
        display: none;
      }
      .t9-emoji-char {
        font-size: 18px;
        line-height: 1.1;
      }
      .t9-emoji-key {
        font-size: 9px;
        font-weight: 600;
        color: var(--t9-muted);
        line-height: 1;
      }
      .t9-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: var(--t9-item-pad);
        border-radius: calc(var(--t9-radius) - 4px);
        cursor: pointer;
        color: var(--t9-item-text);
        border-left: 3px solid transparent;
        transition: background-color 80ms ease;
      }
      .t9-item:hover {
        background: var(--t9-hover-bg);
      }
      .t9-item.is-active {
        background: var(--t9-active-bg);
        color: var(--t9-active-text);
      }
      .t9-item.is-autocorrect {
        background: var(--t9-auto-bg);
        color: var(--t9-auto-text);
        border-left-color: var(--t9-auto-border);
      }
      .t9-item.is-autocorrect.is-active {
        background: var(--t9-auto-active-bg);
        border-left-color: var(--t9-auto-border);
      }
      .t9-item-left {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        overflow: hidden;
      }
      .t9-num {
        flex-shrink: 0;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 4px;
        background: var(--t9-key-bg);
        color: var(--t9-key-text);
        font-size: 10px;
        font-weight: 700;
        line-height: 16px;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
      .t9-num[hidden] {
        display: none;
      }
      .t9-word {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .t9-prefix {
        font-weight: 700;
      }
      .t9-rest {
        font-weight: 400;
      }
      .t9-autocorrect-word {
        font-weight: 700;
      }
      .t9-item-right {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .t9-badge {
        flex-shrink: 0;
        font-size: 10px;
        font-weight: 600;
        line-height: 1;
        padding: 2px 5px;
        border-radius: 4px;
        border: 1px solid var(--t9-badge-border);
        background: var(--t9-badge-bg);
        color: var(--t9-badge-text);
        opacity: 0;
      }
      .t9-item.is-active .t9-badge {
        opacity: 1;
      }
      .t9-item.is-autocorrect .t9-badge {
        opacity: 1;
        border-color: rgba(5, 150, 105, 0.35);
        background: rgba(16, 185, 129, 0.14);
        color: var(--t9-auto-text);
      }
      .t9-item-ignore {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--t9-muted);
        font-family: inherit;
        font-size: 13px;
        line-height: 1;
        width: 18px;
        height: 18px;
        padding: 0;
        border-radius: 4px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        opacity: 0;
        transition: opacity 90ms ease, background 90ms ease, color 90ms ease;
      }
      .t9-item:hover .t9-item-ignore,
      .t9-item.is-active .t9-item-ignore {
        opacity: 0.72;
      }
      .t9-item-ignore:hover {
        opacity: 1 !important;
        background: rgba(239, 68, 68, 0.14);
        color: #ef4444;
      }
      .t9-footer {
        margin-top: 4px;
        padding: 4px 8px 1px;
        border-top: 1px solid var(--t9-footer-border);
        font-size: 10.5px;
        color: var(--t9-muted);
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .t9-latency {
        flex-shrink: 0;
        font-variant-numeric: tabular-nums;
        color: var(--t9-latency);
        font-weight: 600;
      }
      .t9-toast {
        --toast-bg: rgba(255, 255, 255, 0.9);
        --toast-text: #0f172a;
        --toast-muted: #64748b;
        --toast-border: rgba(16, 185, 129, 0.35);
        --toast-dot: #10b981;
        position: fixed;
        top: 0;
        left: 0;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        background: var(--toast-bg);
        color: var(--toast-text);
        border: 1px solid var(--toast-border);
        box-shadow: 0 8px 20px rgba(15, 23, 42, 0.12);
        backdrop-filter: var(--t9-backdrop, blur(12px) saturate(150%));
        -webkit-backdrop-filter: var(--t9-backdrop, blur(12px) saturate(150%));
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: 11px;
        font-weight: 500;
        line-height: 1.25;
        white-space: nowrap;
        pointer-events: none;
        user-select: none;
        visibility: hidden;
        opacity: 0;
        transform: translateY(3px) scale(0.97);
        transition: opacity 140ms ease, transform 140ms ease, visibility 0s linear 140ms;
      }
      .t9-toast.is-visible {
        visibility: visible;
        opacity: 1;
        transform: translateY(0) scale(1);
        transition: opacity 140ms ease, transform 140ms ease, visibility 0s linear 0s;
      }
      .t9-toast.is-interactive.is-visible {
        pointer-events: auto;
      }
      .t9-toast-undo {
        appearance: none;
        border: 1px solid var(--toast-border);
        background: rgba(16, 185, 129, 0.12);
        color: var(--toast-text);
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1;
        padding: 3px 7px;
        margin-left: 2px;
        border-radius: 999px;
        cursor: pointer;
        transition: background 100ms ease, border-color 100ms ease;
      }
      .t9-toast-undo:hover {
        background: rgba(16, 185, 129, 0.24);
      }
      .t9-toast-undo[hidden] {
        display: none;
      }
      .t9-toast-never {
        appearance: none;
        border: 1px solid rgba(100, 116, 139, 0.34);
        background: rgba(100, 116, 139, 0.10);
        color: var(--toast-text);
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1;
        padding: 3px 7px;
        margin-left: 2px;
        border-radius: 999px;
        cursor: pointer;
        transition: background 100ms ease, border-color 100ms ease;
      }
      .t9-toast-never:hover {
        background: rgba(239, 68, 68, 0.16);
        border-color: rgba(239, 68, 68, 0.45);
      }
      .t9-toast-never[hidden] {
        display: none;
      }
      .t9-toast-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--toast-dot);
        flex-shrink: 0;
      }
      .t9-popup[data-theme="dark"] {
        --t9-bg: rgba(24, 33, 49, 0.88);
        --t9-text: #f1f5f9;
        --t9-muted: #94a3b8;
        --t9-border: rgba(148, 163, 184, 0.22);
        --t9-shadow: 0 14px 36px rgba(0, 0, 0, 0.48), 0 2px 10px rgba(0, 0, 0, 0.28);
        --t9-item-text: #e2e8f0;
        --t9-hover-bg: rgba(148, 163, 184, 0.14);
        --t9-active-bg: rgba(59, 130, 246, 0.24);
        --t9-active-text: #93c5fd;
        --t9-auto-bg: rgba(16, 185, 129, 0.18);
        --t9-auto-active-bg: rgba(16, 185, 129, 0.3);
        --t9-auto-text: #6ee7b7;
        --t9-badge-bg: rgba(59, 130, 246, 0.2);
        --t9-badge-border: rgba(147, 197, 253, 0.35);
        --t9-badge-text: #bfdbfe;
        --t9-key-bg: rgba(148, 163, 184, 0.16);
        --t9-key-text: #cbd5e1;
        --t9-emoji-bg: rgba(148, 163, 184, 0.14);
        --t9-emoji-hover: rgba(148, 163, 184, 0.24);
        --t9-footer-border: rgba(148, 163, 184, 0.18);
        --t9-latency: #5eead4;
      }
      .t9-toast[data-theme="dark"] {
        --toast-bg: rgba(24, 33, 49, 0.92);
        --toast-text: #f1f5f9;
        --toast-muted: #94a3b8;
        --toast-border: rgba(52, 211, 153, 0.4);
        --toast-dot: #34d399;
      }
      .t9-sel-toolbar {
        --t9-sel-bg: rgba(255, 255, 255, 0.94);
        --t9-sel-text: #0f172a;
        --t9-sel-border: rgba(15, 23, 42, 0.14);
        --t9-sel-hover: rgba(37, 99, 235, 0.12);
        --t9-sel-accent: #2563eb;
        --t9-sel-divider: rgba(15, 23, 42, 0.1);
        position: fixed;
        top: 0;
        left: 0;
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 3px;
        border-radius: 10px;
        background: var(--t9-sel-bg);
        color: var(--t9-sel-text);
        border: 1px solid var(--t9-sel-border);
        box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08);
        backdrop-filter: var(--t9-backdrop, blur(14px) saturate(160%));
        -webkit-backdrop-filter: var(--t9-backdrop, blur(14px) saturate(160%));
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: 11.5px;
        font-weight: 500;
        line-height: 1.2;
        pointer-events: none;
        user-select: none;
        visibility: hidden;
        opacity: 0;
        transform: translateY(4px) scale(0.97);
        transition: opacity 110ms ease, transform 110ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 110ms;
      }
      .t9-sel-toolbar.is-open {
        visibility: visible;
        opacity: 1;
        transform: translateY(0) scale(1);
        pointer-events: auto;
        transition: opacity 110ms ease, transform 110ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 0s;
      }
      .t9-sel-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--t9-sel-text);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 500;
        padding: 4px 8px;
        border-radius: 7px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 90ms ease, color 90ms ease;
      }
      .t9-sel-btn:hover {
        background: var(--t9-sel-hover);
        color: var(--t9-sel-accent);
      }
      .t9-sel-btn + .t9-sel-btn {
        position: relative;
      }
      .t9-punct-preview {
        --t9-sel-bg: rgba(255, 255, 255, 0.94);
        --t9-sel-text: #0f172a;
        --t9-sel-border: rgba(15, 23, 42, 0.14);
        --t9-sel-hover: rgba(37, 99, 235, 0.12);
        --t9-sel-accent: #2563eb;
        --t9-sel-divider: rgba(15, 23, 42, 0.1);
        position: fixed;
        top: 0;
        left: 0;
        z-index: 2147483646;
        display: flex;
        flex-direction: column;
        gap: 6px;
        width: min(340px, calc(100vw - 16px));
        max-height: min(260px, calc(100vh - 16px));
        padding: 9px 10px;
        border-radius: 11px;
        background: var(--t9-sel-bg);
        color: var(--t9-sel-text);
        border: 1px solid var(--t9-sel-border);
        box-shadow: 0 14px 34px rgba(15, 23, 42, 0.22), 0 2px 7px rgba(15, 23, 42, 0.1);
        backdrop-filter: var(--t9-backdrop, blur(14px) saturate(160%));
        -webkit-backdrop-filter: var(--t9-backdrop, blur(14px) saturate(160%));
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        font-size: 11.5px;
        line-height: 1.35;
        pointer-events: none;
        user-select: none;
        visibility: hidden;
        opacity: 0;
        transform: translateY(4px) scale(0.98);
        transition: opacity 110ms ease, transform 110ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 110ms;
      }
      .t9-punct-preview.is-open {
        visibility: visible;
        opacity: 1;
        transform: translateY(0) scale(1);
        pointer-events: auto;
        transition: opacity 110ms ease, transform 110ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s linear 0s;
      }
      .t9-punct-title {
        font-weight: 600;
        font-size: 12px;
      }
      .t9-punct-text {
        white-space: pre-wrap;
        word-break: break-word;
        overflow: auto;
        max-height: 96px;
        padding: 6px 7px;
        border-radius: 7px;
        border: 1px solid var(--t9-sel-divider);
        background: rgba(148, 163, 184, 0.1);
        user-select: text;
      }
      .t9-punct-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
        overflow: auto;
        max-height: 72px;
        font-size: 11px;
        opacity: 0.85;
      }
      .t9-punct-item {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .t9-punct-actions {
        display: flex;
        justify-content: flex-end;
        gap: 6px;
      }
      .t9-punct-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--t9-sel-text);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        padding: 5px 10px;
        border-radius: 7px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 90ms ease, color 90ms ease;
      }
      .t9-punct-btn:hover {
        background: var(--t9-sel-hover);
        color: var(--t9-sel-accent);
      }
      .t9-punct-btn[data-preview-action="accept"] {
        color: var(--t9-sel-accent);
        background: rgba(37, 99, 235, 0.1);
      }
      .t9-sel-toolbar[data-theme="dark"] {
        --t9-sel-bg: rgba(24, 33, 49, 0.94);
        --t9-sel-text: #f1f5f9;
        --t9-sel-border: rgba(148, 163, 184, 0.24);
        --t9-sel-divider: rgba(148, 163, 184, 0.18);
      }
      .t9-punct-preview[data-theme="dark"] {
        --t9-sel-bg: rgba(24, 33, 49, 0.94);
        --t9-sel-text: #f1f5f9;
        --t9-sel-border: rgba(148, 163, 184, 0.24);
        --t9-sel-divider: rgba(148, 163, 184, 0.18);
      }
      @media (prefers-color-scheme: dark) {
        .t9-popup[data-theme="auto"] {
          --t9-bg: rgba(24, 33, 49, 0.88);
          --t9-text: #f1f5f9;
          --t9-muted: #94a3b8;
          --t9-border: rgba(148, 163, 184, 0.22);
          --t9-shadow: 0 14px 36px rgba(0, 0, 0, 0.48), 0 2px 10px rgba(0, 0, 0, 0.28);
          --t9-item-text: #e2e8f0;
          --t9-hover-bg: rgba(148, 163, 184, 0.14);
          --t9-active-bg: rgba(59, 130, 246, 0.24);
          --t9-active-text: #93c5fd;
          --t9-auto-bg: rgba(16, 185, 129, 0.18);
          --t9-auto-active-bg: rgba(16, 185, 129, 0.3);
          --t9-auto-text: #6ee7b7;
          --t9-badge-bg: rgba(59, 130, 246, 0.2);
          --t9-badge-border: rgba(147, 197, 253, 0.35);
          --t9-badge-text: #bfdbfe;
          --t9-key-bg: rgba(148, 163, 184, 0.16);
          --t9-key-text: #cbd5e1;
          --t9-emoji-bg: rgba(148, 163, 184, 0.14);
          --t9-emoji-hover: rgba(148, 163, 184, 0.24);
          --t9-footer-border: rgba(148, 163, 184, 0.18);
          --t9-latency: #5eead4;
        }
        .t9-toast[data-theme="auto"] {
          --toast-bg: rgba(24, 33, 49, 0.92);
          --toast-text: #f1f5f9;
          --toast-muted: #94a3b8;
          --toast-border: rgba(52, 211, 153, 0.4);
          --toast-dot: #34d399;
        }
        .t9-sel-toolbar[data-theme="auto"] {
          --t9-sel-bg: rgba(24, 33, 49, 0.94);
          --t9-sel-text: #f1f5f9;
          --t9-sel-border: rgba(148, 163, 184, 0.24);
          --t9-sel-divider: rgba(148, 163, 184, 0.18);
        }
        .t9-punct-preview[data-theme="auto"] {
          --t9-sel-bg: rgba(24, 33, 49, 0.94);
          --t9-sel-text: #f1f5f9;
          --t9-sel-border: rgba(148, 163, 184, 0.24);
          --t9-sel-divider: rgba(148, 163, 184, 0.18);
        }
      }
    `;mirrorEl=document.createElement("div");mirrorEl.className="t9-mirror";mirrorEl.style.cssText="position:fixed;top:-9999px;left:-9999px;\
visibility:hidden;pointer-events:none;overflow:hidden;border-style:solid;";mirrorEl.setAttribute("aria-hidden","true");if(typeof document.createTextNode===
"function"){mirrorTextNode=document.createTextNode("");mirrorEl.appendChild(mirrorTextNode)}mirrorMarkerEl=document.createElement("span");mirrorEl.
appendChild(mirrorMarkerEl);popupEl=document.createElement("div");popupEl.className="t9-popup";popupEl.setAttribute("role","listbox");popupEl.
setAttribute("aria-label","Т9 подсказки");popupEl.setAttribute("data-t9-privacy-ready","false");popupEl.setAttribute("data-theme",
settings.theme);popupEl.setAttribute("data-placement","bottom");const mainEl=document.createElement("div");mainEl.className="t9-main";listEl=
document.createElement("ul");listEl.className="t9-list";emojiOnlyLabelEl=document.createElement("div");emojiOnlyLabelEl.className="t9-emoji-\
only";emojiOnlyLabelEl.hidden=true;emojiBtnEl=document.createElement("button");emojiBtnEl.type="button";emojiBtnEl.className="t9-emoji-btn";
emojiBtnEl.hidden=true;emojiBtnEl.title="Вставить эмодзи (Alt+E)";const emojiCharSpan=document.createElement("span");emojiCharSpan.
className="t9-emoji-char";const emojiKeySpan=document.createElement("span");emojiKeySpan.className="t9-emoji-key";emojiKeySpan.textContent="\
Alt+E";emojiBtnEl.appendChild(emojiCharSpan);emojiBtnEl.appendChild(emojiKeySpan);mainEl.appendChild(listEl);mainEl.appendChild(emojiOnlyLabelEl);
mainEl.appendChild(emojiBtnEl);const footerEl=document.createElement("div");footerEl.className="t9-footer";hintEl=document.createElement("sp\
an");hintEl.textContent="↑↓ выбор · Tab ввод · Esc";latencyEl=document.createElement("span");latencyEl.className="t9-latency";
footerEl.appendChild(hintEl);footerEl.appendChild(latencyEl);popupEl.appendChild(mainEl);popupEl.appendChild(footerEl);toastEl=document.createElement(
"div");toastEl.className="t9-toast";toastEl.setAttribute("aria-hidden","true");toastEl.setAttribute("data-theme",settings.theme);const toastDot=document.
createElement("span");toastDot.className="t9-toast-dot";toastTextEl=document.createElement("span");toastUndoBtnEl=document.createElement("bu\
tton");toastUndoBtnEl.type="button";toastUndoBtnEl.className="t9-toast-undo";toastUndoBtnEl.textContent="Отменить";toastUndoBtnEl.title=
"Отменить автозамену (Backspace)";toastUndoBtnEl.hidden=true;toastNeverBtnEl=document.createElement("button");toastNeverBtnEl.
type="button";toastNeverBtnEl.className="t9-toast-never";toastNeverBtnEl.textContent="Не исправлять";toastNeverBtnEl.title="Отме\
нить и больше не автоисправлять это слово";toastNeverBtnEl.hidden=true;toastEl.appendChild(toastDot);toastEl.
appendChild(toastTextEl);toastEl.appendChild(toastUndoBtnEl);toastEl.appendChild(toastNeverBtnEl);selToolbarEl=document.createElement("div");
selToolbarEl.className="t9-sel-toolbar";selToolbarEl.setAttribute("role","toolbar");selToolbarEl.setAttribute("aria-label","Действия Т9 с вы\
делением");selToolbarEl.setAttribute("aria-hidden","true");selToolbarEl.setAttribute("data-theme",settings.theme);const selActions=[
{action:"fix",label:"Исправить",title:"Исправить опечатки и раскладку в выделении"},{action:"p\
unctuation",label:"Пунктуация",title:"Предложить знаки препинания и типографику для выделенного текста"},
{action:"layout",label:"Раскладка",title:"Перевести раскладку EN ↔ RU"},{action:"translit",label:"Транслит",
title:"Перевести транслит в кириллицу (privet → привет)"},{action:"case",label:"Регистр",title:"Пе\
реключить регистр (Строчный / ЗАГЛАВНЫЙ / С заглавной)"}];for(let i=0;i<selActions.length;i+=1){const btn=document.
createElement("button");btn.type="button";btn.className="t9-sel-btn";btn.dataset.action=selActions[i].action;privateAction.set(btn,selActions[i].
action);btn.textContent=selActions[i].label;btn.title=selActions[i].title;selToolbarEl.appendChild(btn)}punctPreviewEl=document.createElement(
"div");punctPreviewEl.className="t9-punct-preview";punctPreviewEl.setAttribute("role","dialog");punctPreviewEl.setAttribute("aria-label","Пр\
едложенная пунктуация");punctPreviewEl.setAttribute("aria-hidden","true");punctPreviewEl.setAttribute("data-theme",settings.
theme);punctPreviewTitleEl=document.createElement("div");punctPreviewTitleEl.className="t9-punct-title";punctPreviewTitleEl.textContent="Пун\
ктуация";punctPreviewTextEl=document.createElement("div");punctPreviewTextEl.className="t9-punct-text";punctPreviewListEl=document.createElement(
"div");punctPreviewListEl.className="t9-punct-list";punctPreviewTextEl.addEventListener("scroll",paintProtectedDisplay);punctPreviewListEl.addEventListener(
"scroll",paintProtectedDisplay);const punctActionsEl=document.createElement("div");punctActionsEl.className="t9-punct-actions";const punctAcceptBtn=document.
createElement("button");punctAcceptBtn.type="button";punctAcceptBtn.className="t9-punct-btn";punctAcceptBtn.dataset.previewAction="accept";privateAction.
set(punctAcceptBtn,"accept");punctAcceptBtn.textContent="Применить";const punctDeclineBtn=document.createElement("button");punctDeclineBtn.
type="button";punctDeclineBtn.className="t9-punct-btn";punctDeclineBtn.dataset.previewAction="decline";privateAction.set(punctDeclineBtn,"de\
cline");punctDeclineBtn.textContent="Отклонить";punctActionsEl.appendChild(punctAcceptBtn);punctActionsEl.appendChild(punctDeclineBtn);
punctPreviewEl.appendChild(punctPreviewTitleEl);punctPreviewEl.appendChild(punctPreviewTextEl);punctPreviewEl.appendChild(punctPreviewListEl);
punctPreviewEl.appendChild(punctActionsEl);shadowRoot.appendChild(style);const mirrorHost=document.createElement("div");mirrorHost.setAttribute(
"aria-hidden","true");const mirrorRoot=mirrorHost.attachShadow({mode:"closed"});mirrorRoot.appendChild(mirrorEl);shadowRoot.appendChild(mirrorHost);
shadowRoot.appendChild(popupEl);shadowRoot.appendChild(toastEl);shadowRoot.appendChild(selToolbarEl);shadowRoot.appendChild(punctPreviewEl);
mountProtectedDisplay();selToolbarEl.addEventListener("mousedown",event=>{event.preventDefault()});selToolbarEl.addEventListener("click",event=>{
if(event.isTrusted===false)return;const target=event.target;const btn=target&&typeof target.closest==="function"?target.closest(".t9-sel-btn"):
null;const action=privateAction.get(btn);if(!action)return;event.preventDefault();event.stopPropagation();runSelectionToolbarAction(action)});
punctPreviewEl.addEventListener("mousedown",event=>{event.preventDefault()});punctPreviewEl.addEventListener("click",event=>{if(event.isTrusted===
false)return;const target=event.target;const btn=target&&typeof target.closest==="function"?target.closest(".t9-punct-btn"):null;const action=privateAction.
get(btn);if(!action)return;event.preventDefault();event.stopPropagation();runPunctuationPreviewAction(action)});toastEl.addEventListener("mo\
usedown",event=>{event.preventDefault()});toastEl.addEventListener("mouseenter",()=>{toastHovered=true;if(toastTimer){clearTimeout(toastTimer);
toastTimer=null}});toastEl.addEventListener("mouseleave",()=>{toastHovered=false;if(toastEl&&toastEl.classList.contains("is-visible")){if(toastTimer)
clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toastTimer=null;if(toastEl&&!toastHovered){hideAutocorrectToast(true)}},900)}});toastUndoBtnEl.
addEventListener("click",event=>{if(event.isTrusted===false)return;event.preventDefault();event.stopPropagation();if(!lastAutocorrect||!lastAutocorrect.
el){hideAutocorrectToast(true);return}const undoTarget={kind:lastAutocorrect.kind,el:lastAutocorrect.el};if(!tryUndoLastAutocorrect(undoTarget,
{fromToastClick:true})){hideAutocorrectToast(true)}});toastNeverBtnEl.addEventListener("click",event=>{if(event.isTrusted===false)return;event.
preventDefault();event.stopPropagation();if(!lastAutocorrect||!lastAutocorrect.el){hideAutocorrectToast(true);return}const originalWord=lastAutocorrect.
originalWord;const replacedWord=lastAutocorrect.replacedWord;const undoTarget={kind:lastAutocorrect.kind,el:lastAutocorrect.el};tryUndoLastAutocorrect(
undoTarget,{fromToastClick:true,skipAdaptiveToast:true});sendBackgroundMessage({type:"T9_SUPPRESS_AUTOCORRECT",original:originalWord,replaced:replacedWord||
"*",mode:"word",source:"toast"},res=>{if(res&&res.temporary){showStatusToast(`«${originalWord}» не исправляется в этом приватном окне`,
1400)}});showStatusToast(`«${originalWord}» больше не автоисправляется`,1400)});popupEl.addEventListener("mousedow\
n",event=>{event.preventDefault()});popupEl.addEventListener("click",event=>{if(event.isTrusted===false)return;const target=event.target;const ignoreBtn=target&&
typeof target.closest==="function"?target.closest(".t9-item-ignore"):null;if(ignoreBtn){event.preventDefault();event.stopPropagation();const ignoreIdx=privateRowIndex.
get(ignoreBtn);if(Number.isInteger(ignoreIdx)&&ignoreIdx>=0&&ignoreIdx<suggestions.length){ignoreSuggestionAtIndex(ignoreIdx)}return}const emojiBtn=target&&
typeof target.closest==="function"?target.closest(".t9-emoji-btn"):null;if(emojiBtn&&emojiBtn===emojiBtnEl){applyEmojiSuggestion();return}const item=target&&
typeof target.closest==="function"?target.closest(".t9-item"):null;if(!item)return;const idx=privateRowIndex.get(item);if(Number.isInteger(idx)&&
idx>=0&&idx<suggestions.length){applySuggestion(idx)}});listEl.addEventListener("mousemove",event=>{if(event.isTrusted===false)return;const target=event.
target;const item=target&&typeof target.closest==="function"?target.closest(".t9-item"):null;if(!item)return;const idx=privateRowIndex.get(item);
if(Number.isInteger(idx)&&idx!==selectedIndex&&idx>=0&&idx<suggestions.length){selectedIndex=idx;updateSelectionClasses()}});return true}function updateSelectionClasses(){
if(!listEl)return;const items=listEl.children||listEl.childNodes||[];if(protectedSelectionIndex!==selectedIndex){protectedSelectionIndex=selectedIndex;
markProtectedRevision()}const isGhostMulti=settings.popupLayout==="ghost"&&items.length>1;for(let i=0;i<items.length;i+=1){const active=i===
selectedIndex;items[i].classList.toggle("is-active",active);items[i].setAttribute("aria-selected",active?"true":"false");const badge=typeof items[i].
querySelector==="function"?items[i].querySelector(".t9-badge"):null;if(badge&&badge.dataset&&typeof badge.dataset.baseText==="string"){const baseText=badge.
dataset.baseText;if(isGhostMulti&&active&&i>0){badge.textContent=`${i+1}/${items.length}${baseText?" · "+baseText:""}`;badge.hidden=false}else{
badge.textContent=baseText;badge.hidden=badge.dataset.baseHidden==="1"}}}if(settings.popupLayout==="ghost"&&isOpen&&activeTarget){positionPopup(
activeTarget,null)}else{paintProtectedDisplay()}}function getEmojiForWord(word){if(!settings.emojiSuggestions||!word)return null;const lower=String(
word).trim().toLowerCase();if(!lower)return null;if(Object.prototype.hasOwnProperty.call(EMOJI_MAP,lower)){return EMOJI_MAP[lower]}const norm=lower.
replace(/ё/g,"е");if(Object.prototype.hasOwnProperty.call(EMOJI_MAP,norm)){return EMOJI_MAP[norm]}return null}function getAcceptKeyLabel(){
if(settings.acceptKey==="both")return"Tab / Enter";if(settings.acceptKey==="enter")return"Enter";if(settings.acceptKey==="tab")return"Tab";if(settings.
digitSelectionMode!=="off")return"1–5";return"Клик"}function renderSuggestions(prefix,timingText){if(!ensurePopup())return;applyThemeAttributes();
const hasAutocorrect=Boolean(currentAutocorrect);const hasWords=suggestions.length>0;const acceptLabel=getAcceptKeyLabel();const showKeyHints=settings.
showKeyHints!==false;const digitMode=settings.digitSelectionMode||"alt_digits";const maxDigitShortcuts=Math.min(settings.maxSuggestions||5,8);
const bareDigitsActive=digitMode==="digits"&&currentMode!=="next"&&currentMode!=="calc";const showNums=showKeyHints&&(digitMode==="alt_digit\
s"||bareDigitsActive);const nextRenderKey=[suggestions.join(""),prefix,currentMode,currentEmoji||"",currentAutocorrect?`${currentAutocorrect.
word}:${currentAutocorrect.reason}`:"",currentTranslitWord||"",currentMidWordFix?`${currentMidWordFix.word}:${currentMidWordFix.reason}`:"",
showKeyHints?"1":"0",digitMode,bareDigitsActive?"1":"0",maxDigitShortcuts,acceptLabel,settings.snippetTriggerMode||"space",timingText?"1":"0"].
join("");const renderedItems=listEl?listEl.children||listEl.childNodes:null;if(nextRenderKey===lastRenderedKey&&renderedItems&&renderedItems.
length===suggestions.length){updateSelectionClasses();if(latencyEl){latencyEl.textContent=timingText||""}return}lastRenderedKey=nextRenderKey;
protectedSelectionIndex=selectedIndex;clearProtectedLabelsWithin(listEl);listEl.textContent="";listEl.hidden=!hasWords;listEl.style.display=
hasWords?"flex":"none";if(emojiOnlyLabelEl){if(!hasWords&&currentEmoji){emojiOnlyLabelEl.hidden=false;setProtectedText(emojiOnlyLabelEl,`Эмо\
дзи для «${prefix}»`)}else{emojiOnlyLabelEl.hidden=true;clearProtectedLabelsWithin(emojiOnlyLabelEl)}}if(emojiBtnEl){if(currentEmoji){
emojiBtnEl.hidden=false;emojiBtnEl.children[0].textContent=currentEmoji;if(emojiBtnEl.children[1]){emojiBtnEl.children[1].hidden=!showKeyHints}
emojiBtnEl.title=`Вставить ${currentEmoji} (Alt+E)`}else{emojiBtnEl.hidden=true}}for(let i=0;i<suggestions.length;i+=1){const word=suggestions[i];
const isAutocorrectRow=hasAutocorrect&&i===0;const isMidWordFixRow=!isAutocorrectRow&&i===0&&Boolean(currentMidWordFix&&word===currentMidWordFix.
word);const li=document.createElement("li");li.className="t9-item";if(isAutocorrectRow||isMidWordFixRow)li.classList.add("is-autocorrect");if(i===
selectedIndex)li.classList.add("is-active");li.dataset.index=String(i);privateRowIndex.set(li,i);li.setAttribute("role","option");li.setAttribute(
"aria-label",`Подсказка ${i+1} из ${suggestions.length}`);li.setAttribute("aria-selected",i===selectedIndex?"true":"false");const leftWrap=document.
createElement("span");leftWrap.className="t9-item-left";const numSpan=document.createElement("span");numSpan.className="t9-num";if(showNums&&
i<maxDigitShortcuts){numSpan.hidden=false;numSpan.textContent=digitMode==="alt_digits"?`⌥${i+1}`:String(i+1)}else{numSpan.hidden=true}const wordSpan=document.
createElement("span");wordSpan.className="t9-word";if(isAutocorrectRow){const autoSpan=document.createElement("span");autoSpan.className="t9\
-autocorrect-word";setProtectedText(autoSpan,word);wordSpan.appendChild(autoSpan)}else if(isMidWordFixRow){const autoSpan=document.createElement(
"span");autoSpan.className="t9-autocorrect-word";setProtectedText(autoSpan,word);wordSpan.appendChild(autoSpan)}else if(prefix&&word.toLowerCase().
startsWith(prefix.toLowerCase())){const prefixSpan=document.createElement("span");prefixSpan.className="t9-prefix";setProtectedText(prefixSpan,
word.slice(0,prefix.length));const restText=word.slice(prefix.length);const tailSpaceIdx=restText.indexOf(" ");if(tailSpaceIdx>0){const restSpan=document.
createElement("span");restSpan.className="t9-rest";setProtectedText(restSpan,restText.slice(0,tailSpaceIdx));const tailSpan=document.createElement(
"span");tailSpan.className="t9-rest-tail";setProtectedText(tailSpan,restText.slice(tailSpaceIdx));wordSpan.appendChild(prefixSpan);wordSpan.
appendChild(restSpan);wordSpan.appendChild(tailSpan)}else{const restSpan=document.createElement("span");restSpan.className="t9-rest";setProtectedText(
restSpan,restText);wordSpan.appendChild(prefixSpan);wordSpan.appendChild(restSpan)}}else if(prefix&&currentMode==="prefix"){const replaceSpan=document.
createElement("span");replaceSpan.className="t9-replace-word";setProtectedText(replaceSpan,word);wordSpan.appendChild(replaceSpan)}else if(!prefix&&
word.indexOf(" ")>0){const tailSpaceIdx=word.indexOf(" ");const headSpan=document.createElement("span");headSpan.className="t9-rest";setProtectedText(
headSpan,word.slice(0,tailSpaceIdx));const tailSpan=document.createElement("span");tailSpan.className="t9-rest-tail";setProtectedText(tailSpan,
word.slice(tailSpaceIdx));wordSpan.appendChild(headSpan);wordSpan.appendChild(tailSpan)}else{setProtectedText(wordSpan,word)}leftWrap.appendChild(
numSpan);leftWrap.appendChild(wordSpan);const rightWrap=document.createElement("span");rightWrap.className="t9-item-right";const badge=document.
createElement("span");badge.className="t9-badge";const isTranslitRow=!isAutocorrectRow&&!isMidWordFixRow&&currentMode!=="calc"&&Boolean(currentTranslitWord&&
word===currentTranslitWord);if(currentMode==="calc"){badge.textContent=i===0?`= ответ · ${acceptLabel}`:`с выраж. · ${acceptLabel}`}else if(isAutocorrectRow){
if(currentAutocorrectReason==="snippet"){badge.textContent=settings.snippetTriggerMode==="tab"?"сниппет · Tab":"сниппет · Space"}else if(currentAutocorrectReason===
"layout"){badge.textContent="раскл. · Space"}else if(currentAutocorrectReason==="yo"){badge.textContent="ё · Space"}else if(currentAutocorrectReason===
"context"){badge.textContent="контекст · Space"}else{badge.textContent="авто · Space"}}else if(isMidWordFixRow){badge.textContent=
`исправить · ${acceptLabel}`}else if(isTranslitRow){badge.textContent=`транслит · ${acceptLabel}`}else if(!showKeyHints){
badge.textContent=currentMode==="next"?"далее":"";badge.hidden=currentMode!=="next"}else if(settings.popupLayout==="ghost"&&word.indexOf(
" ")>0){badge.textContent=`${acceptLabel} · Ctrl+→`}else if(currentMode==="next"){badge.textContent=`далее · ${acceptLabel}`}else{badge.
textContent=acceptLabel}badge.dataset.baseText=badge.textContent;badge.dataset.baseHidden=badge.hidden?"1":"0";if(settings.popupLayout==="gh\
ost"&&suggestions.length>1&&i===selectedIndex&&i>0){const baseText=badge.textContent;badge.textContent=`${i+1}/${suggestions.length}${baseText?
" · "+baseText:""}`;badge.hidden=false}rightWrap.appendChild(badge);if(currentMode!=="calc"&&!(isAutocorrectRow&&currentAutocorrectReason===
"snippet")){const ignoreBtn=document.createElement("button");ignoreBtn.type="button";ignoreBtn.className="t9-item-ignore";ignoreBtn.dataset.
index=String(i);privateRowIndex.set(ignoreBtn,i);ignoreBtn.textContent="×";ignoreBtn.title="Скрыть слово навсегда (в игнор) · Shift+Del";
ignoreBtn.setAttribute("aria-label","Скрыть подсказку");rightWrap.appendChild(ignoreBtn)}li.appendChild(leftWrap);li.appendChild(
rightWrap);listEl.appendChild(li)}lastRenderedPrefix=prefix||"";const footerEl=popupEl.querySelector(".t9-footer");if(footerEl){footerEl.hidden=
!showKeyHints&&!timingText}if(hintEl){if(!showKeyHints){hintEl.textContent=""}else{const digitLabel=digitMode==="alt_digits"?`Alt+1–${maxDigitShortcuts}`:
bareDigitsActive?`1–${maxDigitShortcuts}`:"";const quickKeys=digitLabel?`${acceptLabel} / ${digitLabel}`:acceptLabel;if(!hasWords&&currentEmoji){
hintEl.textContent="Клик или Alt+E · Esc"}else if(hasAutocorrect){hintEl.textContent=`Space авто · ${quickKeys} · Esc`}else if(currentMode===
"calc"){hintEl.textContent=`↑↓ · ${quickKeys} · Esc`}else if(currentMode==="next"){hintEl.textContent=`Далее · ${quickKeys} · Es\
c`}else{hintEl.textContent=`↑↓ · ${quickKeys} · Esc`}}}if(latencyEl){latencyEl.textContent=timingText||""}}function getInputCaretRect(el,fieldRect,caretOffsetOverride){
if(!mirrorEl||typeof window.getComputedStyle!=="function"){return fieldRect}const w=el.offsetWidth||fieldRect.width;const h=el.offsetHeight||
fieldRect.height;const sx=fieldRect.width/w||1;const sy=fieldRect.height/h||1;const tag=(el.tagName||"").toUpperCase();const isTextarea=tag===
"TEXTAREA";if(!mirrorStyleCache||mirrorStyleCache.el!==el||mirrorStyleCache.width!==w||mirrorStyleCache.clientWidth!==el.clientWidth||mirrorStyleCache.
height!==h||mirrorStyleCache.tag!==tag){const computed=window.getComputedStyle(el);for(let i=0;i<MIRROR_STYLE_PROPS.length;i+=1){const prop=MIRROR_STYLE_PROPS[i];
mirrorEl.style[prop]=computed[prop]||""}mirrorEl.style.boxSizing="border-box";const borders=(parseFloat(computed.borderLeftWidth)||0)+(parseFloat(
computed.borderRightWidth)||0);mirrorEl.style.width=`${el.clientWidth?el.clientWidth+borders:w}px`;mirrorEl.style.height=isTextarea?"auto":`${h}\
px`;mirrorEl.style.whiteSpace=isTextarea?computed.whiteSpace||"pre-wrap":"pre";mirrorEl.style.overflowWrap=isTextarea?computed.overflowWrap||
"break-word":"normal";mirrorEl.style.wordBreak=computed.wordBreak||"normal";mirrorStyleCache={el,width:w,clientWidth:el.clientWidth,height:h,
tag,fontFamily:computed.fontFamily||"",fontSize:computed.fontSize||"14px",fontWeight:computed.fontWeight||"400",fontStyle:computed.fontStyle||
"normal",letterSpacing:computed.letterSpacing||"normal",lineHeight:computed.lineHeight||"normal",color:computed.color||"",paddingTopNum:parseFloat(
computed.paddingTop)||0,paddingBottomNum:parseFloat(computed.paddingBottom)||0,borderTopNum:parseFloat(computed.borderTopWidth)||0,borderBottomNum:parseFloat(
computed.borderBottomWidth)||0,lineHeightNum:parseFloat(computed.lineHeight)||(parseFloat(computed.fontSize)||14)*1.25}}const rawPos=typeof caretOffsetOverride===
"number"&&Number.isFinite(caretOffsetOverride)?caretOffsetOverride:typeof el.selectionStart==="number"?el.selectionStart:0;const val=el.value||
"";const caretPos=Math.max(0,Math.min(val.length,rawPos));if(mirrorTextNode&&mirrorMarkerEl&&mirrorMarkerEl.parentNode===mirrorEl){mirrorTextNode.
nodeValue=val.slice(0,caretPos);mirrorMarkerEl.textContent="​"}else{mirrorEl.textContent=val.slice(0,caretPos);const marker=document.createElement(
"span");marker.textContent="​";mirrorEl.appendChild(marker);mirrorMarkerEl=marker}let lineH,rawX,mirrorY;try{lineH=(mirrorMarkerEl.offsetHeight||
mirrorStyleCache.lineHeightNum)*sy;rawX=fieldRect.left+((mirrorMarkerEl.offsetLeft||0)-(el.scrollLeft||0))*sx;mirrorY=(mirrorMarkerEl.offsetTop||
0)-(el.scrollTop||0)}finally{clearMirrorText()}let rawY;if(isTextarea){rawY=fieldRect.top+mirrorY*sy}else{const contentTop=fieldRect.top+(mirrorStyleCache.
borderTopNum+mirrorStyleCache.paddingTopNum)*sy;const contentBottom=fieldRect.bottom-(mirrorStyleCache.borderBottomNum+mirrorStyleCache.paddingBottomNum)*
sy;const contentH=Math.max(lineH,contentBottom-contentTop);rawY=contentTop+(contentH-lineH)/2}return{left:rawX,right:rawX,top:rawY,bottom:rawY+
lineH,width:0,height:lineH}}function getContentEditableCaretRect(root,fieldRect,wordRange){const isNonZeroRect=r=>Boolean(r&&(r.height>0||r.
top>0||r.left>0));const sel=getSelectionForNode(root);if(sel&&sel.rangeCount>0){const rawRange=editorRange(root,sel);if(typeof root.contains!==
"function"||root.contains(rawRange.startContainer)){const range=rawRange.cloneRange();range.collapse(true);const clientRects=range.getClientRects?
range.getClientRects():null;if(clientRects&&clientRects.length>0&&isNonZeroRect(clientRects[0])){return clientRects[0]}const bounding=range.
getBoundingClientRect?range.getBoundingClientRect():null;if(isNonZeroRect(bounding)){return bounding}if(rawRange.startContainer&&rawRange.startContainer.
nodeType===3&&rawRange.startOffset>0&&typeof document.createRange==="function"){try{const probeRange=document.createRange();probeRange.setStart(
rawRange.startContainer,rawRange.startOffset-1);probeRange.setEnd(rawRange.startContainer,rawRange.startOffset);const probeRects=probeRange.
getClientRects?probeRange.getClientRects():null;const probeRect=probeRects&&probeRects.length>0?probeRects[probeRects.length-1]:probeRange.getBoundingClientRect?
probeRange.getBoundingClientRect():null;if(isNonZeroRect(probeRect)){return{left:probeRect.right,right:probeRect.right,top:probeRect.top,bottom:probeRect.
bottom,width:0,height:probeRect.height}}}catch(_){}}}}if(wordRange&&typeof wordRange.getClientRects==="function"){const wRects=wordRange.getClientRects();
if(wRects&&wRects.length>0){const last=wRects[wRects.length-1];if(isNonZeroRect(last)){return{left:last.right,right:last.right,top:last.top,
bottom:last.bottom,width:0,height:last.height}}}}if(wordRange&&typeof wordRange.getBoundingClientRect==="function"){const wBound=wordRange.getBoundingClientRect();
if(isNonZeroRect(wBound)){return{left:wBound.right,right:wBound.right,top:wBound.top,bottom:wBound.bottom,width:0,height:wBound.height}}}return fieldRect}
function getCaretRectForTarget(target,fieldRect,wordRange){return target.kind==="input"?getInputCaretRect(target.el,fieldRect):getContentEditableCaretRect(
target.el,fieldRect,wordRange)}function syncGhostTypography(target){if(!popupEl||!target||!target.el)return;let styleEl=target.el;if(target.
kind==="contenteditable"){const sel=getSelectionForNode(target.el);if(sel&&sel.rangeCount>0){const sc=sel.getRangeAt(0).startContainer;const caretEl=sc&&
sc.nodeType===3?sc.parentElement:sc;if(caretEl&&caretEl.nodeType===1&&(caretEl===target.el||typeof target.el.contains==="function"&&target.el.
contains(caretEl))){styleEl=caretEl}}}let src=styleEl===target.el&&mirrorStyleCache&&mirrorStyleCache.el===target.el?mirrorStyleCache:null;if(!src&&
typeof window.getComputedStyle==="function"){const c=window.getComputedStyle(styleEl);if(c){src={fontFamily:c.fontFamily||"",fontSize:c.fontSize||
"14px",fontWeight:c.fontWeight||"400",fontStyle:c.fontStyle||"normal",letterSpacing:c.letterSpacing||"normal",lineHeight:c.lineHeight||"1.35",
color:c.color||""}}}if(!src)return;if(src.fontFamily)popupEl.style.setProperty("--t9-ghost-font",src.fontFamily);if(src.fontSize)popupEl.style.
setProperty("--t9-ghost-size",src.fontSize);popupEl.style.setProperty("--t9-ghost-weight",src.fontWeight||"400");popupEl.style.setProperty("\
--t9-ghost-style",src.fontStyle||"normal");popupEl.style.setProperty("--t9-ghost-spacing",src.letterSpacing||"normal");popupEl.style.setProperty(
"--t9-ghost-lh",src.lineHeight||"1.35");if(src.color){popupEl.style.setProperty("--t9-ghost-color",src.color)}else if(typeof popupEl.style.removeProperty===
"function"){popupEl.style.removeProperty("--t9-ghost-color")}}function hasTextAfterCaretOnLine(target){if(!target||!target.el)return false;if(target.
kind==="input"){const pos=typeof target.el.selectionStart==="number"?target.el.selectionStart:0;const after=(target.el.value||"").slice(pos);
const nlIdx=after.indexOf("\n");const lineAfter=nlIdx!==-1?after.slice(0,nlIdx):after;return lineAfter.trim().length>0}const sel=getSelectionForNode(
target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return false;const caretRange=editorRange(target.el,sel);const sc=caretRange.startContainer;
if(sc&&sc.nodeType===3){const textAfter=(sc.data||"").slice(caretRange.startOffset);const nlIdx=textAfter.indexOf("\n");const sameLine=(nlIdx!==
-1?textAfter.slice(0,nlIdx):textAfter).replace(/[\u200B-\u200D\uFEFF]/g,"");if(sameLine.trim().length>0)return true;if(nlIdx===-1){const nextText=findNextTextNodeInBlock(
sc,target.el);if(nextText&&nextText.data){const cleanedNext=nextText.data.replace(/[\u200B-\u200D\uFEFF]/g,"");if(cleanedNext.trim().length>
0)return true}}}return false}function ghostParent(el){return el.assignedSlot||el.parentElement||el.getRootNode?.().host}function ghostVisible(el){
return el&&el.isConnected!==false&&(!el.checkVisibility||el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true,contentVisibilityAuto:true}))}
function ghostRoom(el,field,caret){if(document.hidden||!ghostVisible(el)||caret===field||!caret.height)return-1;const vv=window.visualViewport;
let left=vv?.offsetLeft||0;let top=vv?.offsetTop||0;let right=left+(vv?.width||window.innerWidth);let bottom=top+(vv?.height||window.innerHeight);
const focus=el.isContentEditable&&getSelectionForNode(el)?.focusNode;const start=focus&&el.contains(focus)?focus.nodeType===3?focus.parentElement:
focus:el;for(let node=start;node&&node!==document.documentElement;node=ghostParent(node)){if(node.clientWidth==null||node.clientHeight==null)
continue;const style=node===el?null:window.getComputedStyle(node);const clipX=!style||style.overflowX!=="visible";const clipY=!style||style.
overflowY!=="visible";if(!clipX&&!clipY)continue;const box=node===el?field:node.getBoundingClientRect();const sx=node.offsetWidth?box.width/
node.offsetWidth:1;const sy=node.offsetHeight?box.height/node.offsetHeight:1;const x=box.left+(node.clientLeft||0)*sx;const y=box.top+(node.
clientTop||0)*sy;if(clipX){left=Math.max(left,x);right=Math.min(right,x+node.clientWidth*sx)}if(clipY){top=Math.max(top,y);bottom=Math.min(bottom,
y+node.clientHeight*sy)}}if(caret.left<left-1||caret.left>=right||caret.top<top-1||caret.bottom>bottom+1)return-1;return right-caret.left}function ghostStillVisible(target){
if(!isOpen||!ghostVisible(popupEl)||!popupEl.classList.contains("is-open"))return false;const field=target.el.getBoundingClientRect();const caret=getCaretRectForTarget(
target,field,null);const room=ghostRoom(target.el,field,caret);if(room<0)return false;const inline=popupEl.getAttribute("data-ghost-mode")===
"inline";if(inline&&room<44)return false;const word=popupEl.querySelector(".is-active .t9-word");if(suggestions.length&&!word&&!popupEl.querySelector(
".t9-word"))return false;if(word){const box=word.getBoundingClientRect();if(!ghostVisible(word)||!box.width||!box.height)return false;if(inline&&
(Math.abs(box.left-caret.left)>3||Math.abs(box.top+box.height/2-caret.top-caret.height/2)>3))return false}return true}const MIN_LONG_GHOST_CHARS=4;
function setProtectedAltExpanded(expanded){const apply=value=>{if(protectedAltExpanded===value)return;protectedAltExpanded=value;if(isOpen&&
activeTarget){markProtectedRevision();positionPopup(activeTarget,null)}};if(expanded){if(protectedAltExpanded||protectedAltTimer||!isOpen||!activeTarget||
suggestions.length<2||settings.popupLayout!=="ghost"||settings.digitSelectionMode!=="alt_digits")return;protectedAltTimer=setTimeout(()=>{protectedAltTimer=
null;if(isOpen&&activeTarget&&settings.popupLayout==="ghost")apply(true)},60)}else{clearTimeout(protectedAltTimer);protectedAltTimer=null;apply(
false)}}function positionPopup(target,wordRange){if(!popupEl||!target||!target.el)return;if(!privateDisplayFrame){hidePopup(true,true);return}
const vv=window.visualViewport;const viewportW=vv&&vv.width>0?Math.min(window.innerWidth,vv.width):window.innerWidth;const viewportH=vv&&vv.
height>0?Math.min(window.innerHeight,vv.height):window.innerHeight;const fieldRect=target.el.getBoundingClientRect();if(fieldRect.width===0&&
fieldRect.height===0||fieldRect.bottom<(vv?.offsetTop||0)||fieldRect.top>viewportH+(vv?.offsetTop||0)){hidePopup(true);return}const caretRect=getCaretRectForTarget(
target,fieldRect,wordRange);const margin=10;let gap=6;const wasOpen=popupEl.classList.contains("is-open");popupEl.setAttribute("data-layout",
protectedAltExpanded?"horizontal":settings.popupLayout);if(settings.popupLayout==="ghost"&&!protectedAltExpanded){const activeWord=suggestions[selectedIndex]||
"";const isAutoRow=selectedIndex===0&&Boolean(currentAutocorrect);const isNonPrefixReplacement=currentMode==="prefix"&&Boolean(lastRenderedPrefix)&&
!activeWord.toLowerCase().startsWith(lastRenderedPrefix.toLowerCase());const isPrefixTail=Boolean(lastRenderedPrefix)&&activeWord.toLowerCase().
startsWith(lastRenderedPrefix.toLowerCase())&&activeWord.length>lastRenderedPrefix.length;const isNextMode=currentMode==="next"&&activeWord.
length>0;const roomRight=ghostRoom(target.el,fieldRect,caretRect);if(roomRight<0){hidePopup(true);return}watchGhostGeometry(target.el);const useInline=!isAutoRow&&
!isNonPrefixReplacement&&currentMode!=="calc"&&!currentMidWordFix&&!currentIsMidWord&&(isPrefixTail||isNextMode)&&!hasTextAfterCaretOnLine(target)&&
roomRight>=44;const inlineOnly=settings.ghostDisplay==="inline"||settings.ghostDisplay==="long";if(inlineOnly&&(!useInline||settings.ghostDisplay===
"long"&&countChars(activeWord.slice(isNextMode?0:lastRenderedPrefix.length))<MIN_LONG_GHOST_CHARS)){hidePopup(true,true);return}if(useInline){
popupEl.setAttribute("data-ghost-mode","inline");syncGhostTypography(target);const scale=target.el.offsetHeight?fieldRect.height/target.el.offsetHeight:
1;popupEl.style.transformOrigin="top left";popupEl.style.transform=`scale(${scale})`;const width=Math.floor(roomRight/scale);popupEl.setAttribute(
"data-narrow",String(width<120));popupEl.style.maxWidth=`${width}px`;popupEl.setAttribute("data-placement","inline");measureProtectedLabels();
const word=popupEl.querySelector(".is-active .t9-word");const lineHeight=word?.offsetHeight*scale||caretRect.height;popupEl.style.top=`${caretRect.
top+(caretRect.height-lineHeight)/2}px`;popupEl.style.left=`${caretRect.left}px`;popupEl.classList.remove("is-measuring");if(!wasOpen){void popupEl.
offsetWidth}popupEl.classList.add("is-open");paintProtectedDisplay();return}popupEl.setAttribute("data-ghost-mode","chip");gap=4}else{stopWatchingGhostGeometry();
popupEl.removeAttribute("data-ghost-mode")}popupEl.style.transform="";popupEl.style.transformOrigin="";popupEl.style.maxWidth=`${Math.max(180,
viewportW-margin*2)}px`;measureProtectedLabels();popupEl.classList.add("is-measuring");const popupRect=popupEl.getBoundingClientRect();const popupWidth=popupRect.
width||244;const popupHeight=popupRect.height||140;const spaceBelow=viewportH-caretRect.bottom-margin;const spaceAbove=caretRect.top-margin;
let placement="bottom";let top=caretRect.bottom+gap;if(settings.popupPlacement==="above"){if(spaceAbove>=popupHeight+gap||spaceAbove>=spaceBelow){
placement="top";top=caretRect.top-gap-popupHeight}}else if(popupHeight+gap>spaceBelow&&(spaceAbove>=popupHeight+gap||spaceAbove>spaceBelow)){
placement="top";top=caretRect.top-gap-popupHeight}const maxTop=Math.max(margin,viewportH-popupHeight-margin);top=Math.min(Math.max(top,margin),
maxTop);let left=caretRect.left;const maxLeft=Math.max(margin,viewportW-popupWidth-margin);left=Math.min(Math.max(left,margin),maxLeft);popupEl.
setAttribute("data-placement",placement);popupEl.style.top=`${Math.round(top)}px`;popupEl.style.left=`${Math.round(left)}px`;popupEl.classList.
remove("is-measuring");if(!wasOpen){void popupEl.offsetWidth}popupEl.classList.add("is-open");paintProtectedDisplay()}function hideAutocorrectToast(immediate){
if(toastTimer){clearTimeout(toastTimer);toastTimer=null}toastHovered=false;if(!toastEl)return;clearProtectedLabelsWithin(toastEl);hideProtectedDisplayImmediately();
if(immediate){toastEl.style.transition="none";toastEl.classList.remove("is-visible","is-interactive");void toastEl.offsetWidth;toastEl.style.
transition=""}else{toastEl.classList.remove("is-visible","is-interactive")}paintProtectedDisplay()}function showStatusToast(text,durationMs){
if(!ensurePopup()||!toastEl||!toastTextEl)return;applyThemeAttributes();setProtectedText(toastTextEl,text);measureProtectedLabels();if(toastUndoBtnEl)
toastUndoBtnEl.hidden=true;if(toastNeverBtnEl)toastNeverBtnEl.hidden=true;toastEl.classList.remove("is-interactive");const top=14;const left=Math.
max(12,Math.round((window.innerWidth-260)/2));toastEl.style.transition="none";toastEl.classList.remove("is-visible");toastEl.style.top=`${top}\
px`;toastEl.style.left=`${left}px`;void toastEl.offsetWidth;toastEl.style.transition="";toastEl.classList.add("is-visible");paintProtectedDisplay();
if(toastTimer)clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toastTimer=null;if(toastEl)hideAutocorrectToast(true)},durationMs||1400)}function showAutocorrectToast(target,originalWord,replacedWord,isSnippet,customLabel){
if(!settings.showAutocorrectToast)return;if(!ensurePopup()||!toastEl||!toastTextEl||!target||!target.el)return;applyThemeAttributes();const label=customLabel||
(isSnippet?"сниппет":"исправлено");setProtectedText(toastTextEl,`${label}: ${originalWord} → ${replacedWord}`);measureProtectedLabels();
const canInteractiveUndo=Boolean(lastAutocorrect);const canSuppressWord=canInteractiveUndo&&!isSnippet&&!customLabel&&Boolean(lastAutocorrect&&
!lastAutocorrect.isSnippet&&!lastAutocorrect.isComma&&lastAutocorrect.originalWord);if(toastUndoBtnEl){toastUndoBtnEl.hidden=!canInteractiveUndo}
if(toastNeverBtnEl){toastNeverBtnEl.hidden=!canSuppressWord}toastEl.classList.toggle("is-interactive",canInteractiveUndo);const fieldRect=target.
el.getBoundingClientRect();const caretRect=getCaretRectForTarget(target,fieldRect,null);const margin=10;const gap=8;toastEl.style.transition=
"none";toastEl.classList.remove("is-visible");const toastRect=toastEl.getBoundingClientRect();const toastW=toastRect.width||250;const toastH=toastRect.
height||26;let top=caretRect.top-gap-toastH;if(top<margin){top=Math.min(caretRect.bottom+gap,Math.max(margin,window.innerHeight-toastH-margin))}
const maxLeft=Math.max(margin,window.innerWidth-toastW-margin);const left=Math.min(Math.max(caretRect.left,margin),maxLeft);toastEl.style.top=
`${Math.round(top)}px`;toastEl.style.left=`${Math.round(left)}px`;void toastEl.offsetWidth;toastEl.style.transition="";toastEl.classList.add(
"is-visible");paintProtectedDisplay();if(toastTimer)clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toastTimer=null;if(toastEl&&!toastHovered)
hideAutocorrectToast(true)},Math.min(Math.max(Number(settings.toastDurationMs)||1200,500),3e3))}function hidePopup(immediate,keepCorrection=false){
stopWatchingGhostGeometry();suggestionContext=null;if(popupDelayTimer){clearTimeout(popupDelayTimer);popupDelayTimer=null}if(scrollRepositionRaf&&
typeof cancelAnimationFrame==="function"){cancelAnimationFrame(scrollRepositionRaf)}scrollRepositionRaf=0;isOpen=false;clearProtectedLabelsWithin(
popupEl);if(listEl)listEl.textContent="";clearMirrorText();hideProtectedDisplayImmediately();lastRenderedKey="";lastRenderedPrefix="";protectedSelectionIndex=
-1;protectedAltExpanded=false;clearTimeout(protectedAltTimer);protectedAltTimer=null;suggestions=[];suggestionSources=[];selectedIndex=0;currentMode=
"prefix";currentEmoji=null;if(!keepCorrection){currentAutocorrect=null;currentAutocorrectReason=null}currentTranslitWord=null;currentMidWordFix=
null;currentIsMidWord=false;if(typeof markUsagePopupClosed==="function"){markUsagePopupClosed()}if(popupEl){if(immediate){popupEl.style.transition=
"none";popupEl.classList.remove("is-open");void popupEl.offsetWidth;popupEl.style.transition=""}else{popupEl.classList.remove("is-open")}}paintProtectedDisplay()}
function hidePunctuationPreview(){selPunctuationPreview=null;if(!punctPreviewEl)return;clearProtectedLabelsWithin(punctPreviewEl);if(punctPreviewListEl)
punctPreviewListEl.textContent="";hideProtectedDisplayImmediately();punctPreviewEl.classList.remove("is-open");punctPreviewEl.setAttribute("\
aria-hidden","true");paintProtectedDisplay()}function hideSelectionToolbar(immediate){selToolbarOpen=false;selToolbarTarget=null;selToolbarInfo=
null;selToolbarRequestId+=1;hidePunctuationPreview();if(!selToolbarEl)return;selToolbarEl.setAttribute("aria-hidden","true");if(immediate){selToolbarEl.
style.transition="none";selToolbarEl.classList.remove("is-open");void selToolbarEl.offsetWidth;selToolbarEl.style.transition=""}else{selToolbarEl.
classList.remove("is-open")}}function collectContentEditableTextSegments(root){const segments=[];let position=0;const walk=node=>{if(!node)return;
if(node.nodeType===3){const text=String(node.data||"");segments.push({node,start:position,end:position+text.length});position+=text.length;return}
if(node.nodeType===1){const children=node.childNodes||[];for(let i=0;i<children.length;i+=1)walk(children[i])}};walk(root);return{segments,length:position}}
function textLengthOfNode(node){if(!node)return 0;if(node.nodeType===3)return String(node.data||"").length;let total=0;const children=node.childNodes||
[];for(let i=0;i<children.length;i+=1)total+=textLengthOfNode(children[i]);return total}function contentEditableBoundaryOffset(root,targetNode,targetOffset){
if(!root||!targetNode)return-1;let position=0;let found=-1;const walk=node=>{if(found>=0||!node)return;if(node.nodeType===3){const length=String(
node.data||"").length;if(node===targetNode){found=position+Math.max(0,Math.min(Number(targetOffset)||0,length));return}position+=length;return}
if(node.nodeType!==1)return;if(node===targetNode){const children2=node.childNodes||[];const limit=Math.max(0,Math.min(Number(targetOffset)||
0,children2.length));let extra=0;for(let i=0;i<limit;i+=1)extra+=textLengthOfNode(children2[i]);found=position+extra;return}const children=node.
childNodes||[];for(let i=0;i<children.length;i+=1){walk(children[i]);if(found>=0)return}};walk(root);return found}function resolveTextSegmentPoint(segments,offset,preferPrevious){
if(!Array.isArray(segments)||segments.length===0)return null;if(preferPrevious){for(let i=0;i<segments.length;i+=1){const seg=segments[i];if(offset>=
seg.start&&offset<=seg.end){return{node:seg.node,offset:offset-seg.start}}}}else{for(let i=0;i<segments.length;i+=1){const seg=segments[i];if(offset>=
seg.start&&offset<seg.end){return{node:seg.node,offset:offset-seg.start}}}const last=segments[segments.length-1];if(offset===last.end)return{
node:last.node,offset:last.end-last.start}}return null}function isRichTextEditorRoot(root){if(!root)return false;try{const selector='.ProseM\
irror, .ql-editor, .DraftEditor-root, [data-slate-editor="true"], [data-lexical-editor="true"], rich-textarea';if(typeof root.matches==="fun\
ction"&&root.matches(selector))return true;return typeof root.closest==="function"&&Boolean(root.closest(selector))}catch(_){return false}}function findContentEditableBlock(node,root){
let current=node&&node.nodeType===3?node.parentNode:node;while(current&&current!==root){if(current.nodeType===1&&typeof BLOCK_TAGS!=="undefi\
ned"&&BLOCK_TAGS.has(String(current.tagName||"").toUpperCase())){return current}current=current.parentNode}return root}function buildContentEditableSelectionModel(root,range){
if(!root||!range)return null;const absStart=contentEditableBoundaryOffset(root,range.startContainer,range.startOffset);const absEnd=contentEditableBoundaryOffset(
root,range.endContainer,range.endOffset);if(absStart<0||absEnd<absStart)return null;const items=[];let text="";let position=0;let included=false;
let lastBlock=null;const appendSeparator=()=>{const last=items[items.length-1];if(!last||last.type==="sep")return;items.push({type:"sep",analysisStart:text.
length,analysisEnd:text.length+1});text+="\n"};const walk=(node,block)=>{if(!node)return;if(node.nodeType===3){const data=String(node.data||
"");const nodeStart=position;const nodeEnd=position+data.length;position=nodeEnd;const from=Math.max(0,absStart-nodeStart);const to=Math.min(
data.length,absEnd-nodeStart);if(to<=from)return;if(included&&block!==lastBlock)appendSeparator();const analysisStart=text.length;const slice=data.
slice(from,to);items.push({type:"text",node,localStart:from,localEnd:to,analysisStart,analysisEnd:analysisStart+slice.length});text+=slice;included=
true;lastBlock=block;return}if(node.nodeType!==1)return;if(node.tagName==="BR"){if(included&&position>=absStart&&position<=absEnd)appendSeparator();
return}let nextBlock=block;if(node!==root&&typeof BLOCK_TAGS!=="undefined"&&BLOCK_TAGS.has(String(node.tagName||"").toUpperCase())){nextBlock=
node}const children=node.childNodes||[];for(let i=0;i<children.length;i+=1)walk(children[i],nextBlock)};walk(root,root);return{text,items,absStart,
absEnd}}function mapContentEditableModelEdit(model,start,end){if(!model||!Array.isArray(model.items)||end<start)return null;const items=model.
items;if(start===end){for(let i=items.length-1;i>=0;i-=1){const item=items[i];if(item.type!=="text")continue;if(start>=item.analysisStart&&start<=
item.analysisEnd){const local=item.localStart+(start-item.analysisStart);return{node:item.node,localStart:local,localEnd:local}}}for(let i=0;i<
items.length;i+=1){const item=items[i];if(item.type!=="text")continue;if(start>=item.analysisStart&&start<item.analysisEnd){const local=item.
localStart+(start-item.analysisStart);return{node:item.node,localStart:local,localEnd:local}}}return null}for(let i=0;i<items.length;i+=1){const item=items[i];
if(item.type!=="text")continue;if(start>=item.analysisStart&&end<=item.analysisEnd){return{node:item.node,localStart:item.localStart+(start-
item.analysisStart),localEnd:item.localStart+(end-item.analysisStart)}}}return null}function setContentEditableSelectionByRootOffsets(root,absStart,absEnd){
const data=collectContentEditableTextSegments(root);if(!data.segments.length)return;const start=Math.max(0,Math.min(absStart,data.length));const end=Math.
max(start,Math.min(absEnd,data.length));const startPoint=resolveTextSegmentPoint(data.segments,start,false)||resolveTextSegmentPoint(data.segments,
start,true);const endPoint=resolveTextSegmentPoint(data.segments,end,true)||resolveTextSegmentPoint(data.segments,end,false);if(!startPoint||
!endPoint||typeof document.createRange!=="function")return;try{const finalRange=document.createRange();finalRange.setStart(startPoint.node,startPoint.
offset);finalRange.setEnd(endPoint.node,endPoint.offset);const sel=getSelectionForNode(root);if(sel){sel.removeAllRanges();sel.addRange(finalRange)}}catch(_){}}
function applyContentEditablePunctuation(target,info,state){const root=target.el;const range=info.range;if(!root||!range)return false;const model=buildContentEditableSelectionModel(
root,range);if(!model||model.text!==state.expectedText)return false;const edits=Array.isArray(state.edits)?state.edits:[];if(edits.length===
0)return false;const byNode=new Map;const order=[];let totalDelta=0;for(const edit of edits){const start=Number(edit.start);const end=Number(
edit.end);const replacement=String(edit.replacement===void 0?"":edit.replacement);if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||
end<start||end>model.text.length){return false}const mapped=mapContentEditableModelEdit(model,start,end);if(!mapped)return false;let list=byNode.
get(mapped.node);if(!list){list=[];byNode.set(mapped.node,list);order.push(mapped.node)}list.push({localStart:mapped.localStart,localEnd:mapped.
localEnd,replacement});totalDelta+=replacement.length-(end-start)}if(byNode.size===0)return false;const rich=isRichTextEditorRoot(root);const richPlans=[];
for(const node of order){const list=byNode.get(node);const original=String(node.data||"");let newData=original;let minStart=Infinity;let maxEnd=-Infinity;
list.sort((a,b)=>b.localStart-a.localStart||b.localEnd-a.localEnd);for(const item of list){if(item.localStart<0||item.localEnd<item.localStart||
item.localEnd>original.length)return false;newData=newData.slice(0,item.localStart)+item.replacement+newData.slice(item.localEnd);minStart=Math.
min(minStart,item.localStart);maxEnd=Math.max(maxEnd,item.localEnd)}if(rich){const delta=newData.length-original.length;richPlans.push({node,
minStart,maxEnd,newSlice:newData.slice(minStart,maxEnd+delta)})}else{node.data=newData}}isProgrammaticEdit=true;try{if(rich){for(let i=richPlans.
length-1;i>=0;i-=1){const plan=richPlans[i];if(!plan.node||!root.contains(plan.node))return false;const domRange=document.createRange();domRange.
setStart(plan.node,plan.minStart);domRange.setEnd(plan.node,plan.maxEnd);if(!replaceContentEditableText(root,domRange,plan.newSlice))return false}}else{
for(const node of order){const newData=String(node.data||"");dispatchInputEvent(root,newData,"insertReplacementText")}}}finally{isProgrammaticEdit=
false}const selectionEnd=model.absEnd+totalDelta;setContentEditableSelectionByRootOffsets(root,model.absStart,selectionEnd);return true}function applyPunctuationPreviewState(state,info){
const target=state&&state.target;if(!target||!target.el)return false;if(target.kind==="input"){return replaceSelectionAndKeepSelected(target,
info,state.fixedText)}if(target.kind==="contenteditable"){return applyContentEditablePunctuation(target,info,state)}return false}function positionPunctuationPreview(anchor){
if(!punctPreviewEl)return;const vv=window.visualViewport;const viewportW=vv&&vv.width>0?Math.min(window.innerWidth,vv.width):window.innerWidth;
const viewportH=vv&&vv.height>0?Math.min(window.innerHeight,vv.height):window.innerHeight;const margin=8;const gap=8;const rect=typeof punctPreviewEl.
getBoundingClientRect==="function"?punctPreviewEl.getBoundingClientRect():null;const panelW=rect&&rect.width||340;const panelH=rect&&rect.height||
180;let top=anchor.bottom+gap;if(top+panelH>viewportH-margin){top=Math.max(margin,anchor.top-gap-panelH)}if(top<margin)top=margin;const maxLeft=Math.
max(margin,viewportW-panelW-margin);const desiredLeft=anchor.left+((anchor.width||0)-panelW)/2;const left=Math.min(Math.max(desiredLeft,margin),
maxLeft);punctPreviewEl.style.top=`${Math.round(top)}px`;punctPreviewEl.style.left=`${Math.round(left)}px`}function showPunctuationPreview(target,info,data,expectedText){
if(!punctPreviewEl)return;applyThemeAttributes();const fixedText=String(data.fixedText||"");const edits=Array.isArray(data.edits)?data.edits:
[];selPunctuationPreview={target,expectedText:expectedText!==void 0?expectedText:info.text,fixedText,edits,selectionCheck:captureEditContext(
target)};if(punctPreviewTitleEl){punctPreviewTitleEl.textContent=`Пунктуация · изменений: ${edits.length||Number(data.changedCount)||
1}`}if(punctPreviewTextEl)setProtectedText(punctPreviewTextEl,fixedText,true);if(punctPreviewListEl){clearProtectedLabelsWithin(punctPreviewListEl);
punctPreviewListEl.textContent="";for(const edit of edits.slice(0,8)){const item=document.createElement("div");item.className="t9-punct-item";
const from=edit.original===""?"∅":String(edit.original);const to=edit.replacement===""?"∅":String(edit.replacement);setProtectedText(item,
`${from} → ${to}${edit.reason?` · ${edit.reason}`:""}`);punctPreviewListEl.appendChild(item)}}punctPreviewEl.setAttribute("aria-hidden","\
false");const anchor=info.rect||target.el.getBoundingClientRect();measureProtectedLabels();positionPunctuationPreview(anchor);punctPreviewEl.
classList.add("is-open");paintProtectedDisplay()}function runPunctuationPreviewAction(action){const state=selPunctuationPreview;if(!state)return;
const target=state.target;if(action!=="accept"){hidePunctuationPreview();if(target&&target.el){const info=getEditableSelectionInfo(target);if(info)
showSelectionToolbar(target,info);else hideSelectionToolbar()}else{hideSelectionToolbar()}return}if(!protectedViewReady(punctPreviewEl)||!target||
!target.el||!state.selectionCheck||!state.selectionCheck()){hidePunctuationPreview();hideSelectionToolbar();return}const liveInfo=getEditableSelectionInfo(
target);if(!liveInfo){hidePunctuationPreview();hideSelectionToolbar();return}let analysisText=liveInfo.text;if(target.kind==="contenteditabl\
e"&&liveInfo.range){const model=buildContentEditableSelectionModel(target.el,liveInfo.range);if(model)analysisText=model.text}if(analysisText!==
state.expectedText){hidePunctuationPreview();hideSelectionToolbar();return}const applied=applyPunctuationPreviewState(state,liveInfo);hidePunctuationPreview();
if(applied){if(settings.showAutocorrectToast)showStatusToast("Пунктуация применена",1200);const nextInfo=getEditableSelectionInfo(
target);if(nextInfo)showSelectionToolbar(target,nextInfo);else hideSelectionToolbar()}else{if(settings.showAutocorrectToast)showStatusToast(
"Не удалось применить пунктуацию к выделению",1600);hideSelectionToolbar()}}function getEditableSelectionInfo(target){
if(!settings.selectionToolbarEnabled||!target||!target.el)return null;if(!isContextTargetAllowed(target))return null;const fieldRect=target.
el.getBoundingClientRect();if(target.kind==="input"){const el=target.el;const start=typeof el.selectionStart==="number"?el.selectionStart:-1;
const end=typeof el.selectionEnd==="number"?el.selectionEnd:-1;if(start<0||end<=start)return null;const text2=(el.value||"").slice(start,end);
if(text2.trim().length<2||text2.length>2e3)return null;const startRect=getInputCaretRect(el,fieldRect,start);const endRect=getInputCaretRect(
el,fieldRect,end);let rect2=endRect||startRect||fieldRect;if(startRect&&endRect&&Math.abs(startRect.top-endRect.top)<4){const left=Math.min(
startRect.left,endRect.left);const right=Math.max(startRect.right,endRect.right);rect2={left,right,top:Math.min(startRect.top,endRect.top),bottom:Math.
max(startRect.bottom,endRect.bottom),width:Math.abs(endRect.left-startRect.left),height:Math.max(startRect.height,endRect.height)}}return{target,
text:text2,start,end,range:null,rect:rect2}}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||sel.isCollapsed)return null;
const range=sel.getRangeAt(0);if(!target.el.contains(range.startContainer)||!target.el.contains(range.endContainer)){return null}const text=range.
toString();if(text.trim().length<2||text.length>2e3)return null;const rawRect=typeof range.getBoundingClientRect==="function"?range.getBoundingClientRect():
null;const rect=rawRect&&(rawRect.width>0||rawRect.height>0||rawRect.top>0||rawRect.left>0)?rawRect:fieldRect;return{target,text,start:-1,end:-1,
range:range.cloneRange(),rect}}function cycleSelectionCase(text){if(!text)return text;const letters=text.replace(/[^a-zA-Zа-яА-ЯёЁ]/g,
"");if(!letters)return text;const isAllUpper=letters===letters.toUpperCase()&&letters!==letters.toLowerCase();if(isAllUpper){return text.toLowerCase()}
const isAllLower=letters===letters.toLowerCase();if(isAllLower){const lower=text.toLowerCase();return lower.replace(/[a-zа-яё]/,ch=>ch.toUpperCase())}
return text.toUpperCase()}function replaceSelectionAndKeepSelected(target,info,nextText){if(!target||!target.el)return false;if(target.kind===
"input"){if(!replaceInputFieldText(target.el,nextText,info.start,info.end))return false;if(typeof target.el.setSelectionRange==="function"){
try{target.el.setSelectionRange(info.start,info.start+nextText.length)}catch(_){}}return true}if(!info.range)return false;const ok=replaceContentEditableText(
target.el,info.range,nextText);if(!ok)return false;if(nextText.indexOf("\n")===-1){const sel=getSelectionForNode(target.el);if(sel&&sel.rangeCount>
0){const endRange=sel.getRangeAt(0).cloneRange();endRange.collapse(false);const segs=collectBackwardSegments(target.el,endRange,nextText.length+
4);const newRange=buildRangeForSuffix(segs,endRange,nextText.length);if(newRange){sel.removeAllRanges();sel.addRange(newRange)}}}return true}
function showSelectionToolbar(target,info){if(!info||!ensurePopup()||!selToolbarEl)return;hidePunctuationPreview();applyThemeAttributes();hidePopup(
true);selToolbarTarget=target;selToolbarInfo=info;selToolbarOpen=true;selToolbarEl.setAttribute("aria-hidden","false");const vv=window.visualViewport;
const viewportW=vv&&vv.width>0?Math.min(window.innerWidth,vv.width):window.innerWidth;const viewportH=vv&&vv.height>0?Math.min(window.innerHeight,
vv.height):window.innerHeight;const margin=8;const gap=8;const tbRect=selToolbarEl.getBoundingClientRect?selToolbarEl.getBoundingClientRect():
null;const tbW=tbRect&&tbRect.width||240;const tbH=tbRect&&tbRect.height||30;const anchor=info.rect||target.el.getBoundingClientRect();let top=anchor.
top-gap-tbH;if(top<margin){top=Math.min(anchor.bottom+gap,Math.max(margin,viewportH-tbH-margin))}const maxLeft=Math.max(margin,viewportW-tbW-
margin);const desiredLeft=anchor.left+((anchor.width||0)-tbW)/2;const left=Math.min(Math.max(desiredLeft,margin),maxLeft);selToolbarEl.style.
top=`${Math.round(top)}px`;selToolbarEl.style.left=`${Math.round(left)}px`;selToolbarEl.classList.add("is-open")}function updateSelectionToolbar(target){
if(!target||!isTargetFocused(target)){hideSelectionToolbar();return false}const info=getEditableSelectionInfo(target);if(!info){hideSelectionToolbar();
return false}showSelectionToolbar(target,info);return true}function runSelectionToolbarAction(action){if(!selToolbarTarget||!selToolbarTarget.
el){hideSelectionToolbar(true);return}const target=selToolbarTarget;const liveInfo=getEditableSelectionInfo(target);if(!liveInfo||!liveInfo.
text){hideSelectionToolbar(true);return}const structuralUnsupported=Boolean(liveInfo.range&&!canReplaceRange(target.el,liveInfo.range));if(action!==
"punctuation")hidePunctuationPreview();if(action==="punctuation"){hidePunctuationPreview();const reqId=++selToolbarRequestId;let expectedText=liveInfo.
text;if(target.kind==="contenteditable"&&liveInfo.range){const model=buildContentEditableSelectionModel(target.el,liveInfo.range);if(model&&
model.text)expectedText=model.text}const selection=captureEditContext(target);sendBackgroundMessage({type:"T9_FIX_SELECTION",punctuationOnly:true,
text:expectedText,smartRussianCommas:settings.smartRussianCommas,typographySpaces:settings.typographySpaces!==false,typographyQuotes:settings.
typographyQuotes!==false,typographyEllipsis:settings.typographyEllipsis!==false,typographyDash:settings.typographyDash!==false,typographyRanges:settings.
typographyRanges!==false,enabledLanguages:settings.enabledLanguages},res=>{if(reqId!==selToolbarRequestId)return;if(!isTargetFocused(target)||
!isExtensionActiveOnSite(target.el)){hidePunctuationPreview();hideSelectionToolbar();return}const currentInfo=getEditableSelectionInfo(target);
let currentAnalysisText=currentInfo?currentInfo.text:"";if(currentInfo&&target.kind==="contenteditable"&&currentInfo.range){const currentModel=buildContentEditableSelectionModel(
target.el,currentInfo.range);if(currentModel)currentAnalysisText=currentModel.text}if(!currentInfo||currentAnalysisText!==expectedText||!selection()){
hidePunctuationPreview();hideSelectionToolbar();return}if(!res||!res.ok){hidePunctuationPreview();if(settings.showAutocorrectToast)showStatusToast(
"Не удалось проверить пунктуацию",1400);return}if(res.changedCount>0&&res.fixedText&&res.fixedText!==currentAnalysisText){
showPunctuationPreview(target,currentInfo,res,expectedText)}else{hidePunctuationPreview();if(settings.showAutocorrectToast)showStatusToast("\
Пунктуация уже верна",1200)}});return}if(structuralUnsupported){hideSelectionToolbar(true);return}if(action==="layout"){const converted=toggleLayoutString(
liveInfo.text);if(converted!==liveInfo.text){if(!replaceSelectionAndKeepSelected(target,liveInfo,converted))return;if(settings.showAutocorrectToast){
showStatusToast("Раскладка переключена",1200)}}const nextInfo=getEditableSelectionInfo(target);if(nextInfo)showSelectionToolbar(
target,nextInfo);else hideSelectionToolbar();return}if(action==="case"){const cycled=cycleSelectionCase(liveInfo.text);if(cycled!==liveInfo.
text){if(!replaceSelectionAndKeepSelected(target,liveInfo,cycled))return;if(settings.showAutocorrectToast){showStatusToast("Регистр изменён",
1200)}}const nextInfo=getEditableSelectionInfo(target);if(nextInfo)showSelectionToolbar(target,nextInfo);else hideSelectionToolbar();return}
if(action==="fix"){const reqId=++selToolbarRequestId;const expectedText=liveInfo.text;const selection=captureEditContext(target);sendBackgroundMessage(
{type:"T9_FIX_SELECTION",text:expectedText,allowTypos:settings.autocorrectTypos,allowLayout:settings.autocorrectLayout,autoYo:settings.yoMode===
"force",yoMode:settings.yoMode,minAutocorrectLength:settings.minAutocorrectLength,aggressiveness:settings.autocorrectAggressiveness,keyboardProximity:settings.
keyboardProximity,hyphenSupport:settings.hyphenSupport,ignoreUppercase:settings.ignoreUppercase,ignoreWordsWithDigits:settings.ignoreWordsWithDigits,
protectSlang:settings.protectSlang,priorityLanguage:settings.priorityLanguage,layoutDirection:settings.layoutDirection,smartRussianCommas:settings.
smartRussianCommas,typographySpaces:settings.typographySpaces!==false,typographyQuotes:settings.typographyQuotes!==false,typographyEllipsis:settings.
typographyEllipsis!==false,typographyDash:settings.typographyDash!==false,typographyRanges:settings.typographyRanges!==false,enabledLanguages:settings.
enabledLanguages,sessionWords:getRelevantSessionWords(target,"","next")},res=>{if(reqId!==selToolbarRequestId)return;if(!isTargetFocused(target)||
!isExtensionActiveOnSite(target.el))return;const currentInfo=getEditableSelectionInfo(target);if(!currentInfo||currentInfo.text!==expectedText||
!selection()){hideSelectionToolbar();return}if(res&&res.ok&&res.changedCount>0&&res.fixedText&&res.fixedText!==currentInfo.text){if(!replaceSelectionAndKeepSelected(
target,currentInfo,res.fixedText))return;if(settings.showAutocorrectToast){showStatusToast(`Исправлено слов: ${res.changedCount}`,
1400)}}else if(settings.showAutocorrectToast){showStatusToast("Опечаток не найдено",1200)}const nextInfo=getEditableSelectionInfo(
target);if(nextInfo)showSelectionToolbar(target,nextInfo);else hideSelectionToolbar()});return}if(action==="translit"){const reqId=++selToolbarRequestId;
const expectedText=liveInfo.text;const selection=captureEditContext(target);sendBackgroundMessage({type:"T9_TRANSLIT_SELECTION",text:expectedText,
yoMode:settings.yoMode,hyphenSupport:settings.hyphenSupport,protectSlang:settings.protectSlang},res=>{if(reqId!==selToolbarRequestId)return;
if(!isTargetFocused(target)||!isExtensionActiveOnSite(target.el))return;const currentInfo=getEditableSelectionInfo(target);if(!currentInfo||
currentInfo.text!==expectedText||!selection()){hideSelectionToolbar();return}if(res&&res.ok&&res.changedCount>0&&res.transliteratedText&&res.
transliteratedText!==currentInfo.text){if(!replaceSelectionAndKeepSelected(target,currentInfo,res.transliteratedText))return;if(settings.showAutocorrectToast){
showStatusToast(`Транслит переведён (${res.changedCount})`,1400)}}else if(settings.showAutocorrectToast){showStatusToast("Л\
атинский транслит не найден",1200)}const nextInfo=getEditableSelectionInfo(target);if(nextInfo)showSelectionToolbar(
target,nextInfo);else hideSelectionToolbar()})}}const SPEED_IDLE_MS=2500;let speedBatch=null;let speedTimer=null;let speedLast=null;let speedBefore=null;
let speedComposition=null;let speedSuggestion=null;const SPEED_EDIT_LIMIT=128;let speedEdits=new WeakMap;let speedBases=new WeakMap;function countChars(text){
let length=0;for(const ch of text||"")length++;return length}function manualChars(data){if(!data)return 0;const length=countChars(data);if(length<=
4)return length;if(!/\p{Extended_Pictographic}/u.test(data)||typeof Intl.Segmenter!=="function")return 0;const parts=new Intl.Segmenter().segment(
data)[Symbol.iterator]();parts.next();return parts.next().done?length:0}function resetSpeedTracking(){clearTimeout(speedTimer);speedEdits=new WeakMap;
speedBases=new WeakMap;speedTimer=speedBatch=speedLast=speedBefore=speedComposition=speedSuggestion=null}function flushTypingStats(stop=false){
clearTimeout(speedTimer);speedTimer=null;if(stop)speedLast=speedBefore=speedComposition=null;const speed=speedBatch;speedBatch=null;if(speed&&
settings.typingSpeedEnabled){sendBackgroundMessage({type:"T9_REPORT_TYPING_STATS",speed},()=>{})}}function canMeasureSpeed(target){return settings.
typingSpeedEnabled&&target&&!document.hidden&&!isSensitiveField(target.el)&&isTargetFocused(target)}function speedRangeChange(before,start,removed,inserted,data=null){
if(!Number.isInteger(start)||start<0)return{before,after:[],overlap:0};const end=start+removed;const delta=inserted-removed;let overlap=0;const after=[];
function add(left,right,width){if(right<=left)return;const last=after.at(-1);if(last&&last[1]===left&&last[2]===width)last[1]=right;else after.
push([left,right,width])}for(const[left,right,width]of before){add(left,Math.min(start,right),width);overlap+=Math.floor(Math.max(0,Math.min(
end,right)-Math.max(start,left))/width)}let pos=start;if(typeof data==="number"){add(pos,pos+inserted,data)}else if(data){for(const ch of data){
add(pos,pos+ch.length,ch.length);pos+=ch.length}}for(const[left,right,width]of before)add(Math.max(left,end)+delta,right+delta,width);if(after.
length>SPEED_EDIT_LIMIT)after.splice(0,after.length-SPEED_EDIT_LIMIT);return{before,after,overlap,start,removed,inserted}}function currentSpeedEdits(el){
const edits=speedEdits.get(el);if(!edits||Date.now()<edits.expires)return edits;speedEdits.delete(el);if(speedSuggestion?.el===el)speedSuggestion=
null;return null}function speedRanges(target){return currentSpeedEdits(target.el)?.ranges||[]}function speedSelectionStart(target){const el=target.
el;if(target.kind==="input")return el.selectionStart;const selection=getSelectionForNode(el);if(!selection?.rangeCount)return null;const range=selection.
getRangeAt(0);const node=range.startContainer;if(node.nodeType===3&&range.collapsed&&speedLast?.el===el&&speedBases.has(node)){return speedBases.
get(node)+range.startOffset}const offset=contentEditableBoundaryOffset(el,node,range.startOffset);speedBases=new WeakMap;if(node.nodeType===
3&&offset>=0)speedBases.set(node,offset-range.startOffset);return offset<0?null:offset}function appendSpeedEdit(stack,edit){const prev=stack.
at(-1);if(edit.merge&&prev?.merge&&prev.series===edit.series&&prev.change.start+prev.delta===edit.change.start){prev.delta+=edit.delta;prev.
output+=edit.output;prev.change.after=edit.change.after;prev.change.inserted+=edit.delta;return}stack.push(edit);if(stack.length>SPEED_EDIT_LIMIT)
stack.shift()}function rememberSpeedEdit(el,delta,output,suggested,series,merge=false,change=null){let edits=currentSpeedEdits(el);if(!edits){
const midnight=new Date(Date.now());const expires=midnight.setHours(24,0,0,0);speedEdits.set(el,edits={undo:[],redo:[],expires})}edits.redo.
length=0;if(typeof el.selectionStart==="number")edits.length=el.value.length;if(change)edits.ranges=change.after;appendSpeedEdit(edits.undo,
{delta,output,suggested,series,merge,change})}function excludeSpeedEdit(target,delta,change=null){if(!canMeasureSpeed(target))return;speedLast=
speedSuggestion=null;rememberSpeedEdit(target.el,delta,0,0,null,false,change)}function applySpeedHistory(target,delta,undo){const edits=currentSpeedEdits(
target.el);if(!edits)return;if(target.kind==="input")edits.length=target.el.value.length;const from=undo?edits.undo:edits.redo;const to=undo?
edits.redo:edits.undo;const sign=undo?-1:1;let remaining=sign*delta;let first=from.length,partial=false;while(first>0){const edit=from[--first];
if(edit.merge&&remaining>0&&remaining<edit.delta){partial=true;break}remaining-=edit.delta;if(!remaining)break;if(first===0)break;const earlier=undo?
from[first-1]:edit;const later=undo?edit:from[first-1];if(earlier.delta*later.delta<=0&&!(earlier.change?.removed&&earlier.change.inserted&&
later.change?.removed===0&&later.change.start===earlier.change.start+earlier.change.inserted))break}if(!from.length||remaining&&!partial){speedEdits.
delete(target.el);return}let output=0,suggested=0,activeOutput=0;for(let i=from.length-1;i>=first;i--){const edit=from[i];let part=edit;if(partial&&
i===first){const{before,after,start}=edit.change;const split=undo?edit.delta-remaining:remaining;const middle=speedRangeChange(after,start+split,
edit.delta-split,0).after;const left={before,after:middle,start,removed:0,inserted:split};const right={before:middle,after,start:start+split,
removed:0,inserted:edit.delta-split};part={...edit,delta:remaining,output:remaining,change:undo?right:left};edit.change=undo?left:right;edit.
delta-=remaining;edit.output-=remaining}else{from.pop()}if(part.change)edits.ranges=undo?part.change.before:part.change.after;appendSpeedEdit(
to,part);output+=sign*part.output;if(part.series?.active)activeOutput+=sign*part.output;suggested+=sign*part.suggested}if(output||suggested)
recordSpeed(target,0,output,suggested,false,{activeOutput})}function recordManualEdit(target,start,removed,data){const change=speedRangeChange(
speedRanges(target),start,removed,data.length,data);const manual=countChars(data);recordSpeed(target,manual,manual-change.overlap,0,true,null,
change,data.length-removed)}function recordSpeed(target,manual,output,suggested=0,activity=true,history=null,change=null,delta=output){if(!canMeasureSpeed(
target))return;if(!history&&!change&&delta){const caret=speedSelectionStart(target);const added=Math.max(0,delta);change=speedRangeChange(speedRanges(
target),caret==null?null:caret-added,added-delta,added,1);if(delta<0)output=-change.overlap}const now=Date.now();const date=new Date(now);const day=[
date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");if(speedBatch&&speedBatch.day!==
day)flushTypingStats(true);if(!speedBatch)speedBatch={day,manual:0,output:0,suggested:0,activeMs:0,activeManual:0,activeOutput:0};if(history){
speedBatch.activeOutput+=history.activeOutput}else{const last=speedLast?.el===target.el&&speedLast.day===day?speedLast:null;const gap=last?now-
last.at:Infinity;const series=last&&(!activity||gap>=0&&gap<=SPEED_IDLE_MS)?last.series:{active:false,manual:0,output:0};if(activity){if(last&&
last.series===series&&gap>0){speedBatch.activeMs+=gap;if(!series.active){series.active=true;speedBatch.activeManual+=series.manual;speedBatch.
activeOutput+=series.output}}speedLast={el:target.el,at:now,day,series}}if(series.active){speedBatch.activeManual+=manual;speedBatch.activeOutput+=
output}else{series.manual+=manual;series.output+=output}rememberSpeedEdit(target.el,delta,output,suggested,series,!suggested&&change?.removed===
0&&manual===delta&&delta>0&&output===delta,change)}speedBatch.manual+=manual;speedBatch.output+=output;speedBatch.suggested+=suggested;if(!speedTimer)
speedTimer=setTimeout(flushTypingStats,2800)}function speedLength(target){return target.kind==="input"?target.el.value.length:textLengthOfNode(
target.el)}function recordSuggestionSpeed(target,gain){if(!canMeasureSpeed(target))return;recordSpeed(target,0,gain,Math.max(0,gain));speedSuggestion=
{el:target.el,series:speedLast.series,edit:speedEdits.get(target.el).undo.at(-1)}}function reverseSuggestionSpeed(target,gain){if(!gain||speedSuggestion?.
el!==target.el||!canMeasureSpeed(target))return;if(!currentSpeedEdits(target.el))return;const{series,edit}=speedSuggestion;speedSuggestion=speedLast=
null;const suggested=-Math.max(0,gain);const change=edit.change&&{before:edit.change.after,after:edit.change.before};rememberSpeedEdit(target.
el,-edit.delta,-edit.output,suggested,series,false,change);recordSpeed(target,0,-edit.output,suggested,false,{activeOutput:series.active?-edit.
output:0})}function captureSpeedBefore(event){if(isProgrammaticEdit||composing||event.isComposing||!settings.typingSpeedEnabled)return;speedBefore=
null;const node=getEventTarget(event);if(event.isTrusted===false||!isExtensionActiveOnSite(node))return;const target=resolveEditableTarget(node);
if(!canMeasureSpeed(target))return;const type=event.inputType;const bulk=/^(insertFromPaste|insertFromDrop|insertReplacementText)/.test(type)||
type==="insertText"&&!manualChars(event.data);const el=target.el;const edits=currentSpeedEdits(el);if(edits&&target.kind==="input"&&edits.length!==
el.value.length){speedEdits.delete(el);speedLast=speedSuggestion=null}const history=/^history/.test(type);const start=history?null:speedSelectionStart(
target);let selected=0;if(!history&&target.kind==="input")selected=el.selectionEnd-start;else if(!history){const sel=getSelectionForNode(el);
if(sel?.rangeCount&&!sel.isCollapsed){const r=sel.getRangeAt(0);selected=contentEditableBoundaryOffset(el,r.endContainer,r.endOffset)-start}}
speedBefore={el,selected,type,start};if(type?.startsWith("delete")&&!selected&&target.kind!=="input"){const range=event.getTargetRanges?.()[0];
if(range?.startContainer?.nodeType===3&&range.startContainer===range.endContainer){speedBefore.removed=range.endOffset-range.startOffset}}if(bulk||
history||type?.startsWith("delete")&&!selected&&!speedBefore.removed){speedBefore.length=speedLength(target)}if(type==="insertText"&&/^[\uDC00-\uDFFF]/u.
test(event.data)&&start>0){speedBefore.pair=target.kind==="input"&&/[\uD800-\uDBFF]/u.test(el.value[start-1])}}function recordTypingBurstActivity(target,event){
const type=event.inputType;const before=speedBefore;speedBefore=null;if(event.isTrusted===false||event.isComposing||composing)return;if(!canMeasureSpeed(
target)){const edits=target&&speedEdits.get(target.el);if(edits&&document.hidden&&target.kind==="input"&&!isSensitiveField(target.el)&&type===
"insertText"&&target.el.selectionStart===edits.length+event.data?.length&&target.el.value.length===target.el.selectionStart)edits.length=target.
el.selectionStart;return}const matching=before&&before.el===target.el&&before.type===type;speedSuggestion=null;if(type==="historyUndo"||type===
"historyRedo"){speedLast=null;if(matching)applySpeedHistory(target,speedLength(target)-before.length,type==="historyUndo");else speedEdits.delete(
target.el);return}const selected=matching?before.selected:0;const start=matching?before.start:null;if(type==="insertText"&&manualChars(event.
data)){if(matching&&before.pair){const change=speedRangeChange(speedRanges(target),start-1,1,2,2);recordSpeed(target,0,0,0,false,null,change,
1)}else{recordManualEdit(target,start,selected,event.data)}}else if(type==="insertLineBreak"||type==="insertParagraph"){recordManualEdit(target,
start,selected,"\n")}else if(matching&&type?.startsWith("delete")){const removed=selected||before.removed||Math.max(0,before.length-speedLength(
target));const pos=start!=null&&!selected&&type.endsWith("Backward")?start-removed:start;recordManualEdit(target,pos,removed,"")}else if(matching&&
before.length!=null){const delta=speedLength(target)-before.length;const change=speedRangeChange(speedRanges(target),start,selected,delta+selected);
excludeSpeedEdit(target,delta,change)}else if(type!=="insertFromComposition"){speedLast=null;speedEdits.delete(target.el)}}function sendBackgroundMessage(payload,callback){
if(typeof chrome==="undefined"||!chrome.runtime||!chrome.runtime.sendMessage){callback(null);return}try{chrome.runtime.sendMessage(payload,response=>{
if(chrome.runtime.lastError){callback(null);return}callback(response||null)})}catch(_){callback(null)}}function flushClientLatency(){if(latencyFlushTimer){
clearTimeout(latencyFlushTimer);latencyFlushTimer=null}if(pendingLatencySamples.length===0){pendingLatencySumMs=0;pendingLatencyCount=0;return}
const entries=pendingLatencySamples.slice();pendingLatencySamples=[];pendingLatencySumMs=0;pendingLatencyCount=0;sendBackgroundMessage({type:"\
T9_REPORT_LATENCY",entries},()=>{})}function reportClientLatency(ms,msgType,stage="client"){if(!Number.isFinite(ms)||ms<0||ms>6e4)return;if(stage===
"client"){pendingLatencySumMs+=ms;pendingLatencyCount+=1}pendingLatencySamples.push({stage:stage==="render"?"render":"client",ms,msgType:msgType||
""});if(pendingLatencySamples.length>=8){flushClientLatency();return}if(!latencyFlushTimer){latencyFlushTimer=setTimeout(()=>{latencyFlushTimer=
null;flushClientLatency()},1500)}}function reportRenderLatency(renderStartMs,msgType){if(!Number.isFinite(renderStartMs))return;if(typeof requestAnimationFrame===
"function"){requestAnimationFrame(()=>{const dt=performance.now()-renderStartMs;if(Number.isFinite(dt)&&dt>=0&&dt<6e4){reportClientLatency(dt,
msgType,"render")}})}else{const dt=performance.now()-renderStartMs;if(Number.isFinite(dt)&&dt>=0&&dt<6e4){reportClientLatency(dt,msgType,"re\
nder")}}}let visibleView=null;let viewTimer=null;function reportView(surface,event){sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",kind:"\
suggestion_view",surface,event},()=>{})}function finishSuggestionView(event){if(!visibleView)return;clearTimeout(viewTimer);const cur=visibleView;
visibleView=null;reportView(cur.surface,cur.typing?"continued":event)}function continueSuggestionView(){if(!visibleView)return;visibleView.typing=
true;clearTimeout(viewTimer);viewTimer=setTimeout(()=>finishSuggestionView("continued"),450)}function observeSuggestionView(target,info){const first=suggestions[0];
const request=activeUsagePopup;if(!first||!request||!popupEl||!isOpen)return;requestAnimationFrame(()=>{if(request!==activeUsagePopup||!isOpen||
!isTargetFocused(target)||document.hidden||!popupEl||!popupEl.classList.contains("is-open"))return;const rect=popupEl.getBoundingClientRect();
if(!rect.width||!rect.height||rect.right<=0||rect.bottom<=0||rect.left>=window.innerWidth||rect.top>=window.innerHeight)return;const surface=popupEl.
getAttribute("data-ghost-mode")||"popup";if(visibleView&&visibleView.el===target.el&&visibleView.start===info.start&&visibleView.first===first&&
visibleView.surface===surface){clearTimeout(viewTimer);visibleView.typing=false;return}finishSuggestionView("closed");visibleView={el:target.
el,start:info.start,first,surface,typing:false};reportView(surface,"shown")})}function markUsagePopupShown(target,wordInfo,mode){if(!target||
!target.el||!wordInfo||isSensitiveField(target.el))return;const sig=mode==="next"?`${target.kind}:${wordInfo.start}:n:${wordInfo.prevWord||wordInfo.
prevPunct||""}`:`${target.kind}:${wordInfo.start}:p`;if(activeUsagePopup&&activeUsagePopup.el===target.el&&activeUsagePopup.sig===sig){return}
if(activeUsagePopup&&!activeUsagePopup.accepted&&!activeUsagePopup.dismissed){activeUsagePopup.dismissed=true;sendBackgroundMessage({type:"T\
9_RECORD_USAGE_EVENT",kind:"suggestion_dismissed"},()=>{})}activeUsagePopup={sig,el:target.el,accepted:false,dismissed:false};sendBackgroundMessage(
{type:"T9_RECORD_USAGE_EVENT",kind:"suggestion_shown"},()=>{})}function markUsagePopupClosed(){if(visibleView&&!visibleView.typing)finishSuggestionView(
"closed");if(!activeUsagePopup)return;const cur=activeUsagePopup;activeUsagePopup=null;if(!cur.accepted&&!cur.dismissed){cur.dismissed=true;
sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",kind:"suggestion_dismissed"},()=>{})}}function getCursorContextSnapshot(target){if(!target||
!target.el)return null;if(target.kind==="input"){const el=target.el;if(el.selectionStart!==el.selectionEnd)return null;const pos=typeof el.selectionStart===
"number"?el.selectionStart:0;const val=el.value||"";return`in:${pos}:${val.slice(Math.max(0,pos-64),pos)}`}const sel=getSelectionForNode(target.
el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return null;const caretRange=editorRange(target.el,sel);if(!target.el.contains(caretRange.
startContainer))return null;const segments=collectBackwardSegments(target.el,caretRange,64);return`ce:${segments.map(s=>s.text).join("")}`}function captureEditContext(target){
const el=target.el;if(target.kind==="input"){const{value,selectionStart,selectionEnd}=el;return()=>isTargetFocused(target)&&el.value===value&&
el.selectionStart===selectionStart&&el.selectionEnd===selectionEnd}const sel=getSelectionForNode(el);if(!sel||!sel.rangeCount)return()=>false;
const{startContainer,startOffset,endContainer,endOffset}=editorRange(el,sel);const text=el.textContent;return()=>{const current=getSelectionForNode(
el);if(!isTargetFocused(target)||!current||!current.rangeCount||el.textContent!==text)return false;const range=editorRange(el,current);return range.
startContainer===startContainer&&range.startOffset===startOffset&&range.endContainer===endContainer&&range.endOffset===endOffset}}let suggestionContext=null;
function canAcceptSuggestion(target,index=selectedIndex){return target&&activeTarget&&activeTarget.el===target.el&&!previewOnly(target.el)&&
protectedSuggestionViewReady(index)&&isContextTargetAllowed(target)&&suggestionContext&&suggestionContext()&&(settings.popupLayout!=="ghost"||
ghostStillVisible(target))}function updateForTarget(target,{ignoreDismissed=false,continuation=null}={}){if(popupDelayTimer){clearTimeout(popupDelayTimer);
popupDelayTimer=null}if(!isExtensionActiveOnSite(target&&target.el)){debugLog("Пропуск updateForTarget: расширение неактивно на сайте/поле");
resetRuntimeState();return}if(suggestionContext&&(!suggestionContext()||!activeTarget||activeTarget.el!==target.el)){hidePopup(true)}const reqId=++latestRequestId;
const wantSuggestions=settings.showSuggestions;const wantTypos=settings.autocorrectTypos;const wantLayout=settings.autocorrectLayout;const wantYo=settings.
yoMode==="force";const wantEmoji=settings.emojiSuggestions;const limit=Math.min(Math.max(Number(settings.maxSuggestions)||5,3),MAX_LIMIT);if(!wantSuggestions&&
!wantTypos&&!wantLayout&&!wantYo&&!wantEmoji){debugLog("Скрытие плашки: все функции подсказок и автозамены отключены");
hidePopup();return}const wordInfo=getTokenBeforeCursor(target);if(!wordInfo){latestRequestId+=1;dismissedSignature=null;hidePopup();return}const matchesField=captureEditContext(
target);const signature=getFieldSignature(target,wordInfo);const span=wordInfo.wordRange;const startNode=span&&span.startContainer;const endNode=span&&
span.endContainer;const startOffset=span&&span.startOffset;const endOffset=span&&span.endOffset;suggestionContext=()=>{if(reqId!==latestRequestId||
!matchesField())return false;const current=getTokenBeforeCursor(target);if(span&&(!current||!current.wordRange||current.wordRange.startContainer!==
startNode||current.wordRange.endContainer!==endNode||current.wordRange.startOffset!==startOffset||current.wordRange.endOffset!==endOffset))return false;
return current&&current.mode===wordInfo.mode&&current.start===wordInfo.start&&current.end===wordInfo.end&&getFieldSignature(target,current)===
signature};if(wordInfo.prefix&&ignoredWordsSet.has(wordInfo.prefix.toLowerCase())){debugLog("Слово в словаре исключений");
latestRequestId+=1;currentAutocorrect=null;currentAutocorrectReason=null;hidePopup();return}if(wordInfo.mode==="calc"&&wordInfo.calcResult){
if(!wantSuggestions){hidePopup();return}const expectedSignature2=getFieldSignature(target,wordInfo);if(!ignoreDismissed&&dismissedSignature===
expectedSignature2){return}if(ignoreDismissed){dismissedSignature=null}const resList=[wordInfo.calcResult.valueText];if(wordInfo.calcResult.
withExprText&&wordInfo.calcResult.withExprText!==wordInfo.calcResult.valueText){resList.push(wordInfo.calcResult.withExprText)}activeTarget=
target;currentMode="calc";currentEmoji=null;currentAutocorrect=null;currentAutocorrectReason=null;currentTranslitWord=null;currentMidWordFix=
null;currentIsMidWord=false;suggestions=resList.slice(0,limit);suggestionSources=[];selectedIndex=0;isOpen=true;renderSuggestions(wordInfo.prefix,
wordInfo.calcResult.kind==="convert"?"конвертер":"калькулятор");positionPopup(target,wordInfo.wordRange||null);return}if(wordInfo.
mode==="next"){if(!wantSuggestions||!settings.bigramSuggestions||!wordInfo.prevWord&&wordInfo.prevPunct!==","){hidePopup();return}const expectedSignature2=getFieldSignature(
target,wordInfo);if(!ignoreDismissed&&dismissedSignature===expectedSignature2){return}if(ignoreDismissed){dismissedSignature=null}const dispatchNextQuery=()=>{
if(!isContextTargetAllowed(target)||!isTargetFocused(target)){resetRuntimeState();return}const expectedCursorSnap=getCursorContextSnapshot(target);
const queryStartedAt=performance.now();const topicWords=collectTopicWords(target,null,`${wordInfo.prev2Word||""}	${wordInfo.prevWord||""}	${wordInfo.
prevPunct||""}`);const sessionWords=getRelevantSessionWords(target,"","next");sendBackgroundMessage({type:"T9_NEXT_WORD",prevWord:wordInfo.prevWord||
"",prev2Word:wordInfo.prev2Word||"",prev3Word:wordInfo.prev3Word||"",prev4Word:wordInfo.prev4Word||"",leftContext:wordInfo.leftContext||[],prevPunct:wordInfo.
prevPunct||"",prevClauseWord:wordInfo.prevClauseWord||"",isBOS:Boolean(wordInfo.isBOS),sessionWords,topicWords,semanticRerank:settings.semanticRerank,
neuralRerank:settings.neuralRerank,siteHost:getCurrentSiteKey(),siteStyleAdaptation:settings.siteStyleAdaptation,ghostCompose:Boolean(settings.
ghostCompose&&settings.popupLayout==="ghost"),limit},response=>{if(reqId!==latestRequestId||!suggestionContext||!suggestionContext())return;
if(!isContextTargetAllowed(target)||!settings.showSuggestions||!settings.bigramSuggestions){hidePopup();return}if(!isTargetFocused(target))return;
if(dismissedSignature===expectedSignature2)return;if(expectedCursorSnap&&getCursorContextSnapshot(target)!==expectedCursorSnap)return;const currentWordInfo=getTokenBeforeCursor(
target);if(!currentWordInfo||currentWordInfo.mode!=="next"||getFieldSignature(target,currentWordInfo)!==expectedSignature2){return}if(!response||
!response.ok||!Array.isArray(response.suggestions)||response.suggestions.length===0){hidePopup();return}const roundTripMs=performance.now()-
queryStartedAt;const renderStartMs=performance.now();reportClientLatency(roundTripMs,"T9_NEXT_WORD","client");const searchMs=typeof response.
tookMs==="number"?response.tookMs:roundTripMs;activeTarget=target;currentMode="next";currentEmoji=null;currentAutocorrect=null;currentAutocorrectReason=
null;currentTranslitWord=null;suggestions=response.suggestions.slice(0,limit);if(settings.popupLayout==="ghost"&&settings.ghostCompose&&response.
composePhrase&&suggestions.length>0&&String(suggestions[0]).indexOf(" ")===-1){suggestions[0]=String(response.composePhrase)}suggestionSources=
Array.isArray(response.suggestionSources)?response.suggestionSources.slice(0,limit):[];selectedIndex=0;isOpen=true;renderSuggestions("",`${searchMs.
toFixed(2)} мс`);positionPopup(target,currentWordInfo.wordRange||null);if(isOpen)markUsagePopupShown(target,currentWordInfo,"next");observeSuggestionView(
target,currentWordInfo);reportRenderLatency(renderStartMs,"T9_NEXT_WORD")})};const delayMs2=!isOpen&&settings.popupDelayMs>0?settings.popupDelayMs:
0;if(delayMs2>0){popupDelayTimer=setTimeout(()=>{popupDelayTimer=null;if(isTargetFocused(target))dispatchNextQuery()},delayMs2)}else{dispatchNextQuery()}
return}if(wordInfo.mode==="snippet"&&wordInfo.snippet){if(!wantSuggestions){hidePopup();return}const formatted=formatSnippetExpansion(wordInfo.
snippet.expansion,wordInfo.prefix,wordInfo.snippet.caseSensitive);activeTarget=target;currentMode="prefix";currentEmoji=null;currentTranslitWord=
null;currentAutocorrect={signature:getFieldSignature(target,wordInfo),word:formatted,reason:"snippet"};currentAutocorrectReason="snippet";suggestions=
[formatted];selectedIndex=0;isOpen=true;renderSuggestions(wordInfo.prefix,"сниппет");positionPopup(target,wordInfo.wordRange||null);return}
const expectedSignature=getFieldSignature(target,wordInfo);if(!ignoreDismissed&&dismissedSignature===expectedSignature){debugLog("Плашка скр\
ыта пользователем (Esc)");return}if(ignoreDismissed){dismissedSignature=null}const allowAutocorrect=wordInfo.canAutocorrect&&
!wordInfo.isMidWord&&(wantTypos||wantLayout||wantYo)&&undoneSignature!==expectedSignature;const matchedEmoji=!wordInfo.isMidWord?getEmojiForWord(
wordInfo.prefix):null;if(!wantSuggestions&&!allowAutocorrect&&!matchedEmoji){currentAutocorrect=null;currentAutocorrectReason=null;hidePopup();
return}if(continuation&&settings.popupLayout==="ghost"&&wantSuggestions&&!wordInfo.isMidWord&&!wordInfo.snippet&&wordInfo.mode==="prefix"&&wordInfo.
prefix.length===continuation.prefix.length+1&&wordInfo.prefix.startsWith(continuation.prefix)&&continuation.word.startsWith(wordInfo.prefix)&&
continuation.word.length>wordInfo.prefix.length&&!ignoredWordsSet.has(continuation.word.toLowerCase())){const context=suggestionContext;activeTarget=
target;suggestions=[continuation.word];suggestionSources=[continuation.source];selectedIndex=0;isOpen=true;renderSuggestions(wordInfo.prefix,
"");positionPopup(target,wordInfo.wordRange||null);if(!isOpen)suggestionContext=context;else{markUsagePopupShown(target,wordInfo,"prefix");observeSuggestionView(
target,wordInfo)}}const executeQuery=()=>{if(!isContextTargetAllowed(target)||!isTargetFocused(target)){resetRuntimeState();return}const expectedCursorSnap=getCursorContextSnapshot(
target);const queryStartedAt=performance.now();const topicWords=collectTopicWords(target,wordInfo.prefix.toLowerCase(),`${wordInfo.prev2Word||
""}	${wordInfo.prevWord||""}	${wordInfo.prevPunct||""}`);const sessionWords=getRelevantSessionWords(target,wordInfo.prefix,wantSuggestions?"\
prefix":"autocorrect");const messagePayload=wantSuggestions?{type:"T9_QUERY",prefix:wordInfo.prefix,fullWord:wordInfo.isMidWord?wordInfo.fullWord:
"",prevWord:wordInfo.prevWord||"",prev2Word:wordInfo.prev2Word||"",prev3Word:wordInfo.prev3Word||"",prev4Word:wordInfo.prev4Word||"",leftContext:wordInfo.
leftContext||[],prevPunct:wordInfo.prevPunct||"",prevClauseWord:wordInfo.prevClauseWord||"",isBOS:Boolean(wordInfo.isBOS),sessionWords,topicWords,
limit,allowAutocorrect,allowTypos:wantTypos,allowLayout:wantLayout,autoYo:wantYo,yoMode:settings.yoMode,minAutocorrectLength:settings.minAutocorrectLength,
aggressiveness:settings.autocorrectAggressiveness,keyboardProximity:settings.keyboardProximity,hyphenSupport:settings.hyphenSupport,ignoreUppercase:settings.
ignoreUppercase,protectSlang:settings.protectSlang,translitSuggestions:settings.translitSuggestions,semanticRerank:settings.semanticRerank,neuralRerank:settings.
neuralRerank,siteHost:getCurrentSiteKey(),siteStyleAdaptation:settings.siteStyleAdaptation,ghostCompose:Boolean(settings.ghostCompose&&settings.
popupLayout==="ghost"),priorityLanguage:settings.priorityLanguage,layoutDirection:settings.layoutDirection}:{type:"T9_AUTOCORRECT",word:wordInfo.
prefix,prevWord:wordInfo.prevWord||"",prev2Word:wordInfo.prev2Word||"",prev3Word:wordInfo.prev3Word||"",prev4Word:wordInfo.prev4Word||"",leftContext:wordInfo.
leftContext||[],prevPunct:wordInfo.prevPunct||"",prevClauseWord:wordInfo.prevClauseWord||"",isBOS:Boolean(wordInfo.isBOS),sessionWords,topicWords,
allowTypos:wantTypos,allowLayout:wantLayout,autoYo:wantYo,yoMode:settings.yoMode,minAutocorrectLength:settings.minAutocorrectLength,aggressiveness:settings.
autocorrectAggressiveness,keyboardProximity:settings.keyboardProximity,hyphenSupport:settings.hyphenSupport,ignoreUppercase:settings.ignoreUppercase,
protectSlang:settings.protectSlang,priorityLanguage:settings.priorityLanguage,layoutDirection:settings.layoutDirection};sendBackgroundMessage(
messagePayload,response=>{if(reqId!==latestRequestId||!suggestionContext||!suggestionContext())return;if(!isContextTargetAllowed(target)){resetRuntimeState();
return}if(!isTargetFocused(target))return;if(dismissedSignature===expectedSignature)return;if(expectedCursorSnap&&getCursorContextSnapshot(target)!==
expectedCursorSnap)return;const currentWordInfo=getTokenBeforeCursor(target);if(!currentWordInfo||currentWordInfo.mode!=="prefix"||getFieldSignature(
target,currentWordInfo)!==expectedSignature){return}if(!response||!response.ok){if(response&&response.blocked){if(isSubframeWindow()){topSitePolicy.
resolved=true;topSitePolicy.allowed=false}resetRuntimeState()}else{hidePopup()}return}const autocorrectWord=response.autocorrect?applyCase(response.
autocorrect,currentWordInfo.prefix):null;currentAutocorrect=allowAutocorrect&&autocorrectWord&&autocorrectWord!==currentWordInfo.prefix&&!ignoredWordsSet.
has(autocorrectWord.toLowerCase())?{signature:expectedSignature,word:autocorrectWord,reason:response.autocorrectReason||"typo"}:null;currentAutocorrectReason=
currentAutocorrect?currentAutocorrect.reason:null;const liveEmoji=!currentWordInfo.isMidWord?getEmojiForWord(currentWordInfo.prefix):null;if(!settings.
showSuggestions&&!liveEmoji){currentMidWordFix=null;hidePopup(true,true);return}const rawSugList=Array.isArray(response.suggestions)?response.
suggestions:[];const rawSrcList=Array.isArray(response.suggestionSources)?response.suggestionSources:[];const sourceByLower=new Map;for(let si=0;si<
rawSugList.length;si+=1){if(rawSrcList[si]){sourceByLower.set(String(rawSugList[si]).toLowerCase(),rawSrcList[si])}}let nextSuggestions=settings.
showSuggestions&&Array.isArray(response.suggestions)?response.suggestions.filter(w=>!ignoredWordsSet.has(String(w).toLowerCase())).map(word=>applyCase(
word,currentWordInfo.prefix)):[];currentIsMidWord=Boolean(currentWordInfo.isMidWord);let nextMidWordFix=null;if(currentWordInfo.isMidWord&&currentWordInfo.
fullWord){const fullLower=currentWordInfo.fullWord.toLowerCase();nextSuggestions=nextSuggestions.filter(w=>w.toLowerCase()!==fullLower);if(response.
fullWordFix&&settings.showSuggestions){const midFix=applyCase(response.fullWordFix,currentWordInfo.fullWord);if(midFix&&midFix.toLowerCase()!==
fullLower&&!ignoredWordsSet.has(midFix.toLowerCase())){nextSuggestions=[midFix,...nextSuggestions.filter(w=>w.toLowerCase()!==midFix.toLowerCase())];
nextMidWordFix={word:midFix,reason:response.fullWordFixReason||"typo"}}}}currentMidWordFix=nextMidWordFix;nextSuggestions=nextSuggestions.slice(
0,limit);if(settings.popupLayout==="ghost"&&settings.ghostCompose&&response.composePhrase&&!currentAutocorrect&&!currentMidWordFix&&!currentIsMidWord&&
nextSuggestions.length>0&&String(nextSuggestions[0]).indexOf(" ")===-1){const composed=applyCase(String(response.composePhrase),currentWordInfo.
prefix);if(composed.toLowerCase().startsWith(currentWordInfo.prefix.toLowerCase())){nextSuggestions[0]=composed}}if(nextSuggestions.length===
0&&!liveEmoji){hidePopup();return}const nextSources=nextSuggestions.map(w=>{return sourceByLower.get(String(w).toLowerCase())||""});const roundTripMs=performance.
now()-queryStartedAt;const renderStartMs=performance.now();reportClientLatency(roundTripMs,"T9_QUERY","client");const searchMs=typeof response.
tookMs==="number"?response.tookMs:roundTripMs;const timingText=`${searchMs.toFixed(2)} мс`;activeTarget=target;currentMode="prefix";currentEmoji=
liveEmoji;currentTranslitWord=settings.translitSuggestions&&response.translitWord?applyCase(response.translitWord,currentWordInfo.prefix):null;
suggestions=nextSuggestions;suggestionSources=nextSources;selectedIndex=0;isOpen=true;renderSuggestions(currentWordInfo.prefix,timingText);positionPopup(
target,currentWordInfo.wordRange||null);if(isOpen&&suggestions.length)markUsagePopupShown(target,currentWordInfo,"prefix");observeSuggestionView(
target,currentWordInfo);reportRenderLatency(renderStartMs,"T9_QUERY")})};const delayMs=!isOpen&&settings.popupDelayMs>0?settings.popupDelayMs:
0;if(delayMs>0){debugLog("Отложенный показ",delayMs);popupDelayTimer=setTimeout(()=>{popupDelayTimer=null;if(isTargetFocused(
target))executeQuery()},delayMs)}else{executeQuery()}}function applyEmojiSuggestion(){if(!canAcceptSuggestion(activeTarget)||!currentEmoji){
hidePopup();return}const emojiText=` ${currentEmoji}`;const wordInfo=getTokenBeforeCursor(activeTarget);if(!wordInfo||wordInfo.mode!=="prefi\
x"){hidePopup();return}latestRequestId+=1;lastAutocorrect=null;if(activeTarget.kind==="input"){activeTarget.el.focus({preventScroll:true});if(!replaceInputFieldText(
activeTarget.el,emojiText,wordInfo.end,wordInfo.end))return false}else{const endRange=wordInfo.wordRange.cloneRange();endRange.collapse(false);
if(!replaceContentEditableText(activeTarget.el,endRange,emojiText))return false}dismissedSignature=null;hidePopup()}function isLayoutDirAllowedClient(fromId,toId){
const dir=settings.layoutDirection||"both";if(dir==="en_to_ru")return fromId==="en"&&toId==="ru";if(dir==="ru_to_en")return fromId==="ru"&&toId===
"en";return true}function toggleLayoutString(text){if(REGISTRY){const activeLangs=REGISTRY.getActiveLanguages(settings.enabledLanguages);const activeSet=new Set(
activeLangs.map(l=>l.id));const switchableLangs=REGISTRY.languages.filter(lang=>lang.layoutFullMap&&lang.layoutSwitchTarget&&activeSet.has(lang.
layoutSwitchTarget)&&isLayoutDirAllowedClient(lang.id,lang.layoutSwitchTarget));if(switchableLangs.length>0){let dominantLang=switchableLangs[0];
let bestCount=-1;for(let l=0;l<switchableLangs.length;l+=1){const matches=text.match(switchableLangs[l].singleLangLayoutTokensRe);const cnt=matches?
matches.length:0;if(cnt>bestCount){bestCount=cnt;dominantLang=switchableLangs[l]}}const map2=dominantLang.layoutFullMap;let result2="";for(let i=0;i<
text.length;i+=1){const ch=text[i];result2+=map2[ch]||ch}return result2}return text}let ruCount=0;let enCount=0;for(let i=0;i<text.length;i+=
1){const ch=text[i];if(/[а-яА-ЯёЁ]/.test(ch)){ruCount+=1}else if(/[a-zA-Z]/.test(ch)){enCount+=1}}const map=ruCount>enCount?FALLBACK_RU_TO_EN:
FALLBACK_EN_TO_RU;let result="";for(let i=0;i<text.length;i+=1){const ch=text[i];result+=map[ch]||ch}return result}function convertLayoutByHotkey(target){
latestRequestId+=1;lastAutocorrect=null;lastAcceptedSuggestion=null;hidePopup();if(target.kind==="input"){const el=target.el;const start=typeof el.
selectionStart==="number"?el.selectionStart:0;const end=typeof el.selectionEnd==="number"?el.selectionEnd:0;const value=el.value||"";if(start!==
end){const selected=value.slice(start,end);const converted=toggleLayoutString(selected);if(!replaceInputFieldText(el,converted,start,end))return false;
if(typeof el.setSelectionRange==="function"){try{el.setSelectionRange(start,start+converted.length)}catch(_){}}if(converted!==selected&&settings.
showAutocorrectToast){showStatusToast("Раскладка переключена",1200)}return}const lineStart=value.lastIndexOf("\n",start-
1)+1;const lineBeforeCaret=value.slice(lineStart,start);const trailingSpacesMatch=lineBeforeCaret.match(/[ \t]+$/);const trailingLen2=trailingSpacesMatch?
trailingSpacesMatch[0].length:0;const trimmedLine=lineBeforeCaret.slice(0,lineBeforeCaret.length-trailingLen2);if(!trimmedLine)return;sendBackgroundMessage(
{type:"T9_FIND_LAYOUT_SPAN",lineText:trimmedLine,layoutDirection:settings.layoutDirection},res=>{if(!res||!res.ok||res.startIdx<0)return;if(!isTargetFocused(
target))return;if((el.value||"")!==value||el.selectionStart!==start||el.selectionEnd!==end)return;const spanStart=lineStart+res.startIdx;const spanEnd=start-
trailingLen2;if(spanEnd<=spanStart)return;const rawSpan=value.slice(spanStart,spanEnd);const converted=toggleLayoutString(rawSpan);if(!replaceInputFieldText(
el,converted,spanStart,spanEnd))return false;if(typeof el.setSelectionRange==="function"){try{el.setSelectionRange(spanStart+converted.length+
trailingLen2,spanStart+converted.length+trailingLen2)}catch(_){}}if(converted!==rawSpan&&settings.showAutocorrectToast){showStatusToast("Рас\
кладка переключена",1200)}});return}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0)return;const range=sel.
getRangeAt(0);if(!target.el.contains(range.startContainer))return;if(!sel.isCollapsed){const selected=range.toString();if(!selected)return;const converted=toggleLayoutString(
selected);if(!replaceContentEditableText(target.el,range,converted))return false;if(converted!==selected&&settings.showAutocorrectToast){showStatusToast(
"Раскладка переключена",1200)}return}const segments=collectBackwardSegments(target.el,range,256,32);if(segments.length===
0)return;const fullText=segments.map(s=>s.text).join("").replace(/\u00A0/g," ");const trailingMatch=fullText.match(/[ \t]+$/);const trailingLen=trailingMatch?
trailingMatch[0].length:0;const trimmed=fullText.slice(0,fullText.length-trailingLen);if(!trimmed)return;const stillCurrent=captureEditContext(
target);sendBackgroundMessage({type:"T9_FIND_LAYOUT_SPAN",lineText:trimmed,layoutDirection:settings.layoutDirection},res=>{if(!res||!res.ok||
res.startIdx<0)return;if(!stillCurrent())return;const charCount=fullText.length-res.startIdx;const replaceRange=buildRangeForSuffix(segments,
range,charCount);if(!replaceRange)return;const rawText=replaceRange.toString().replace(/\u00A0/g," ");const body=rawText.slice(0,rawText.length-
trailingLen);const tail=rawText.slice(rawText.length-trailingLen);const convertedBody=toggleLayoutString(body);if(!replaceContentEditableText(
target.el,replaceRange,convertedBody+tail))return false;if(convertedBody!==body&&settings.showAutocorrectToast){showStatusToast("Раскладка п\
ереключена",1200)}})}function tryDoubleSpaceToDot(target){if(!settings.doubleSpaceDot)return false;if(target.kind==="input"){const el=target.
el;if(typeof el.selectionStart!=="number"||el.selectionStart!==el.selectionEnd){return false}const caret=el.selectionStart;const before=(el.
value||"").slice(0,caret);if(!/[^\s.,!?;:…\-—–] $/.test(before)){return false}if(!replaceInputFieldText(el,". ",caret-1,caret))return false;
return true}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return false;const caretRange=sel.getRangeAt(
0);if(!target.el.contains(caretRange.startContainer))return false;const segments=collectBackwardSegments(target.el,caretRange,8);if(segments.
length===0)return false;const rawText=segments.map(s=>s.text).join("").replace(/\u00A0/g," ");if(!/[^\s.,!?;:…\-—–] $/.test(rawText)){
return false}const spaceRange=buildRangeForSuffix(segments,caretRange,1);if(!spaceRange)return false;if(!replaceContentEditableText(target.el,
spaceRange,". "))return false;return true}function shouldAutoCapitalize(target){if(!settings.autoCapitalize)return false;if(target.kind==="i\
nput"){const el=target.el;if(typeof el.selectionStart!=="number"||el.selectionStart!==el.selectionEnd){return false}const caret=el.selectionStart;
const val=el.value||"";const before=val.slice(0,caret);const after=val.slice(caret);if(WORD_CHAR_RE.test(after))return false;if(before.trim()===
""&&val.trim()==="")return true;return/[.!?][ \t\r\n]+$/.test(before)}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||
!sel.isCollapsed)return false;const caretRange=sel.getRangeAt(0);if(!target.el.contains(caretRange.startContainer))return false;const nextChar=getCharAfterCaret(
target.el,caretRange);if(nextChar&&WORD_CHAR_RE.test(nextChar))return false;const segments=collectBackwardSegments(target.el,caretRange,24);
const cleanText=segments.map(s=>s.text).join("").replace(/[\u200B-\u200D\uFEFF\u00A0]/g," ");if(/[.!?][ \t\r\n]+$/.test(cleanText)){return true}
const wholeClean=(target.el.textContent||"").replace(/[\u200B-\u200D\uFEFF\u00A0]/g,"");return cleanText.trim()===""&&wholeClean.trim()===""}
function replaceCompletionRange(el,range,replacement){const node=range?.startContainer;const offset=range?.startOffset;if(node?.nodeType===3&&
node===range.endContainer&&node.data[offset-1]==="\n"){const first=Array.from(range.toString())[0];if(first&&replacement.startsWith(first)){
range=range.cloneRange();range.setStart(node,offset+first.length);replacement=replacement.slice(first.length)}}return replaceContentEditableText(
el,range,replacement)}function applySuggestion(index,options={}){if(!protectedSuggestionViewReady(index))return false;if(index<0||index>=suggestions.
length||!canAcceptSuggestion(activeTarget,index)){hidePopup();return false}const acceptedTarget=activeTarget;const rawCandidate=suggestions[index];
const acceptedRank=index+1;const acceptedSource=suggestionSources[index]||"";const wordInfo=getTokenBeforeCursor(acceptedTarget);if(!wordInfo){
hidePopup();return false}const isCalc=wordInfo.mode==="calc"||currentMode==="calc";if(wordInfo.mode==="snippet"){return applyAutocorrectNow(
acceptedTarget,wordInfo,rawCandidate,settings.insertSpaceAfterAccept?" ":"",true)}const firstWordOnly=Boolean(options&&options.firstWordOnly)&&
!isCalc;const firstSpaceIdx=firstWordOnly?String(rawCandidate||"").indexOf(" "):-1;const word=firstSpaceIdx>0?String(rawCandidate).slice(0,firstSpaceIdx):
rawCandidate;const isMidWord=Boolean(wordInfo.isMidWord);const originalPrefix=wordInfo.prefix||"";const canBackspaceUndo=wordInfo.mode==="pr\
efix"&&!isCalc&&!isMidWord&&Boolean(originalPrefix)&&word.length>originalPrefix.length;const isSensitive=isSensitiveField(acceptedTarget.el);
let appendSpace="";if(!isCalc&&!isMidWord&&(settings.insertSpaceAfterAccept||firstWordOnly)){if(acceptedTarget.kind==="input"){const nextChar=(acceptedTarget.
el.value||"").slice(wordInfo.end,wordInfo.end+1);if(!nextChar||!/^\s/.test(nextChar)){appendSpace=" "}}else if(wordInfo.wordRange){const endProbe=wordInfo.
wordRange.cloneRange();endProbe.collapse(false);const nextChar=getCharAfterCaret(acceptedTarget.el,endProbe);if(!nextChar||!/^\s/.test(nextChar)){
appendSpace=" "}}}const insertText=word+appendSpace;debugLog(isCalc?"Принят расчёт":"Принята подсказка",Boolean(
appendSpace));if(!canAcceptSuggestion(acceptedTarget,index))return false;const applied=acceptedTarget.kind==="input"?replaceInputFieldText(acceptedTarget.
el,insertText,wordInfo.start,wordInfo.end):replaceCompletionRange(acceptedTarget.el,wordInfo.wordRange,insertText);if(!applied)return false;
const speedGain=isCalc?0:countChars(insertText)-countChars(wordInfo.fullWord||originalPrefix);if(!isCalc){finishSuggestionView("accepted");recordSuggestionSpeed(
acceptedTarget,speedGain)}latestRequestId+=1;lastAutocorrect=null;lastAcceptedSuggestion=null;lastAutoInsertedSpace=null;undoneSignature=null;
if(appendSpace===" "){lastAutoInsertedSpace={kind:acceptedTarget.kind,el:acceptedTarget.el,caretAfterSpace:acceptedTarget.kind==="input"?wordInfo.
start+insertText.length:-1}}else{lastAutoInsertedSpace=null}if(isCalc){if(!isSensitive){sendBackgroundMessage({type:"T9_REPORT_TYPING_STATS",
suggestionsAccepted:1,charsSaved:word.length},()=>{})}lastAcceptedSuggestion=null;lastCompletedByT9Sig=null;dismissedSignature=null;hidePopup();
return true}if(!isSensitive){const topicTokens=String(word||"").trim().split(/\s+/).filter(Boolean);for(let i=0;i<topicTokens.length;i+=1){recordSessionTopicWord(
topicTokens[i])}}const charsSaved=wordInfo.mode==="next"?word.length:Math.max(0,word.length-originalPrefix.length);const selectionActionId=settings.
learningEnabled?`sel-${Date.now()}-${++selectionActionSeq}`:null;if(settings.learningEnabled){sendBackgroundMessage({type:"T9_RECORD_SELECTI\
ON",actionId:selectionActionId,word,prevWord:wordInfo.prevWord||null,prev2Word:wordInfo.prev2Word||null,acceptedSuggestion:!isSensitive,charsSaved:isSensitive?
0:charsSaved,rank:acceptedRank,source:acceptedSource},()=>{})}else if(!isSensitive){sendBackgroundMessage({type:"T9_REPORT_TYPING_STATS",suggestionsAccepted:1,
charsSaved},()=>{});sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",kind:"suggestion_accepted",rank:acceptedRank,source:acceptedSource},
()=>{})}lastAcceptedSuggestion={actionId:selectionActionId,kind:acceptedTarget.kind,el:acceptedTarget.el,mode:wordInfo.mode,originalPrefix,word,
appendSpace,insertedText:insertText,speedGain,canBackspaceUndo,prevWord:wordInfo.prevWord||null,prev2Word:wordInfo.prev2Word||null,start:wordInfo.
start,endWithSpace:acceptedTarget.kind==="input"?wordInfo.start+insertText.length:-1,learned:Boolean(settings.learningEnabled),timestamp:Date.
now()};lastCompletedByT9Sig=`${wordInfo.start}:${wordInfo.start+word.length}:${word}`;dismissedSignature=null;if(activeUsagePopup){activeUsagePopup.
accepted=true}hidePopup();if(!isCalc&&!isMidWord&&appendSpace===" "&&settings.showSuggestions&&settings.bigramSuggestions){updateForTarget(acceptedTarget,
{ignoreDismissed:true})}return true}function ignoreSuggestionAtIndex(index){if(!protectedSuggestionViewReady(index))return;if(currentMode===
"calc")return;if(index<0||index>=suggestions.length)return;const rawWord=String(suggestions[index]||"").trim();if(!rawWord)return;if(index===
0&&currentAutocorrect&&currentAutocorrectReason==="snippet"){return}const lower=rawWord.toLowerCase();sessionIgnoredWordsSet.add(lower);ignoredWordsSet.
add(lower);sendBackgroundMessage({type:"T9_IGNORED_ADD",word:lower},res=>{if(res&&res.temporary){showStatusToast(`«${rawWord}» скрыто тольк\
о в этом приватном окне`,1400)}});if(currentAutocorrect&&currentAutocorrect.word&&currentAutocorrect.word.toLowerCase()===
lower){currentAutocorrect=null;currentAutocorrectReason=null}suggestions=suggestions.filter((_,idx)=>idx!==index);lastRenderedKey="";if(suggestions.
length===0&&!currentEmoji){hidePopup()}else{selectedIndex=Math.min(selectedIndex,Math.max(0,suggestions.length-1));renderSuggestions(lastRenderedPrefix,
"")}showStatusToast(`«${rawWord}» скрыто (в исключениях)`,1400);debugLog("Слово добавлено в исключения из плашки")}
function trySmartPunctuation(target,key){if(!lastAutoInsertedSpace||!target||!target.el)return false;if(lastAutoInsertedSpace.el!==target.el||
lastAutoInsertedSpace.kind!==target.kind){return false}const appendTrailingSpace=SMART_PUNCT_WITH_SPACE.has(key);const keepTight=SMART_PUNCT_NO_SPACE.
has(key);if(!appendTrailingSpace&&!keepTight)return false;const replacement=appendTrailingSpace?`${key} `:key;if(target.kind==="input"){const el=target.
el;if(typeof el.selectionStart!=="number"||el.selectionStart!==el.selectionEnd){return false}const caret=el.selectionStart;if(lastAutoInsertedSpace.
caretAfterSpace>=0&&caret!==lastAutoInsertedSpace.caretAfterSpace){return false}const before=(el.value||"").slice(0,caret);if(!/[^\s.,!?;:…\-—–(\[«] $/.
test(before)){return false}if(!replaceInputFieldText(el,replacement,caret-1,caret))return false;lastAutoInsertedSpace=null;debugLog("Умная п\
унктуация (input): съеден автопробел перед",key);return true}const sel=getSelectionForNode(target.el);if(!sel||
sel.rangeCount===0||!sel.isCollapsed)return false;const caretRange=sel.getRangeAt(0);if(!target.el.contains(caretRange.startContainer))return false;
const segments=collectBackwardSegments(target.el,caretRange,6);if(segments.length===0)return false;const rawText=segments.map(s=>s.text).join(
"").replace(/\u00A0/g," ");if(!/[^\s.,!?;:…\-—–(\[«] $/.test(rawText)){return false}const spaceRange=buildRangeForSuffix(segments,caretRange,
1);if(!spaceRange)return false;if(!replaceContentEditableText(target.el,spaceRange,replacement))return false;lastAutoInsertedSpace=null;debugLog(
"Умная пунктуация (CE): съеден автопробел перед",key);return true}function withPunctuationScroll(el,change){
const top=el.scrollTop;const left=el.scrollLeft;try{return change()}finally{if(el.scrollTop!==top)el.scrollTop=top;if(el.scrollLeft!==left)el.
scrollLeft=left}}function computeSmartRussianCommaEdit(rawBeforeCaret,el,base=0){const rules=globalThis.T9_PUNCTUATION_RULES;if(!rawBeforeCaret||
!rules)return null;const before=rawBeforeCaret.replace(/\u00A0/g," ");const exceptions=punctuationExceptions.get(el);const signature=(id,start)=>[
id,base+start,before.slice(Math.max(0,start-16),start)].join(":");const edit=rules.findAtBoundary(before,{skipRule:id=>settings.adaptiveAutocorrect&&
settings.learningEnabled&&punctuationUndoCounts[id]>=rules.suppressionLimit,punctuationMode:settings.punctuationMode,typographySpaces:settings.
typographySpaces!==false,typographyQuotes:settings.typographyQuotes!==false,typographyEllipsis:settings.typographyEllipsis!==false,typographyDash:settings.
typographyDash!==false,typographyRanges:settings.typographyRanges!==false});if(!edit||edit.action==="suggest")return null;edit.signatures=(edit.
components||[edit]).map(part=>signature(rules.ruleId(part),part.start));if(exceptions&&edit.signatures.some(key=>exceptions.includes(key)))return null;
edit.ruleId=rules.ruleId(edit);return edit}function tryApplySmartRussianComma(target){if(!settings.smartRussianCommas||!target||!target.el)return false;
if(Array.isArray(settings.enabledLanguages)&&!settings.enabledLanguages.includes("ru")){return false}if(isSensitiveField(target.el))return false;
if(target.kind==="input"){const el=target.el;if(typeof el.selectionStart!=="number"||el.selectionStart!==el.selectionEnd)return false;const caret=el.
selectionStart;const val=el.value||"";const windowStart=Math.max(0,caret-140);const before2=val.slice(windowStart,caret);const edit2=computeSmartRussianCommaEdit(
before2,el,windowStart);if(!edit2)return false;const editStart=caret-edit2.replaceLen;if(composing||!isTargetFocused(target)||el.value!==val||
el.selectionStart!==caret||el.selectionEnd!==caret)return false;if(!withPunctuationScroll(el,()=>replaceInputFieldText(el,`${edit2.replacement}\
 `,editStart,caret)))return false;const punctId2=`punct-${Date.now()}-${++autocorrectLogSeq}`;sendBackgroundMessage({type:"T9_RECORD_USAGE_E\
VENT",kind:"punctuation_applied",id:punctId2},()=>{});recordSpeed(target,1,1+countChars(edit2.replacement)-countChars(edit2.originalSlice));
recordPendingLateEdit(target,punctId2,edit2.replacement,"punctuation",editStart);lastAutocorrect={logId:punctId2,punctuationMetricId:punctId2,
reason:"punctuation",kind:"input",el,originalWord:edit2.originalSlice,replacedWord:edit2.replacement,prevWord:null,triggerChar:" ",isSnippet:false,
isComma:true,undoSigOverride:edit2.signatures[0],punctuationSignatures:edit2.signatures,punctuationRule:edit2.ruleId,start:editStart,endWithTrigger:editStart+
edit2.replacement.length+1};dismissedSignature=null;undoneSignature=null;debugLog("Умная запятая");showAutocorrectToast(target,edit2.
displayFrom,edit2.displayTo,false,"запятая");return true}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)
return false;const caretRange=sel.getRangeAt(0);if(!target.el.contains(caretRange.startContainer))return false;const anchor=caretRange.startContainer;
const offset=caretRange.startOffset;const segments=collectBackwardSegments(target.el,caretRange,140);if(segments.length===0)return false;const prefix=segments.
map(s=>s.text).join("");const before=prefix.slice(-140);const edit=computeSmartRussianCommaEdit(before,target.el,prefix.length-before.length);
if(!edit)return false;const live=getSelectionForNode(target.el);if(composing||!isTargetFocused(target)||!live||!live.isCollapsed||!live.rangeCount||
live.getRangeAt(0).startContainer!==anchor||live.getRangeAt(0).startOffset!==offset||collectBackwardSegments(target.el,caretRange,140).map(s=>s.
text).join("").slice(-140)!==before)return false;const targetRange=buildRangeForSuffix(segments,caretRange,edit.replaceLen);if(!targetRange||
targetRange.startContainer!==targetRange.endContainer)return false;if(!withPunctuationScroll(target.el,()=>replaceContentEditableText(target.
el,targetRange,`${edit.replacement} `)))return false;const punctId=`punct-${Date.now()}-${++autocorrectLogSeq}`;sendBackgroundMessage({type:"\
T9_RECORD_USAGE_EVENT",kind:"punctuation_applied",id:punctId},()=>{});recordSpeed(target,1,1+countChars(edit.replacement)-countChars(edit.originalSlice));
recordPendingLateEdit(target,punctId,edit.replacement,"punctuation",-1);lastAutocorrect={logId:punctId,punctuationMetricId:punctId,beforeCaret:before.
replace(/\u00A0/g," "),reason:"punctuation",kind:"contenteditable",el:target.el,originalWord:edit.originalSlice,replacedWord:edit.replacement,
prevWord:null,triggerChar:" ",isSnippet:false,isComma:true,undoSigOverride:edit.signatures[0],punctuationSignatures:edit.signatures,punctuationRule:edit.
ruleId};dismissedSignature=null;undoneSignature=null;debugLog("Умная запятая (CE)");showAutocorrectToast(target,edit.displayFrom,
edit.displayTo,false,"запятая");return true}function recordPendingLateEdit(target,logId,replacedWord,reason,startPos){if(!logId||!target||
!target.el||!replacedWord||isSensitiveField(target.el))return;const now=Date.now();const rec={id:logId,kind:target.kind,el:target.el,replacedWord,
reason:reason||"typo",start:typeof startPos==="number"?startPos:-1,beforeCtx:target.kind==="input"&&typeof startPos==="number"&&startPos>=0?
(target.el.value||"").slice(Math.max(0,startPos-12),startPos):"",at:now};pendingLateEditChecks.push(rec);if(pendingLateEditChecks.length>MAX_PENDING_LATE_EDITS){
pendingLateEditChecks=pendingLateEditChecks.slice(pendingLateEditChecks.length-MAX_PENDING_LATE_EDITS)}}function cancelPendingLateEdit(logId){
if(!logId||pendingLateEditChecks.length===0)return;pendingLateEditChecks=pendingLateEditChecks.filter(item=>item.id!==logId)}function checkPendingLateEdits(target){
if(!target||!target.el||pendingLateEditChecks.length===0)return;const now=Date.now();const kept=[];for(let i=0;i<pendingLateEditChecks.length;i+=
1){const rec=pendingLateEditChecks[i];if(!rec||now-rec.at>LATE_EDIT_WINDOW_MS||!rec.el||rec.el.isConnected===false){continue}if(rec.el!==target.
el||rec.kind!==target.kind){kept.push(rec);continue}let edited=false;if(rec.kind==="input"){const val=rec.el.value||"";const wLen=rec.replacedWord.
length;if(rec.start>=0&&val.slice(rec.start,rec.start+wLen)===rec.replacedWord){edited=false}else if(rec.beforeCtx){const idx=val.indexOf(rec.
beforeCtx+rec.replacedWord);if(idx!==-1){rec.start=idx+rec.beforeCtx.length;edited=false}else{edited=true}}else{edited=val.indexOf(rec.replacedWord)===
-1}}else{const ceText=(rec.el.textContent||"").replace(/\u00A0/g," ");edited=ceText.indexOf(rec.replacedWord)===-1}if(edited){sendBackgroundMessage(
{type:"T9_RECORD_USAGE_EVENT",kind:"autocorrect_late_edit",id:rec.id,reason:rec.reason},()=>{})}else{kept.push(rec)}}pendingLateEditChecks=kept}
function recordLastAutocorrect(target,wordInfo,replacement,triggerChar,isSnippet,reason,presetIds=null){const canTrack=Boolean(target&&target.
el&&!isSensitiveField(target.el));const canLog=!isSnippet&&canTrack;const effectiveReason=isSnippet?"snippet":String(reason||"typo");const logId=presetIds&&
presetIds.logId!==void 0?presetIds.logId:canLog?`ac-${Date.now()}-${++autocorrectLogSeq}`:null;const actionId=presetIds&&presetIds.actionId?
presetIds.actionId:logId;const snippetMetricId=isSnippet&&canTrack?`sn-${Date.now()}-${++autocorrectLogSeq}`:null;if(logId){sendBackgroundMessage(
{type:"T9_LOG_AUTOCORRECT",id:logId,original:wordInfo.prefix,replaced:replacement,prevWord:wordInfo.prevWord||"",reason:effectiveReason,timestamp:Date.
now()},()=>{});recordPendingLateEdit(target,logId,replacement,effectiveReason,wordInfo.start)}else if(snippetMetricId){sendBackgroundMessage(
{type:"T9_RECORD_USAGE_EVENT",kind:"snippet_applied",id:snippetMetricId},()=>{})}if(target.kind==="input"){lastAutocorrect={logId,actionId,snippetMetricId,
reason:effectiveReason,kind:"input",el:target.el,originalWord:wordInfo.prefix,replacedWord:replacement,prevWord:wordInfo.prevWord||null,triggerChar,
isSnippet:Boolean(isSnippet),start:wordInfo.start,endWithTrigger:wordInfo.start+replacement.length+triggerChar.length};return}lastAutocorrect=
{logId,actionId,snippetMetricId,reason:effectiveReason,kind:"contenteditable",el:target.el,originalWord:wordInfo.prefix,replacedWord:replacement,
prevWord:wordInfo.prevWord||null,triggerChar,isSnippet:Boolean(isSnippet)}}function applyAutocorrectNow(target,wordInfo,replacement,triggerChar,isSnippet,reason){
latestRequestId+=1;if(reason!=="layout")layoutEpoch+=1;latestAutocorrectRequestId+=1;pendingAutoTrigger=null;lastAcceptedSuggestion=null;ignoreScrollUntil=
performance.now()+80;const textWithTrigger=replacement+triggerChar;if(target.kind==="input"){const{el}=target,{start,end}=wordInfo,v=el.value;
if(!replaceInputFieldText(el,textWithTrigger,start,end)){lastAutocorrect=null;hidePopup(true);if(el.value===v){try{el.setSelectionRange(end,
end)}catch{}return false}const at=el.selectionStart;return!!triggerChar&&at===el.selectionEnd&&at>start&&el.value.startsWith(v.slice(0,start))&&
el.value.slice(at-triggerChar.length)===triggerChar+v.slice(end)}}else{if(!replaceContentEditableText(target.el,wordInfo.wordRange,textWithTrigger))
return false}if(isSnippet){excludeSpeedEdit(target,countChars(textWithTrigger)-countChars(wordInfo.prefix))}else{const manual=countChars(triggerChar);
recordSpeed(target,manual,manual+countChars(replacement)-countChars(wordInfo.prefix))}if(!isSnippet&&!isSensitiveField(target.el)){recordSessionTopicWord(
replacement,target)}const canTrack=Boolean(target&&target.el&&!isSensitiveField(target.el));const logId=!isSnippet&&canTrack?`ac-${Date.now()}\
-${++autocorrectLogSeq}`:null;const actionId=logId||(!isSnippet?`ac-${Date.now()}-${++autocorrectLogSeq}`:null);if(!isSnippet&&settings.learningEnabled){
sendBackgroundMessage({type:"T9_COMMIT_WORD",actionId,word:replacement,prevWord:wordInfo.prevWord||null,prev2Word:wordInfo.prev2Word||null,learningEnabled:settings.
learningEnabled,autoLearnThreshold:settings.autoLearnThreshold},()=>{})}debugLog(isSnippet?"Раскрыт сниппет":"Автозамена");
recordLastAutocorrect(target,wordInfo,replacement,triggerChar,isSnippet,reason,{logId,actionId});dismissedSignature=null;undoneSignature=null;
hidePopup(true);showAutocorrectToast(target,wordInfo.prefix,replacement,isSnippet);if(!isSnippet&&triggerChar===" "&&settings.showSuggestions&&
settings.bigramSuggestions){updateForTarget(target,{ignoreDismissed:true})}return true}function tryAsyncAutocorrectAfterTrigger(target,wordInfo,triggerChar,commitOpts=null){
const expectedSignature=getFieldSignature(target,wordInfo);const wantYo=settings.yoMode==="force";const autoReqId=++latestAutocorrectRequestId;
const epoch=layoutEpoch;const ceStart=wordInfo.wordRange?.startContainer;const ceOffset=wordInfo.wordRange?.startOffset;const ceParent=ceStart?.
parentNode;const expectedContextPrefix=target.kind==="input"?(target.el.value||"").slice(Math.max(0,wordInfo.start-48),wordInfo.start):null;
function sameContext(actual,expected,layout){if(actual===expected)return true;if(!layout||epoch!==layoutEpoch||actual.length!==expected.length)
return false;for(let i=0;i<actual.length;i++){if(actual[i]!==expected[i]&&(!/[a-z]/i.test(expected[i])||FALLBACK_EN_TO_RU[expected[i]]!==actual[i]))
return false}return true}let committedWord=false;function commitFinalWord(wordToCommit,isReplacement,actionId){if(committedWord||!commitOpts||
!settings.learningEnabled||!wordToCommit)return;if(isReplacement?!commitOpts.shouldCommit:!commitOpts.commitRawIfNoFix)return;committedWord=
true;sendBackgroundMessage({type:"T9_COMMIT_WORD",actionId:actionId||void 0,word:wordToCommit,prevWord:wordInfo.prevWord||null,prev2Word:wordInfo.
prev2Word||null,skipBoostAndBigram:!isReplacement&&Boolean(commitOpts.skipBoostAndBigram),learningEnabled:settings.learningEnabled,autoLearnThreshold:settings.
autoLearnThreshold},()=>{})}pendingAutoTrigger={id:autoReqId,kind:target.kind,el:target.el,start:wordInfo.start,endWithTrigger:wordInfo.end+
triggerChar.length,slice:wordInfo.prefix+triggerChar,triggerChar,expectedContextPrefix,createdAt:Date.now()};const autoStartedAt=performance.
now();sendBackgroundMessage({type:"T9_AUTOCORRECT",word:wordInfo.prefix,prevWord:wordInfo.prevWord||"",prev2Word:wordInfo.prev2Word||"",prev3Word:wordInfo.
prev3Word||"",prev4Word:wordInfo.prev4Word||"",leftContext:wordInfo.leftContext||[],prevPunct:wordInfo.prevPunct||"",prevClauseWord:wordInfo.
prevClauseWord||"",isBOS:Boolean(wordInfo.isBOS),sessionWords:getRelevantSessionWords(target,wordInfo.prefix,"autocorrect"),topicWords:collectTopicWords(
target,wordInfo.prefix.toLowerCase()),allowTypos:settings.autocorrectTypos,allowLayout:settings.autocorrectLayout,autoYo:wantYo,yoMode:settings.
yoMode,minAutocorrectLength:settings.minAutocorrectLength,aggressiveness:settings.autocorrectAggressiveness,keyboardProximity:settings.keyboardProximity,
hyphenSupport:settings.hyphenSupport,ignoreUppercase:settings.ignoreUppercase,protectSlang:settings.protectSlang,priorityLanguage:settings.priorityLanguage,
layoutDirection:settings.layoutDirection},response=>{if(response&&response.ok===true){reportClientLatency(performance.now()-autoStartedAt,"T\
9_AUTOCORRECT","client")}if(pendingAutoTrigger&&pendingAutoTrigger.id===autoReqId){pendingAutoTrigger=null}const layout=response&&(response.
autocorrectReason==="layout"||response.prevReplacement&&/^[a-z]{1,2}$/.test(wordInfo.prevWord||"")&&/^[а-яё]+$/iu.test(response.prevReplacement));
const delayed=autoReqId!==latestAutocorrectRequestId;if(delayed&&!layout)return;if(layout&&(epoch!==layoutEpoch||composing||!settings.autocorrectLayout||
performance.now()-autoStartedAt>1500))return;if(!isExtensionActiveOnSite(target.el))return;if(!settings.autocorrectTypos&&!settings.autocorrectLayout&&
!wantYo){commitFinalWord(wordInfo.prefix,false);return}if(!response||!response.ok||!response.autocorrect){commitFinalWord(wordInfo.prefix,false);
return}if(!isTargetFocused(target))return;if(undoneSignature===expectedSignature){commitFinalWord(wordInfo.prefix,false);return}if(ignoredWordsSet.
has(wordInfo.prefix.toLowerCase()))return;const replacePrevWord=Boolean(response.replacePrevWord&&wordInfo.prevWord);const replacement=replacePrevWord?
null:applyCase(response.autocorrect,wordInfo.prefix);if(!replacePrevWord&&(replacement===wordInfo.prefix||ignoredWordsSet.has(replacement.toLowerCase()))){
commitFinalWord(wordInfo.prefix,false);return}if(target.kind==="input"){const el=target.el;const expectedSlice=wordInfo.prefix+triggerChar;const expectedEnd=wordInfo.
end+triggerChar.length;const val=el.value||"";const caretNow=el.selectionStart;if(typeof caretNow!=="number"||caretNow!==el.selectionEnd||caretNow<
expectedEnd||caretNow>expectedEnd+FAST_TYPING_ASYNC_MAX_AFTER||val.slice(wordInfo.start,expectedEnd)!==expectedSlice||(!replacePrevWord||layout)&&
expectedContextPrefix!==null&&!sameContext(val.slice(Math.max(0,wordInfo.start-48),wordInfo.start),expectedContextPrefix,layout)){return}const typedAfter=val.
slice(expectedEnd,caretNow);if(delayed&&!typedAfter.length||/[\r\n]/.test(typedAfter)){return}let replaceStart=wordInfo.start;let originalSpan2=wordInfo.
prefix;let finalReplacement2=replacement;if(replacePrevWord){const prevNeedLen=wordInfo.prevWord.length+1;if(wordInfo.start<prevNeedLen)return;
const rawPrevWithSpace=val.slice(wordInfo.start-prevNeedLen,wordInfo.start);if(!rawPrevWithSpace.endsWith(" ")||rawPrevWithSpace.slice(0,-1).
toLowerCase()!==wordInfo.prevWord.toLowerCase()){return}const rawPrevWord=rawPrevWithSpace.slice(0,-1);replaceStart=wordInfo.start-prevNeedLen;
originalSpan2=`${rawPrevWord} ${wordInfo.prefix}`;if(response.prevReplacement){const fixedPrev=applyCase(response.prevReplacement,rawPrevWord);
finalReplacement2=`${fixedPrev} ${wordInfo.prefix}`}else{finalReplacement2=applyCase(response.autocorrect,rawPrevWord)}if(finalReplacement2===
originalSpan2||ignoredWordsSet.has(finalReplacement2.toLowerCase())){commitFinalWord(wordInfo.prefix,false);return}}const typedAfterLen=caretNow-
expectedEnd;const preservedCaret=caretNow+(finalReplacement2.length-originalSpan2.length);if(!replaceInputFieldText(el,finalReplacement2+triggerChar,
replaceStart,expectedEnd,preservedCaret))return false;if(!isSensitiveField(target.el)){recordSpeed(target,0,countChars(finalReplacement2)-countChars(
originalSpan2),0,false);recordSessionTopicWord(finalReplacement2,target)}const canTrackIn=Boolean(target&&target.el&&!isSensitiveField(target.
el));const inLogId=canTrackIn?`ac-${Date.now()}-${++autocorrectLogSeq}`:null;const inActionId=inLogId||`ac-${Date.now()}-${++autocorrectLogSeq}`;
commitFinalWord(finalReplacement2,true,inActionId);recordLastAutocorrect(target,replacePrevWord?{...wordInfo,start:replaceStart,prefix:originalSpan2}:
wordInfo,finalReplacement2,triggerChar,false,response.autocorrectReason||(replacePrevWord?"lookback":"typo"),{logId:inLogId,actionId:inActionId});
showAutocorrectToast(target,originalSpan2,finalReplacement2);if(typedAfterLen===0){hidePopup(true);if(triggerChar===" "&&settings.showSuggestions&&
settings.bigramSuggestions){updateForTarget(target,{ignoreDismissed:true})}}else if(settings.showSuggestions){updateForTarget(target,{ignoreDismissed:true})}
return}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return;const caretRange=sel.getRangeAt(0);if(!target.
el.contains(caretRange.startContainer))return;const baseSuffix=wordInfo.prefix+triggerChar;const prevExtraLen=replacePrevWord?wordInfo.prevWord.
length+1:0;const segments=collectBackwardSegments(target.el,caretRange,prevExtraLen+baseSuffix.length+FAST_TYPING_ASYNC_MAX_AFTER+(layout?32:
4),layout?12:3);const rawBack=segments.map(s=>s.text).join("");const normBack=rawBack.replace(/\u00A0/g," ");const baseIdx=normBack.endsWith(
baseSuffix)?normBack.length-baseSuffix.length:normBack.lastIndexOf(baseSuffix);if(baseIdx<0)return;const anchor=buildRangeForSuffix(segments,
caretRange,normBack.length-baseIdx);if(!anchor||anchor.startContainer!==ceStart||anchor.startOffset!==ceOffset||ceStart.parentNode!==ceParent)
return;if(layout&&wordInfo.blockSignatureText){const left=wordInfo.blockSignatureText.slice(0,-wordInfo.prefix.length);const actual=normBack.
slice(Math.max(0,baseIdx-left.length),baseIdx).replace(/[\u200B-\u200D\uFEFF]/g," ");if(!sameContext(actual,left,layout))return}const afterLen=normBack.
length-(baseIdx+baseSuffix.length);if(delayed&&!afterLen||afterLen<0||afterLen>FAST_TYPING_ASYNC_MAX_AFTER)return;if(afterLen>0&&/[\r\n]/.test(
normBack.slice(baseIdx+baseSuffix.length)))return;let spanStartIdx=baseIdx;let originalSpan=wordInfo.prefix;let finalReplacement=replacement;
if(replacePrevWord){if(baseIdx<prevExtraLen)return;const rawPrevWithSpace=normBack.slice(baseIdx-prevExtraLen,baseIdx);if(!rawPrevWithSpace.
endsWith(" ")||rawPrevWithSpace.slice(0,-1).toLowerCase()!==wordInfo.prevWord.toLowerCase()){return}const rawPrevWord=rawPrevWithSpace.slice(
0,-1);spanStartIdx=baseIdx-prevExtraLen;originalSpan=`${rawPrevWord} ${wordInfo.prefix}`;if(response.prevReplacement){const fixedPrev=applyCase(
response.prevReplacement,rawPrevWord);finalReplacement=`${fixedPrev} ${wordInfo.prefix}`}else{finalReplacement=applyCase(response.autocorrect,
rawPrevWord)}if(finalReplacement===originalSpan||ignoredWordsSet.has(finalReplacement.toLowerCase())){commitFinalWord(wordInfo.prefix,false);
return}}if(afterLen>0&&spanStartIdx>0&&WORD_CHAR_RE.test(normBack[spanStartIdx-1]))return;const totalSuffixLen=normBack.length-spanStartIdx;
const expectedSpanWithAfter=normBack.slice(spanStartIdx);const range=buildRangeForSuffix(segments,caretRange,totalSuffixLen);if(!range||range.
toString().replace(/\u00A0/g," ")!==expectedSpanWithAfter)return;const rawTypedAfter=afterLen>0?rawBack.slice(rawBack.length-afterLen):"";if(!replaceContentEditableText(
target.el,range,finalReplacement+triggerChar+rawTypedAfter))return false;if(!isSensitiveField(target.el)){recordSpeed(target,0,countChars(finalReplacement)-
countChars(originalSpan),0,false);recordSessionTopicWord(finalReplacement,target)}const canTrackCe=Boolean(target&&target.el&&!isSensitiveField(
target.el));const ceLogId=canTrackCe?`ac-${Date.now()}-${++autocorrectLogSeq}`:null;const ceActionId=ceLogId||`ac-${Date.now()}-${++autocorrectLogSeq}`;
commitFinalWord(finalReplacement,true,ceActionId);if(afterLen===0){recordLastAutocorrect(target,replacePrevWord?{...wordInfo,prefix:originalSpan}:
wordInfo,finalReplacement,triggerChar,false,response.autocorrectReason||(replacePrevWord?"lookback":"typo"),{logId:ceLogId,actionId:ceActionId});
hidePopup(true)}else if(settings.showSuggestions){updateForTarget(target,{ignoreDismissed:true})}showAutocorrectToast(target,originalSpan,finalReplacement)})}
function tryUndoLastAcceptedSuggestion(target){if(!settings.backspaceUndoEnabled||!target||!target.el)return false;const rec=lastAcceptedSuggestion;
if(!rec||!rec.canBackspaceUndo||!rec.insertedText||!rec.originalPrefix)return false;if(rec.el!==target.el||rec.kind!==target.kind)return false;
if(Date.now()-rec.timestamp>8e3){lastAcceptedSuggestion=null;return false}if(target.kind==="input"){const el=target.el;if(typeof el.selectionStart!==
"number"||el.selectionStart!==el.selectionEnd)return false;if(el.selectionStart!==rec.endWithSpace)return false;if((el.value||"").slice(rec.
start,rec.endWithSpace)!==rec.insertedText)return false;if(!replaceInputFieldText(el,rec.originalPrefix,rec.start,rec.endWithSpace))return false}else{
const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return false;const caretRange=editorRange(target.el,sel);
if(!target.el.contains(caretRange.startContainer))return false;const len=rec.insertedText.length;const segments=collectBackwardSegments(target.
el,caretRange,len+16,4);const normBack=segments.map(s=>s.text).join("").replace(/\u00A0/g," ");if(normBack.slice(-len)!==rec.insertedText)return false;
const undoRange=buildRangeForSuffix(segments,caretRange,len);if(!undoRange)return false;if(!replaceCompletionRange(target.el,undoRange,rec.originalPrefix))
return false}reverseSuggestionSpeed(target,rec.speedGain);latestRequestId+=1;lastAcceptedSuggestion=null;lastAutoInsertedSpace=null;lastCompletedByT9Sig=
null;const restoredToken=getTokenBeforeCursor(target);dismissedSignature=restoredToken?getFieldSignature(target,restoredToken):null;hidePopup(
true);if(rec.learned){sendBackgroundMessage({type:"T9_ROLLBACK_SELECTION",actionId:rec.actionId||void 0,word:rec.word,prevWord:rec.prevWord||
null,prev2Word:rec.prev2Word||null},()=>{})}if(!isSensitiveField(target.el)&&rec.originalPrefix&&rec.word){const undoneTokens=new Set(String(
rec.word).trim().toLowerCase().split(/\s+/).filter(Boolean));if(undoneTokens.size>0&&sessionTopicWords.length>0){sessionTopicWords=sessionTopicWords.
filter(w=>!undoneTokens.has(w));topicCacheState.at=0}if(settings.learningEnabled){sendBackgroundMessage({type:"T9_RECORD_DISMISSAL",afterUndo:true,
prefix:rec.originalPrefix,word:rec.word},()=>{})}}debugLog("One-Backspace Undo подсказки");return true}function tryRollbackAcceptedSelection(target){
const rec=lastAcceptedSuggestion;if(!rec||!rec.learned||!target||!target.el)return false;if(rec.el!==target.el||rec.kind!==target.kind){lastAcceptedSuggestion=
null;return false}if(Date.now()-rec.timestamp>8e3){lastAcceptedSuggestion=null;return false}if(target.kind==="input"){const el=target.el;if(el.
selectionStart!==el.selectionEnd)return false;if(el.selectionStart<=rec.start||el.selectionStart>rec.endWithSpace){return false}}else{const sel=getSelectionForNode(
target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return false;const caretRange=sel.getRangeAt(0);if(!target.el.contains(caretRange.startContainer))
return false}lastAcceptedSuggestion=null;lastCompletedByT9Sig=null;sendBackgroundMessage({type:"T9_ROLLBACK_SELECTION",actionId:rec.actionId||
void 0,word:rec.word,prevWord:rec.prevWord||null,prev2Word:rec.prev2Word||null},()=>{});debugLog("Откат обучения принятой подсказки (Backspa\
ce)");return true}function rememberPunctuationUndo(edit){const previous=punctuationExceptions.get(edit.el)||[];punctuationExceptions.set(edit.
el,previous.concat(edit.punctuationSignatures).slice(-32));cancelPendingLateEdit(edit.punctuationMetricId);sendBackgroundMessage({type:"T9_R\
ECORD_USAGE_EVENT",kind:"punctuation_undone",id:edit.punctuationMetricId,rule:edit.punctuationRule},()=>{})}const punctuationHistory=new WeakMap;
function observePunctuationUndo(target){if(!target)return;const edit=lastAutocorrect||punctuationHistory.get(target.el);if(!edit||!edit.isComma||
target.el!==edit.el)return;if(target.kind==="input"){const unit=inputHistory.get(target.el);if(!unit||target.el.value!==unit.before||unit.start!==
edit.start+edit.originalWord.length)return}else{const sel=getSelectionForNode(edit.el);if(!sel||!sel.rangeCount)return;const range=sel.getRangeAt(
0);if(!edit.el.contains(range.endContainer))return;const end=range.cloneRange();end.collapse(false);const restored=collectBackwardSegments(edit.
el,end,140).map(s=>s.text).join("").replace(/\u00A0/g," ");if(restored.slice(-140)!==edit.beforeCaret)return;if(!sel.isCollapsed)sel.collapseToEnd()}
if(punctuationHistory.get(edit.el)!==edit){punctuationHistory.set(edit.el,edit);rememberPunctuationUndo(edit)}hideAutocorrectToast(true)}function tryUndoLastAutocorrect(target,options={}){
const fromToastClick=Boolean(options&&options.fromToastClick);if(!fromToastClick&&!settings.backspaceUndoEnabled)return false;if(!lastAutocorrect||
lastAutocorrect.el!==target.el)return false;const expectedSlice=lastAutocorrect.replacedWord+lastAutocorrect.triggerChar;const restored=lastAutocorrect.
originalWord+lastAutocorrect.triggerChar;if(lastAutocorrect.kind==="input"&&target.kind==="input"){const el=target.el;if(el.selectionStart!==
el.selectionEnd)return false;if(!fromToastClick&&el.selectionStart!==lastAutocorrect.endWithTrigger)return false;if(fromToastClick&&el.selectionStart<
lastAutocorrect.endWithTrigger)return false;const currentSlice=(el.value||"").slice(lastAutocorrect.start,lastAutocorrect.endWithTrigger);if(currentSlice!==
expectedSlice)return false;const preservedCaret=fromToastClick?el.selectionStart+(restored.length-expectedSlice.length):void 0;const restore=()=>replaceInputFieldText(
el,restored,lastAutocorrect.start,lastAutocorrect.endWithTrigger,preservedCaret);if(!(lastAutocorrect.isComma?withPunctuationScroll(el,restore):
restore()))return false;const originalWord=lastAutocorrect.originalWord;const replacedWord=lastAutocorrect.replacedWord;const undoLogId=lastAutocorrect.
logId;const undoActionId=lastAutocorrect.actionId||undoLogId;const undoSnippetId=lastAutocorrect.snippetMetricId;const undoReason=lastAutocorrect.
reason||"";const wasSnippet=lastAutocorrect.isSnippet;const isComma=Boolean(lastAutocorrect.isComma);const commaUndoSig=lastAutocorrect.undoSigOverride||
null;const delta=countChars(originalWord)-countChars(replacedWord);if(wasSnippet)excludeSpeedEdit(target,delta);else recordSpeed(target,0,delta);
if(isComma)rememberPunctuationUndo(lastAutocorrect);undoneSignature=isComma&&commaUndoSig?commaUndoSig:`in:${lastAutocorrect.start}:${lastAutocorrect.
start+originalWord.length}:${originalWord}`;lastAutocorrect=null;layoutEpoch+=1;latestAutocorrectRequestId+=1;pendingAutoTrigger=null;cancelPendingLateEdit(
undoLogId);hidePopup();hideAutocorrectToast(true);debugLog(isComma?"Отмена умной запятой (Backspace)":"Отмена автозамены (\
Backspace)");if(wasSnippet&&undoSnippetId){sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",kind:"snippet_undone",id:undoSnippetId},()=>{})}else if(!wasSnippet&&
!isComma){sendBackgroundMessage({type:"T9_MARK_AUTOCORRECT_UNDO",id:undoLogId,actionId:undoActionId,original:originalWord,replaced:replacedWord,
reason:undoReason},res=>{if(!options.skipAdaptiveToast&&settings.adaptiveAutocorrect!==false&&settings.showAutocorrectToast&&res&&res.adaptive&&
res.adaptive.suppressedNow){showStatusToast("Замена отключена",1600)}})}if(!wasSnippet&&!isComma&&settings.learnOnUndo){sendBackgroundMessage(
{type:"T9_LEARN_WORD",word:originalWord,source:"undo"},()=>{})}return true}if(lastAutocorrect.kind==="contenteditable"&&target.kind==="conte\
nteditable"){const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return false;const caretRange=editorRange(
target.el,sel);if(!target.el.contains(caretRange.startContainer))return false;const len=expectedSlice.length;const maxChars=fromToastClick?len+
FAST_TYPING_ASYNC_MAX_AFTER+16:len+16;const maxSpaces=fromToastClick?16:3;const segments=collectBackwardSegments(target.el,caretRange,maxChars,
maxSpaces);const rawBack=segments.map(s=>s.text).join("");const normBack=rawBack.replace(/\u00A0/g," ");let replaceTotalLen=len;let rawTypedAfter="";
if(fromToastClick){const idx=normBack.endsWith(expectedSlice)?normBack.length-len:normBack.lastIndexOf(expectedSlice);if(idx<0)return false;
const afterLen=normBack.length-(idx+len);if(afterLen<0||afterLen>FAST_TYPING_ASYNC_MAX_AFTER)return false;if(afterLen>0&&/[\r\n]/.test(normBack.
slice(idx+len)))return false;if(afterLen>0&&idx>0&&WORD_CHAR_RE.test(normBack[idx-1]))return false;replaceTotalLen=len+afterLen;rawTypedAfter=
afterLen>0?rawBack.slice(rawBack.length-afterLen):""}else{const normalizedTail=normBack.slice(-len);if(normalizedTail!==expectedSlice)return false}
const undoRange=buildRangeForSuffix(segments,caretRange,replaceTotalLen);if(!undoRange)return false;const originalWord=lastAutocorrect.originalWord;
const replacedWord=lastAutocorrect.replacedWord;const undoLogId=lastAutocorrect.logId;const undoActionId=lastAutocorrect.actionId||undoLogId;
const undoSnippetId=lastAutocorrect.snippetMetricId;const undoReason=lastAutocorrect.reason||"";const wasSnippet=lastAutocorrect.isSnippet;const isComma=Boolean(
lastAutocorrect.isComma);const commaUndoSig=lastAutocorrect.undoSigOverride||null;if(isComma&&undoRange.startContainer!==undoRange.endContainer)
return false;const restore=()=>replaceContentEditableText(target.el,undoRange,restored+rawTypedAfter);if(!(isComma?withPunctuationScroll(target.
el,restore):restore()))return false;const delta=countChars(originalWord)-countChars(replacedWord);if(wasSnippet)excludeSpeedEdit(target,delta);else
recordSpeed(target,0,delta);if(isComma)rememberPunctuationUndo(lastAutocorrect);const ceToken=!isComma?getContentEditableTokenBeforeCursor(target.
el):null;undoneSignature=isComma&&commaUndoSig?commaUndoSig:ceToken?getFieldSignature(target,ceToken):null;lastAutocorrect=null;layoutEpoch+=
1;latestAutocorrectRequestId+=1;pendingAutoTrigger=null;cancelPendingLateEdit(undoLogId);hidePopup();hideAutocorrectToast(true);debugLog(isComma?
"Отмена умной запятой CE (Backspace)":"Отмена автозамены CE (Backspace)");if(wasSnippet&&undoSnippetId){sendBackgroundMessage(
{type:"T9_RECORD_USAGE_EVENT",kind:"snippet_undone",id:undoSnippetId},()=>{})}else if(!wasSnippet&&!isComma){sendBackgroundMessage({type:"T9\
_MARK_AUTOCORRECT_UNDO",id:undoLogId,actionId:undoActionId,original:originalWord,replaced:replacedWord,reason:undoReason},res=>{if(!options.
skipAdaptiveToast&&settings.adaptiveAutocorrect!==false&&settings.showAutocorrectToast&&res&&res.adaptive&&res.adaptive.suppressedNow){showStatusToast(
"Замена отключена",1600)}})}if(!wasSnippet&&!isComma&&settings.learnOnUndo){sendBackgroundMessage({type:"T9_LEARN_WORD",word:originalWord,
source:"undo"},()=>{})}return true}return false}function refreshAfterRender(target){const generation=++latestRequestId;requestAnimationFrame(
()=>{if(generation===latestRequestId&&!composing&&isTargetFocused(target)){pendingContinuation=null;updateForTarget(target,{ignoreDismissed:true})}})}
let pendingContinuation=null;function captureContinuation(event){if(event.isTrusted===false)return;if(isProgrammaticEdit||composing||event.isComposing||
isFromOwnHost(event))return;if(event.inputType==="insertCompositionText"||event.inputType==="insertFromComposition")return;pendingContinuation=
null;if(!isOpen||currentMode!=="prefix"||selectedIndex!==0||!lastRenderedPrefix||!suggestions[0]||!activeTarget||!suggestionContext||popupEl?.
getAttribute("data-ghost-mode")!=="inline"||event.type!=="compositionstart"&&event.inputType!=="insertText")return;const{el,kind}=activeTarget;
if(previewOnly(el)||!suggestionContext())return;const text=kind==="input"?el.value:el.textContent;if(!text.endsWith(lastRenderedPrefix)||kind===
"input"&&el.selectionStart!==text.length)return;pendingContinuation={el,text,prefix:lastRenderedPrefix,word:suggestions[0],source:suggestionSources[0]};
if(event.type==="beforeinput"){const pending=pendingContinuation;requestAnimationFrame(()=>{if(pendingContinuation===pending)pendingContinuation=
null})}}function handlePreviewInput(event){if(isProgrammaticEdit||composing||event.isComposing)return;const node=getEventTarget(event);if(!previewOnly(
node)||!isExtensionActiveOnSite(node))return;const target=resolveEditableTarget(node);if(!target)return;hidePopup(true);refreshAfterRender(target)}
function handleInput(event){if(isProgrammaticEdit)return;if(isFromOwnHost(event))return;if(!["insertText","insertCompositionText","insertFro\
mComposition"].includes(event.inputType))layoutEpoch+=1;checkSpaNavigation();if(suggestionContext&&event.inputType==="insertText"&&!event.isComposing)
continueSuggestionView();if(suggestionContext)hidePopup(true);if(event.isComposing||composing)return;const continuation=pendingContinuation;
pendingContinuation=null;if(selToolbarOpen)hideSelectionToolbar(true);const rawNode=getEventTarget(event);const target=resolveEventEditableTarget(
rawNode);if(!isExtensionActiveOnSite(rawNode||target&&target.el)){resetRuntimeState();return}if(!target||!isContextTargetAllowed(target)){resetRuntimeState();
return}if(event.isTrusted===false){latestAutocorrectRequestId+=1;layoutEpoch+=1;pendingAutoTrigger=null;pendingContinuation=null;lastAutocorrect=
null;lastAcceptedSuggestion=null;watchTargetAttributes(target.el);updateForTarget(target,{ignoreDismissed:true});return}recordTypingBurstActivity(
target,event);if(target&&event.inputType!=="historyUndo"&&event.inputType!=="historyRedo"){punctuationHistory.delete(target.el);if(punctuationExceptions.
has(target.el)&&!(target.kind==="input"?target.el.value:target.el.textContent)){punctuationExceptions.delete(target.el)}}if(target&&target.kind===
"input")restoreInputSelection(target.el,event.inputType);if(event.inputType==="historyUndo"||event.inputType==="historyRedo"||event.inputType===
"insertFromPaste"){if(event.inputType==="historyUndo")observePunctuationUndo(target);checkPendingLateEdits(target);latestRequestId+=1;layoutEpoch+=
1;latestAutocorrectRequestId+=1;pendingAutoTrigger=null;lastAutocorrect=null;hidePopup();return}if(!target){resetRuntimeState();return}watchTargetAttributes(
target.el);if(pendingAutoTrigger){let matchesExpectedTrigger=false;const isFresh=typeof pendingAutoTrigger.createdAt!=="number"||Date.now()-
pendingAutoTrigger.createdAt<=1500;if(isFresh&&pendingAutoTrigger.el===target.el&&pendingAutoTrigger.kind===target.kind){if(target.kind==="i\
nput"){const el=target.el;const val=el.value||"";const caret=el.selectionStart;const endWithTrig=pendingAutoTrigger.endWithTrigger;if(typeof caret===
"number"&&caret===el.selectionEnd&&caret>=endWithTrig&&caret<=endWithTrig+FAST_TYPING_ASYNC_MAX_AFTER&&val.slice(pendingAutoTrigger.start,endWithTrig)===
pendingAutoTrigger.slice&&(pendingAutoTrigger.expectedContextPrefix==null||val.slice(Math.max(0,pendingAutoTrigger.start-48),pendingAutoTrigger.
start)===pendingAutoTrigger.expectedContextPrefix)&&!/[\r\n]/.test(val.slice(endWithTrig,caret))){matchesExpectedTrigger=true}}else{const sel=getSelectionForNode(
target.el);if(sel&&sel.rangeCount>0&&sel.isCollapsed){const caretRange=sel.getRangeAt(0);if(target.el.contains(caretRange.startContainer)){const segs=collectBackwardSegments(
target.el,caretRange,pendingAutoTrigger.slice.length+FAST_TYPING_ASYNC_MAX_AFTER+4);const normBack=segs.map(s=>s.text).join("").replace(/\u00A0/g,
" ");const idx=normBack.lastIndexOf(pendingAutoTrigger.slice);if(idx>=0){const afterLen=normBack.length-(idx+pendingAutoTrigger.slice.length);
if(afterLen>=0&&afterLen<=FAST_TYPING_ASYNC_MAX_AFTER&&!/[\r\n]/.test(normBack.slice(idx+pendingAutoTrigger.slice.length))&&(idx===0||!WORD_CHAR_RE.
test(normBack[idx-1]))){matchesExpectedTrigger=true}}}}}}if(!matchesExpectedTrigger){pendingAutoTrigger=null;latestAutocorrectRequestId+=1}}else{
latestAutocorrectRequestId+=1}lastAutocorrect=null;lastAcceptedSuggestion=null;lastAutoInsertedSpace=null;undoneSignature=null;lastCommittedTokenSig=
null;lastCompletedByT9Sig=null;checkPendingLateEdits(target);if(target.kind==="contenteditable"&&target.el.closest&&target.el.closest('.Pros\
eMirror, [data-slate-editor="true"]')){refreshAfterRender(target);return}const appended=continuation&&continuation.el===target.el&&event.data?.
length===1&&["insertText","insertCompositionText","insertFromComposition"].includes(event.inputType)&&(target.kind==="input"?target.el.value:
target.el.textContent)===continuation.text+event.data;updateForTarget(target,{ignoreDismissed:true,continuation:appended?continuation:null})}
let composing=false;function handleKeyDown(event){if(event.isTrusted===false||isProgrammaticEdit||!settingsReady)return;if(isFromOwnHost(event)||
event.isComposing)return;checkSpaNavigation();const rawNode=getEventTarget(event);const target=resolveEventEditableTarget(rawNode);const targetNode=rawNode||
target&&target.el;if(target)watchTargetAttributes(target.el);if(settings.enabled&&settings.pauseTabHotkey&&!(targetNode&&targetNode.closest&&
targetNode.closest('[data-t9-ignore="true"]'))&&SETTINGS_MOD&&SETTINGS_MOD.eventMatchesShortcut(event,settings.pauseTabHotkey)){event.preventDefault();
event.stopPropagation();isTabPaused=!isTabPaused;if(isTabPaused){resetRuntimeState();showStatusToast("Т9 на паузе на этой вкладке",
1600);debugLog("Пауза вкладки включена")}else{showStatusToast("Т9 снова активен на этой вкладке",
1600);debugLog("Пауза вкладки снята")}return}if(!isExtensionActiveOnSite(targetNode))return;if(event.key==="Escape"&&!composing&&
(!isOpen||previewOnly(targetNode))){latestRequestId+=1;pendingContinuation=null;if(isOpen||suggestionContext)hidePopup(true)}if(composing||previewOnly(
targetNode)||event.key==="AltGraph"||event.getModifierState&&event.getModifierState("AltGraph"))return;if(suggestionContext&&!suggestionContext())
hidePopup(true);if(event.key==="Alt"&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey)setProtectedAltExpanded(true);if(event.key==="Control"||
event.key==="Alt"||event.key==="Shift"||event.key==="Meta")return;if(settings.layoutHotkey&&target){const matchedCustom=SETTINGS_MOD?SETTINGS_MOD.
eventMatchesShortcut(event,settings.layoutHotkey):false;const isDefaultPauseFallback=settings.layoutHotkey==="Alt+R"&&!event.ctrlKey&&!event.
altKey&&!event.metaKey&&event.key==="Pause";if(matchedCustom||isDefaultPauseFallback){if(target.kind==="contenteditable"){const sel=getSelectionForNode(
target.el);if(sel&&sel.rangeCount&&!sel.isCollapsed&&!canReplaceRange(target.el,sel.getRangeAt(0)))return}event.preventDefault();event.stopPropagation();
convertLayoutByHotkey(target);return}}if(settings.emojiSuggestions&&isOpen&&currentEmoji&&event.altKey&&!event.ctrlKey&&!event.metaKey&&(event.
code==="KeyE"||(event.key||"").toLowerCase()==="e"||(event.key||"").toLowerCase()==="у")){event.preventDefault();event.stopPropagation();applyEmojiSuggestion();
return}if(settings.digitSelectionMode==="alt_digits"&&isOpen&&suggestions.length>0&&target&&activeTarget&&target.el===activeTarget.el&&event.
altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey){let digitNum=0;if(/^Digit[1-8]$/.test(event.code||"")){digitNum=Number(event.code.slice(
5))}else if(event.key>="1"&&event.key<="8"){digitNum=Number(event.key)}const maxDigits2=Math.min(settings.maxSuggestions||5,8);if(digitNum>=
1&&digitNum<=maxDigits2){const digitIdx=digitNum-1;if(digitIdx<suggestions.length){if(applySuggestion(digitIdx)){event.preventDefault();event.
stopPropagation()}return}}}if(event.key==="ArrowRight"&&Boolean(event.ctrlKey)!==Boolean(event.altKey)&&!event.shiftKey&&!event.metaKey&&isOpen&&
activeTarget&&target&&target.el===activeTarget.el&&currentMode!=="calc"&&suggestions[selectedIndex]&&String(suggestions[selectedIndex]).indexOf(
" ")>0&&!hasTextAfterCaretOnLine(activeTarget)){if(applySuggestion(selectedIndex,{firstWordOnly:true})){event.preventDefault();event.stopPropagation()}
return}if(event.ctrlKey||event.altKey||event.metaKey){if(isOpen)hidePopup();return}if(!target){if(isOpen||selToolbarOpen||lastAutocorrect||lastAcceptedSuggestion||
pendingAutoTrigger){resetRuntimeState()}else{hideSelectionToolbar()}return}if(selToolbarOpen){if(event.key==="Escape"){event.preventDefault();
event.stopPropagation();hideSelectionToolbar();return}if(event.key!=="Shift"&&event.key!=="ArrowLeft"&&event.key!=="ArrowRight"&&event.key!==
"ArrowUp"&&event.key!=="ArrowDown"&&event.key!=="Home"&&event.key!=="End"){hideSelectionToolbar(true)}}if(event.key==="Backspace"&&!event.shiftKey){
if(tryUndoLastAutocorrect(target)){event.preventDefault();event.stopPropagation();return}if(tryUndoLastAcceptedSuggestion(target)){event.preventDefault();
event.stopPropagation();return}tryRollbackAcceptedSelection(target)}if(lastAutoInsertedSpace&&(SMART_PUNCT_WITH_SPACE.has(event.key)||SMART_PUNCT_NO_SPACE.
has(event.key))){if(trySmartPunctuation(target,event.key)){recordSpeed(target,1,SMART_PUNCT_WITH_SPACE.has(event.key)?1:0);event.preventDefault();
event.stopPropagation();lastAutocorrect=null;hidePopup();return}}if(event.key===" "&&!event.shiftKey){if(tryDoubleSpaceToDot(target)){recordSpeed(
target,1,1);event.preventDefault();event.stopPropagation();lastAutocorrect=null;lastAutoInsertedSpace=null;hidePopup();return}}if(!event.shiftKey&&
LOWERCASE_LETTER_RE.test(event.key||"")){if(shouldAutoCapitalize(target)){const upper=event.key.toUpperCase();if(target.kind==="input"){const caret=target.
el.selectionStart;if(!replaceInputFieldText(target.el,upper,caret,caret))return}else{const sel=getSelectionForNode(target.el);if(sel&&sel.rangeCount>
0){const caretRange=sel.getRangeAt(0).cloneRange();caretRange.collapse(true);if(!replaceContentEditableText(target.el,caretRange,upper))return}else
return}recordSpeed(target,1,1);event.preventDefault();event.stopPropagation();updateForTarget(target,{ignoreDismissed:true});return}}if(event.
key==="Tab"&&!event.shiftKey&&settings.snippetsEnabled&&(settings.snippetTriggerMode==="tab"||settings.snippetTriggerMode==="both")){const wordInfo=getTokenBeforeCursor(
target);if(wordInfo&&!wordInfo.isMidWord&&wordInfo.snippet){const snipExpanded=formatSnippetExpansion(wordInfo.snippet.expansion,wordInfo.snippet.
rawTrigger,wordInfo.snippet.caseSensitive);const snipSig=getFieldSignature(target,wordInfo);if(undoneSignature!==snipSig){if(applyAutocorrectNow(
target,wordInfo,snipExpanded,"",true)){event.preventDefault();event.stopPropagation()}return}}}const wantTabAccept=settings.acceptKey==="tab"||
settings.acceptKey==="both";const wantEnterAccept=settings.acceptKey==="enter"||settings.acceptKey==="both";const isEnterAccept=event.key===
"Enter"&&!event.shiftKey&&wantEnterAccept&&isOpen&&suggestions.length>0&&activeTarget&&target.el===activeTarget.el;if(isEnterAccept){if(applySuggestion(
selectedIndex)){event.preventDefault();event.stopPropagation()}return}if(AUTOCORRECT_TRIGGERS.has(event.key)||event.key==="Enter"){lastAutocorrect=
null;const wordInfo=getTokenBeforeCursor(target);if(wordInfo&&wordInfo.mode==="calc"&&event.key!=="Enter"){return}const isLayoutPunctKeyContinuation=settings.
autocorrectLayout&&settings.layoutDirection!=="ru_to_en"&&(!Array.isArray(settings.enabledLanguages)||settings.enabledLanguages.length===0||
settings.enabledLanguages.includes("ru"))&&EN_TO_RU_LAYOUT_PUNCT_TRIGGERS.has(event.key)&&!(wordInfo&&/[bt]i$/i.test(wordInfo.prefix)&&/[.,]/.
test(event.key))&&wordInfo&&wordInfo.mode==="prefix"&&!wordInfo.isMidWord&&EN_TO_RU_LAYOUT_CHARS_RE.test(wordInfo.prefix)&&(currentAutocorrect&&
currentAutocorrect.signature===getFieldSignature(target,wordInfo)&&currentAutocorrect.reason==="layout"||EN_TO_RU_LAYOUT_PUNCT_RE.test(wordInfo.
prefix)||!/[aeiouy]/i.test(wordInfo.prefix));if(isLayoutPunctKeyContinuation){return}if(event.key!=="Enter"&&settings.snippetsEnabled&&(settings.
snippetTriggerMode==="space"||settings.snippetTriggerMode==="both")&&wordInfo&&!wordInfo.isMidWord&&wordInfo.snippet){const snipExpanded=formatSnippetExpansion(
wordInfo.snippet.expansion,wordInfo.snippet.rawTrigger,wordInfo.snippet.caseSensitive);const snipSig=getFieldSignature(target,wordInfo);if(undoneSignature!==
snipSig){if(applyAutocorrectNow(target,wordInfo,snipExpanded,event.key,true)){event.preventDefault();event.stopPropagation()}return}}if(wordInfo&&
wordInfo.mode==="prefix"&&!wordInfo.isMidWord){const signature=getFieldSignature(target,wordInfo);const wantYo=settings.yoMode==="force";const isIgnored=ignoredWordsSet.
has(wordInfo.prefix.toLowerCase());const canAuto=!isIgnored&&wordInfo.canAutocorrect&&(settings.autocorrectTypos||settings.autocorrectLayout||
wantYo);if(event.key!=="Enter"&&canAuto&&undoneSignature!==signature&&currentAutocorrect&&currentAutocorrect.signature===signature&&currentAutocorrect.
word!==wordInfo.prefix&&!ignoredWordsSet.has(currentAutocorrect.word.toLowerCase())){if(applyAutocorrectNow(target,wordInfo,currentAutocorrect.
word,event.key,currentAutocorrect.reason==="snippet",currentAutocorrect.reason)){event.preventDefault();event.stopPropagation()}return}if(!isIgnored&&
!isSensitiveField(target.el)){recordSessionTopicWord(wordInfo.prefix,target)}const isDuplicateWordTrigger=event.key===" "&&settings.autocorrectTypos&&
!isIgnored&&!(settings.ignoreUppercase&&isAllUppercaseToken(wordInfo.prefix))&&Boolean(wordInfo.prevWord&&wordInfo.prevWord.toLowerCase()===
wordInfo.prefix.toLowerCase());const isPotentialBrokenJoin=event.key===" "&&settings.autocorrectTypos&&!isIgnored&&!(settings.ignoreUppercase&&
isAllUppercaseToken(wordInfo.prefix))&&wordInfo.prefix.length>=2&&Boolean(wordInfo.prevWord&&wordInfo.prevWord.length>=2&&wordInfo.prevWord.
length+wordInfo.prefix.length>=5);const prevLowTrigger=wordInfo.prevWord?wordInfo.prevWord.toLowerCase():"";const currLowTrigger=wordInfo.prefix.
toLowerCase();const isShortLayoutLookback=settings.autocorrectLayout&&settings.layoutDirection!=="ru_to_en"&&settings.autocorrectAggressiveness!==
"soft"&&!isIgnored&&Boolean(prevLowTrigger&&wordInfo.prevWord===prevLowTrigger&&/^(?:b|d|c|r|e|j|z|yf|yt|gj|pf|yj|jn|lj|bp|bv|jy|ns|vs|ds|nj|lf|ye)$/.
test(prevLowTrigger));const isPotentialLookbackOrShortEn=isShortLayoutLookback||settings.autocorrectTypos&&settings.autocorrectAggressiveness!==
"soft"&&!isIgnored&&!(settings.ignoreUppercase&&isAllUppercaseToken(wordInfo.prefix))&&(currLowTrigger==="im"||Boolean(prevLowTrigger&&(prevLowTrigger===
"a"||prevLowTrigger==="an"||prevLowTrigger==="i"||prevLowTrigger==="im"||prevLowTrigger==="ive"||prevLowTrigger==="ill"||prevLowTrigger==="i\
ts"||prevLowTrigger==="were"||prevLowTrigger==="well"||prevLowTrigger==="все"||prevLowTrigger==="всё"||prevLowTrigger==="ни"||currLowTrigger===
"то"||currLowTrigger==="таки")));const willRunAsyncAuto=event.key!=="Enter"&&undoneSignature!==signature&&(canAuto||isDuplicateWordTrigger||
isPotentialBrokenJoin||isPotentialLookbackOrShortEn);const commitSig=`${wordInfo.start}:${wordInfo.end}:${wordInfo.prefix}`;const shouldCommit=!isIgnored&&
!wordInfo.isLayoutPunct&&settings.learningEnabled&&lastCommittedTokenSig!==commitSig;const skipBoostAndBigram=lastCompletedByT9Sig===commitSig;
const commitRawNow=()=>{if(!shouldCommit)return;lastCommittedTokenSig=commitSig;lastCompletedByT9Sig=null;sendBackgroundMessage({type:"T9_CO\
MMIT_WORD",word:wordInfo.prefix,prevWord:wordInfo.prevWord||null,prev2Word:wordInfo.prev2Word||null,skipBoostAndBigram,learningEnabled:settings.
learningEnabled,autoLearnThreshold:settings.autoLearnThreshold},()=>{})};if(event.key===" "&&tryApplySmartRussianComma(target)){commitRawNow();
event.preventDefault();event.stopPropagation();hidePopup();return}if(willRunAsyncAuto){if(shouldCommit){lastCommittedTokenSig=commitSig;lastCompletedByT9Sig=
null}tryAsyncAutocorrectAfterTrigger(target,wordInfo,event.key,{shouldCommit:!isIgnored&&settings.learningEnabled,commitRawIfNoFix:shouldCommit,
skipBoostAndBigram})}else{commitRawNow();if(!wordInfo.canAutocorrect){debugLog("Пропуск автозамены (короткое слово или КАПС)")}}}else if(event.
key===" "&&tryApplySmartRussianComma(target)){event.preventDefault();event.stopPropagation();hidePopup();return}if(event.key===" "&&!event.defaultPrevented&&
visibleView?.el===target.el){finishSuggestionView("continued")}hidePopup();return}if(!isOpen||suggestions.length===0)return;if(!activeTarget||
target.el!==activeTarget.el){return}if(event.key==="Tab"&&!event.shiftKey&&wantTabAccept){if(applySuggestion(selectedIndex)){event.preventDefault();
event.stopPropagation()}return}if(event.key==="ArrowRight"&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&settings.popupLayout===
"ghost"&&popupEl&&popupEl.getAttribute("data-ghost-mode")==="inline"&&!hasTextAfterCaretOnLine(activeTarget)){if(applySuggestion(selectedIndex)){
event.preventDefault();event.stopPropagation()}return}const maxDigits=Math.min(settings.maxSuggestions||5,8);const isDigitKey=!event.shiftKey&&
!event.ctrlKey&&!event.altKey&&!event.metaKey&&(event.key>="0"&&event.key<="9"||/^Numpad[0-9]$/.test(event.code||""));if(isDigitKey){const isNumpad=/^Numpad/.
test(event.code||"");if(settings.digitSelectionMode==="digits"&&currentMode!=="next"&&currentMode!=="calc"&&!isNumpad&&event.key>="1"&&event.
key<=String(maxDigits)){const digitIdx=Number(event.key)-1;if(digitIdx>=0&&digitIdx<suggestions.length){if(applySuggestion(digitIdx)){event.
preventDefault();event.stopPropagation()}return}}return}if(event.key==="ArrowDown"){event.preventDefault();event.stopPropagation();selectedIndex=
(selectedIndex+1)%suggestions.length;updateSelectionClasses();return}if(event.key==="ArrowUp"){event.preventDefault();event.stopPropagation();
selectedIndex=(selectedIndex-1+suggestions.length)%suggestions.length;updateSelectionClasses();return}if(event.key==="Delete"&&event.shiftKey){
event.preventDefault();event.stopPropagation();ignoreSuggestionAtIndex(selectedIndex);return}if(event.key==="Escape"){event.preventDefault();
event.stopPropagation();latestRequestId+=1;const wordInfo=getTokenBeforeCursor(activeTarget);if(currentMode==="prefix"&&suggestions.length>0&&
wordInfo&&wordInfo.mode==="prefix"&&wordInfo.prefix&&!(currentAutocorrect&&currentAutocorrectReason==="snippet")&&!isSensitiveField(activeTarget.
el)){const dismissedWord=suggestions[selectedIndex]||suggestions[0];if(dismissedWord){if(activeUsagePopup)activeUsagePopup.dismissed=true;if(settings.
learningEnabled){sendBackgroundMessage({type:"T9_RECORD_DISMISSAL",prefix:wordInfo.prefix,word:dismissedWord},()=>{})}else{sendBackgroundMessage(
{type:"T9_RECORD_USAGE_EVENT",kind:"suggestion_dismissed",count:1},()=>{})}}}dismissedSignature=wordInfo?getFieldSignature(activeTarget,wordInfo):
null;debugLog("Плашка закрыта по Esc");hidePopup()}}function handleKeyUp(event){if(event.isTrusted!==false&&event.key==="Alt"){
setProtectedAltExpanded(false);return}if(isProgrammaticEdit)return;if(isFromOwnHost(event)||event.isComposing)return;const rawNode=getEventTarget(
event);const target=resolveEventEditableTarget(rawNode);if(!target||!isExtensionActiveOnSite(target.el)||!isTargetFocused(target)){if(selToolbarOpen)
hideSelectionToolbar();return}const key=event.key||"";const isSelectAllKey=(event.ctrlKey||event.metaKey)&&!event.altKey&&key.toLowerCase()===
"a";const isModifierRelease=key==="Shift"||key==="Control"||key==="Meta";if(isSelectAllKey||isModifierRelease){updateSelectionToolbar(target);
return}if(event.ctrlKey||event.altKey||event.metaKey)return;if(key!=="ArrowLeft"&&key!=="ArrowRight"&&key!=="Home"&&key!=="End"&&!(event.shiftKey&&
(key==="ArrowUp"||key==="ArrowDown"))){return}lastAutocorrect=null;if(updateSelectionToolbar(target)){return}if(key==="ArrowLeft"||key==="Ar\
rowRight"||key==="Home"||key==="End"){updateForTarget(target)}}function handleMouseUp(event){if(isFromOwnHost(event))return;checkSpaNavigation();
const rawNode=getEventTarget(event);if(rawNode&&isPrivateContextBranch(rawNode)){resetRuntimeState();return}const directTarget=resolveEditableTarget(
rawNode);if(!directTarget){const activeFallback=resolveEditableTarget(getDeepActiveElement());if(activeFallback&&isExtensionActiveOnSite(activeFallback.
el)){lastAutocorrect=null;lastAcceptedSuggestion=null;requestAnimationFrame(()=>{if(isTargetFocused(activeFallback)&&isExtensionActiveOnSite(
activeFallback.el)){if(!updateSelectionToolbar(activeFallback)){hidePopup()}}else{hidePopup();hideSelectionToolbar()}});return}hidePopup();hideSelectionToolbar();
return}const target=directTarget;if(!isExtensionActiveOnSite(target.el)){hidePopup();hideSelectionToolbar();return}lastAutocorrect=null;lastAcceptedSuggestion=
null;requestAnimationFrame(()=>{if(isTargetFocused(target)&&isExtensionActiveOnSite(target.el)){if(updateSelectionToolbar(target)){return}updateForTarget(
target,{ignoreDismissed:true})}})}function handleFocusOut(event){if(isFromOwnHost(event))return;pendingContinuation=null;finishSuggestionView(
"closed");composing=false;if(suggestionContext)hidePopup(true);requestAnimationFrame(()=>{const activeFocused=activeTarget&&isTargetFocused(
activeTarget);const selFocused=selToolbarTarget&&isTargetFocused(selToolbarTarget);if(!selFocused){hideSelectionToolbar()}if(!activeFocused){
if(!selFocused)resetContextPrivacyState();if(!selFocused)stopWatchingTargetAttributes();latestRequestId+=1;layoutEpoch+=1;latestAutocorrectRequestId+=
1;pendingAutoTrigger=null;mirrorStyleCache=null;dismissedSignature=null;lastAutocorrect=null;lastAcceptedSuggestion=null;flushClientLatency();
flushTypingStats(true);hideAutocorrectToast(true);hidePopup()}})}function handleImmediateDismiss(){if(performance.now()<ignoreScrollUntil)return;
latestRequestId+=1;layoutEpoch+=1;latestAutocorrectRequestId+=1;pendingAutoTrigger=null;hidePopup(true);hideAutocorrectToast(true);hideSelectionToolbar(
true)}function isInternalTargetScroll(scrollTarget){if(!scrollTarget||scrollTarget===document||scrollTarget===window)return false;if(scrollTarget===
document.documentElement||scrollTarget===document.body)return false;if(scrollTarget.nodeType!==1)return false;const matchesEl=el=>Boolean(el&&
(el===scrollTarget||typeof el.contains==="function"&&el.contains(scrollTarget)));return matchesEl(activeTarget&&activeTarget.el)||matchesEl(
selToolbarTarget&&selToolbarTarget.el)||matchesEl(pendingAutoTrigger&&pendingAutoTrigger.el)}let ghostObserver=null;let ghostStyleObserver=null;
let ghostField=null;const ghostRoots=[];function stopWatchingGhostGeometry(){ghostObserver?.disconnect();ghostObserver=null;ghostStyleObserver?.
disconnect();ghostStyleObserver=null;ghostField=null;for(const root of ghostRoots)root.removeEventListener?.("scroll",handleScrollEvent,true);
ghostRoots.length=0}function watchGhostGeometry(el){if(ghostField===el)return;stopWatchingGhostGeometry();ghostField=el;if(typeof ResizeObserver===
"function"){const reposition=()=>{if(ghostField===el&&isOpen){mirrorStyleCache=null;scheduleReposition()}};ghostObserver=new ResizeObserver(
reposition);ghostObserver.observe(el);ghostStyleObserver=new MutationObserver(reposition);for(let node=ghostParent(el);node;node=ghostParent(
node)){ghostObserver.observe(node);ghostStyleObserver.observe(node,{attributes:true,attributeFilter:["style","class"]})}}for(let root=el.getRootNode?.();root?.
host;root=root.host.getRootNode()){root.addEventListener("scroll",handleScrollEvent,{capture:true,passive:true});ghostRoots.push(root)}}function scheduleReposition(){
if(scrollRepositionRaf||typeof requestAnimationFrame!=="function")return;let ran=false;const id=requestAnimationFrame(()=>{ran=true;scrollRepositionRaf=
0;if(isOpen&&activeTarget&&isTargetFocused(activeTarget)){positionPopup(activeTarget,null)}if(selToolbarOpen&&selToolbarTarget&&isTargetFocused(
selToolbarTarget)){updateSelectionToolbar(selToolbarTarget)}});if(!ran)scrollRepositionRaf=id||0}function handleScrollEvent(event){if(!ghostField&&
performance.now()<ignoreScrollUntil)return;const scrollTarget=event?getEventTarget(event)||event.target:null;if(isInternalTargetScroll(scrollTarget)||
ghostField&&scrollTarget?.nodeType===1){scheduleReposition();return}latestRequestId+=1;if(!pendingAutoTrigger||!isTargetFocused({kind:pendingAutoTrigger.
kind,el:pendingAutoTrigger.el})){layoutEpoch+=1;latestAutocorrectRequestId+=1;pendingAutoTrigger=null}hidePopup(true);hideAutocorrectToast(true);
hideSelectionToolbar(true)}function handleCompositionEnd(event){composing=false;const session=speedComposition;speedComposition=null;if(event.
isTrusted===false||isProgrammaticEdit)return;if(isFromOwnHost(event))return;const rawNode=getEventTarget(event);const target=resolveEventEditableTarget(
rawNode);if(!target||!isExtensionActiveOnSite(target.el))return;if(session&&session.el===target.el&&event.data){recordManualEdit(target,session.
start,session.selected,event.data)}refreshAfterRender(target)}function activateRuntime(){if(runtimeActivated)return;runtimeActivated=true;initSettingsSync();
if(typeof document.removeEventListener==="function"){document.removeEventListener("focusin",handleFocusInBootstrap,true);document.removeEventListener(
"input",handleInputBootstrap,true)}document.addEventListener("focusin",event=>{if(isFromOwnHost(event))return;checkSpaNavigation();const rawNode=getEventTarget(
event);const target=resolveEventEditableTarget(rawNode);if(target&&isExtensionActiveOnSite(target.el)){if(contextScopeEl!==target.el)resetContextPrivacyState(
target.el);watchTargetAttributes(target.el)}else{resetRuntimeState()}},true);document.addEventListener("beforeinput",captureSpeedBefore,true);
document.addEventListener("beforeinput",captureContinuation,true);document.addEventListener("beforeinput",handlePreviewInput,true);document.
addEventListener("input",handleInput,true);document.addEventListener("compositionstart",event=>{if(event.isTrusted===false)return;captureContinuation(
event);captureSpeedBefore(event);speedComposition=speedBefore;speedBefore=null;composing=true;latestRequestId+=1;latestAutocorrectRequestId+=
1;pendingAutoTrigger=null;hidePopup(true)},true);document.addEventListener("selectionchange",()=>{if(isProgrammaticEdit||!suggestionContext||
suggestionContext())return;hidePopup(true);const el=getDeepActiveElement();if(!composing&&el?.classList?.contains("ProseMirror")){const sel=getSelectionForNode(
el);if(sel?.rangeCount&&sel.isCollapsed&&el.contains(sel.focusNode)&&sel.focusNode.nodeType===1&&editorRange(el,sel).startContainer.nodeType===
3){refreshAfterRender({kind:"contenteditable",el})}}},true);document.addEventListener("compositionend",handleCompositionEnd,true);document.addEventListener(
"keydown",handleKeyDown,true);document.addEventListener("keyup",handleKeyUp,true);document.addEventListener("mouseup",handleMouseUp,true);document.
addEventListener("focusout",handleFocusOut,true);document.addEventListener("visibilitychange",()=>{if(document.hidden){resetContextPrivacyState();
lastAutocorrect=null;flushClientLatency();flushTypingStats(true);handleImmediateDismiss()}});window.addEventListener("popstate",checkSpaNavigation);
window.addEventListener("hashchange",checkSpaNavigation);try{if(typeof navigation!=="undefined"&&navigation&&typeof navigation.addEventListener===
"function"){navigation.addEventListener("currententrychange",checkSpaNavigation)}}catch(_){}window.addEventListener("blur",()=>{resetContextPrivacyState();
lastAutocorrect=null;lastAcceptedSuggestion=null;flushClientLatency();flushTypingStats(true);handleImmediateDismiss()});window.addEventListener(
"scroll",handleScrollEvent,{capture:true,passive:true});window.addEventListener("resize",()=>{mirrorStyleCache=null;if(ghostField)scheduleReposition();else
handleImmediateDismiss()},{passive:true});window.visualViewport?.addEventListener?.("resize",scheduleReposition,{passive:true});window.visualViewport?.
addEventListener?.("scroll",scheduleReposition,{passive:true});debugLog("Ленивая инициализация: настройки и обработчики ввода активированы п\
ри первом фокусе")}function handleFocusInBootstrap(event){if(runtimeActivated)return;if(isFromOwnHost(event))return;const rawNode=getEventTarget(
event);const target=resolveEventEditableTarget(rawNode);if(!target)return;activateRuntime();watchTargetAttributes(target.el)}function handleInputBootstrap(event){
if(runtimeActivated)return;if(isFromOwnHost(event))return;const rawNode=getEventTarget(event);const target=resolveEventEditableTarget(rawNode);
if(!target)return;activateRuntime();handleInput(event)}document.addEventListener("focusin",handleFocusInBootstrap,true);document.addEventListener(
"input",handleInputBootstrap,true);const initialFocusedEl=getDeepActiveElement();const initialTarget=initialFocusedEl?resolveEditableTarget(
initialFocusedEl):null;if(initialTarget){activateRuntime();watchTargetAttributes(initialTarget.el)}})();
