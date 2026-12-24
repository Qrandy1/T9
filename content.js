// @generated from src/content/* — edit modules in src/content/ and run "node build.js assemble"
(function(root){"use strict";const ruleIds=Object.freeze(["intro","conjunction","subordinate","contrast","enumeration","participle","adverbi\
al","ellipsis","spaces","quotes","ranges","dash"]),suppressionLimit=3;function ruleId(edit){return edit.category==="typography"?edit.subtype:
edit.category}const WORD_RE=/[а-яё]+(?:-[а-яё]+)*/giu,SUBORDINATORS=new Set(["что","чтобы","чтоб","как","когда","г\
де","куда","откуда","почему","зачем","поскольку","хотя","пока","если","раз","ведь","котор\
ый","которая","которое","которые","которого","которой","которому","которую","которым",
"котором","которых","которыми"]),CONTRAST=new Set(["а","но","однако","зато"]),START_INTROS=["к сожалению",
"к счастью","во-первых","во-вторых","в-третьих","таким образом","другими словами",
"между прочим","кроме того","более того","честно говоря","короче говоря","в общем",
"кстати","по-моему","впрочем","безусловно"],MID_INTROS=["к сожалению","к счастью","во-первых",
"во-вторых","в-третьих","другими словами","между прочим","кроме того","более того",
"честно говоря","короче говоря","кстати","по-моему"],AMBIGUOUS_INTROS=new Set(["значит","конечно",
"кажется","наверное","может быть"]),AMBIGUOUS_MID_INTROS=new Set(["по-моему"]),PRONOUNS=new Set(["я","ты",
"он","она","оно","мы","вы","они","это","всё","все","кто","кто-то","кто-нибудь","никто","каждый"]),
NON_PREDICATE=new Set(["это","ему","мне","тут","поэтому","почему","потом","или","что","чтобы","если",
"где","раз","пока"]),DIRECTIVES=new Set(["скажи","скажите","подскажи","подскажите","объясни",
"объясните","сделай","сделайте","покажи","покажите"]),NEED_SUBJECT=new Set(["в общем","таким обра\
зом","может быть"]),WAIT_FOR_RIGHT=new Set(["раз","пока","что","как"]),NO_COMMA_BEFORE_RELATIVE=new Set(["уже","\
это","вот","тут","там","каждый","первый"]),RELATIVE_PREPOSITIONS=new Set(["в","во","о","об","обо","на","с",
"со","к","ко"]),COPULA_FREE_PREDICATES=new Set(["прав","права","правы","готов","готова","готовы","устал",
"устала","устали","дома","здесь","там","неправ","свободен","свободна"]),PARTICIPLE_END=/(?:ющий|ющая|ющее|ющие|ивший|ывший|вший|авший|явший|емый|имая|имое|имые|анный|янный|енный|ённый|енный|тый|тая|тое|тые)$/iu,
GERUND_END=/(?:вшись|ившись|ывшись|вши|ав|ив|ыв|аясь|яясь|ляя|дя|ря)$/iu,GERUND_EXCLUSIONS=new Set(
["сегодня","завтра","вчера","всегда","тогда","иногда","нельзя","можно","нужно","куда",
"сюда","когда","прав","неправ"]);function fold(value){return String(value||"").toLocaleLowerCase("ru").replace(/ё/g,"е")}
function words(text){const out=[];WORD_RE.lastIndex=0;let m;for(;m=WORD_RE.exec(text);)out.push({text:m[0],lower:fold(m[0]),start:m.index,end:m.
index+m[0].length});return out}function hasSentenceBoundary(text,from,to){return/[.!?…;\n]/u.test(text.slice(from,to))}function safeText(text){
return!/(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|`[^`]*`|(?:^|\s)\/[\w/-]+)/iu.test(text)}function isCodeLikeText(text){return/[{}`]|=>|===?|!==?|<\/?[a-z][^>]*>|\b(?:echo|printf|grep|sed|awk|curl|wget|npm|npx|node|python|git|docker|kubectl|chmod|sudo)\b/i.
test(text)}function typographyFlags(options){const opts=options||{};if(opts.typography===!1)return{spaces:!1,quotes:!1,ellipsis:!1,dash:!1,ranges:!1};
const nested=opts.typography&&typeof opts.typography=="object"?opts.typography:null,read=(fullKey,shortKey)=>opts[fullKey]!==void 0?opts[fullKey]!==
!1:nested&&nested[shortKey]!==void 0?nested[shortKey]!==!1:!0;return{spaces:read("typographySpaces","spaces"),quotes:read("typographyQuotes",
"quotes"),ellipsis:read("typographyEllipsis","ellipsis"),dash:read("typographyDash","dash"),ranges:read("typographyRanges","ranges")}}function rangesOverlap(aStart,aEnd,bStart,bEnd){
return aStart===aEnd?bStart<=aStart&&aStart<=bEnd:bStart===bEnd?aStart<=bStart&&bStart<=aEnd:aStart<bEnd&&aEnd>bStart}function pushTypographyEdit(edits,text,start,end,replacement,reason,subtype){
if(start<0||end<start||end>text.length)return!1;const original=text.slice(start,end);if(original===replacement)return!1;for(const existing of edits)
if(rangesOverlap(start,end,existing.start,existing.end))return!1;return edits.push({start,end,original,replacement,reason,action:"apply",category:"\
typography",subtype}),!0}function hasCalculatorContext(text){return/\d[ \t]*[+*/=][ \t]*\d|[+*/=][ \t]*\d/.test(text)}function appendTypographyEdits(source,edits,options,flags){
if(!flags)return;const atBoundary=!!(options&&options.atBoundary);if(flags.ellipsis){const re=/[ \t]*\.{3,}/g;let m;for(;(m=re.exec(source))!==
null;){const start=m.index,end=start+m[0].length,next=source[end]||"";if(/\d/.test(next))continue;const replacement=/[A-Za-zА-Яа-яЁё]/.
test(next)?"… ":"…";pushTypographyEdit(edits,source,start,end,replacement,"Многоточие одним знаком","ellipsis")}}if(flags.
spaces){const closeRe=/[ \t]+([,.;:!?…»)\]])([ \t]*)/g;let m;for(;(m=closeRe.exec(source))!==null;){const mark=m[1],markIndex=m.index+m[0].
indexOf(mark);if(mark==="."&&(source[markIndex-1]==="."||source[markIndex+1]===".")||mark==="…"&&source[markIndex+1]===".")continue;const start=m.
index,end=start+m[0].length,after=source[end]||"",replacement=mark+(/[\p{L}\p{N}]/u.test(after)||/[«("'\[“„]/u.test(after)?" ":"");pushTypographyEdit(
edits,source,start,end,replacement,mark==="…"?"Пробел перед многоточием":"Пробел перед знаком препинания",
"spaces")}const openRe=/([«(\[])[ \t]+/g;for(;(m=openRe.exec(source))!==null;)pushTypographyEdit(edits,source,m.index,m.index+m[0].length,m[1],
"Пробел после открывающей скобки или кавычки","spaces")}if(flags.quotes){const re=/"([^"\n]{1,200})"/g;
let m;for(;(m=re.exec(source))!==null;){const inner=m[1];if(!/[А-Яа-яЁё]/.test(inner)||/[{}<>=/\\|;]/.test(inner)||/^\s|\s$/.test(inner))
continue;const start=m.index,end=start+m[0].length,prev=start>0?source[start-1]:"",next=source[end]||"";/[\p{L}\p{N}_]/u.test(prev)||/[\p{L}\p{N}_]/u.
test(next)||pushTypographyEdit(edits,source,start,end,`«${inner}»`,"Кавычки-ёлочки","quotes")}}if(flags.ranges&&!hasCalculatorContext(
source)){const re=/(?<![\p{L}\p{N}.,])(\d+)[ \t]+[-–—][ \t]+(\d+)(?![\p{N}])/gu;let m;for(;(m=re.exec(source))!==null;){const start=m.index,
end=start+m[0].length,rest=source.slice(end);if(atBoundary){if(!(rest===""||/^[ \t]*$/.test(rest)||/^[ \t]+\p{L}/u.test(rest)))continue}else if(!/^[ \t]+\p{L}/u.
test(rest))continue;pushTypographyEdit(edits,source,start,end,`${m[1]}–${m[2]}`,"Короткое тире в диапазоне","ranges")}}
if(flags.dash){const startRe=/(^|\n)([ \t]*)-[ \t]+/g;let m;for(;(m=startRe.exec(source))!==null;){const start=m.index+m[1].length,end=m.index+
m[0].length;pushTypographyEdit(edits,source,start,end,"— ","Тире в начале реплики","dash")}if(atBoundary&&/^[ \t]*-[ \t]*$/.
test(source)){const idx=source.indexOf("-");pushTypographyEdit(edits,source,idx,source.length,"—","Тире в начале реплики",
"dash")}const dashRe=/(?<=\p{L})[ \t]+[-–][ \t]+(?=\p{L})/gu;for(;(m=dashRe.exec(source))!==null;)pushTypographyEdit(edits,source,m.index,
m.index+m[0].length," — ","Тире между словами","dash")}}function isVerb(word,opts){if(!word||NON_PREDICATE.has(word.lower))
return!1;if(DIRECTIVES.has(word.lower))return!0;if(opts&&typeof opts.isFiniteVerb=="function")try{const verdict=opts.isFiniteVerb(word.lower);
if(typeof verdict=="boolean")return verdict}catch{}return word.lower.length>=3&&/(?:ю|у|ешь|ишь|ет|ит|ут|ют|ат|ят|ем|им|ете|ите|лся|лась|лось|лись|л|ла|ло|ли|ся|сь)$/iu.
test(word.lower)}function hasPredicate(list,from,to,opts){for(let i=from;i<to;i+=1){const w=list[i];if(!NON_PREDICATE.has(w.lower)&&isVerb(w,
opts))return!0}return!1}function hasClausePredicate(list,from,to,opts){if(hasPredicate(list,from,to,opts))return!0;for(let i=from;i<to-1;i+=
1)if(PRONOUNS.has(list[i].lower)&&(COPULA_FREE_PREDICATES.has(list[i+1].lower)||/(?:ть|ться)$/iu.test(list[i+1].lower)))return!0;return!1}
function isNominal(word,opts){if(!word||!opts||typeof opts.nominalReadings!="function")return!1;try{const readings=opts.nominalReadings(word.
text);return Array.isArray(readings)&&readings.some(r=>r&&r.pos==="noun")}catch{return!1}}function isGerund(word,opts){if(!word||GERUND_EXCLUSIONS.
has(word.lower))return!1;if(opts&&typeof opts.isGerund=="function")try{return!!opts.isGerund(word.text)}catch{}return GERUND_END.test(word.lower)}
function addEdit(edits,text,start,end,replacement,reason,action,category){if(start<0||end<start||end>text.length)return;const original=text.
slice(start,end);original!==replacement&&edits.push({start,end,original,replacement,reason,action:action||"apply",category})}function addComma(edits,text,position,reason,category){
text[position]!==","&&(position>0&&/[,;:!?…]/u.test(text[position-1])||/,\s*$/u.test(text.slice(0,position))||addEdit(edits,text,position,
position,",",reason,"apply",category))}function addCommaBeforeWord(edits,text,position,reason,category){if(/,\s*$/u.test(text.slice(0,position)))
return;let start=position;for(;start>0&&/[ \t]/u.test(text[start-1]);)start-=1;if(start===position||start===0||/[.!?…;:—–]/u.test(text[start-
1])){addComma(edits,text,position,reason,category);return}addEdit(edits,text,start,position,", ",reason,"apply",category)}function analyze(text,options){
const opts=options||{},source=String(text||"");if(opts.punctuationMode==="off"||!source||!safeText(source))return{edits:[],suggestions:[]};const list=words(
source),edits=[],suggestions=[],addHint=(position,phrase,reason,category)=>{suggestions.push({start:position,end:position,original:"",replacement:"\
,",reason,action:"suggest",category,phrase})};list.length>=2&&list[0].lower==="если"&&list[1].lower==="что"&&list[2]&&/^(?:звони|пиши|напиши|скажи|позвони|сообщи|заходи|спрашивай)(?:те)?$/u.
test(list[2].lower)&&/^\s+$/u.test(source.slice(list[1].end,list[2].start))&&addComma(edits,source,list[1].end,"Устойчивое сочетание «если ч\
то»","subordinate");for(const phrase of[...START_INTROS,...MID_INTROS,...AMBIGUOUS_INTROS]){const parts=phrase.split(" ");for(let i=0;i+parts.
length<=list.length;i+=1){let matches=!0;for(let j=0;j<parts.length;j+=1)list[i+j].lower!==fold(parts[j])&&(matches=!1);if(!matches)continue;
const first2=list[i],last2=list[i+parts.length-1],prefix=source.slice(0,first2.start),atClauseStart=!prefix.trim()||/[.!?…;:—–]\s*$/u.
test(prefix),endPos=last2.end,next=source.slice(endPos),hasFollowing=/^\s+\p{L}/u.test(next),right=list[i+parts.length];if(NEED_SUBJECT.has(
phrase)&&!(right&&PRONOUNS.has(right.lower))||!atClauseStart&&phrase==="кстати")continue;if(!atClauseStart&&phrase==="по-моему"&&
(!right||right.lower!=="не")){addHint(endPos,phrase,"Возможное наречие образа действия","intro");continue}if(AMBIGUOUS_INTROS.
has(fold(phrase))){const canResolveAtClauseStart=["конечно","наверное","кажется","может быть"].includes(fold(
phrase));atClauseStart&&canResolveAtClauseStart&&(hasFollowing||opts.atBoundary&&endPos===source.length)?addComma(edits,source,endPos,`Вводн\
ое «${phrase}» в начале предложения`,"intro"):(hasFollowing||opts.atBoundary&&endPos===source.length)&&addHint(endPos,
phrase,`Вводное «${phrase}» неоднозначно`,"intro");continue}if(atClauseStart&&(hasFollowing||opts.atBoundary&&endPos===
source.length))addComma(edits,source,endPos,`Вводная конструкция «${phrase}» в начале предложения`,"in\
tro");else if(!atClauseStart&&MID_INTROS.includes(phrase)&&(hasFollowing||opts.atBoundary&&endPos===source.length&&!AMBIGUOUS_MID_INTROS.has(
fold(phrase)))){const before=list[i-1];before&&!hasSentenceBoundary(source,Math.max(0,before.start-2),first2.start)&&(addCommaBeforeWord(edits,
source,first2.start,`Вводная конструкция «${phrase}»`,"intro"),addComma(edits,source,endPos,`Закрытие вводной конструкци\
и «${phrase}»`,"intro"))}else!atClauseStart&&AMBIGUOUS_MID_INTROS.has(fold(phrase))&&(opts.atBoundary&&endPos===source.length||!hasFollowing&&
endPos===source.length)&&addHint(endPos,phrase,`Вводное «${phrase}» зависит от смысла`,"intro")}}for(let i=1;i<list.
length-1;i+=1){const current=list[i],next=list[i+1],next2=list[i+2];if(hasSentenceBoundary(source,list[i-1].end,current.start))continue;let leftStart=i-
1;for(;leftStart>0&&!hasSentenceBoundary(source,list[leftStart-1].end,list[leftStart].start);)leftStart-=1;if(!hasPredicate(list,leftStart,i,
opts)||!(current.lower==="потому"&&next.lower==="что"||current.lower==="так"&&next.lower==="как"||current.lower==="так"&&next.
lower==="что"||current.lower==="несмотря"&&next.lower==="на"||["вместо","для"].includes(current.lower)&&next.lower==="\
того"&&next2&&next2.lower==="чтобы")||current.lower==="так"&&list[i-1]&&["все","всё"].includes(list[i-1].lower))continue;let compoundEndIndex=i+
1;current.lower==="несмотря"?list[i+2]&&list[i+2].lower==="то"&&(compoundEndIndex=i+2,list[i+3]&&["что","чтобы"].includes(
list[i+3].lower)&&(compoundEndIndex=i+3)):["вместо","для"].includes(current.lower)&&(compoundEndIndex=i+2);const afterCompound=list[compoundEndIndex+
1],compoundSpanEnd=afterCompound?afterCompound.start:source.length;if(/,/.test(source.slice(current.start,compoundSpanEnd)))continue;const afterIndex=[
"вместо","для"].includes(current.lower)?i+3:i+2;(hasClausePredicate(list,afterIndex,Math.min(list.length,afterIndex+7),opts)||opts.
atBoundary&&afterIndex===list.length||current.lower==="несмотря"&&afterIndex<list.length)&&addCommaBeforeWord(edits,source,current.start,
`Составной союз «${current.text}»`,"conjunction")}for(let i=1;i<list.length;i+=1){const current=list[i],previous=list[i-1];if(!hasSentenceBoundary(
source,previous.end,current.start)&&!(current.lower==="как"&&list[i+1]&&list[i+1].lower==="будто")){if(current.lower==="как"&&previous.
lower==="так"&&list[i-2]&&["все","всё"].includes(list[i-2].lower)&&list[i+1]){addCommaBeforeWord(edits,source,current.start,"Сравни\
тельный оборот «так, как»","conjunction");continue}if(SUBORDINATORS.has(current.lower)){if(current.lower==="что"&&["\
потому","то","так"].includes(previous.lower)||current.lower==="как"&&previous.lower==="так"||current.lower==="чтобы"&&
previous.lower==="того"&&list[i-2]&&["вместо","для"].includes(list[i-2].lower)||current.lower==="что"&&previous.lower==="то"&&
list[i-2]&&list[i-2].lower==="несмотря")continue;const leftStart=(()=>{let k=i-1;for(;k>0&&!hasSentenceBoundary(source,list[k-1].end,
list[k].start);)k-=1;return k})(),priorVerb=hasPredicate(list,leftStart,i,opts),next=list[i+1];let end=i+1;for(;end<list.length&&end<=i+6&&!hasSentenceBoundary(
source,list[end-1].end,list[end].start);)end++;const subject=end>i+1&&PRONOUNS.has(next.lower);if(current.lower==="раз"&&(!subject||!isVerb(
previous,opts))||current.lower==="пока"&&!subject&&!(next&&/^(?:жд|жда|подожд|дожд)/u.test(previous.lower)&&isVerb(next,opts))||
current.lower==="что"&&next&&["угодно","попало","придется"].includes(next.lower))continue;const followingVerb=current.
lower==="что"&&opts.atBoundary&&/^\s+[A-Z]{2,}\d*$/u.test(source.slice(current.end))||next&&(hasClausePredicate(list,i+1,end,opts)||subject&&
opts.atBoundary&&end===list.length&&WAIT_FOR_RIGHT.has(current.lower)),clearHowClause=current.lower!=="как"||next&&(PRONOUNS.has(next.lower)||
/(?:ть|ться)$/iu.test(next.lower)),fixedComplement=current.lower==="что"&&["есть","было","будет"].includes(previous.lower)||
current.lower.startsWith("котор")&&["уже","это","вот","тут","там"].includes(previous.lower),fixedPurpose=current.lower===
"чтобы"&&["только","лишь"].includes(previous.lower),hasBoundaryContext=opts.atBoundary&&i===list.length-1&&!WAIT_FOR_RIGHT.has(
current.lower),thoughtClause=opts.atBoundary&&current.lower==="что"&&end>i+1&&/^(?:думаю|думаем|полагаю|полагаем)$/u.
test(previous.lower)&&/^(?:сегодня|завтра|вчера|скоро|уже|теперь)$/u.test(next.lower),relativeForm=current.lower.
startsWith("котор")&&!NO_COMMA_BEFORE_RELATIVE.has(previous.lower),relativeAtBoundary=relativeForm&&opts.atBoundary&&i===list.length-1&&
!RELATIVE_PREPOSITIONS.has(previous.lower);if((priorVerb&&clearHowClause&&(followingVerb||thoughtClause||hasBoundaryContext)||relativeAtBoundary||
relativeForm&&followingVerb)&&!fixedComplement&&!fixedPurpose&&!(current.lower==="что"&&previous.lower==="если")){const commaPos=current.
lower.startsWith("котор")&&RELATIVE_PREPOSITIONS.has(previous.lower)?previous.start:current.start;addCommaBeforeWord(edits,source,commaPos,
`Придаточное начинается с «${current.text}»`,"subordinate")}}if(CONTRAST.has(current.lower)){const leftStart=(()=>{let k=i-
1;for(;k>0&&!hasSentenceBoundary(source,list[k-1].end,list[k].start);)k-=1;return k})(),rightEnd=Math.min(list.length,i+7);hasPredicate(list,
leftStart,i,opts)&&(hasClausePredicate(list,i+1,rightEnd,opts)||opts.atBoundary&&i===list.length-1)&&addCommaBeforeWord(edits,source,current.
start,`Противительный союз «${current.text}» между частями предложения`,"contrast")}}}if(list.length>=
3&&/^(если|когда|хотя|пока|раз|где|как)$/iu.test(list[0].lower)){for(let i=2;i<list.length-1&&!hasSentenceBoundary(
source,list[i-1].end,list[i].start);i+=1)if(PRONOUNS.has(list[i].lower)&&hasPredicate(list,1,i,opts)&&hasClausePredicate(list,i,Math.min(list.
length,i+6),opts)){addCommaBeforeWord(edits,source,list[i].start,"Граница придаточной и главной частей","sub\
ordinate");break}}if(opts&&typeof opts.nominalReadings=="function")for(let i=2;i+2<list.length;i+=1){const verb=list[i-1],nouns=list.slice(i,
i+3);if(!isVerb(verb,opts)||!nouns.every(w=>isNominal(w,opts))||hasSentenceBoundary(source,verb.end,nouns[0].start)||nouns.some((w,j)=>j>0&&
hasSentenceBoundary(source,nouns[j-1].end,w.start)))continue;let compatible=!1;try{compatible=typeof opts.nominalListCompatible=="function"&&
opts.nominalListCompatible(nouns.map(w=>w.text))}catch{}compatible&&(addCommaBeforeWord(edits,source,nouns[1].start,"Морфологически согласов\
анное перечисление","enumeration"),addCommaBeforeWord(edits,source,nouns[2].start,"Морфологически согласованное перечислени\
е","enumeration"))}for(let i=0;i<list.length-1;i+=1){const w=list[i];if(PARTICIPLE_END.test(w.lower)&&list[i-1]&&!hasSentenceBoundary(source,
list[i-1].end,w.start)){let end=i+2;for(;end<list.length&&end<=i+6&&!hasSentenceBoundary(source,list[end-1].end,list[end].start)&&!isVerb(list[end],
opts);)end+=1;end<list.length&&end>i+1&&isVerb(list[end],opts)&&(addCommaBeforeWord(edits,source,w.start,"Причастный оборот после определяем\
ого слова","participle"),addCommaBeforeWord(edits,source,list[end].start,"Граница причастного оборота","par\
ticiple"))}if(w.lower.length>=4&&isGerund(w,opts)){if(i>0&&list[i-1].lower==="не"&&isVerb(list[i-2],opts))addCommaBeforeWord(edits,source,
list[i-1].start,"Устойчивый деепричастный оборот","adverbial");else if(i>0&&PRONOUNS.has(list[i-1].lower)&&i+1<
list.length&&isVerb(list[i+1],opts))addCommaBeforeWord(edits,source,w.start,"Деепричастный оборот в середине предложения",
"adverbial"),addCommaBeforeWord(edits,source,list[i+1].start,"Граница деепричастного оборота","adverbial");else if(i===
0&&i+2<list.length){let subjectIdx=i+1;for(;subjectIdx<list.length&&subjectIdx<=i+4&&!hasSentenceBoundary(source,list[subjectIdx-1].end,list[subjectIdx].
start)&&!PRONOUNS.has(list[subjectIdx].lower);)subjectIdx+=1;subjectIdx<list.length&&PRONOUNS.has(list[subjectIdx].lower)&&hasClausePredicate(
list,subjectIdx,Math.min(list.length,subjectIdx+6),opts)&&addCommaBeforeWord(edits,source,list[subjectIdx].start,"Деепричастный оборот перед\
 основной частью","adverbial")}}}const first=list[0];if(first&&["привет","здравствуйте","добрый","добр\
ое"].includes(first.lower)&&list[1]){const afterGreeting=first.lower.startsWith("доб")&&list[1]?list[1]:first;source.slice(afterGreeting.
end).startsWith(",")||addHint(afterGreeting.end,afterGreeting.text,"Запятая после приветствия зависит от обращения и продолжения",
"greeting")}if(list.length>=2&&first&&/^[А-ЯЁ]/u.test(first.text)&&!isVerb(first,opts)&&PRONOUNS.has(fold(list[1].lower))&&addHint(first.
end,first.text,"Имя может быть обращением или подлежащим","vocative"),/(?:завтра|сегодня|в москве|на улице)\s+(?:в десять|на т\p{L}*|напротив)(?=\s|$)/iu.
test(source)){const m=source.match(/(?:в десять|на т\p{L}*|напротив)/iu);m&&m.index!==void 0&&addHint(m.index,m[0],"Уточне\
ние может обособляться по смыслу","clarification")}list.length>=2&&/[?]$/u.test(source.trim())||list.length>=2&&
/^(?:ты|вы|кто|что|где|когда|почему|зачем)(?=\s|$)/iu.test(source.trim())&&addHint(source.length,source.trim(),
"Вопросительная интонация не определяется надёжно по тексту","question");const extended=!opts.
punctuationMode||opts.punctuationMode==="extended";extended&&!isCodeLikeText(source)&&appendTypographyEdits(source,edits,opts,typographyFlags(
opts)),edits.sort((a,b)=>a.start-b.start||a.end-b.end);const unique=[];let last=-1;for(const edit of edits)opts.punctuationMode==="careful"&&
!["intro","contrast"].includes(edit.category)||opts.skipRule&&opts.skipRule(ruleId(edit))||edit.start!==last&&(unique.push(edit),last=edit.start);
return{edits:unique,suggestions:extended?suggestions:[]}}function apply(text,options){const result=analyze(text,options);let value=String(text||
"");for(let i=result.edits.length-1;i>=0;i-=1){const edit=result.edits[i];value=value.slice(0,edit.start)+edit.replacement+value.slice(edit.
end)}return{text:value,edits:result.edits,suggestions:result.suggestions}}function findAtBoundary(prefix,options){const source=String(prefix||
""),result=analyze(source,Object.assign({},options,{atBoundary:!0})),closingIntro=result.edits.find(item=>item.category==="intro"&&item.reason.
startsWith("Закрытие вводной конструкции"));if(closingIntro){const openingIntro=result.edits.filter(item=>item.category===
"intro"&&!item.reason.startsWith("Закрытие вводной конструкции")&&item.start<closingIntro.start).pop();if(openingIntro){
const introReplacement=openingIntro.replacement+source.slice(openingIntro.end,closingIntro.start)+closingIntro.replacement,replacement=introReplacement+
source.slice(closingIntro.end);return{components:[openingIntro,closingIntro],start:openingIntro.start,end:source.length,replaceLen:source.length-
openingIntro.start,replacement,originalSlice:source.slice(openingIntro.start),displayFrom:source.slice(openingIntro.end,closingIntro.start),
displayTo:introReplacement,reason:openingIntro.reason,action:"apply",category:"intro"}}}const typographyEdits=result.edits.filter(item=>item.
category==="typography");if(typographyEdits.length>0){const relevant=result.edits.slice().sort((a,b)=>a.start-b.start||a.end-b.end);let firstStart=source.
length;for(const item of relevant)firstStart=Math.min(firstStart,item.start);let value=source.slice(firstStart);for(let i=relevant.length-1;i>=
0;i-=1){const item=relevant[i],relStart=item.start-firstStart,relEnd=item.end-firstStart;relStart<0||relEnd<relStart||relEnd>value.length||(value=
value.slice(0,relStart)+item.replacement+value.slice(relEnd))}const primary=typographyEdits[typographyEdits.length-1];return{components:relevant,
start:firstStart,end:source.length,replaceLen:source.length-firstStart,replacement:value,originalSlice:source.slice(firstStart),displayFrom:source.
slice(firstStart),displayTo:value,reason:primary.reason,action:"apply",category:"typography",subtype:primary.subtype}}const edit=result.edits.
find(item=>item.end===source.length||item.start===source.length);if(edit)return{start:edit.start,end:edit.end,replaceLen:source.length-edit.
start,replacement:source.slice(edit.start,edit.start)+edit.replacement,originalSlice:source.slice(edit.start),displayFrom:source.slice(edit.
start),displayTo:edit.replacement,reason:edit.reason,action:edit.action,category:edit.category};const hint=result.suggestions.find(item=>item.
end===source.length);if(hint)return Object.assign({},hint,{replaceLen:0});const prior=result.edits.filter(item=>item.start<source.length).pop();
return prior&&!hasSentenceBoundary(source,prior.end,source.length)?{start:prior.start,end:source.length,replaceLen:source.length-prior.start,
replacement:prior.replacement+source.slice(prior.end),originalSlice:source.slice(prior.start),displayFrom:source.slice(prior.start),displayTo:source.
slice(prior.start,prior.end)+prior.replacement,reason:prior.reason,action:prior.action,category:prior.category}:null}root.T9_PUNCTUATION_RULES=
{analyze,apply,findAtBoundary,ruleId,ruleIds,suppressionLimit},typeof module<"u"&&module.exports&&(module.exports=root.T9_PUNCTUATION_RULES)})(
typeof globalThis<"u"?globalThis:this),(function initializeContent(){"use strict";if(globalThis.__RU_T9_INITIALIZED__)return;function isTinyOrHiddenSubframe(){
if(typeof window>"u")return!1;let isSubframe=!1;try{(window.top&&window.self&&window.self!==window.top||window.top&&window!==window.top||window.
frameElement)&&(isSubframe=!0)}catch{isSubframe=!0}if(!isSubframe)return!1;const MIN_IFRAME_W=50,MIN_IFRAME_H=20,iw=Number(window.innerWidth),
ih=Number(window.innerHeight);if(Number.isFinite(iw)&&Number.isFinite(ih)&&(iw<MIN_IFRAME_W||ih<MIN_IFRAME_H))return!0;try{const fe=window.frameElement;
if(fe){if(fe.hidden||typeof fe.getAttribute=="function"&&fe.getAttribute("aria-hidden")==="true")return!0;for(let ancestor=fe,visited=0;ancestor&&
visited<128;ancestor=ancestor.parentElement,visited+=1){const st=ancestor.ownerDocument?.defaultView?.getComputedStyle?.(ancestor)||ancestor.
style;if(ancestor.hidden||ancestor.getAttribute?.("aria-hidden")==="true"||ancestor.getAttribute?.("data-t9-ignore")==="true"||ancestor.getAttribute?.(
"inert")!=null||st?.display==="none"||st?.visibility==="hidden"||st?.visibility==="collapse"||st?.contentVisibility==="hidden"||st?.opacity!==
""&&st?.opacity!=null&&Number(st.opacity)===0)return!0}if(typeof fe.getBoundingClientRect=="function"){const rect=fe.getBoundingClientRect();
if(rect&&(rect.width<MIN_IFRAME_W||rect.height<MIN_IFRAME_H))return!0}}}catch{}return!1}if(isTinyOrHiddenSubframe()){if(globalThis.__RU_T9_SKIPPED_SUBFRAME__)
return;globalThis.__RU_T9_SKIPPED_SUBFRAME__=!0,window.addEventListener("resize",function checkFrameSize(){isTinyOrHiddenSubframe()||(window.
removeEventListener("resize",checkFrameSize),delete globalThis.__RU_T9_SKIPPED_SUBFRAME__,initializeContent())});return}globalThis.__RU_T9_INITIALIZED__=
!0;const MAX_LIMIT=8,HOST_ID="ru-t9-extension-host",REGISTRY=globalThis.T9_LANGUAGE_REGISTRY&&typeof globalThis.T9_LANGUAGE_REGISTRY=="objec\
t"?globalThis.T9_LANGUAGE_REGISTRY:null,SETTINGS_MOD=globalThis.T9_SETTINGS&&typeof globalThis.T9_SETTINGS=="object"?globalThis.T9_SETTINGS:
null,EMOJI_MAP=globalThis.RU_T9_EMOJI_MAP&&typeof globalThis.RU_T9_EMOJI_MAP=="object"?globalThis.RU_T9_EMOJI_MAP:{},DEFAULT_ENABLED_LANGUAGES=REGISTRY?
REGISTRY.defaultEnabledLanguages.slice():["ru","en"],DEFAULT_SETTINGS=SETTINGS_MOD?SETTINGS_MOD.DEFAULT_SETTINGS:{enabled:!0,disabledSites:[],
allowedSites:[],siteFilterMode:"blacklist",autocorrectTypos:!0,autocorrectAggressiveness:"normal",minPrefixLength:1,minAutocorrectLength:3,backspaceUndoEnabled:!0,
learnOnUndo:!0,adaptiveAutocorrect:!0,keyboardProximity:!0,yoMode:"force",hyphenSupport:!0,doubleSpaceDot:!0,autoCapitalize:!0,smartRussianCommas:!0,
typographySpaces:!0,typographyQuotes:!0,typographyEllipsis:!0,typographyDash:!0,typographyRanges:!0,ignoreUppercase:!0,ignoreWordsWithDigits:!0,
ignoreUrlsAndTags:!0,protectSlang:!0,showSuggestions:!0,maxSuggestions:5,popupDelayMs:0,bigramSuggestions:!0,semanticRerank:!0,neuralRerank:!0,
ghostCompose:!0,siteStyleAdaptation:!0,sessionVocabulary:!0,emojiSuggestions:!0,selectionToolbarEnabled:!0,inlineCalculatorEnabled:!0,acceptKey:"\
tab",digitSelectionMode:"alt_digits",insertSpaceAfterAccept:!0,layoutHotkey:"Alt+R",pauseTabHotkey:"Alt+Shift+T",enabledLanguages:DEFAULT_ENABLED_LANGUAGES.
slice(),priorityLanguage:"auto",autocorrectLayout:!0,layoutDirection:"both",translitSuggestions:!0,theme:"auto",popupLayout:"ghost",popupPlacement:"\
below",popupFontSize:13,popupDensity:"normal",popupRadius:12,popupOpacity:90,popupBlur:!0,accentColor:"#2563eb",showKeyHints:!0,showAutocorrectToast:!0,
toastDurationMs:1200,typingSpeedEnabled:!0,learningEnabled:!0,autoLearnThreshold:2,snippetsEnabled:!0,snippetTriggerMode:"space",disableInCodeEditors:!0,
disableInContentEditable:!1,debug:!1};let WORD_CHAR_RE=/^[a-zA-Zа-яА-ЯёЁ]/,PURE_WORD_RE=/^[a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*$/,
LOWERCASE_LETTER_RE=/^[a-zа-яё]$/,WORD_TAIL_RE=/^(?:[a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*|[-'][a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*)/,
AFTER_SPACE_WORD_RE=/([a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*)[ \t]$/,AFTER_COMMA_SPACE_RE=/([a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*),[ \t]$/,
PREV_WORD_RE=/([a-zA-Zа-яА-ЯёЁ]+(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*)[ \t]+$/,TOPIC_WORD_EXTRACT_RE=/[a-zA-Zа-яА-ЯёЁ]{4,}(?:[-'][a-zA-Zа-яА-ЯёЁ]+)*/g,
HAS_APOSTROPHE=!0;function rebuildLanguagePatterns(){const activeLangs=REGISTRY?REGISTRY.getActiveLanguages(settings.enabledLanguages):null,
patterns=REGISTRY?REGISTRY.buildCombinedPatterns(activeLangs):null,lowerCls=patterns?patterns.lowerClass:"a-zа-яё",baseCls=patterns?patterns.
bothClass:"a-zA-Zа-яА-ЯёЁ",cls=settings.ignoreWordsWithDigits?baseCls:`${baseCls}0-9`;HAS_APOSTROPHE=patterns?!!patterns.hasApostrophe:
!0,WORD_CHAR_RE=patterns?patterns.letterStartRe:new RegExp(`^[${baseCls}]`),LOWERCASE_LETTER_RE=patterns?patterns.singleLowerLetterRe:new RegExp(
`^[${lowerCls}]$`);const joinCls=settings.hyphenSupport?HAS_APOSTROPHE?"[-']":"-":HAS_APOSTROPHE?"'":"";joinCls?(PURE_WORD_RE=new RegExp(`^[${cls}\
]+(?:${joinCls}[${cls}]+)*$`),WORD_TAIL_RE=new RegExp(`^(?:[${cls}]+(?:${joinCls}[${cls}]+)*|${joinCls}[${cls}]+(?:${joinCls}[${cls}]+)*)`),
AFTER_SPACE_WORD_RE=new RegExp(`([${cls}]+(?:${joinCls}[${cls}]+)*)[ \\t]$`),AFTER_COMMA_SPACE_RE=new RegExp(`([${cls}]+(?:${joinCls}[${cls}\
]+)*),[ \\t]$`),PREV_WORD_RE=new RegExp(`([${cls}]+(?:${joinCls}[${cls}]+)*)[ \\t]+$`),TOPIC_WORD_EXTRACT_RE=new RegExp(`[${baseCls}]+(?:${joinCls}\
[${baseCls}]+)*`,"g")):(PURE_WORD_RE=new RegExp(`^[${cls}]+$`),WORD_TAIL_RE=new RegExp(`^[${cls}]+`),AFTER_SPACE_WORD_RE=new RegExp(`([${cls}\
]+)[ \\t]$`),AFTER_COMMA_SPACE_RE=new RegExp(`([${cls}]+),[ \\t]$`),PREV_WORD_RE=new RegExp(`([${cls}]+)[ \\t]+$`),TOPIC_WORD_EXTRACT_RE=new RegExp(
`[${baseCls}]+`,"g"))}const AUTOCORRECT_TRIGGERS=new Set([" ",".",",","!","?",";",":"]),EN_TO_RU_LAYOUT_PUNCT_TRIGGERS=new Set([",",".",";",
":"]),SLASH_COMMAND_RE=/^\/[a-zA-Zа-яА-ЯёЁ0-9_-]+$/,EMOJI_SHORTCODE_RE=/^:[a-zA-Z0-9_+-]+:?$/,SHIFTED_EN_TO_RU_UPPER_SET=new Set(["{",
"}",":",'"',"<",">","~"]),EN_TO_RU_LAYOUT_CHARS_RE=/^[a-zA-Z\[\]{};:'",.<>`~]+$/,EN_TO_RU_LAYOUT_PUNCT_RE=/[\[\]{};:'",.<>`~]/,EN_TO_RU_DOMAIN_EXT_RE=/\.(?:com|org|net|ru|io|dev|app|gov|edu|co|uk|de|fr|me|tv|ai|gg|js|ts|jsx|tsx|py|go|rs|rb|php|java|cpp|hpp|css|html|xml|json|yaml|yml|md|txt|csv|pdf|png|jpg|jpeg|gif|svg|webp|mp3|mp4|zip|gz|tar|exe|dll|sh|bat|ps1|log|env|ini|cfg)$/i,
EN_COMMON_ONSET_RE=/^(?:bl|br|ch|cl|cr|dr|dw|fl|fr|gh|gl|gr|kn|ph|pl|pr|ps|qu|sc|sh|sk|sl|sm|sn|sp|sq|st|sw|th|tr|tw|wh|wr)/i,FAST_TYPING_ASYNC_MAX_AFTER=24,
SMART_PUNCT_WITH_SPACE=new Set([",",".","!","?",":",";"]),SMART_PUNCT_NO_SPACE=new Set([")","]","»"]),SENSITIVE_NAME_ID_RE=/(captcha|otp|cvv|cvc|one[-_]?time[-_]?code|cc[-_]?(?:num|number|exp|csc|cvv|cvc)|card[-_]?num(?:ber)?|pass(?:word|wd|code)|(?:^|[^a-z])(?:user[-_]?)?(?:login|username|user[-_]name|e[-_]?mail)(?:$|[^a-z]|address|addr|input|field|box|id|name)(?![-_]?(?:body|message|msg|subject|content|compose)(?:$|[^a-z])))/i,
SENSITIVE_AUTOCOMPLETE_RE=/^(?:cc-.+|one-time-code|current-password|new-password|username|email|webauthn|tel(?:-.+)?|street-address|address-line[1-3]|address-level[1-4]|postal-code|country(?:-name)?|bday(?:-day|-month|-year)?)$/i,
SENSITIVE_HINT_RE=/(?:^|[^\p{L}\p{N}])(?:password|passwd|passphrase|passcode|otp|captcha|cvv|cvc|pin|ssn|social security number|(?:one ?time|verification|security|auth(?:entication)?|access|recovery|backup|reset|confirmation|2fa|mfa) ?(?:code|pin)|(?:api|access|auth|bearer|refresh|session|security|personal access) ?token|(?:api|private|secret|recovery) ?key|(?:api|client) ?secret|(?:phone|telephone|mobile) number|street address|парол[ьяюе]|пин ?код|код (?:подтверждения|проверки|доступа|безопасности|восстановления)|(?:одноразов[а-яё]*|резервный) код|номер телефона)(?=$|[^\p{L}\p{N}])/iu,
INLINE_VOID_TAGS=new Set(["IMG","SVG","VIDEO","AUDIO","CANVAS","IFRAME","INPUT","TEXTAREA","SELECT","BUTTON","HR"]),FALLBACK_EN_TO_RU={q:"й",
w:"ц",e:"у",r:"к",t:"е",y:"н",u:"г",i:"ш",o:"щ",p:"з","[":"х","]":"ъ",a:"ф",s:"ы",d:"в",f:"а",g:"п",h:"р",j:"о",k:"л",l:"\
д",";":"ж","'":"э",z:"я",x:"ч",c:"с",v:"м",b:"и",n:"т",m:"ь",",":"б",".":"ю","`":"ё",Q:"Й",W:"Ц",E:"У",R:"К",T:"Е",Y:"Н",
U:"Г",I:"Ш",O:"Щ",P:"З","{":"Х","}":"Ъ",A:"Ф",S:"Ы",D:"В",F:"А",G:"П",H:"Р",J:"О",K:"Л",L:"Д",":":"Ж",'"':"Э",Z:"Я",X:"Ч",
C:"С",V:"М",B:"И",N:"Т",M:"Ь","<":"Б",">":"Ю","~":"Ё"},FALLBACK_RU_TO_EN=Object.fromEntries(Object.entries(FALLBACK_EN_TO_RU).map(([
en,ru])=>[ru,en])),BLOCK_TAGS=new Set(["ADDRESS","ARTICLE","ASIDE","BLOCKQUOTE","BR","DD","DIV","DL","DT","FIELDSET","FIGCAPTION","FIGURE","\
FOOTER","FORM","H1","H2","H3","H4","H5","H6","HEADER","HR","LI","MAIN","NAV","OL","P","PRE","SECTION","TABLE","TD","TH","TR","UL"]),CODE_EDITOR_SELECTOR="\
.monaco-editor, .CodeMirror, .cm-editor, .ace_editor, pre, code",RICH_TEXT_EDITOR_SELECTOR='.ql-editor, .ProseMirror, .DraftEditor-root, [da\
ta-slate-editor="true"], [data-lexical-editor="true"], rich-textarea',MIRROR_STYLE_PROPS=["direction","width","paddingTop","paddingRight","p\
addingBottom","paddingLeft","borderTopWidth","borderRightWidth","borderBottomWidth","borderLeftWidth","fontStyle","fontVariant","fontWeight",
"fontStretch","fontSize","fontFamily","lineHeight","letterSpacing","wordSpacing","textAlign","textTransform","textIndent","tabSize"];let hostEl=null,
shadowRoot=null,popupEl=null,listEl=null,emojiBtnEl=null,emojiOnlyLabelEl=null,hintEl=null,latencyEl=null,mirrorEl=null,mirrorTextNode=null,
mirrorMarkerEl=null,mirrorStyleCache=null,lastRenderedKey="",toastEl=null,toastTextEl=null,toastUndoBtnEl=null,toastNeverBtnEl=null,toastTimer=null,
toastHovered=!1,popupDelayTimer=null,selToolbarEl=null,selToolbarOpen=!1,selToolbarTarget=null,selToolbarInfo=null,selToolbarRequestId=0,punctPreviewEl=null,
punctPreviewTextEl=null,punctPreviewTitleEl=null,punctPreviewListEl=null,selPunctuationPreview=null,activeTarget=null,suggestions=[],suggestionSources=[],
selectedIndex=0,lastRenderedPrefix="",isOpen=!1,currentMode="prefix",currentEmoji=null,currentAutocorrect=null,currentAutocorrectReason=null,
currentTranslitWord=null,currentMidWordFix=null,currentIsMidWord=!1,dismissedSignature=null,undoneSignature=null,punctuationUndoCounts={},punctuationExceptions=new WeakMap,
lastAutocorrect=null,lastAcceptedSuggestion=null,lastAutoInsertedSpace=null,lastCommittedTokenSig=null,contextScopeEl=null,sessionTopicWords=[],
topicCacheState={el:null,len:-1,contextKey:"",at:0,words:[]},sessionVocabMap=null,sessionVocabScanState={at:0,el:null,fieldLen:-1};const SESSION_VOCAB_SKIP_TAGS=new Set(
["SCRIPT","STYLE","NOSCRIPT","TEMPLATE","SVG","MATH","CANVAS","IFRAME","INPUT","TEXTAREA","SELECT","OPTION","BUTTON","HEAD","META","LINK"]),
TOPIC_STOP_WORDS=new Set(["было","была","были","будет","будут","буду","будешь","быть","есть","меня",
"тебя","тебе","себя","себе","него","неё","нее","ними","нами","вами","этого","этот","этой",
"этом","этим","этих","того","тому","тем","того","очень","просто","только","более","менее",
"даже","если","хотя","чтобы","чтоб","когда","тогда","пока","после","перед","через","между",
"около","потом","затем","здесь","туда","сюда","куда","откуда","везде","нигде","всегда",
"никогда","можно","нужно","надо","нельзя","может","могут","хочу","хочет","хотят","знаю",
"знает","думаю","скажу","сказал","говорю","вижу","будто","вдруг","почти","совсем","вообщ\
е","конечно","наверное","наверно","кстати","ладно","привет","пожалуйста","спасибо",
"извини","извините","хорошо","нормально","какой","какая","какое","какие","который","\
которая","которое","которые","такой","такая","такое","такие","свой","своя","своё","свое",
"свои","весь","всякое","всего","всем","всех","каждый","любой","другой","иной","почему",
"зачем","сколько","много","мало","больше","меньше","лучше","хуже","один","одна","одно",
"одни","дважды","многое","немного","чуть","this","that","with","from","have","been","will","would","could","shoul\
d","there","their","they","them","then","than","when","where","what","which","while","were","just","only","very","really","also","even","mor\
e","most","some","many","much","such","other","about","into","over","after","before","because","though","although","since","until","here","y\
our","yours","ours","mine","does","didn","dont","don't","didn't","want","need","know","think","good","well","fine","okay","please","thanks",
"thank","hello"]);let lastCompletedByT9Sig=null,latestRequestId=0,latestAutocorrectRequestId=0,pendingAutoTrigger=null,layoutEpoch=0,autocorrectLogSeq=0,
selectionActionSeq=0,pendingLatencySumMs=0,pendingLatencyCount=0,pendingLatencySamples=[],latencyFlushTimer=null,activeUsagePopup=null,pendingLateEditChecks=[];
const LATE_EDIT_WINDOW_MS=1e4,MAX_PENDING_LATE_EDITS=16;let runtimeActivated=!1,settingsSyncInitialized=!1,settingsReady=!1,pendingPolicyRefresh=!1,
ignoreScrollUntil=0,scrollRepositionRaf=0,isProgrammaticEdit=!1,isTabPaused=!1,exactSnippetsMap=new Map,snippetsMap=new Map,ignoredWordsSet=new Set,
sessionIgnoredWordsSet=new Set,topSitePolicy={resolved:!1,allowed:!0,topAllowed:!0,frameAllowed:!0,fetching:!1,seq:0},lastKnownHref=typeof window<
"u"&&window.location?String(window.location.href||""):"",activeAttrObserver=null,observedTargetEl=null,settings=SETTINGS_MOD?SETTINGS_MOD.mergeSettings(
{}):{...DEFAULT_SETTINGS};function isSubframeWindow(){if(typeof window>"u")return!1;try{if(window.top&&window.self&&window.self!==window.top||
window.top&&window!==window.top||window.frameElement)return!0}catch{return!0}return!1}function stopWatchingTargetAttributes(){if(observedTargetEl=
null,activeAttrObserver)try{activeAttrObserver.disconnect()}catch{}}function watchTargetAttributes(el){if(typeof MutationObserver=="function"){
if(!el||el.nodeType!==1){stopWatchingTargetAttributes();return}if(observedTargetEl!==el){stopWatchingTargetAttributes(),activeAttrObserver||
(activeAttrObserver=new MutationObserver((records=[])=>{if(!observedTargetEl)return;mirrorStyleCache=null,resetContextPrivacyState(observedTargetEl);
const stillEligible=resolveEditableTarget(observedTargetEl);if(!stillEligible||stillEligible.el!==observedTargetEl||!isExtensionActiveOnSite(
observedTargetEl)||records.some(r=>r.target!==observedTargetEl&&isSensitiveField(r.target))){resetRuntimeState();return}records.some(r=>r.attributeName===
"aria-labelledby")&&(stopWatchingTargetAttributes(),watchTargetAttributes(stillEligible.el)),isOpen&&activeTarget?.el===observedTargetEl&&scheduleReposition()}));
try{const attributeFilter=["type","autocomplete","inputmode","name","id","style","class","wrap","readonly","disabled","contenteditable","dat\
a-t9-ignore","data-private","data-sensitive","spellcheck","autocorrect","data-gramm","aria-disabled","aria-readonly","aria-hidden","hidden",
"inert","role","aria-multiline","aria-labelledby",...FIELD_HINT_ATTRIBUTES];let node=el;for(let visited=0;node&&visited<128;node=contextParent(
node),visited+=1){activeAttrObserver.observe(node,{attributes:!0,attributeFilter,subtree:node===el&&isContentEditableEl(el)});for(const label of fieldLabels(
node))activeAttrObserver.observe(label,{childList:!0,characterData:!0,subtree:!0})}observedTargetEl=el}catch{observedTargetEl=null}}}}function checkSpaNavigation(){
if(typeof window>"u"||!window.location)return!1;const curHref=String(window.location.href||"");return curHref===lastKnownHref?!1:(lastKnownHref=
curHref,resetRuntimeState(),isSubframeWindow()&&(topSitePolicy.resolved=!1,refreshTopSitePolicy(!0)),!0)}function debugLog(message){settings.
debug&&console.info("[T9]",message)}function normalizeSettings(raw){return SETTINGS_MOD?SETTINGS_MOD.mergeSettings(raw):{...DEFAULT_SETTINGS,
...raw||{}}}function rebuildIgnoredWordsSet(rawIgnored){const next=new Set(sessionIgnoredWordsSet);if(rawIgnored&&typeof rawIgnored=="object"&&
!Array.isArray(rawIgnored)){const keys=Object.keys(rawIgnored);for(let i=0;i<keys.length;i+=1){const entry=rawIgnored[keys[i]],w=entry&&typeof entry.
word=="string"?entry.word.trim().toLowerCase():keys[i].trim().toLowerCase();w&&next.add(w)}}ignoredWordsSet=next}function rebuildSnippetsMap(rawSnippets){
const nextExact=new Map,nextLower=new Map;if(rawSnippets&&typeof rawSnippets=="object"&&!Array.isArray(rawSnippets)){const keys=Object.keys(
rawSnippets);for(let i=0;i<keys.length;i+=1){const item=rawSnippets[keys[i]];if(!item||typeof item.trigger!="string"||typeof item.expansion!=
"string")continue;const rawTrig=item.trigger.trim();if(!rawTrig||!item.expansion)continue;const rec={trigger:rawTrig,expansion:item.expansion,
caseSensitive:item.caseSensitive===!0};rec.caseSensitive?nextExact.set(rawTrig,rec):nextLower.set(rawTrig.toLowerCase(),rec)}}exactSnippetsMap=
nextExact,snippetsMap=nextLower}function getSiteKeyFromUrl(rawUrl){if(!rawUrl)return"";try{const url=new URL(rawUrl);return url.protocol==="\
http:"||url.protocol==="https:"?url.hostname.toLowerCase().replace(/^www\./,""):url.protocol==="file:"?"local-file":""}catch{return""}}function getOwnSiteKey(){
return typeof window>"u"||!window.location?"":getSiteKeyFromUrl(window.location.href)}function getAncestorSiteKeysInfo(){const keys=[],seen=new Set;
let topVerifiedSync=!isSubframeWindow();const pushKey=rawUrl=>{const k=getSiteKeyFromUrl(rawUrl);return k&&!seen.has(k)&&(seen.add(k),keys.push(
k)),k};if(typeof window<"u"&&window.location){const ao=window.location.ancestorOrigins;if(ao&&ao.length>0){topVerifiedSync=!0;for(let i=ao.length-
1;i>=0;i-=1)pushKey(ao[i])}if(!topVerifiedSync)try{window.top&&window.top.location&&window.top.location.href&&pushKey(window.top.location.href)&&
(topVerifiedSync=!0)}catch{}}return typeof document<"u"&&document.referrer&&pushKey(document.referrer),{keys,topVerifiedSync}}function getCurrentSiteKey(){
const direct=getOwnSiteKey();if(direct)return direct;const anc=getAncestorSiteKeysInfo();return anc.keys.length>0?anc.keys[0]:""}function isSandboxTestEl(el){
return!el||el.nodeType!==1?!1:!!(el.closest&&el.closest('[data-t9-sandbox="true"]'))}function matchesAnySitePattern(siteKey,patterns){if(!siteKey||
!Array.isArray(patterns))return!1;for(let i=0;i<patterns.length;i+=1)if(SETTINGS_MOD){if(SETTINGS_MOD.matchSitePattern(siteKey,patterns[i]))
return!0}else if(siteKey===patterns[i])return!0;return!1}function isSingleSiteKeyAllowed(siteKey){return settings.siteFilterMode==="whitelis\
t"?siteKey?matchesAnySitePattern(siteKey,settings.allowedSites):!1:!(siteKey&&matchesAnySitePattern(siteKey,settings.disabledSites))}function hasActiveSiteRestrictions(){
return settings.siteFilterMode==="whitelist"||Array.isArray(settings.disabledSites)&&settings.disabledSites.length>0}function refreshTopSitePolicy(force){
if(!isSubframeWindow()||topSitePolicy.fetching&&!force)return;const seq=++topSitePolicy.seq;topSitePolicy.fetching=!0,sendBackgroundMessage(
{type:"T9_GET_SITE_POLICY"},res=>{seq===topSitePolicy.seq&&(topSitePolicy.fetching=!1,res&&res.ok&&(topSitePolicy.resolved=!0,topSitePolicy.
allowed=!!res.allowed,topSitePolicy.topAllowed=!!res.topAllowed,topSitePolicy.frameAllowed=!!res.frameAllowed,topSitePolicy.allowed?refreshFocusedAfterPolicy():
(pendingPolicyRefresh=!1,resetRuntimeState())))})}function editorFrame(callback){const generation=disclosureGeneration;return requestAnimationFrame(
time=>{settingsReady&&generation===disclosureGeneration&&callback(time)})}function refreshFocusedAfterPolicy(){!settingsReady||!pendingPolicyRefresh||
(pendingPolicyRefresh=!1,editorFrame(()=>{const target=resolveEditableTarget(getDeepActiveElement());target&&isTargetFocused(target)&&isExtensionActiveOnSite(
target.el)&&updateForTarget(target,{ignoreDismissed:!0})}))}function isExtensionActiveOnSite(targetEl){if(!settingsReady)return targetEl&&(pendingPolicyRefresh=
!0),!1;if(!settings.enabled||isTabPaused||isTinyOrHiddenSubframe()||targetEl&&isPrivateContextBranch(targetEl)||targetEl&&targetEl.closest&&
targetEl.closest('[data-t9-ignore="true"]'))return!1;if(typeof window<"u"&&window.location&&(window.location.protocol==="moz-extension:"||window.
location.protocol==="chrome-extension:"))return isSandboxTestEl(targetEl);const ownKey=getOwnSiteKey();if(!isSubframeWindow())return isSingleSiteKeyAllowed(
ownKey);if(ownKey&&!isSingleSiteKeyAllowed(ownKey))return!1;const anc=getAncestorSiteKeysInfo();for(let i=0;i<anc.keys.length;i+=1)if(!isSingleSiteKeyAllowed(
anc.keys[i]))return!1;return topSitePolicy.resolved?!!topSitePolicy.allowed:(refreshTopSitePolicy(!1),topSitePolicy.resolved?topSitePolicy.allowed:
anc.topVerifiedSync?hasActiveSiteRestrictions()?anc.topVerifiedSync?!(!ownKey&&settings.siteFilterMode==="whitelist"&&anc.keys.length===0):!1:
!0:(targetEl&&(pendingPolicyRefresh=!0),!1))}function resetRuntimeState(){pendingContinuation=null,latestRequestId+=1,layoutEpoch+=1,latestAutocorrectRequestId+=
1,pendingAutoTrigger=null,mirrorStyleCache=null,stopWatchingTargetAttributes(),popupDelayTimer&&(clearTimeout(popupDelayTimer),popupDelayTimer=
null),scrollRepositionRaf&&typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(scrollRepositionRaf),scrollRepositionRaf=0,dismissedSignature=
null,undoneSignature=null,lastAutocorrect=null,lastAcceptedSuggestion=null,lastAutoInsertedSpace=null,lastCommittedTokenSig=null,lastCompletedByT9Sig=
null,pendingLateEditChecks=[],resetContextPrivacyState(),hidePopup(!0),hideAutocorrectToast(!0),hideSelectionToolbar(!0)}let disclosureGeneration=0,
disclosureToken="",allowPageContext=!1,checkingDisclosure=!1;function stopEditor(){disclosureGeneration++,checkingDisclosure=settingsReady=pendingPolicyRefresh=
allowPageContext=!1,disclosureToken="",topSitePolicy.seq++,topSitePolicy.resolved=topSitePolicy.fetching=!1,visibleView=activeUsagePopup=null,
clearTimeout(viewTimer),clearTimeout(latencyFlushTimer),latencyFlushTimer=null,pendingLatencySamples=[],pendingLatencySumMs=pendingLatencyCount=
0,composing=!1,inputHistory=new WeakMap,punctuationHistory=new WeakMap,punctuationExceptions=new WeakMap,sessionIgnoredWordsSet.clear(),ignoredWordsSet.
clear(),exactSnippetsMap.clear(),snippetsMap.clear(),activeTarget=null,resetSpeedTracking(),resetRuntimeState()}function checkDisclosure(){const generation=++disclosureGeneration;
checkingDisclosure=!0;try{chrome.runtime.sendMessage({type:"T9_DISCLOSURE_STATE"},result=>{if(generation!==disclosureGeneration)return;if(chrome.
runtime.lastError||!result?.ok||result.active!==!0||!result.token){checkingDisclosure=pendingPolicyRefresh=!1;return}const keys={...DEFAULT_SETTINGS,
userSnippets:{},ignoredWords:{},punctuationUndoCounts:{}};chrome.storage.local.get(keys,items=>{generation===disclosureGeneration&&(checkingDisclosure=
!1,!(chrome.runtime.lastError||!items||Object.keys(keys).some(k=>!Object.hasOwn(items,k)))&&(disclosureToken=result.token,allowPageContext=result.
page===!0,punctuationUndoCounts=items.punctuationUndoCounts||{},settings=normalizeSettings(items),rebuildLanguagePatterns(),rebuildSnippetsMap(
items.userSnippets),rebuildIgnoredWordsSet(items.ignoredWords),settingsReady=!0,applyThemeAttributes(),isSubframeWindow()&&refreshTopSitePolicy(
!0),refreshFocusedAfterPolicy()))})})}catch{checkingDisclosure=!1}}function initSettingsSync(){settingsSyncInitialized||(settingsSyncInitialized=
!0,!(typeof chrome>"u"||!chrome.storage?.local||!chrome.storage.onChanged?.addListener)&&(checkDisclosure(),chrome.storage.onChanged&&typeof chrome.
storage.onChanged.addListener=="function"&&chrome.storage.onChanged.addListener((changes,areaName)=>{if(areaName!=="local")return;if(changes.
privacyDisclosureDecision||changes.privacyDisclosureCommit||changes.storeOriginalWords){stopEditor(),checkDisclosure();return}if(!settingsReady){
checkingDisclosure&&Object.keys(changes).some(k=>k in DEFAULT_SETTINGS)&&checkDisclosure();return}(changes.typingSpeedEnabled||changes.enabled||
changes.typingStats&&!Object.keys(changes.typingStats.newValue?.daily||{}).length)&&resetSpeedTracking();const patch={},keys=Object.keys(changes);
let sitePolicyChanged=!1;for(let i=0;i<keys.length;i+=1){const k=keys[i];k==="punctuationUndoCounts"?(punctuationUndoCounts=changes[k].newValue||
{},Object.keys(punctuationUndoCounts).length||(punctuationExceptions=new WeakMap)):k==="userSnippets"?rebuildSnippetsMap(changes.userSnippets.
newValue):k==="ignoredWords"?rebuildIgnoredWordsSet(changes.ignoredWords.newValue):((k==="disabledSites"||k==="allowedSites"||k==="siteFilte\
rMode"||k==="enabled")&&(sitePolicyChanged=!0),patch[k]=changes[k].newValue)}settings=normalizeSettings({...settings,...patch}),(changes.sessionVocabulary||
sitePolicyChanged||changes.disableInCodeEditors||changes.disableInContentEditable)&&resetContextPrivacyState(),rebuildLanguagePatterns(),applyThemeAttributes(),
sitePolicyChanged&&isSubframeWindow()&&(topSitePolicy.resolved=!1,refreshTopSitePolicy(!0)),isExtensionActiveOnSite(activeTarget?activeTarget.
el:null)?(settings.selectionToolbarEnabled||hideSelectionToolbar(!0),settings.showSuggestions?isOpen&&activeTarget&&positionPopup(activeTarget,
null):hidePopup(!0)):resetRuntimeState()})))}function hexToRgbaSafe(hex,alpha){return SETTINGS_MOD&&typeof SETTINGS_MOD.hexToRgba=="function"?
SETTINGS_MOD.hexToRgba(hex,alpha):`rgba(37, 99, 235, ${alpha})`}function isDarkVisualTheme(){return settings.theme==="dark"?!0:settings.theme===
"light"?!1:typeof window<"u"&&typeof window.matchMedia=="function"&&window.matchMedia("(prefers-color-scheme: dark)").matches}function applyThemeAttributes(){
const accent=settings.accentColor||"#2563eb",alpha=Math.min(1,Math.max(.5,(Number(settings.popupOpacity)||90)/100)),dark=isDarkVisualTheme(),
bgColor=dark?`rgba(24, 33, 49, ${alpha})`:`rgba(255, 255, 255, ${alpha})`,toastBg=dark?`rgba(24, 33, 49, ${Math.max(.86,alpha)})`:`rgba(255,\
 255, 255, ${Math.max(.88,alpha)})`;popupEl&&(popupEl.setAttribute("data-theme",settings.theme),popupEl.setAttribute("data-layout",settings.
popupLayout),settings.popupLayout!=="ghost"&&popupEl.removeAttribute("data-ghost-mode"),popupEl.setAttribute("data-density",settings.popupDensity),
popupEl.style.setProperty("--t9-font-size",`${settings.popupFontSize}px`),popupEl.style.setProperty("--t9-radius",`${settings.popupRadius}px`),
popupEl.style.setProperty("--t9-bg",bgColor),popupEl.style.setProperty("--t9-ghost-chip-bg",dark?`rgba(18, 25, 38, ${Math.min(.84,Math.max(.45,
alpha*.8))})`:`rgba(255, 255, 255, ${Math.min(.86,Math.max(.45,alpha*.82))})`),popupEl.style.setProperty("--t9-backdrop",settings.popupBlur?
"blur(14px) saturate(160%)":"none"),popupEl.style.setProperty("--t9-active-text",accent),popupEl.style.setProperty("--t9-active-bg",hexToRgbaSafe(
accent,dark?.24:.12)),popupEl.style.setProperty("--t9-badge-bg",hexToRgbaSafe(accent,dark?.2:.1)),popupEl.style.setProperty("--t9-badge-bord\
er",hexToRgbaSafe(accent,.34)),popupEl.style.setProperty("--t9-badge-text",dark?"#e2e8f0":accent)),toastEl&&(toastEl.setAttribute("data-them\
e",settings.theme),toastEl.style.setProperty("--toast-bg",toastBg),toastEl.style.setProperty("--toast-dot",accent),toastEl.style.setProperty(
"--toast-border",hexToRgbaSafe(accent,.4)),toastEl.style.setProperty("--t9-backdrop",settings.popupBlur?"blur(12px) saturate(150%)":"none")),
selToolbarEl&&(selToolbarEl.setAttribute("data-theme",settings.theme),selToolbarEl.style.setProperty("--t9-sel-bg",toastBg),selToolbarEl.style.
setProperty("--t9-sel-accent",accent),selToolbarEl.style.setProperty("--t9-sel-hover",hexToRgbaSafe(accent,dark?.24:.12)),selToolbarEl.style.
setProperty("--t9-backdrop",settings.popupBlur?"blur(14px) saturate(160%)":"none")),punctPreviewEl&&(punctPreviewEl.setAttribute("data-theme",
settings.theme),punctPreviewEl.style.setProperty("--t9-sel-bg",toastBg),punctPreviewEl.style.setProperty("--t9-sel-accent",accent),punctPreviewEl.
style.setProperty("--t9-sel-hover",hexToRgbaSafe(accent,dark?.24:.12)),punctPreviewEl.style.setProperty("--t9-sel-border",dark?"rgba(148, 16\
3, 184, 0.24)":"rgba(15, 23, 42, 0.14)"),punctPreviewEl.style.setProperty("--t9-sel-text",dark?"#f1f5f9":"#0f172a"),punctPreviewEl.style.setProperty(
"--t9-sel-divider",dark?"rgba(148, 163, 184, 0.18)":"rgba(15, 23, 42, 0.1)"),punctPreviewEl.style.setProperty("--t9-backdrop",settings.popupBlur?
"blur(14px) saturate(160%)":"none"))}function getDeepActiveElement(){let current=document.activeElement;for(;current&&current.shadowRoot&&current.
shadowRoot.activeElement;)current=current.shadowRoot.activeElement;return current}function isFromOwnHost(event){return hostEl?event.target===
hostEl?!0:typeof event.composedPath=="function"?event.composedPath().includes(hostEl):!1:!1}function getEventTarget(event){if(typeof event.composedPath==
"function"){const path=event.composedPath();if(path.length>0&&path[0]&&path[0].nodeType===1)return path[0]}return event.target}function getSelectionForNode(node){
if(node&&typeof node.getRootNode=="function")try{const rootNode=node.getRootNode();if(rootNode&&typeof rootNode.getSelection=="function")return rootNode.
getSelection()}catch{}return typeof window.getSelection=="function"?window.getSelection():null}function isInsideCodeEditor(el){if(!el||typeof el.
closest!="function")return!1;if(el.closest(CODE_EDITOR_SELECTOR))return!0;const cls=typeof el.className=="string"?el.className:"";return/\b(inputarea|ace_text-input|cm-content)\b/.
test(cls)}function isRichTextEditableEl(el){return!el||el.nodeType!==1||typeof el.getAttribute!="function"||!isContentEditableEl(el)?!1:!!((el.
getAttribute("role")||"").trim().toLowerCase()==="textbox"||(el.getAttribute("aria-multiline")||"").trim().toLowerCase()==="true"||typeof el.
closest=="function"&&el.closest(RICH_TEXT_EDITOR_SELECTOR))}const FIELD_HINT_ATTRIBUTES=["placeholder","aria-label","aria-placeholder","titl\
e","data-testid"];function hasSensitiveHint(value){if(!value)return!1;const hint=String(value).replace(/([a-zа-яё0-9])([A-ZА-ЯЁ])/g,"$\
1 $2").replace(/([A-Z])([A-Z][a-z])/g,"$1 $2").replace(/[\s_.:-]+/g," ");return SENSITIVE_HINT_RE.test(hint)}function fieldLabels(el){const ids=el.
getAttribute("aria-labelledby");if(!ids)return[];const root=el.getRootNode?.();return ids.trim().split(/\s+/,8).map(id=>root?.getElementById?.(
id)).filter(label=>label&&!label.contains(el)&&!isContentEditableEl(label))}function hasSensitiveLabel(label){let text="",remaining=16;function read(node){
if(node.nodeType===3)text+=node.data.slice(0,256-text.length);else if(node.nodeType===1&&!isContentEditableEl(node)&&!SESSION_VOCAB_SKIP_TAGS.
has(node.tagName))for(const child of node.childNodes){if(--remaining<0||text.length>=256)break;read(child)}}return read(label),hasSensitiveHint(
text)}function isSensitiveField(el){if(!el||el.nodeType!==1||typeof el.getAttribute!="function")return!1;const attrType=(el.getAttribute("ty\
pe")||"").trim().toLowerCase(),propType=String(el.type||"").toLowerCase();if(attrType==="password"||propType==="password")return!0;const inputMode=(el.
getAttribute("inputmode")||"").trim().toLowerCase();if(inputMode==="numeric"||inputMode==="tel"||inputMode==="decimal"||inputMode==="email")
return!0;const tag=(el.tagName||"").toUpperCase(),richTextEditable=isRichTextEditableEl(el),editableField=tag==="INPUT"||tag==="TEXTAREA"||isContentEditableEl(
el)||el.getAttribute("role")==="textbox";if((el.getAttribute("autocorrect")||"").trim().toLowerCase()==="off"&&editableField&&!richTextEditable||
(el.getAttribute("spellcheck")||"").trim().toLowerCase()==="false"&&editableField&&!richTextEditable||(el.getAttribute("data-gramm")||"").trim().
toLowerCase()==="false"&&editableField&&!richTextEditable&&tag!=="TEXTAREA")return!0;const autocomplete=(el.getAttribute("autocomplete")||"").
trim().toLowerCase();if(autocomplete){const tokens=autocomplete.split(/\s+/);for(let i=0;i<tokens.length;i+=1)if(SENSITIVE_AUTOCOMPLETE_RE.test(
tokens[i]))return!0}const nameAttr=(el.getAttribute("name")||el.name||"").replace(/([a-z0-9])([A-Z])/g,"$1_$2"),idAttr=(el.getAttribute("id")||
el.id||"").replace(/([a-z0-9])([A-Z])/g,"$1_$2");if(SENSITIVE_NAME_ID_RE.test(nameAttr)||SENSITIVE_NAME_ID_RE.test(idAttr)||hasSensitiveHint(
nameAttr)||hasSensitiveHint(idAttr))return!0;for(const attr of["data-private","data-sensitive"])if(el.getAttribute(attr)?.trim().toLowerCase()===
"true")return!0;for(const attr of FIELD_HINT_ATTRIBUTES)if(hasSensitiveHint(el.getAttribute(attr)))return!0;return!!el.getAttribute("aria-la\
belledby")&&fieldLabels(el).some(hasSensitiveLabel)}function contextParent(el){if(el.parentElement)return el.parentElement;const root=typeof el.
getRootNode=="function"?el.getRootNode():null;return root&&root.host&&root.host!==el?root.host:null}function isHiddenContextElement(el){if(!el||
el.nodeType!==1)return!1;const attr=name=>String(el.getAttribute?.(name)||"").trim().toLowerCase();if(el.hidden||el.getAttribute?.("hidden")!=
null||el.getAttribute?.("inert")!=null||attr("aria-hidden")==="true"||attr("data-t9-ignore")==="true")return!0;const tag=(el.tagName||"").toUpperCase();
if((tag==="DETAILS"||tag==="DIALOG")&&el.open!==!0&&el.getAttribute?.("open")==null)return!0;if(el.getAttribute?.("popover")!=null)try{if(!el.
matches?.(":popover-open"))return!0}catch{return!0}const hiddenStyle=style=>style?style.display==="none"||style.visibility==="hidden"||style.
visibility==="collapse"||style.contentVisibility==="hidden"||style.opacity!==""&&style.opacity!=null&&Number(style.opacity)===0||/opacity\(\s*0(?:\.0+)?%?\s*\)/i.
test(style.filter||"")||/^rect\(\s*0(?:px)?(?:\s*,?\s*0(?:px)?){3}\s*\)$/i.test(style.clip||"")||/^inset\(50%(?:\s+50%){0,3}\)$/i.test(style.
clipPath||""):!1;if(hiddenStyle(el.style))return!0;try{const view=el.ownerDocument?.defaultView||(typeof window<"u"?window:null);if(typeof view?.
getComputedStyle=="function"&&hiddenStyle(view.getComputedStyle(el)))return!0}catch{return!0}return!1}function isPrivateContextBranch(node){
let el=node&&node.nodeType===3?node.parentElement:node,visited=0;for(;el&&el.nodeType===1&&visited<128;){if(isHiddenContextElement(el)||isSensitiveField(
el))return!0;el=contextParent(el),visited+=1}return!!(el&&el.nodeType===1)}function isContextSelectionAllowed(root){const selection=getSelectionForNode(
root);if(!selection||!selection.rangeCount||typeof selection.getRangeAt!="function")return!0;const range=selection.getRangeAt(0);for(const node of[
range.startContainer,range.endContainer]){if(!node||node!==root&&!root.contains?.(node))continue;let el=node.nodeType===3?node.parentElement:
node;for(;el&&el!==root;){if(isHiddenContextElement(el)||isSensitiveField(el)||String(el.getAttribute?.("contenteditable")||"").toLowerCase()===
"false")return!1;el=contextParent(el)}}if(selection.isCollapsed||range.collapsed)return!0;let visited=0;const stack=[{node:root,child:0}];for(;stack.
length&&visited<400;){const frame=stack[stack.length-1],children=frame.node.childNodes;if(!children||frame.child>=children.length){stack.pop();
continue}const child=children[frame.child++];if(visited+=1,!(!child||child.nodeType!==1)){try{if(typeof range.intersectsNode=="function"&&!range.
intersectsNode(child))continue}catch{return!1}if(isHiddenContextElement(child)||isSensitiveField(child)||String(child.getAttribute?.("conten\
teditable")||"").toLowerCase()==="false")return!1;stack.push({node:child,child:0})}}return stack.length===0}function isContextTargetAllowed(target){
if(!target||!target.el||!target.el.isConnected||!isExtensionActiveOnSite(target.el))return!1;const current=resolveEditableTarget(target.el);
return!!(current&&current.kind===target.kind&&current.el===target.el)}function isEligibleInputEl(el){if(!el||el.nodeType!==1||el.disabled||el.
readOnly||el.closest&&el.closest('[data-t9-ignore="true"]')||settings.disableInCodeEditors&&isInsideCodeEditor(el)||isPrivateContextBranch(el))
return!1;const tag=(el.tagName||"").toUpperCase();if(tag==="TEXTAREA")return!0;if(tag==="INPUT"){const propType=(el.type||"").toLowerCase();
return propType==="text"||propType==="search"}return!1}function isContentEditableEl(el){if(!el||el.nodeType!==1)return!1;if(el.isContentEditable)
return!0;const ceAttr=el.getAttribute("contenteditable");return ceAttr!==null&&ceAttr.toLowerCase()!=="false"}function resolveEditableTarget(node){
if(!node)return null;let el=node.nodeType===3?node.parentElement:node;if(!el||el.nodeType!==1||isPrivateContextBranch(el))return null;if(el.
tagName==="INPUT"||el.tagName==="TEXTAREA")return isEligibleInputEl(el)?{kind:"input",el}:null;if(isContentEditableEl(el)){if(settings.disableInContentEditable)
return null;let root=el;for(;root.parentElement&&isContentEditableEl(root.parentElement);)root=root.parentElement;return settings.disableInCodeEditors&&
(isInsideCodeEditor(root)||isInsideCodeEditor(el))||isPrivateContextBranch(root)||!isContextSelectionAllowed(root)||root.getAttribute("aria-\
disabled")==="true"||root.getAttribute("aria-readonly")==="true"?null:{kind:"contenteditable",el:root}}return el.getAttribute("role")==="tex\
tbox"&&!(settings.disableInCodeEditors&&isInsideCodeEditor(el))&&!isSensitiveField(el)&&isContentEditableEl(el)&&!settings.disableInContentEditable?
{kind:"contenteditable",el}:null}function resolveEventEditableTarget(node){return node&&isPrivateContextBranch(node)?null:resolveEditableTarget(
node)||resolveEditableTarget(getDeepActiveElement())}function isTargetFocused(target){if(!isContextTargetAllowed(target))return!1;const active=getDeepActiveElement();
return active?target.kind==="input"?active===target.el:active===target.el||typeof target.el.contains=="function"&&target.el.contains(active):
!1}function isAllUppercaseToken(token){return!token||token.length<2?!1:token===token.toUpperCase()&&token!==token.toLowerCase()}function tryParseLayoutPunctToken(rawChunk,caretEnd){
if(!settings.autocorrectLayout||settings.layoutDirection==="ru_to_en"||Array.isArray(settings.enabledLanguages)&&settings.enabledLanguages.length>
0&&!settings.enabledLanguages.includes("ru"))return null;const token=rawChunk.replace(/^[(\s«!?]+/,"");if(token.length<Math.max(settings.minPrefixLength,
3)||!EN_TO_RU_LAYOUT_CHARS_RE.test(token)||!/[a-zA-Z]/.test(token)||!EN_TO_RU_LAYOUT_PUNCT_RE.test(token)||PURE_WORD_RE.test(token)||/[bt]i[.,]$/i.
test(token)||settings.ignoreUrlsAndTags&&(/^https?:/i.test(token)||/^www\./i.test(token)||EN_TO_RU_DOMAIN_EXT_RE.test(token)||SLASH_COMMAND_RE.
test(token)||EMOJI_SHORTCODE_RE.test(token)))return null;if(/^[\[{"']/.test(token)&&!EN_TO_RU_LAYOUT_PUNCT_RE.test(token.slice(1))){const tail=token.
slice(1);if(!(!/[aeiouy]/i.test(tail)||/^j[^aeiouy]/i.test(tail)||/^[^aeiouy]{2}/i.test(tail)&&!EN_COMMON_ONSET_RE.test(tail)||/[bcdfghjklmnpqrstvwxz]{4,}/i.
test(tail)))return null}let mappedRu="";for(let i=0;i<token.length;i+=1){const ch=token[i],ru=FALLBACK_EN_TO_RU[ch];if(!ru)return null;mappedRu+=
ru}if(/^[ъь]/i.test(mappedRu)||/[ъьщ]{2,}/i.test(mappedRu))return null;const ruVowels=(mappedRu.match(/[аеёиоуыэюя]/gi)||[]).
length;if(ruVowels<1||mappedRu.length>4&&ruVowels/mappedRu.length<.16)return null;const blockedCaps=settings.ignoreUppercase&&isAllUppercaseToken(
token);return{prefix:token,start:caretEnd-token.length,end:caretEnd,canAutocorrect:token.length>=settings.minAutocorrectLength&&!blockedCaps,
isLayoutPunct:!0}}function parseChunkToToken(rawChunk,caretEnd,allowLayoutPunct=!1){if(!rawChunk||settings.ignoreUrlsAndTags&&(SLASH_COMMAND_RE.
test(rawChunk)||EMOJI_SHORTCODE_RE.test(rawChunk)))return null;if(allowLayoutPunct){const layoutToken=tryParseLayoutPunctToken(rawChunk,caretEnd);
if(layoutToken)return layoutToken}let token=rawChunk;const sepRe=settings.hyphenSupport?HAS_APOSTROPHE?/(?:^|.*[,;!?(\["«{])([^,;!?(\["«{]+)$/:
/(?:^|.*[,;!?(\["'«{])([^,;!?(\["'«{]+)$/:HAS_APOSTROPHE?/(?:^|.*[,;!?(\["«{\-])([^,;!?(\["«{\-]+)$/:/(?:^|.*[,;!?(\["'«{\-])([^,;!?(\["'«{\-]+)$/,
sepMatch=token.match(sepRe);if(sepMatch&&(token=sepMatch[1]),HAS_APOSTROPHE&&token&&(token=token.replace(/^'+/,"")),!token||settings.ignoreUrlsAndTags&&
(/^(@|#|http)/i.test(token)||/[./\\:@#]/.test(token))||settings.ignoreWordsWithDigits&&/\d/.test(token)||!PURE_WORD_RE.test(token)||token.length<
settings.minPrefixLength)return null;const blockedCaps=settings.ignoreUppercase&&isAllUppercaseToken(token);return{prefix:token,start:caretEnd-
token.length,end:caretEnd,canAutocorrect:token.length>=settings.minAutocorrectLength&&!blockedCaps}}function extractWordTailAfter(afterText){
if(!afterText)return"";const match=afterText.match(WORD_TAIL_RE);return match?match[0]:""}function matchSnippetForChunk(rawChunk){if(!settings.
snippetsEnabled||snippetsMap.size===0&&exactSnippetsMap.size===0||!rawChunk)return null;const strippedOpen=rawChunk.replace(/^[("'«\[{]+/,"");
if(strippedOpen){if(exactSnippetsMap.has(strippedOpen)){const snip=exactSnippetsMap.get(strippedOpen);return{rawTrigger:strippedOpen,triggerStartOffsetFromEnd:strippedOpen.
length,expansion:snip.expansion,caseSensitive:!0}}const lowerExact=strippedOpen.toLowerCase();if(snippetsMap.has(lowerExact)){const snip=snippetsMap.
get(lowerExact);return{rawTrigger:strippedOpen,triggerStartOffsetFromEnd:strippedOpen.length,expansion:snip.expansion,caseSensitive:!1}}}const sepMatch=strippedOpen.
match(/(?:^|.*[,;!?(\["'«{])([^,;!?(\["'«{]+)$/),tail=sepMatch?sepMatch[1]:"";if(tail){if(exactSnippetsMap.has(tail)){const snip=exactSnippetsMap.
get(tail);return{rawTrigger:tail,triggerStartOffsetFromEnd:tail.length,expansion:snip.expansion,caseSensitive:!0}}const lowerTail=tail.toLowerCase();
if(snippetsMap.has(lowerTail)){const snip=snippetsMap.get(lowerTail);return{rawTrigger:tail,triggerStartOffsetFromEnd:tail.length,expansion:snip.
expansion,caseSensitive:!1}}}return null}function formatSnippetExpansion(expansion,rawTrigger,caseSensitive){if(!expansion||!rawTrigger||caseSensitive)
return expansion;const first=rawTrigger[0];return first&&first===first.toUpperCase()&&first!==first.toLowerCase()?expansion[0].toUpperCase()+
expansion.slice(1):expansion}function extractPrevContext(beforeCurrent){const empty={prevWord:null,prev2Word:null,prev3Word:null,prev4Word:null,
leftContext:[],prevPunct:"",prevClauseWord:null,isBOS:!1};if(!beforeCurrent)return{...empty,isBOS:!0};const trimmedRight=beforeCurrent.replace(
/[ \t]+$/,"");if(!trimmedRight||/[\r\n]$/.test(trimmedRight)||/[.!?…]$/.test(trimmedRight))return{...empty,isBOS:!0};const punctMatch=trimmedRight.
match(/([,;:]+)$/);if(punctMatch){const prevPunct=punctMatch[1].slice(-1),beforePunct=trimmedRight.slice(0,trimmedRight.length-punctMatch[1].
length);let prevClauseWord=null;const clauseWords=[];let clauseCursor=beforePunct;for(let step=0;step<6;step+=1){const m=clauseCursor.match(
PREV_WORD_RE);if(!m)break;const wEnd=m.index+m[1].length;if(step>0){const gap=clauseCursor.slice(wEnd);if(/[.!?;:\n\r]/.test(gap))break}const rawChunk=clauseCursor.
slice(0,wEnd).match(/([^\s]+)$/),parsed=rawChunk?parseChunkToToken(rawChunk[1],wEnd):null;if(!parsed||!parsed.prefix)break;clauseWords.push(
parsed.prefix),clauseCursor=clauseCursor.slice(0,Math.max(0,parsed.start))}return clauseWords.length>0&&(prevClauseWord=clauseWords[0]),{...empty,
leftContext:clauseWords.reverse(),prevPunct,prevClauseWord,isBOS:!1}}const words=[];let cursorText=beforeCurrent;for(let step=0;step<8;step+=
1){const m=cursorText.match(PREV_WORD_RE);if(!m)break;const wEnd=m.index+m[1].length;if(step>0){const gap=cursorText.slice(wEnd);if(/[.!?;:\n\r]/.
test(gap))break;if(/,/.test(gap)){if(words.length<=4)break;break}}const rawChunk=cursorText.slice(0,wEnd).match(/([^\s]+)$/),parsed=rawChunk?
parseChunkToToken(rawChunk[1],wEnd):null;if(!parsed||!parsed.prefix)break;words.push(parsed.prefix),cursorText=cursorText.slice(0,Math.max(0,
parsed.start))}return{prevWord:words[0]||null,prev2Word:words[1]||null,prev3Word:words[2]||null,prev4Word:words[3]||null,leftContext:words.slice().
reverse(),prevPunct:"",prevClauseWord:null,isBOS:words.length===0}}function extractPrevTwoWords(beforeCurrent){return extractPrevContext(beforeCurrent)}
function resetContextPrivacyState(nextScope=null){contextScopeEl=nextScope,sessionTopicWords=[],topicCacheState={el:null,len:-1,contextKey:"",
at:0,words:[]},sessionVocabMap&&sessionVocabMap.clear(),sessionVocabScanState={at:0,el:null,fieldLen:-1}}function ensureContextScope(target){
return isContextTargetAllowed(target)?(contextScopeEl!==target.el&&resetContextPrivacyState(target.el),!0):(resetContextPrivacyState(),!1)}function recordSessionTopicWord(rawWord,target=resolveEditableTarget(
getDeepActiveElement())){if(!ensureContextScope(target))return;const w=String(rawWord||"").trim().toLowerCase();if(!w||w.length<4||/\d/.test(
w)||!PURE_WORD_RE.test(w)||ignoredWordsSet.has(w)||TOPIC_STOP_WORDS.has(w))return;const next=[w];for(let i=0;i<sessionTopicWords.length&&next.
length<24;i+=1)sessionTopicWords[i]!==w&&next.push(sessionTopicWords[i]);sessionTopicWords=next,topicCacheState.at=0}function collectTopicWords(target,excludeLower,contextKey){
if(!ensureContextScope(target))return[];let fullText="",caret=0;target.kind==="input"?(fullText=target.el.value||"",caret=typeof target.el.selectionStart==
"number"?target.el.selectionStart:fullText.length):(fullText=boundedVisibleEditableText(target.el,2500),caret=fullText.length);const len=fullText.
length,ctxKey=String(contextKey!==void 0?contextKey:Math.floor(caret/32)),now=performance.now(),winStart=Math.max(0,caret-2500),winEnd=Math.
min(len,caret+2500),windowText=fullText.slice(winStart,winEnd);let contentTag=2166136261;for(let i=0;i<windowText.length;i+=1)contentTag=Math.
imul(contentTag^windowText.charCodeAt(i),16777619);let baseList;if(target.kind==="input"&&topicCacheState.el===target.el&&topicCacheState.contextKey===
ctxKey&&topicCacheState.len===len&&topicCacheState.caret===caret&&topicCacheState.contentTag===contentTag&&now-topicCacheState.at<1500)baseList=
topicCacheState.words;else{const counts=new Map,lastPos=new Map,beforeSeq=[];if(windowText){TOPIC_WORD_EXTRACT_RE.lastIndex=0;let m;for(;(m=
TOPIC_WORD_EXTRACT_RE.exec(windowText))!==null;){const w=m[0].toLowerCase();if(w.length<4||ignoredWordsSet.has(w)||TOPIC_STOP_WORDS.has(w))continue;
const absStart=winStart+m.index,absEnd=absStart+w.length;target.kind==="input"&&caret>=absStart&&caret<=absEnd||(counts.set(w,(counts.get(w)||
0)+1),lastPos.set(w,m.index),absEnd<=caret&&beforeSeq.push(w))}}const combined=[],seen=new Set;for(let i=beforeSeq.length-1;i>=0&&combined.length<
20;i-=1){const w=beforeSeq[i];seen.has(w)||(seen.add(w),combined.push(w))}const scored=[];for(const[w,cnt]of counts.entries()){if(seen.has(w))
continue;const dist=Math.abs(caret-winStart-(lastPos.get(w)||0)),recency=Math.max(0,1-dist/2500);scored.push({word:w,score:cnt*2+recency})}scored.
sort((a,b)=>b.score-a.score);for(let i=0;i<scored.length&&combined.length<24;i+=1){const w=scored[i].word;seen.has(w)||(seen.add(w),combined.
push(w))}for(let i=0;i<sessionTopicWords.length&&combined.length<32;i+=1){const w=sessionTopicWords[i];!seen.has(w)&&!ignoredWordsSet.has(w)&&
!TOPIC_STOP_WORDS.has(w)&&(seen.add(w),combined.push(w))}topicCacheState=target.kind==="input"?{el:target.el,len,caret,contextKey:ctxKey,contentTag,
at:now,words:combined}:{el:null,len:-1,contextKey:"",at:0,words:[]},baseList=combined}if(!excludeLower)return baseList.slice();const out=[];
for(let i=0;i<baseList.length;i+=1)baseList[i]!==excludeLower&&out.push(baseList[i]);return out}function isSessionVocabSkippedElement(el){if(!el||
el.nodeType!==1)return!1;if(el===hostEl||el.id===HOST_ID)return!0;const tag=(el.tagName||"").toUpperCase();return SESSION_VOCAB_SKIP_TAGS.has(
tag)||isHiddenContextElement(el)||isSensitiveField(el)||typeof el.getAttribute=="function"&&el.getAttribute("contenteditable")!==null?!0:!!el.
isContentEditable}function walkVisibleContextText(root,maxChars,maxNodes,perNodeCap,reverse,skipElement,visitText){if(!root||isPrivateContextBranch(
root))return;let scannedChars=0,visitedNodes=0;const stack=[{node:root,entered:!1,child:0}];for(;stack.length&&scannedChars<maxChars&&visitedNodes<
maxNodes;){const frame=stack[stack.length-1],node=frame.node;if(!frame.entered){if(visitedNodes+=1,frame.entered=!0,node.nodeType===3){const txt=node.
data||"",take=Math.min(txt.length,perNodeCap,maxChars-scannedChars);if(take){scannedChars+=take;const slice=reverse?txt.slice(-take):txt.slice(
0,take);visitText(slice)}stack.pop();continue}if(node.nodeType!==1||skipElement(node,node===root)){stack.pop();continue}frame.child=reverse?
(node.childNodes?.length||0)-1:0}const children=node.childNodes;if(!children||frame.child<0||frame.child>=children.length){stack.pop();continue}
const child=children[frame.child];frame.child+=reverse?-1:1,child&&stack.push({node:child,entered:!1,child:0})}}function boundedVisibleEditableText(root,maxChars){
const pieces=[];return walkVisibleContextText(root,maxChars,400,maxChars,!0,(el,isRoot)=>{if(isRoot)return!1;const tag=(el.tagName||"").toUpperCase();
return SESSION_VOCAB_SKIP_TAGS.has(tag)||isHiddenContextElement(el)||isSensitiveField(el)||String(el.getAttribute?.("contenteditable")||"").
toLowerCase()==="false"},txt=>pieces.push(txt)),pieces.reverse().join(" ").slice(-maxChars)}function addRawTextToSessionVocab(rawText,tempCounts,nowMs,skipCaretWordRange){
if(!rawText)return;const tokenRe=/[a-zA-Zа-яА-ЯёЁ0-9@._:/-]+/g;let m;for(;(m=tokenRe.exec(rawText))!==null;){const chunk=m[0];if(skipCaretWordRange&&
m.index<=skipCaretWordRange.caret&&m.index+chunk.length>=skipCaretWordRange.caret||chunk.length<3||chunk.length>28||/@|:\/\/|\.[a-z]{2,4}$/i.
test(chunk)||/\d/.test(chunk))continue;const clean=chunk.replace(/^[^a-zA-Zа-яА-ЯёЁ]+|[^a-zA-Zа-яА-ЯёЁ]+$/g,"");if(clean.length<
3||clean.length>28||!PURE_WORD_RE.test(clean))continue;const lower=clean.toLowerCase();if(ignoredWordsSet.has(lower)||TOPIC_STOP_WORDS.has(lower)||
clean.length>=2&&clean===clean.toUpperCase()&&clean!==lower)continue;const norm=lower.indexOf("ё")!==-1?lower.replace(/ё/g,"е"):lower,hasInnerUpper=/[a-zа-яё][A-ZА-ЯЁ]/.
test(clean),isTitleCase=/^[A-ZА-ЯЁ][a-zа-яё]{2,}$/.test(clean),prevChar=m.index>0?rawText.slice(Math.max(0,m.index-3),m.index):"",isAfterSentenceEnd=m.
index===0||/[.!?…\r\n]\s*$/.test(prevChar),isMidSentenceProper=hasInnerUpper||isTitleCase&&!isAfterSentenceEnd,prev=tempCounts.get(norm);prev?
(prev.count+=1,prev.lastSeenAt=nowMs,(hasInnerUpper||isMidSentenceProper&&!prev.isProper)&&(prev.word=clean,prev.isProper=!0)):tempCounts.set(
norm,{word:isMidSentenceProper?clean:lower,norm,count:1,isProper:isMidSentenceProper,isCamel:hasInnerUpper,lastSeenAt:nowMs})}}function scanPageSessionVocabulary(target){
if(!allowPageContext||settings.sessionVocabulary===!1){sessionVocabMap&&sessionVocabMap.size>0&&sessionVocabMap.clear();return}if(!ensureContextScope(
target))return;const now=performance.now(),fieldText=target.kind==="input"?target.el.value||"":boundedVisibleEditableText(target.el,2e3),fieldLen=fieldText.
length,tempCounts=new Map,nowMs=Date.now();if(typeof document<"u"&&document.body&&walkVisibleContextText(document.body,12e3,400,1500,!1,el=>isSessionVocabSkippedElement(
el),slice=>addRawTextToSessionVocab(slice,tempCounts,nowMs,null)),fieldText){const caret=target.kind==="input"&&typeof target.el.selectionStart==
"number"?target.el.selectionStart:fieldText.length,winStart=Math.max(0,caret-2e3),winEnd=Math.min(fieldText.length,caret+1e3),slice=fieldText.
slice(winStart,winEnd);addRawTextToSessionVocab(slice,tempCounts,nowMs,{caret:caret-winStart})}const ranked=[];for(const rec of tempCounts.values()){
if(!rec.isProper&&!rec.isCamel&&rec.count<2||rec.norm.length<4&&!rec.isProper&&!rec.isCamel)continue;const weight=rec.count*2+(rec.isCamel?8:
0)+(rec.isProper?5:0);ranked.push({rec,weight})}ranked.sort((a,b)=>b.weight-a.weight);const nextMap=new Map;for(let i=0;i<ranked.length&&nextMap.
size<160;i+=1){const r=ranked[i].rec;nextMap.set(r.norm,r)}sessionVocabMap=nextMap,sessionVocabScanState={at:now,el:target.el,fieldLen}}function getRelevantSessionWords(target,queryToken,mode){
if(!allowPageContext||settings.sessionVocabulary===!1)return[];if(!ensureContextScope(target))return[];if(scanPageSessionVocabulary(target),
!sessionVocabMap||sessionVocabMap.size===0)return[];const out=[],qLower=queryToken?String(queryToken).trim().toLowerCase():"",qNorm=qLower.indexOf(
"ё")!==-1?qLower.replace(/ё/g,"е"):qLower;if(mode==="prefix"&&qNorm){const ch0=qNorm[0];for(const rec of sessionVocabMap.values())if(rec.
norm[0]===ch0&&rec.norm.startsWith(qNorm)&&(out.push({word:rec.word,count:rec.count,isProper:rec.isProper}),out.length>=16))break;return out}
if(mode==="autocorrect"&&qNorm){const qLen=qNorm.length;for(const rec of sessionVocabMap.values())if(Math.abs(rec.norm.length-qLen)<=1&&(rec.
norm===qNorm||rec.norm[0]===qNorm[0])&&(out.push({word:rec.word,count:rec.count,isProper:rec.isProper}),out.length>=16))break;return out}if(mode===
"next"){for(const rec of sessionVocabMap.values())if(out.push({word:rec.word,count:rec.count,isProper:rec.isProper}),out.length>=8)break;return out}
return out}function formatCalcNumber(num,maxDecimals=6){if(!Number.isFinite(num))return"";const rounded=Object.is(num,-0)?0:Number(num.toFixed(
maxDecimals));return Number.isFinite(rounded)?Math.abs(rounded)>=1e15||rounded!==0&&Math.abs(rounded)<1e-9?String(rounded):rounded.toFixed(maxDecimals).
replace(/\.?0+$/,""):""}function evalArithmeticCore(rawExpr,opts={}){const allowSingleNumber=!!opts.allowSingleNumber;let expr=String(rawExpr||
"").trim();if(!expr||expr.length>96)return null;expr=expr.replace(/[×·]/g,"*").replace(/[÷]/g,"/").replace(/[–—−]/g,"-").replace(/(\d),(\d)/g,
"$1.$2");const pctOfMatch=expr.match(/^(.+?)%\s*(?:от|of)\s+(.+)$/i);if(pctOfMatch){const leftVal=evalArithmeticCore(pctOfMatch[1],{allowSingleNumber:!0}),
rightVal=evalArithmeticCore(pctOfMatch[2],{allowSingleNumber:!0});if(!leftVal||!rightVal)return null;const val=leftVal.value/100*rightVal.value;
return Number.isFinite(val)?{value:val,text:formatCalcNumber(val,6),hasOp:!0,cleanExpr:expr}:null}const tokens=[];let i=0;for(;i<expr.length;){
const ch=expr[i];if(/\s/.test(ch)){i+=1;continue}if(ch>="0"&&ch<="9"||ch==="."){let numStr="",dots=0;for(;i<expr.length&&(expr[i]>="0"&&expr[i]<=
"9"||expr[i]===".");){if(expr[i]==="."&&(dots+=1,dots>1))return null;numStr+=expr[i],i+=1}if(numStr===".")return null;const num=Number(numStr);
if(!Number.isFinite(num))return null;tokens.push({type:"num",value:num});continue}if("+-*/^()%".indexOf(ch)!==-1){tokens.push({type:"op",value:ch}),
i+=1;continue}return null}if(tokens.length===0)return null;let pos=0,hasOp=!1,depth=0;function peek(){return pos<tokens.length?tokens[pos]:null}
function consume(){const t=tokens[pos];return pos+=1,t}function parseExpr(){if(depth>32)return null;depth+=1;const res=parseAddSub();return depth-=
1,res}function parseAddSub(){let left=parseMulDiv();if(!left)return null;for(;peek()&&peek().type==="op"&&(peek().value==="+"||peek().value===
"-");){const op=consume().value;hasOp=!0;const right=parseMulDiv();if(!right)return null;let rVal=right.value;right.isPercent&&(rVal=left.value*
(rVal/100));const nextVal=op==="+"?left.value+rVal:left.value-rVal;if(!Number.isFinite(nextVal))return null;left={value:nextVal,isPercent:!1}}
return left}function resolvePct(node){return node.isPercent?node.value/100:node.value}function parseMulDiv(){let left=parsePow();if(!left)return null;
for(;peek()&&peek().type==="op"&&(peek().value==="*"||peek().value==="/");){const op=consume().value;hasOp=!0;const right=parsePow();if(!right)
return null;const lv=resolvePct(left),rv=resolvePct(right);if(op==="/"&&rv===0)return null;const nextVal=op==="*"?lv*rv:lv/rv;if(!Number.isFinite(
nextVal))return null;left={value:nextVal,isPercent:!1}}return left}function parsePow(){const left=parseUnary();if(!left)return null;if(peek()&&
peek().type==="op"&&peek().value==="^"){consume(),hasOp=!0;const right=parsePow();if(!right)return null;const nextVal=Math.pow(resolvePct(left),
resolvePct(right));return Number.isFinite(nextVal)?{value:nextVal,isPercent:!1}:null}return left}function parseUnary(){if(peek()&&peek().type===
"op"&&(peek().value==="+"||peek().value==="-")){const op=consume().value;hasOp=!0;const inner=parseUnary();return inner?{value:op==="-"?-inner.
value:inner.value,isPercent:inner.isPercent}:null}return parsePostfix()}function parsePostfix(){const node=parsePrimary();return node?peek()&&
peek().type==="op"&&peek().value==="%"?(consume(),hasOp=!0,{value:node.value,isPercent:!0}):node:null}function parsePrimary(){const tok=peek();
if(!tok)return null;if(tok.type==="num")return consume(),{value:tok.value,isPercent:!1};if(tok.type==="op"&&tok.value==="("){consume();const inner=parseExpr();
return!inner||!peek()||peek().type!=="op"||peek().value!==")"?null:(consume(),{value:resolvePct(inner),isPercent:!1})}return null}const parsed=parseExpr();
if(!parsed||pos!==tokens.length||!allowSingleNumber&&!hasOp)return null;const finalVal=parsed.isPercent?parsed.value/100:parsed.value;return Number.
isFinite(finalVal)?{value:finalVal,text:formatCalcNumber(finalVal,6),hasOp,cleanExpr:expr}:null}const UNIT_CATALOG=(function(){const byKey=Object.
create(null);function reg(cat,factor,ruForms,enForms,aliases){const def={cat,factor,ruForms,enForms};for(let i=0;i<aliases.length;i+=1){const k=aliases[i].
toLowerCase();byKey[k]||(byKey[k]=[]),byKey[k].push(def)}}return reg("length",.001,["мм","мм","мм","мм"],["mm","mm"],["мм","миллим\
етр","миллиметра","миллиметров","миллиметры","mm"]),reg("length",.01,["см","см","см","см"],["cm","\
cm"],["см","сантиметр","сантиметра","сантиметров","сантиметры","cm"]),reg("length",.1,["дм","дм",
"дм","дм"],["dm","dm"],["дм","dm"]),reg("length",1,["м","м","м","м"],["m","m"],["м","метр","метра","метров","метры",
"m","meter","meters","metre","metres"]),reg("length",1e3,["км","км","км","км"],["km","km"],["км","километр","километра",
"километров","километры","km","kilometer","kilometers"]),reg("length",1609.344,["миля","мили","миль","миль"],
["mi","mi"],["миля","мили","миль","mi","mile","miles"]),reg("length",.9144,["ярд","ярда","ярдов","ярда"],["yd","\
yd"],["ярд","ярда","ярдов","ярды","yd","yard","yards"]),reg("length",.3048,["фут","фута","футов","фута"],["f\
t","ft"],["фут","фута","футов","футы","ft","foot","feet"]),reg("length",.0254,["дюйм","дюйма","дюймов","дюйма"],
["in","in"],["дюйм","дюйма","дюймов","дюймы","in","inch","inches"]),reg("mass",.001,["мг","мг","мг","мг"],["mg",
"mg"],["мг","миллиграмм","миллиграмма","миллиграммов","миллиграммы","mg"]),reg("mass",1,["г",
"г","г","г"],["g","g"],["г","гр","грамм","грамма","граммов","граммы","g","gram","grams"]),reg("mass",1e3,["кг",
"кг","кг","кг"],["kg","kg"],["кг","килограмм","килограмма","килограммов","килограммы","kg","\
kilogram","kilograms"]),reg("mass",1e6,["т","т","т","т"],["t","t"],["т","тонна","тонны","тонн","t","ton","tons"]),reg("ma\
ss",453.59237,["фунт","фунта","фунтов","фунта"],["lb","lbs"],["фунт","фунта","фунтов","фунты","lb","\
lbs","pound","pounds"]),reg("mass",28.349523125,["унция","унции","унций","унции"],["oz","oz"],["унция","унции",
"унций","oz","ounce","ounces"]),reg("temp","c",["°C","°C","°C","°C"],["°C","°C"],["c","°c","с","°с","цельсий","цельсия",
"celsius"]),reg("temp","f",["°F","°F","°F","°F"],["°F","°F"],["f","°f","ф","°ф","фаренгейт","фаренгейта","fahre\
nheit"]),reg("temp","k",["K","K","K","K"],["K","K"],["k","°k","к","кельвин","кельвина","kelvin"]),reg("data",1,["бит","б\
ита","бит","бит"],["bit","bits"],["бит","бита","битов","биты","bit","bits"]),reg("data",8,["Б","Б","Б","Б"],["B",
"B"],["б","байт","байта","байтов","байты","b","byte","bytes"]),reg("data",8192,["КБ","КБ","КБ","КБ"],["KB","KB"],
["кб","кбайт","kb"]),reg("data",8388608,["МБ","МБ","МБ","МБ"],["MB","MB"],["мб","мбайт","mb"]),reg("data",8589934592,[
"ГБ","ГБ","ГБ","ГБ"],["GB","GB"],["гб","гбайт","gb"]),reg("data",8796093022208,["ТБ","ТБ","ТБ","ТБ"],["TB","TB"],["тб",
"тбайт","tb"]),reg("time",.001,["мс","мс","мс","мс"],["ms","ms"],["мс","ms"]),reg("time",1,["сек","сек","сек","сек"],
["s","s"],["с","сек","секунда","секунды","секунд","s","sec","secs","second","seconds"]),reg("time",60,["мин","мин",
"мин","мин"],["min","min"],["мин","минута","минуты","минут","m","min","mins","minute","minutes"]),reg("time",3600,
["ч","ч","ч","ч"],["h","h"],["ч","час","часа","часов","часы","h","hr","hrs","hour","hours"]),reg("time",86400,["дн","\
дн","дн","дн"],["d","d"],["д","дн","день","дня","дней","дни","сут","суток","d","day","days"]),reg("time",604800,
["нед","нед","нед","нед"],["w","w"],["нед","неделя","недели","недель","w","wk","week","weeks"]),reg("speed",
1,["м/с","м/с","м/с","м/с"],["m/s","m/s"],["м/с","m/s","mps"]),reg("speed",1/3.6,["км/ч","км/ч","км/ч","км/ч"],["km/h",
"km/h"],["км/ч","km/h","kmh","kph"]),reg("speed",1609.344/3600,["миль/ч","миль/ч","миль/ч","миль/ч"],["mph","mph"],["\
миль/ч","mph"]),reg("speed",1852/3600,["узел","узла","узлов","узла"],["kt","kt"],["узел","узла","узлов","\
узлы","узл","kt","kts","knot","knots"]),reg("volume",1,["мл","мл","мл","мл"],["ml","ml"],["мл","ml"]),reg("volume",1e3,["л",
"л","л","л"],["l","l"],["л","литр","литра","литров","литры","l","liter","liters","litre","litres"]),reg("volume",3785.411784,
["галлон","галлона","галлонов","галлона"],["gal","gal"],["галлон","галлона","галлонов","гал\
лоны","gal","gallon","gallons"]),reg("area",1e-4,["см²","см²","см²","см²"],["cm²","cm²"],["см2","см²","cm2","cm²"]),
reg("area",1,["м²","м²","м²","м²"],["m²","m²"],["м2","м²","m2","m²"]),reg("area",100,["сотка","сотки","соток","\
сотки"],["are","are"],["сотка","сотки","соток"]),reg("area",1e4,["га","га","га","га"],["ha","ha"],["га","гекта\
р","гектара","гектаров","гектары","ha","hectare","hectares"]),reg("area",1e6,["км²","км²","км²","км²"],["\
km²","km²"],["км2","км²","km2","km²"]),byKey})();function formatUnitSuffix(def,num,useRu){if(!useRu)return Math.abs(num)===1?def.enForms[0]:
def.enForms[1];const forms=def.ruForms;if(!Number.isInteger(num))return forms[3]||forms[1];const abs=Math.abs(Math.round(num)),mod100=abs%100,
mod10=abs%10;return mod100>=11&&mod100<=14?forms[2]:mod10===1?forms[0]:mod10>=2&&mod10<=4?forms[1]:forms[2]}function convertTempValue(val,fromCode,toCode){
let celsius=val;return fromCode==="f"?celsius=(val-32)*(5/9):fromCode==="k"&&(celsius=val-273.15),toCode==="c"?celsius:toCode==="f"?celsius*
(9/5)+32:toCode==="k"?celsius+273.15:NaN}function evalUnitConversion(rawExpr){const cleaned=String(rawExpr||"").trim().replace(/°\s+/g,"°");
if(!cleaned||cleaned.length>96)return null;const splitMatch=cleaned.match(/^(.+?)\s+(в|to|in|->)\s+([a-zа-яё°²0-9/]+)$/i);if(!splitMatch)
return null;const lhs=splitMatch[1].trim(),connector=splitMatch[2].toLowerCase(),dstRaw=splitMatch[3].trim(),dstDefs=UNIT_CATALOG[dstRaw.toLowerCase()];
if(!dstDefs||dstDefs.length===0)return null;const useRu=connector==="в"||/[а-яё]/i.test(dstRaw)||/[а-яё]/i.test(lhs),partRe=/([+-]?\d+(?:[.,]\d+)?)\s*([a-zа-яё°²0-9/]+)/gi,
parts=[];let consumed="",pm;for(;(pm=partRe.exec(lhs))!==null;)parts.push({num:Number(pm[1].replace(",",".")),unit:pm[2].toLowerCase()}),consumed+=
pm[0];const lhsNoSpaces=lhs.replace(/\s+/g,""),consumedNoSpaces=consumed.replace(/\s+/g,"");if(parts.length>=2&&lhsNoSpaces===consumedNoSpaces){
for(let d=0;d<dstDefs.length;d+=1){const dstDef=dstDefs[d];if(dstDef.cat==="temp")continue;let baseSum=0,allOk=!0;for(let p=0;p<parts.length;p+=
1){const pDefs=UNIT_CATALOG[parts[p].unit],matchDef=pDefs?pDefs.find(u=>u.cat===dstDef.cat):null;if(!matchDef||!Number.isFinite(parts[p].num)){
allOk=!1;break}baseSum+=parts[p].num*matchDef.factor}if(allOk){const outVal2=baseSum/dstDef.factor;if(!Number.isFinite(outVal2))return null;
const decimals2=outVal2!==0&&Math.abs(outVal2)<.01?4:2,numText2=formatCalcNumber(outVal2,decimals2),outNum2=Number(numText2),valueText2=`${numText2}\
 ${formatUnitSuffix(dstDef,outNum2,useRu)}`;return{valueText:valueText2,withExprText:`${lhs} = ${valueText2}`,kind:"convert"}}}return null}const singleMatch=lhs.
match(/^(.+?)\s*([a-zа-яё°²]+(?:\/[a-zа-яё]+|[2²])?)$/i);if(!singleMatch)return null;const numExpr=singleMatch[1].trim(),srcUnitRaw=singleMatch[2].
trim().toLowerCase(),srcDefs=UNIT_CATALOG[srcUnitRaw];if(!srcDefs||srcDefs.length===0)return null;const numRes=evalArithmeticCore(numExpr,{allowSingleNumber:!0});
if(!numRes)return null;let matchedSrc=null,matchedDst=null;for(let s=0;s<srcDefs.length&&!matchedDst;s+=1)for(let d=0;d<dstDefs.length;d+=1)
if(srcDefs[s].cat===dstDefs[d].cat){matchedSrc=srcDefs[s],matchedDst=dstDefs[d];break}if(!matchedSrc||!matchedDst)return null;const outVal=matchedDst.
cat==="temp"?convertTempValue(numRes.value,matchedSrc.factor,matchedDst.factor):numRes.value*matchedSrc.factor/matchedDst.factor;if(!Number.
isFinite(outVal))return null;const decimals=outVal!==0&&Math.abs(outVal)<.01?4:2,numText=formatCalcNumber(outVal,decimals),outNum=Number(numText),
valueText=`${numText} ${formatUnitSuffix(matchedDst,outNum,useRu)}`;return{valueText,withExprText:`${lhs} = ${valueText}`,kind:"convert"}}function evalInlineCalc(rawExpr){
const trimmed=String(rawExpr||"").trim();if(!trimmed||trimmed.length>96)return null;const conv=evalUnitConversion(trimmed);if(conv)return conv;
const arith=evalArithmeticCore(trimmed,{allowSingleNumber:!1});return arith?{valueText:arith.text,withExprText:`${trimmed} = ${arith.text}`,
kind:"calc"}:null}function extractInlineCalcFromLine(beforeText,caretEnd,el){if(!settings.inlineCalculatorEnabled||!beforeText||!el||isSensitiveField(
el)||isInsideCodeEditor(el))return null;const lineStart=Math.max(beforeText.lastIndexOf(`
`),beforeText.lastIndexOf("\r"))+1,line=beforeText.slice(lineStart),eqIdx=line.lastIndexOf("=");if(eqIdx===-1||eqIdx>0&&!/\s/.test(line[eqIdx-
1]))return null;const expr=line.slice(eqIdx+1);if(!expr||!expr.trim()||expr.length>96||/^\s*=/.test(expr))return null;const calcResult=evalInlineCalc(
expr);if(!calcResult)return null;const rawToken=line.slice(eqIdx);return{start:caretEnd-rawToken.length,end:caretEnd,rawToken,calcResult}}function getInputTokenBeforeCursor(el){
if(!isEligibleInputEl(el)||typeof el.selectionStart!="number"||typeof el.selectionEnd!="number"||el.selectionStart!==el.selectionEnd)return null;
const caret=el.selectionStart,value=el.value||"",before=value.slice(0,caret),after=value.slice(caret),afterTail=extractWordTailAfter(after),
isMidWord=afterTail.length>0;if(!isMidWord){const calc=extractInlineCalcFromLine(before,caret,el);if(calc)return{mode:"calc",prefix:calc.rawToken,
fullWord:calc.rawToken,isMidWord:!1,prevWord:null,prev2Word:null,start:calc.start,end:calc.end,canAutocorrect:!1,snippet:null,calcResult:calc.
calcResult}}if(!isMidWord){if(before.match(AFTER_SPACE_WORD_RE)){const ctxPrev=extractPrevContext(before);if(ctxPrev.prevWord)return{mode:"n\
ext",prefix:"",fullWord:"",isMidWord:!1,prevWord:ctxPrev.prevWord,prev2Word:ctxPrev.prev2Word,prev3Word:ctxPrev.prev3Word,prev4Word:ctxPrev.
prev4Word,leftContext:ctxPrev.leftContext,prevPunct:"",prevClauseWord:null,isBOS:!1,start:caret,end:caret,canAutocorrect:!1,snippet:null}}if(before.
match(AFTER_COMMA_SPACE_RE)){const ctxComma=extractPrevContext(before);if(ctxComma.prevPunct===",")return{mode:"next",prefix:"",fullWord:"",
isMidWord:!1,prevWord:"",prev2Word:null,prev3Word:null,prev4Word:null,leftContext:ctxComma.leftContext,prevPunct:",",prevClauseWord:ctxComma.
prevClauseWord,isBOS:!1,start:caret,end:caret,canAutocorrect:!1,snippet:null}}}const chunkMatch=before.match(/([^\s]+)$/);if(!chunkMatch)return null;
const snippet=isMidWord?null:matchSnippetForChunk(chunkMatch[1],before),parsed=parseChunkToToken(chunkMatch[1],caret,!0);if(!parsed&&!snippet)
return null;if(snippet)return{mode:"snippet",prefix:snippet.rawTrigger,fullWord:snippet.rawTrigger,isMidWord:!1,prevWord:null,prev2Word:null,
start:caret-snippet.triggerStartOffsetFromEnd,end:caret,canAutocorrect:!1,snippet};const prefixStart=parsed.start,beforeCurrent=before.slice(
0,prefixStart),prevCtx=extractPrevContext(beforeCurrent),wordEnd=isMidWord?caret+afterTail.length:parsed.end,fullWord=isMidWord?parsed.prefix+
afterTail:parsed.prefix;return{mode:"prefix",prefix:parsed.prefix,fullWord,isMidWord,prevWord:prevCtx.prevWord,prev2Word:prevCtx.prev2Word,prev3Word:prevCtx.
prev3Word,prev4Word:prevCtx.prev4Word,leftContext:prevCtx.leftContext,prevPunct:prevCtx.prevPunct,prevClauseWord:prevCtx.prevClauseWord,isBOS:prevCtx.
isBOS,start:parsed.start,end:wordEnd,canAutocorrect:!isMidWord&&parsed.canAutocorrect,isLayoutPunct:!!parsed.isLayoutPunct,snippet}}function isBlockBoundary(node,root){
if(!node||node===root||node.nodeType!==1)return!1;const tag=(node.tagName||"").toUpperCase();return BLOCK_TAGS.has(tag)||INLINE_VOID_TAGS.has(
tag)||isHiddenContextElement(node)||isSensitiveField(node)||String(node.getAttribute?.("contenteditable")||"").toLowerCase()==="false"}function findPreviousTextNodeInBlock(node,root){
let cur=node;for(;cur&&cur!==root;){let sib=cur.previousSibling;for(;sib;){if(sib.nodeType===3){if(sib.data&&sib.data.length>0)return sib;sib=
sib.previousSibling;continue}if(isBlockBoundary(sib,root))return null;if(sib.nodeType===1){const deepest=findLastTextDescendant(sib,root);if(deepest===
!1)return null;if(deepest)return deepest}sib=sib.previousSibling}if(cur=cur.parentNode,isBlockBoundary(cur,root))return null}return null}function findLastTextDescendant(node,root){
if(node.nodeType===3)return node.data&&node.data.length>0?node:null;if(isBlockBoundary(node,root))return!1;const children=node.childNodes;for(let i=children.
length-1;i>=0;i-=1){const res=findLastTextDescendant(children[i],root);if(res===!1)return!1;if(res)return res}return null}function findNextTextNodeInBlock(node,root){
let cur=node;for(;cur&&cur!==root;){let sib=cur.nextSibling;for(;sib;){if(sib.nodeType===3){if(sib.data&&sib.data.length>0)return sib;sib=sib.
nextSibling;continue}if(isBlockBoundary(sib,root))return null;if(sib.nodeType===1){const first=findFirstTextDescendant(sib,root);if(first===
!1)return null;if(first)return first}sib=sib.nextSibling}if(cur=cur.parentNode,isBlockBoundary(cur,root))return null}return null}function findFirstTextDescendant(node,root){
if(node.nodeType===3)return node.data&&node.data.length>0?node:null;if(isBlockBoundary(node,root))return!1;const children=node.childNodes;for(let i=0;i<
children.length;i+=1){const res=findFirstTextDescendant(children[i],root);if(res===!1)return!1;if(res)return res}return null}function getCharAfterCaret(root,caretRange){
if(isPrivateContextBranch(caretRange.endContainer))return"";const container=caretRange.endContainer,offset=caretRange.endOffset;if(container.
nodeType===3){if(offset<container.data.length)return container.data[offset];const nextText=findNextTextNodeInBlock(container,root);return nextText?
nextText.data[0]:""}if(container.nodeType===1){const children=container.childNodes;for(let i=offset;i<children.length;i+=1){const res=findFirstTextDescendant(
children[i],root);if(res===!1)return"";if(res)return res.data[0]}const nextText=findNextTextNodeInBlock(container,root);return nextText?nextText.
data[0]:""}return""}function collectBackwardSegments(root,caretRange,maxChars,maxSpaces=3){const segments=[];if(isPrivateContextBranch(caretRange.
startContainer))return segments;let collectedLen=0,curNode=null,curEndOffset=0;const startContainer=caretRange.startContainer,startOffset=caretRange.
startOffset;if(startContainer.nodeType===3)curNode=startContainer,curEndOffset=startOffset;else if(startContainer.nodeType===1)if(startOffset>
0){const prevChild=startContainer.childNodes[startOffset-1],lastText=findLastTextDescendant(prevChild,root);lastText&&lastText!==!1?(curNode=
lastText,curEndOffset=lastText.data.length):lastText===null&&(curNode=findPreviousTextNodeInBlock(prevChild,root),curEndOffset=curNode?curNode.
data.length:0)}else curNode=findPreviousTextNodeInBlock(startContainer,root),curEndOffset=curNode?curNode.data.length:0;let spaceCount=0;for(;curNode&&
collectedLen<maxChars;){if(curEndOffset>0){const start=Math.max(0,curEndOffset-(maxChars-collectedLen)),slice=curNode.data.slice(start,curEndOffset);
segments.unshift({node:curNode,start,end:curEndOffset,text:slice}),collectedLen+=slice.length;const matches=slice.match(/[\s\u00A0]/g);if(matches&&
(spaceCount+=matches.length,spaceCount>=maxSpaces||collectedLen>=maxChars))break}curNode=findPreviousTextNodeInBlock(curNode,root),curEndOffset=
curNode?curNode.data.length:0}return segments}function collectForwardSegments(root,caretRange,maxChars){const segments=[];if(isPrivateContextBranch(
caretRange.endContainer))return segments;let collectedLen=0,curNode=null,curStartOffset=0;const endContainer=caretRange.endContainer,endOffset=caretRange.
endOffset;if(endContainer.nodeType===3)curNode=endContainer,curStartOffset=endOffset;else if(endContainer.nodeType===1){const children=endContainer.
childNodes;if(endOffset<children.length){const nextChild=children[endOffset],firstText=findFirstTextDescendant(nextChild,root);firstText&&firstText!==
!1?(curNode=firstText,curStartOffset=0):firstText===null&&(curNode=findNextTextNodeInBlock(nextChild,root),curStartOffset=0)}else curNode=findNextTextNodeInBlock(
endContainer,root),curStartOffset=0}for(;curNode&&collectedLen<maxChars;){if(curStartOffset<curNode.data.length){const end=Math.min(curNode.
data.length,curStartOffset+maxChars-collectedLen),slice=curNode.data.slice(curStartOffset,end);if(segments.push({node:curNode,start:curStartOffset,
end,text:slice}),collectedLen+=slice.length,/[\s\u200B-\u200D\uFEFF]/.test(slice))break}curNode=findNextTextNodeInBlock(curNode,root),curStartOffset=
0}return segments}function buildRangeForSuffix(segments,caretRange,charCount){let remaining=charCount,startNode=null,startOffset=0;for(let i=segments.
length-1;i>=0;i-=1){const seg=segments[i];if(seg.text.length>=remaining){startNode=seg.node,startOffset=seg.end-remaining,remaining=0;break}
remaining-=seg.text.length}if(!startNode||remaining>0)return null;const range=document.createRange();return range.setStart(startNode,startOffset),
range.setEnd(caretRange.startContainer,caretRange.startOffset),range}function buildRangeForWordSpan(backSegments,forwardSegments,caretRange,beforeLen,afterLen){
const startRange=buildRangeForSuffix(backSegments,caretRange,beforeLen);if(!startRange)return null;if(afterLen<=0)return startRange;let remaining=afterLen,
endNode=null,endOffset=0;for(let i=0;i<forwardSegments.length;i+=1){const seg=forwardSegments[i];if(seg.text.length>=remaining){endNode=seg.
node,endOffset=seg.start+remaining,remaining=0;break}remaining-=seg.text.length}if(!endNode||remaining>0)return null;const spanRange=document.
createRange();return spanRange.setStart(startRange.startContainer,startRange.startOffset),spanRange.setEnd(endNode,endOffset),spanRange}function editorRange(root,sel){
const range=sel.getRangeAt(0),{startContainer,startOffset}=range;if(!range.collapsed||startContainer.nodeType!==1||!startOffset||!root.classList?.
contains("ProseMirror"))return range;const text=startContainer.childNodes[startOffset-1];if(text?.nodeType!==3||!text.length)return range;const caret=range.
cloneRange();return caret.setStart(text,text.length),caret.collapse(!0),caret}function getContentEditableTokenBeforeCursor(root){const sel=getSelectionForNode(
root);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return null;const caretRange=editorRange(root,sel);if(!root.contains(caretRange.startContainer))
return null;const forwardSegments=collectForwardSegments(root,caretRange,64),forwardText=forwardSegments.map(s=>s.text).join("").replace(/[\u200B-\u200D\uFEFF]/g,
" ").replace(/\u00A0/g," "),afterTail=extractWordTailAfter(forwardText);if(forwardText.length>=64&&afterTail.length===forwardText.length)return null;
const isMidWord=afterTail.length>0,segments=collectBackwardSegments(root,caretRange,192,settings.inlineCalculatorEnabled?12:6);if(segments.length===
0)return null;const fullText=segments.map(s=>s.text).join(""),cleanText=fullText.replace(/[\u200B-\u200D\uFEFF]/g," ").replace(/\u00A0/g," ");
if(fullText.length>=192&&!/\s/.test(cleanText))return null;if(!isMidWord){const calc=extractInlineCalcFromLine(cleanText,fullText.length,root);
if(calc){const calcRange=buildRangeForSuffix(segments,caretRange,calc.rawToken.length);if(calcRange&&calcRange.toString().replace(/\u00A0/g,
" ")===calc.rawToken)return{mode:"calc",prefix:calc.rawToken,fullWord:calc.rawToken,isMidWord:!1,prevWord:null,prev2Word:null,start:calc.start,
end:calc.end,canAutocorrect:!1,snippet:null,calcResult:calc.calcResult,wordRange:calcRange,blockSignatureText:cleanText.slice(-32)}}}if(!isMidWord){
if(cleanText.match(AFTER_SPACE_WORD_RE)){const ctxPrev=extractPrevContext(cleanText);if(ctxPrev.prevWord){const emptyRange=caretRange.cloneRange();
return emptyRange.collapse(!0),{mode:"next",prefix:"",fullWord:"",isMidWord:!1,prevWord:ctxPrev.prevWord,prev2Word:ctxPrev.prev2Word,prev3Word:ctxPrev.
prev3Word,prev4Word:ctxPrev.prev4Word,leftContext:ctxPrev.leftContext,prevPunct:"",prevClauseWord:null,isBOS:!1,start:fullText.length,end:fullText.
length,canAutocorrect:!1,snippet:null,wordRange:emptyRange,blockSignatureText:cleanText.slice(-32)}}}if(cleanText.match(AFTER_COMMA_SPACE_RE)){
const ctxComma=extractPrevContext(cleanText);if(ctxComma.prevPunct===","){const emptyRange=caretRange.cloneRange();return emptyRange.collapse(
!0),{mode:"next",prefix:"",fullWord:"",isMidWord:!1,prevWord:"",prev2Word:null,prev3Word:null,prev4Word:null,leftContext:ctxComma.leftContext,
prevPunct:",",prevClauseWord:ctxComma.prevClauseWord,isBOS:!1,start:fullText.length,end:fullText.length,canAutocorrect:!1,snippet:null,wordRange:emptyRange,
blockSignatureText:cleanText.slice(-32)}}}}const chunkMatch=cleanText.match(/([^\s]+)$/);if(!chunkMatch)return null;const snippet=isMidWord?
null:matchSnippetForChunk(chunkMatch[1],cleanText),parsed=parseChunkToToken(chunkMatch[1],fullText.length,!0);if(!parsed&&!snippet)return null;
if(snippet){const snipRange=buildRangeForSuffix(segments,caretRange,snippet.triggerStartOffsetFromEnd),rawSnipText=snipRange?snipRange.toString().
replace(/[\u200B-\u200D\uFEFF]/g,"").replace(/\u00A0/g," "):"";return!snipRange||rawSnipText!==snippet.rawTrigger?null:{mode:"snippet",prefix:snippet.
rawTrigger,fullWord:snippet.rawTrigger,isMidWord:!1,prevWord:null,prev2Word:null,start:fullText.length-snippet.triggerStartOffsetFromEnd,end:fullText.
length,canAutocorrect:!1,snippet,wordRange:snipRange,blockSignatureText:cleanText.slice(-32)}}const wordRange=buildRangeForWordSpan(segments,
forwardSegments,caretRange,parsed.prefix.length,afterTail.length);if(!wordRange)return null;const expectedSpanText=parsed.prefix+afterTail;if(wordRange.
toString().replace(/[\u200B-\u200D\uFEFF]/g,"").replace(/\u00A0/g," ")!==expectedSpanText)return null;const beforeCurrent=cleanText.slice(0,
cleanText.length-parsed.prefix.length),prevCtx=extractPrevContext(beforeCurrent);return{mode:"prefix",prefix:parsed.prefix,fullWord:expectedSpanText,
isMidWord,prevWord:prevCtx.prevWord,prev2Word:prevCtx.prev2Word,prev3Word:prevCtx.prev3Word,prev4Word:prevCtx.prev4Word,leftContext:prevCtx.
leftContext,prevPunct:prevCtx.prevPunct,prevClauseWord:prevCtx.prevClauseWord,isBOS:prevCtx.isBOS,start:parsed.start,end:parsed.end+afterTail.
length,canAutocorrect:!isMidWord&&parsed.canAutocorrect,isLayoutPunct:!!parsed.isLayoutPunct,snippet,wordRange,blockSignatureText:cleanText.
slice(-32)}}function getTokenBeforeCursor(target){return isContextTargetAllowed(target)?target.kind==="input"?getInputTokenBeforeCursor(target.
el):getContentEditableTokenBeforeCursor(target.el):null}function applyCase(word,prefix){if(!word||!prefix)return word;const first=prefix[0];
if(/[а-яёА-ЯЁ]/.test(word)&&EN_TO_RU_LAYOUT_CHARS_RE.test(prefix)){let hasUpper=!1,hasLowerLetter=!1,hasLowerPunct=!1;for(let i=0;i<prefix.
length;i+=1){const ch=prefix[i];ch>="A"&&ch<="Z"||SHIFTED_EN_TO_RU_UPPER_SET.has(ch)?hasUpper=!0:ch>="a"&&ch<="z"?hasLowerLetter=!0:EN_TO_RU_LAYOUT_PUNCT_RE.
test(ch)&&(hasLowerPunct=!0)}return prefix.length>=2&&hasUpper&&!hasLowerLetter&&(!hasLowerPunct||/[A-Z]{2,}/.test(prefix.replace(/[^A-Za-z]/g,
"")))?word.toUpperCase():first>="A"&&first<="Z"||SHIFTED_EN_TO_RU_UPPER_SET.has(first)?word[0].toUpperCase()+word.slice(1):word}return prefix.
length>=2&&prefix===prefix.toUpperCase()&&prefix!==prefix.toLowerCase()?word.toUpperCase():first===first.toUpperCase()&&first!==first.toLowerCase()?
word[0].toUpperCase()+word.slice(1):word}function getFieldSignature(target,wordInfo){const tag=wordInfo.mode==="next"?`next:${wordInfo.prevWord||
""}:${wordInfo.prevPunct||""}:${wordInfo.prevClauseWord||""}`:`${wordInfo.prefix}|${wordInfo.fullWord||""}`;return target.kind==="input"?`in\
:${wordInfo.start}:${wordInfo.end}:${tag}`:`ce:${wordInfo.blockSignatureText}:${tag}`}function previewOnly(el){return!!(el&&el.closest&&el.closest(
'[data-slate-editor="true"]'))}function canReplaceRange(root,range){return!previewOnly(root)&&range&&root.contains(range.startContainer)&&(range.
collapsed||range.startContainer===range.endContainer&&range.startContainer.nodeType===3)}function canReplaceInput(el,replacement,start,end){
return!(el.maxLength>=0&&el.value.length-(end-start)+replacement.length>el.maxLength)}function dispatchInputEvent(el,data,inputType){try{el.
dispatchEvent(new InputEvent("input",{bubbles:!0,composed:!0,cancelable:!1,inputType:inputType||"insertReplacementText",data:data||""}))}catch{
el.dispatchEvent(new Event("input",{bubbles:!0,composed:!0}))}}let inputHistory=new WeakMap;function restoreInputSelection(el,type){const edit=inputHistory.
get(el);edit&&(type==="historyUndo"&&el.value===edit.before?el.setSelectionRange(edit.start,edit.end,edit.direction):type==="historyRedo"&&el.
value===edit.after?el.setSelectionRange(edit.caret,edit.caret):inputHistory.delete(el))}function replaceInputFieldText(el,replacement,start,end,nextCaretOverride){
if(!canReplaceInput(el,replacement,start,end))return!1;isProgrammaticEdit=!0;try{const proto=(el.tagName||"").toUpperCase()==="TEXTAREA"&&typeof HTMLTextAreaElement<
"u"?HTMLTextAreaElement.prototype:typeof HTMLInputElement<"u"?HTMLInputElement.prototype:null,currentVal=el.value||"",nextVal=currentVal.slice(
0,start)+replacement+currentVal.slice(end),nextCaret=typeof nextCaretOverride=="number"&&Number.isFinite(nextCaretOverride)?Math.max(0,Math.
min(nextVal.length,nextCaretOverride)):start+replacement.length,command=replacement?"insertText":"delete";if(typeof document.execCommand=="f\
unction"&&typeof document.queryCommandSupported=="function"&&document.queryCommandSupported(command)&&typeof el.setSelectionRange=="function"&&
isTargetFocused({kind:"input",el})){const edit={before:currentVal,after:nextVal,caret:nextCaret,start:el.selectionStart,end:el.selectionEnd,
direction:el.selectionDirection};let selectionSet=!1;try{el.setSelectionRange(start,end),selectionSet=!0}catch{}if(selectionSet){let handled=!1;
try{handled=document.execCommand(command,!1,replacement)}catch{}if(el.value===nextVal){inputHistory.set(el,edit);try{el.setSelectionRange(nextCaret,
nextCaret)}catch{}return!0}if(handled||el.value!==currentVal)return!1}}let usedNativeSetter=!1;if(proto)try{const descriptor=Object.getOwnPropertyDescriptor(
proto,"value");descriptor&&typeof descriptor.set=="function"&&(descriptor.set.call(el,nextVal),usedNativeSetter=!0)}catch{usedNativeSetter=!1}
if(usedNativeSetter||(typeof el.setRangeText=="function"?el.setRangeText(replacement,start,end,"end"):el.value=nextVal),typeof el.setSelectionRange==
"function")try{el.setSelectionRange(nextCaret,nextCaret)}catch{el.selectionStart=nextCaret,el.selectionEnd=nextCaret}else el.selectionStart=
nextCaret,el.selectionEnd=nextCaret;return dispatchInputEvent(el,replacement,"insertReplacementText"),el.value===nextVal}finally{isProgrammaticEdit=
!1}}function replaceContentEditableText(root,wordRange,replacement){if(!canReplaceRange(root,wordRange))return!1;isTargetFocused({kind:"cont\
enteditable",el:root})||root.focus({preventScroll:!0});const sel=getSelectionForNode(root);if(!sel)return!1;isProgrammaticEdit=!0;try{let restoredOffset=function(point){
const{node,offset,text}=point;if(!node||!root.contains(node)||!Number.isInteger(offset))return null;if(text===null||node.data===text)return offset;
if(stripZeroWidth(node.data)!==stripZeroWidth(text))return null;const visibleOffset=stripZeroWidth(text.slice(0,offset)).length;let pos=0,visible=0;
for(;pos<node.data.length;){const decorative=/[\u200B-\u200D\uFEFF]/.test(node.data[pos]);if(visible>=visibleOffset&&!decorative)break;decorative||
visible++,pos++}return pos},declineEdit=function(){if(!isTargetFocused({kind:"contenteditable",el:root}))return!1;try{const anchor=restoredOffset(
originalAnchor),focus=restoredOffset(originalFocus);if(anchor!==null&&focus!==null&&typeof sel.setBaseAndExtent=="function")sel.setBaseAndExtent(
originalAnchor.node,anchor,originalFocus.node,focus);else{const start=restoredOffset(originalStart),end=restoredOffset(originalEnd);if(start!==
null&&end!==null){const range=document.createRange();range.setStart(originalStart.node,start),range.setEnd(originalEnd.node,end),sel.removeAllRanges(),
sel.addRange(range)}}}catch{}return!1};const original=sel.rangeCount?sel.getRangeAt(0):null,snapshotPoint=(node,offset)=>({node,offset,text:node?.
nodeType===3?node.data:null}),originalStart=snapshotPoint(original?.startContainer,original?.startOffset),originalEnd=snapshotPoint(original?.
endContainer,original?.endOffset),originalAnchor=snapshotPoint(sel.anchorNode,sel.anchorOffset),originalFocus=snapshotPoint(sel.focusNode,sel.
focusOffset),beforeSnapshot=root.textContent,stripZeroWidth=s=>String(s||"").replace(/[\u200B-\u200D\uFEFF]/g,""),beforeNorm=stripZeroWidth(
beforeSnapshot),rangeNorm=stripZeroWidth(wordRange.toString()),replNorm=stripZeroWidth(replacement);if(root.classList?.contains("ql-editor")&&
!wordRange.collapsed&&typeof StaticRange=="function"&&typeof InputEvent=="function"){const{startContainer,startOffset,endContainer,endOffset}=wordRange,
range=new StaticRange({startContainer,startOffset,endContainer,endOffset}),event=new InputEvent("beforeinput",{bubbles:!0,cancelable:!0,composed:!0,
inputType:"insertReplacementText",data:replacement,targetRanges:[range]});if(event.getTargetRanges?.().length){const allowed=root.dispatchEvent(
event);if(stripZeroWidth(root.textContent)!==beforeNorm)return!0;if(!allowed||root.textContent!==beforeSnapshot)return declineEdit()}}sel.removeAllRanges(),
sel.addRange(wordRange);let executed=!1;if(typeof document.execCommand=="function")try{executed=document.execCommand("insertText",!1,replacement)}catch{
executed=!1}const afterExecNorm=stripZeroWidth(root.textContent);if(afterExecNorm===beforeNorm&&root.textContent!==beforeSnapshot&&rangeNorm!==
replNorm)return declineEdit();executed&&afterExecNorm===beforeNorm&&rangeNorm!==replNorm&&(executed=!1);let editorHandledItself=!executed&&afterExecNorm!==
beforeNorm;if(!executed&&!editorHandledItself&&typeof InputEvent=="function"){const tryDispatchBeforeInput=inputType=>{let allowed=!0;try{const biEv=new InputEvent(
"beforeinput",{bubbles:!0,cancelable:!0,inputType,data:replacement});try{Object.defineProperty(biEv,"getTargetRanges",{value:()=>[wordRange],
configurable:!0})}catch{}allowed=root.dispatchEvent(biEv)}catch{}return stripZeroWidth(root.textContent)!==beforeNorm?1:!allowed||root.textContent!==
beforeSnapshot?-1:0},outcome=tryDispatchBeforeInput("insertReplacementText")||tryDispatchBeforeInput("insertText");if(outcome<0)return declineEdit();
editorHandledItself=outcome>0}if(!executed&&!editorHandledItself&&typeof ClipboardEvent=="function"&&typeof DataTransfer=="function"){let allowed=!0;
try{const dt=new DataTransfer;dt.setData("text/plain",replacement);const pasteEv=new ClipboardEvent("paste",{bubbles:!0,cancelable:!0,clipboardData:dt});
let payload;try{payload=pasteEv.clipboardData?.getData?.("text/plain")}catch{}if(payload!==replacement)return declineEdit();allowed=root.dispatchEvent(
pasteEv)}catch{}if(stripZeroWidth(root.textContent)!==beforeNorm)editorHandledItself=!0;else if(!allowed||root.textContent!==beforeSnapshot)
return declineEdit()}if(!executed&&!editorHandledItself){wordRange.deleteContents();const textNode=document.createTextNode(replacement);wordRange.
insertNode(textNode),wordRange.setStartAfter(textNode),wordRange.collapse(!0),sel.removeAllRanges(),sel.addRange(wordRange),dispatchInputEvent(
root,replacement,"insertText")}else sel.rangeCount>0&&!sel.isCollapsed&&typeof sel.collapseToEnd=="function"&&sel.collapseToEnd()}finally{isProgrammaticEdit=
!1}return!0}const protectedLabels=new Map;let protectedSlotSequence=0,protectedRevision=0,protectedSelectionIndex=-1,protectedAltExpanded=!1,
protectedAltTimer=null,privateDisplayFrame=null,privateDisplayPort=null,privateDisplayUrl="",privateDisplayReady=!1,privateDisplayPainted=-1,
protectedPaintSerial=0,paintedProtectedSerial=-1,lastProtectedPaint=null,privateDisplayHasLabels=!1,pendingProtectedSlots=new Set,paintedProtectedSlots=new Set;
const privateRowIndex=new WeakMap,privateAction=new WeakMap;let protectedMeasureContext=null;function markProtectedRevision(){protectedRevision+=
1,hideProtectedDisplayImmediately(),popupEl&&popupEl.setAttribute("data-t9-privacy-revision",String(protectedRevision))}function hideProtectedDisplayImmediately(){
lastProtectedPaint=null,privateDisplayFrame&&(privateDisplayFrame.style.visibility="hidden"),privateDisplayPainted=-1,paintedProtectedSerial=
-1,paintedProtectedSlots.clear(),popupEl&&popupEl.setAttribute("data-t9-privacy-ready","false")}function resetProtectedDisplay(){hideProtectedDisplayImmediately(),
privateDisplayPort&&privateDisplayPort.close(),privateDisplayFrame&&privateDisplayFrame.parentNode&&privateDisplayFrame.parentNode.removeChild(
privateDisplayFrame),privateDisplayPort=null,privateDisplayFrame=null,privateDisplayReady=!1,privateDisplayHasLabels=!1,protectedLabels.clear(),
markProtectedRevision()}function mountProtectedDisplay(){if(!chrome.runtime||typeof chrome.runtime.getURL!="function"||typeof MessageChannel!=
"function")return;const url=chrome.runtime.getURL("privacy-display.html"),origin=/^(?:chrome-extension|moz-extension):\/\/[^/]+(?=\/)/i.exec(
url)?.[0];if(!origin)return;const frame=document.createElement("iframe");frame.className="t9-private-display",frame.setAttribute("aria-label",
"Защищённое отображение Т9"),frame.setAttribute("tabindex","-1"),frame.setAttribute("sandbox","allow-scripts allow-sam\
e-origin"),frame.style.cssText="position:fixed;top:0;left:0;width:100vw;height:100vh;max-width:none;max-height:none;display:block;visibility\
:hidden;background:transparent;border:0;margin:0;padding:0;pointer-events:none;z-index:2147483647;",privateDisplayFrame=frame,privateDisplayUrl=
url,frame.addEventListener("load",event=>{if(!(event.isTrusted===!1||frame!==privateDisplayFrame)&&(privateDisplayPort&&privateDisplayPort.close(),
privateDisplayPort=null,privateDisplayReady=!1,hideProtectedDisplayImmediately(),!(!protectedFrameIntact()||!frame.contentWindow)))try{const channel=new MessageChannel;
privateDisplayPort=channel.port1,channel.port1.onmessage=({data})=>{if(!(privateDisplayPort!==channel.port1||frame!==privateDisplayFrame||!data)){
if(data.kind==="ready")privateDisplayReady=!0,paintProtectedDisplay();else if(data.kind==="painted"&&data.revision===protectedRevision&&privateDisplayReady){
if(data.serial!==protectedPaintSerial||!protectedFrameIntact())return;privateDisplayPainted=data.revision,paintedProtectedSerial=data.serial,
paintedProtectedSlots=new Set(pendingProtectedSlots),popupEl&&popupEl.setAttribute("data-t9-privacy-ready",privateDisplayHasLabels?"true":"f\
alse"),frame.style.visibility=privateDisplayHasLabels?"visible":"hidden"}}},channel.port1.start(),frame.contentWindow.postMessage({kind:"t9-\
protected-view-bind"},origin,[channel.port2])}catch{privateDisplayReady=!1,hideProtectedDisplayImmediately()}}),frame.setAttribute("src",url),
shadowRoot.appendChild(frame)}function protectedFrameIntact(){const frame=privateDisplayFrame;return!!(frame&&frame.isConnected&&frame.parentNode===
shadowRoot&&frame.getAttribute("src")===privateDisplayUrl&&frame.getAttribute("srcdoc")===null&&frame.getAttribute("sandbox")==="allow-scrip\
ts allow-same-origin")}function protectedSuggestionViewReady(index=selectedIndex){const row=listEl&&Array.from(listEl.children||[]).find(el=>privateRowIndex.
get(el)===index),container=suggestions.length?row:emojiOnlyLabelEl;return!!(container&&protectedViewReady(container))}function protectedViewReady(container=null){
if(!privateDisplayReady||privateDisplayPainted!==protectedRevision||paintedProtectedSerial!==protectedPaintSerial||!privateDisplayHasLabels||
!protectedFrameIntact()||privateDisplayFrame.style.visibility!=="visible")return!1;const box=privateDisplayFrame.getBoundingClientRect();if(!box||
box.width<=0||box.height<=0||container&&!Array.from(protectedLabels).some(([el,record])=>(el===container||container.contains(el))&&paintedProtectedSlots.
has(record.slot)))return!1;const style=window.getComputedStyle(privateDisplayFrame);return style.display!=="none"&&style.visibility!=="hidde\
n"&&style.opacity!=="0"}function clearProtectedLabelsWithin(container){if(!container)return;let changed=!1;for(const[el]of protectedLabels)el!==
container&&!(container.contains&&container.contains(el))||(protectedLabels.delete(el),el.textContent="",el.removeAttribute("data-t9-private-\
slot"),el.removeAttribute("data-t9-private-multiline"),el.classList.remove("t9-private-slot"),el.style&&(el.style.width=""),changed=!0);changed&&
markProtectedRevision()}function setProtectedText(el,value,multiline=!1){if(!el)return;const text=String(value||"").slice(0,1e4),previous=protectedLabels.
get(el);if(previous&&previous.text===text&&previous.multiline===multiline)return;const slot=previous?previous.slot:++protectedSlotSequence;protectedLabels.
set(el,{slot,text,multiline}),el.setAttribute("data-t9-private-slot",String(slot)),multiline&&el.setAttribute("data-t9-private-multiline","t\
rue"),el.classList.add("t9-private-slot"),el.textContent=" ",markProtectedRevision()}function clearMirrorText(){mirrorEl&&(mirrorTextNode&&
mirrorTextNode.parentNode===mirrorEl?(mirrorTextNode.nodeValue="",mirrorMarkerEl&&(mirrorMarkerEl.textContent="")):(mirrorEl.textContent="",
mirrorMarkerEl&&(mirrorMarkerEl.textContent="",mirrorEl.appendChild(mirrorMarkerEl))))}function labelTypography(el){const css=window.getComputedStyle(
el),size=Math.max(4,Math.min(100,parseFloat(css.fontSize)||Number(settings.popupFontSize)||13)),mono=String(css.fontFamily||"").toLowerCase().
split(",").some(f=>f.trim()==="monospace"),weight=/^(?:[1-9]00|normal|bold)$/.test(css.fontWeight)?css.fontWeight:"400";return{fontFamily:mono?
"monospace":"sans-serif",fontSize:size,fontWeight:weight,fontStyle:["italic","oblique"].includes(css.fontStyle)?css.fontStyle:"normal",lineHeight:parseFloat(
css.lineHeight)||size*1.35,letterSpacing:parseFloat(css.letterSpacing)||0,wordSpacing:parseFloat(css.wordSpacing)||0,direction:css.direction||
"ltr",textAlign:css.textAlign||"left",color:css.color||"#1e293b",css}}function textWidth(text,typography){if(!protectedMeasureContext){const canvas=document.
createElement("canvas");typeof canvas.getContext=="function"&&(protectedMeasureContext=canvas.getContext("2d"))}let measured=Array.from(text).
length*typography.fontSize*.58;return protectedMeasureContext&&(protectedMeasureContext.font=`${typography.fontStyle} ${typography.fontWeight}\
 ${typography.fontSize}px ${typography.fontFamily}`,measured=protectedMeasureContext.measureText(text).width),Math.max(0,measured+Array.from(
text).length*typography.letterSpacing+(text.match(/ /g)||[]).length*typography.wordSpacing)}function protectedArrow(el){return popupEl&&popupEl.
getAttribute("data-layout")==="ghost"&&popupEl.getAttribute("data-ghost-mode")==="chip"&&(el.classList.contains("t9-autocorrect-word")||el.classList.
contains("t9-replace-word"))}function measureProtectedLabels(){for(const[el,record]of protectedLabels){if(!el.isConnected)continue;const typography=labelTypography(
el);if(record.multiline){const available=Math.max(60,el.clientWidth-(parseFloat(typography.css.paddingLeft)||0)-(parseFloat(typography.css.paddingRight)||
0)||300),rows=record.text.split(`
`).reduce((n,line)=>n+Math.max(1,Math.ceil(textWidth(line,typography)/available)),0);el.textContent=` 
`.repeat(Math.min(rows,500)-1)+" "}else{const width=2*Math.ceil((textWidth(record.text,typography)+(protectedArrow(el)?textWidth("→ ",typography):
0))/2);el.style.width=`${Math.max(1,width)}px`}}}function labelIsOpen(el){return popupEl&&(el===popupEl||popupEl.contains(el))?popupEl.classList.
contains("is-open"):toastEl&&(el===toastEl||toastEl.contains(el))?toastEl.classList.contains("is-visible"):punctPreviewEl&&(el===punctPreviewEl||
punctPreviewEl.contains(el))?punctPreviewEl.classList.contains("is-open"):!1}function paintProtectedDisplay(){if(!privateDisplayReady||!privateDisplayPort||
!protectedFrameIntact())return;const labels=[];for(const[el,record]of protectedLabels){if(!el.isConnected||!record.text||!labelIsOpen(el)||el.
hidden)continue;const rect=el.getBoundingClientRect();if(!rect||rect.width<=0||rect.height<=0)continue;const typography=labelTypography(el);
let clipLeft=Math.max(0,rect.left),clipTop=Math.max(0,rect.top),clipRight=Math.min(window.innerWidth,rect.right??rect.left+rect.width),clipBottom=Math.
min(window.innerHeight,rect.bottom??rect.top+rect.height),opacity=1,visible=!0;for(let node=el;node&&node!==hostEl;node=node.parentElement){
const css=node===el?typography.css:window.getComputedStyle(node);if(node.hidden||css.display==="none"||css.visibility==="hidden"){visible=!1;
break}if(!(node===popupEl&&popupEl.getAttribute("data-t9-privacy-ready")==="false")&&css.opacity!==void 0&&css.opacity!==""&&(opacity*=Number(
css.opacity)||0),node!==el&&(css.overflowX&&css.overflowX!=="visible"||css.overflowY&&css.overflowY!=="visible")){const box=node.getBoundingClientRect();
css.overflowX&&css.overflowX!=="visible"&&(clipLeft=Math.max(clipLeft,box.left),clipRight=Math.min(clipRight,box.right)),css.overflowY&&css.
overflowY!=="visible"&&(clipTop=Math.max(clipTop,box.top),clipBottom=Math.min(clipBottom,box.bottom))}}if(!visible||clipRight<=clipLeft||clipBottom<=
clipTop||opacity<=.001)continue;const sx=el.offsetWidth?rect.width/el.offsetWidth:1,sy=el.offsetHeight?rect.height/el.offsetHeight:1;let left=rect.
left,top=rect.top,width=rect.width,height=rect.height;if(record.multiline){const pL=parseFloat(typography.css.paddingLeft)||0,pR=parseFloat(
typography.css.paddingRight)||0,pT=parseFloat(typography.css.paddingTop)||0;left+=pL*sx,top+=(pT-(el.scrollTop||0))*sy,width=Math.max(1,width-
(pL+pR)*sx),height=Math.max(height,(el.scrollHeight||rect.height)*sy)}labels.push({slot:record.slot,text:record.text,left,top,width,height,clipLeft,
clipTop,clipWidth:clipRight-clipLeft,clipHeight:clipBottom-clipTop,fontFamily:typography.fontFamily,fontSize:typography.fontSize*sy,fontWeight:typography.
fontWeight,fontStyle:typography.fontStyle,lineHeight:typography.lineHeight*sy,letterSpacing:typography.letterSpacing*sx,wordSpacing:typography.
wordSpacing*sx,color:typography.color,direction:typography.direction,textAlign:typography.textAlign,opacity,multiline:record.multiline,arrow:protectedArrow(
el)})}const announcement=isOpen&&suggestions[selectedIndex]?suggestions[selectedIndex]:"",payload=JSON.stringify([protectedRevision,labels,announcement]);
if(payload!==lastProtectedPaint){privateDisplayHasLabels=labels.length>0,pendingProtectedSlots=new Set(labels.map(label=>label.slot)),privateDisplayHasLabels||
(privateDisplayFrame.style.visibility="hidden");try{const serial=++protectedPaintSerial;privateDisplayPort.postMessage({kind:"paint",revision:protectedRevision,
serial,labels,announcement}),lastProtectedPaint=payload}catch{privateDisplayReady=!1,hideProtectedDisplayImmediately()}}}function ensurePopup(){
if(popupEl&&hostEl&&hostEl.isConnected)return!0;const mountRoot=document.documentElement||document.body;if(!mountRoot)return!1;resetProtectedDisplay(),
hostEl=document.createElement("div"),hostEl.id=HOST_ID,hostEl.style.cssText="position: fixed !important;top: 0 !important;left: 0 !important\
;width: 0 !important;height: 0 !important;overflow: visible !important;z-index: 2147483647 !important;pointer-events: none !important;margin\
: 0 !important;padding: 0 !important;border: 0 !important;",mountRoot.appendChild(hostEl),shadowRoot=hostEl.attachShadow({mode:"open"}),shadowRoot.
textContent="";const style=document.createElement("style");style.textContent=`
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
    `,mirrorEl=document.createElement("div"),mirrorEl.className="t9-mirror",mirrorEl.style.cssText="position:fixed;top:-9999px;left:-9999px;\
visibility:hidden;pointer-events:none;overflow:hidden;border-style:solid;",mirrorEl.setAttribute("aria-hidden","true"),typeof document.createTextNode==
"function"&&(mirrorTextNode=document.createTextNode(""),mirrorEl.appendChild(mirrorTextNode)),mirrorMarkerEl=document.createElement("span"),
mirrorEl.appendChild(mirrorMarkerEl),popupEl=document.createElement("div"),popupEl.className="t9-popup",popupEl.setAttribute("role","listbox"),
popupEl.setAttribute("aria-label","Т9 подсказки"),popupEl.setAttribute("data-t9-privacy-ready","false"),popupEl.setAttribute("data\
-theme",settings.theme),popupEl.setAttribute("data-placement","bottom");const mainEl=document.createElement("div");mainEl.className="t9-main",
listEl=document.createElement("ul"),listEl.className="t9-list",emojiOnlyLabelEl=document.createElement("div"),emojiOnlyLabelEl.className="t9\
-emoji-only",emojiOnlyLabelEl.hidden=!0,emojiBtnEl=document.createElement("button"),emojiBtnEl.type="button",emojiBtnEl.className="t9-emoji-\
btn",emojiBtnEl.hidden=!0,emojiBtnEl.title="Вставить эмодзи (Alt+E)";const emojiCharSpan=document.createElement("span");emojiCharSpan.
className="t9-emoji-char";const emojiKeySpan=document.createElement("span");emojiKeySpan.className="t9-emoji-key",emojiKeySpan.textContent="\
Alt+E",emojiBtnEl.appendChild(emojiCharSpan),emojiBtnEl.appendChild(emojiKeySpan),mainEl.appendChild(listEl),mainEl.appendChild(emojiOnlyLabelEl),
mainEl.appendChild(emojiBtnEl);const footerEl=document.createElement("div");footerEl.className="t9-footer",hintEl=document.createElement("sp\
an"),hintEl.textContent="↑↓ выбор · Tab ввод · Esc",latencyEl=document.createElement("span"),latencyEl.className="t9-latency",
footerEl.appendChild(hintEl),footerEl.appendChild(latencyEl),popupEl.appendChild(mainEl),popupEl.appendChild(footerEl),toastEl=document.createElement(
"div"),toastEl.className="t9-toast",toastEl.setAttribute("aria-hidden","true"),toastEl.setAttribute("data-theme",settings.theme);const toastDot=document.
createElement("span");toastDot.className="t9-toast-dot",toastTextEl=document.createElement("span"),toastUndoBtnEl=document.createElement("bu\
tton"),toastUndoBtnEl.type="button",toastUndoBtnEl.className="t9-toast-undo",toastUndoBtnEl.textContent="Отменить",toastUndoBtnEl.title=
"Отменить автозамену (Backspace)",toastUndoBtnEl.hidden=!0,toastNeverBtnEl=document.createElement("button"),toastNeverBtnEl.
type="button",toastNeverBtnEl.className="t9-toast-never",toastNeverBtnEl.textContent="Не исправлять",toastNeverBtnEl.title="Отме\
нить и больше не автоисправлять это слово",toastNeverBtnEl.hidden=!0,toastEl.appendChild(toastDot),toastEl.
appendChild(toastTextEl),toastEl.appendChild(toastUndoBtnEl),toastEl.appendChild(toastNeverBtnEl),selToolbarEl=document.createElement("div"),
selToolbarEl.className="t9-sel-toolbar",selToolbarEl.setAttribute("role","toolbar"),selToolbarEl.setAttribute("aria-label","Действия Т9 с вы\
делением"),selToolbarEl.setAttribute("aria-hidden","true"),selToolbarEl.setAttribute("data-theme",settings.theme);const selActions=[
{action:"fix",label:"Исправить",title:"Исправить опечатки и раскладку в выделении"},{action:"p\
unctuation",label:"Пунктуация",title:"Предложить знаки препинания и типографику для выделенного текста"},
{action:"layout",label:"Раскладка",title:"Перевести раскладку EN ↔ RU"},{action:"translit",label:"Транслит",
title:"Перевести транслит в кириллицу (privet → привет)"},{action:"case",label:"Регистр",title:"Пе\
реключить регистр (Строчный / ЗАГЛАВНЫЙ / С заглавной)"}];for(let i=0;i<selActions.length;i+=1){const btn=document.
createElement("button");btn.type="button",btn.className="t9-sel-btn",btn.dataset.action=selActions[i].action,privateAction.set(btn,selActions[i].
action),btn.textContent=selActions[i].label,btn.title=selActions[i].title,selToolbarEl.appendChild(btn)}punctPreviewEl=document.createElement(
"div"),punctPreviewEl.className="t9-punct-preview",punctPreviewEl.setAttribute("role","dialog"),punctPreviewEl.setAttribute("aria-label","Пр\
едложенная пунктуация"),punctPreviewEl.setAttribute("aria-hidden","true"),punctPreviewEl.setAttribute("data-theme",settings.
theme),punctPreviewTitleEl=document.createElement("div"),punctPreviewTitleEl.className="t9-punct-title",punctPreviewTitleEl.textContent="Пун\
ктуация",punctPreviewTextEl=document.createElement("div"),punctPreviewTextEl.className="t9-punct-text",punctPreviewListEl=document.createElement(
"div"),punctPreviewListEl.className="t9-punct-list",punctPreviewTextEl.addEventListener("scroll",paintProtectedDisplay),punctPreviewListEl.addEventListener(
"scroll",paintProtectedDisplay);const punctActionsEl=document.createElement("div");punctActionsEl.className="t9-punct-actions";const punctAcceptBtn=document.
createElement("button");punctAcceptBtn.type="button",punctAcceptBtn.className="t9-punct-btn",punctAcceptBtn.dataset.previewAction="accept",privateAction.
set(punctAcceptBtn,"accept"),punctAcceptBtn.textContent="Применить";const punctDeclineBtn=document.createElement("button");punctDeclineBtn.
type="button",punctDeclineBtn.className="t9-punct-btn",punctDeclineBtn.dataset.previewAction="decline",privateAction.set(punctDeclineBtn,"de\
cline"),punctDeclineBtn.textContent="Отклонить",punctActionsEl.appendChild(punctAcceptBtn),punctActionsEl.appendChild(punctDeclineBtn),
punctPreviewEl.appendChild(punctPreviewTitleEl),punctPreviewEl.appendChild(punctPreviewTextEl),punctPreviewEl.appendChild(punctPreviewListEl),
punctPreviewEl.appendChild(punctActionsEl),shadowRoot.appendChild(style);const mirrorHost=document.createElement("div");return mirrorHost.setAttribute(
"aria-hidden","true"),mirrorHost.attachShadow({mode:"closed"}).appendChild(mirrorEl),shadowRoot.appendChild(mirrorHost),shadowRoot.appendChild(
popupEl),shadowRoot.appendChild(toastEl),shadowRoot.appendChild(selToolbarEl),shadowRoot.appendChild(punctPreviewEl),mountProtectedDisplay(),
selToolbarEl.addEventListener("mousedown",event=>{event.preventDefault()}),selToolbarEl.addEventListener("click",event=>{if(event.isTrusted===
!1)return;const target=event.target,btn=target&&typeof target.closest=="function"?target.closest(".t9-sel-btn"):null,action=privateAction.get(
btn);action&&(event.preventDefault(),event.stopPropagation(),runSelectionToolbarAction(action))}),punctPreviewEl.addEventListener("mousedown",
event=>{event.preventDefault()}),punctPreviewEl.addEventListener("click",event=>{if(event.isTrusted===!1)return;const target=event.target,btn=target&&
typeof target.closest=="function"?target.closest(".t9-punct-btn"):null,action=privateAction.get(btn);action&&(event.preventDefault(),event.stopPropagation(),
runPunctuationPreviewAction(action))}),toastEl.addEventListener("mousedown",event=>{event.preventDefault()}),toastEl.addEventListener("mouse\
enter",()=>{toastHovered=!0,toastTimer&&(clearTimeout(toastTimer),toastTimer=null)}),toastEl.addEventListener("mouseleave",()=>{toastHovered=
!1,toastEl&&toastEl.classList.contains("is-visible")&&(toastTimer&&clearTimeout(toastTimer),toastTimer=setTimeout(()=>{toastTimer=null,toastEl&&
!toastHovered&&hideAutocorrectToast(!0)},900))}),toastUndoBtnEl.addEventListener("click",event=>{if(event.isTrusted===!1)return;if(event.preventDefault(),
event.stopPropagation(),!lastAutocorrect||!lastAutocorrect.el){hideAutocorrectToast(!0);return}const undoTarget={kind:lastAutocorrect.kind,el:lastAutocorrect.
el};tryUndoLastAutocorrect(undoTarget,{fromToastClick:!0})||hideAutocorrectToast(!0)}),toastNeverBtnEl.addEventListener("click",event=>{if(event.
isTrusted===!1)return;if(event.preventDefault(),event.stopPropagation(),!lastAutocorrect||!lastAutocorrect.el){hideAutocorrectToast(!0);return}
const originalWord=lastAutocorrect.originalWord,replacedWord=lastAutocorrect.replacedWord,undoTarget={kind:lastAutocorrect.kind,el:lastAutocorrect.
el};tryUndoLastAutocorrect(undoTarget,{fromToastClick:!0,skipAdaptiveToast:!0}),sendBackgroundMessage({type:"T9_SUPPRESS_AUTOCORRECT",original:originalWord,
replaced:replacedWord||"*",mode:"word",source:"toast"},res=>{res&&res.temporary&&showStatusToast(`«${originalWord}» не исправляется в этом \
приватном окне`,1400)}),showStatusToast(`«${originalWord}» больше не автоисправляется`,1400)}),popupEl.
addEventListener("mousedown",event=>{event.preventDefault()}),popupEl.addEventListener("click",event=>{if(event.isTrusted===!1)return;const target=event.
target,ignoreBtn=target&&typeof target.closest=="function"?target.closest(".t9-item-ignore"):null;if(ignoreBtn){event.preventDefault(),event.
stopPropagation();const ignoreIdx=privateRowIndex.get(ignoreBtn);Number.isInteger(ignoreIdx)&&ignoreIdx>=0&&ignoreIdx<suggestions.length&&ignoreSuggestionAtIndex(
ignoreIdx);return}const emojiBtn=target&&typeof target.closest=="function"?target.closest(".t9-emoji-btn"):null;if(emojiBtn&&emojiBtn===emojiBtnEl){
applyEmojiSuggestion();return}const item=target&&typeof target.closest=="function"?target.closest(".t9-item"):null;if(!item)return;const idx=privateRowIndex.
get(item);Number.isInteger(idx)&&idx>=0&&idx<suggestions.length&&applySuggestion(idx)}),listEl.addEventListener("mousemove",event=>{if(event.
isTrusted===!1)return;const target=event.target,item=target&&typeof target.closest=="function"?target.closest(".t9-item"):null;if(!item)return;
const idx=privateRowIndex.get(item);Number.isInteger(idx)&&idx!==selectedIndex&&idx>=0&&idx<suggestions.length&&(selectedIndex=idx,updateSelectionClasses())}),
!0}function updateSelectionClasses(){if(!listEl)return;const items=listEl.children||listEl.childNodes||[];protectedSelectionIndex!==selectedIndex&&
(protectedSelectionIndex=selectedIndex,markProtectedRevision());const isGhostMulti=settings.popupLayout==="ghost"&&items.length>1;for(let i=0;i<
items.length;i+=1){const active=i===selectedIndex;items[i].classList.toggle("is-active",active),items[i].setAttribute("aria-selected",active?
"true":"false");const badge=typeof items[i].querySelector=="function"?items[i].querySelector(".t9-badge"):null;if(badge&&badge.dataset&&typeof badge.
dataset.baseText=="string"){const baseText=badge.dataset.baseText;isGhostMulti&&active&&i>0?(badge.textContent=`${i+1}/${items.length}${baseText?
" · "+baseText:""}`,badge.hidden=!1):(badge.textContent=baseText,badge.hidden=badge.dataset.baseHidden==="1")}}settings.popupLayout==="ghos\
t"&&isOpen&&activeTarget?positionPopup(activeTarget,null):paintProtectedDisplay()}function getEmojiForWord(word){if(!settings.emojiSuggestions||
!word)return null;const lower=String(word).trim().toLowerCase();if(!lower)return null;if(Object.prototype.hasOwnProperty.call(EMOJI_MAP,lower))
return EMOJI_MAP[lower];const norm=lower.replace(/ё/g,"е");return Object.prototype.hasOwnProperty.call(EMOJI_MAP,norm)?EMOJI_MAP[norm]:null}
function getAcceptKeyLabel(){return settings.acceptKey==="both"?"Tab / Enter":settings.acceptKey==="enter"?"Enter":settings.acceptKey==="tab"?
"Tab":settings.digitSelectionMode!=="off"?"1–5":"Клик"}function renderSuggestions(prefix,timingText){if(!ensurePopup())return;applyThemeAttributes();
const hasAutocorrect=!!currentAutocorrect,hasWords=suggestions.length>0,acceptLabel=getAcceptKeyLabel(),showKeyHints=settings.showKeyHints!==
!1,digitMode=settings.digitSelectionMode||"alt_digits",maxDigitShortcuts=Math.min(settings.maxSuggestions||5,8),bareDigitsActive=digitMode===
"digits"&&currentMode!=="next"&&currentMode!=="calc",showNums=showKeyHints&&(digitMode==="alt_digits"||bareDigitsActive),nextRenderKey=[suggestions.
join(""),prefix,currentMode,currentEmoji||"",currentAutocorrect?`${currentAutocorrect.word}:${currentAutocorrect.reason}`:"",currentTranslitWord||
"",currentMidWordFix?`${currentMidWordFix.word}:${currentMidWordFix.reason}`:"",showKeyHints?"1":"0",digitMode,bareDigitsActive?"1":"0",maxDigitShortcuts,
acceptLabel,settings.snippetTriggerMode||"space",timingText?"1":"0"].join(""),renderedItems=listEl?listEl.children||listEl.childNodes:null;
if(nextRenderKey===lastRenderedKey&&renderedItems&&renderedItems.length===suggestions.length){updateSelectionClasses(),latencyEl&&(latencyEl.
textContent=timingText||"");return}lastRenderedKey=nextRenderKey,protectedSelectionIndex=selectedIndex,clearProtectedLabelsWithin(listEl),listEl.
textContent="",listEl.hidden=!hasWords,listEl.style.display=hasWords?"flex":"none",emojiOnlyLabelEl&&(!hasWords&&currentEmoji?(emojiOnlyLabelEl.
hidden=!1,setProtectedText(emojiOnlyLabelEl,`Эмодзи для «${prefix}»`)):(emojiOnlyLabelEl.hidden=!0,clearProtectedLabelsWithin(emojiOnlyLabelEl))),
emojiBtnEl&&(currentEmoji?(emojiBtnEl.hidden=!1,emojiBtnEl.children[0].textContent=currentEmoji,emojiBtnEl.children[1]&&(emojiBtnEl.children[1].
hidden=!showKeyHints),emojiBtnEl.title=`Вставить ${currentEmoji} (Alt+E)`):emojiBtnEl.hidden=!0);for(let i=0;i<suggestions.length;i+=
1){const word=suggestions[i],isAutocorrectRow=hasAutocorrect&&i===0,isMidWordFixRow=!isAutocorrectRow&&i===0&&!!(currentMidWordFix&&word===currentMidWordFix.
word),li=document.createElement("li");li.className="t9-item",(isAutocorrectRow||isMidWordFixRow)&&li.classList.add("is-autocorrect"),i===selectedIndex&&
li.classList.add("is-active"),li.dataset.index=String(i),privateRowIndex.set(li,i),li.setAttribute("role","option"),li.setAttribute("aria-la\
bel",`Подсказка ${i+1} из ${suggestions.length}`),li.setAttribute("aria-selected",i===selectedIndex?"true":"false");const leftWrap=document.
createElement("span");leftWrap.className="t9-item-left";const numSpan=document.createElement("span");numSpan.className="t9-num",showNums&&i<
maxDigitShortcuts?(numSpan.hidden=!1,numSpan.textContent=digitMode==="alt_digits"?`⌥${i+1}`:String(i+1)):numSpan.hidden=!0;const wordSpan=document.
createElement("span");if(wordSpan.className="t9-word",isAutocorrectRow){const autoSpan=document.createElement("span");autoSpan.className="t9\
-autocorrect-word",setProtectedText(autoSpan,word),wordSpan.appendChild(autoSpan)}else if(isMidWordFixRow){const autoSpan=document.createElement(
"span");autoSpan.className="t9-autocorrect-word",setProtectedText(autoSpan,word),wordSpan.appendChild(autoSpan)}else if(prefix&&word.toLowerCase().
startsWith(prefix.toLowerCase())){const prefixSpan=document.createElement("span");prefixSpan.className="t9-prefix",setProtectedText(prefixSpan,
word.slice(0,prefix.length));const restText=word.slice(prefix.length),tailSpaceIdx=restText.indexOf(" ");if(tailSpaceIdx>0){const restSpan=document.
createElement("span");restSpan.className="t9-rest",setProtectedText(restSpan,restText.slice(0,tailSpaceIdx));const tailSpan=document.createElement(
"span");tailSpan.className="t9-rest-tail",setProtectedText(tailSpan,restText.slice(tailSpaceIdx)),wordSpan.appendChild(prefixSpan),wordSpan.
appendChild(restSpan),wordSpan.appendChild(tailSpan)}else{const restSpan=document.createElement("span");restSpan.className="t9-rest",setProtectedText(
restSpan,restText),wordSpan.appendChild(prefixSpan),wordSpan.appendChild(restSpan)}}else if(prefix&&currentMode==="prefix"){const replaceSpan=document.
createElement("span");replaceSpan.className="t9-replace-word",setProtectedText(replaceSpan,word),wordSpan.appendChild(replaceSpan)}else if(!prefix&&
word.indexOf(" ")>0){const tailSpaceIdx=word.indexOf(" "),headSpan=document.createElement("span");headSpan.className="t9-rest",setProtectedText(
headSpan,word.slice(0,tailSpaceIdx));const tailSpan=document.createElement("span");tailSpan.className="t9-rest-tail",setProtectedText(tailSpan,
word.slice(tailSpaceIdx)),wordSpan.appendChild(headSpan),wordSpan.appendChild(tailSpan)}else setProtectedText(wordSpan,word);leftWrap.appendChild(
numSpan),leftWrap.appendChild(wordSpan);const rightWrap=document.createElement("span");rightWrap.className="t9-item-right";const badge=document.
createElement("span");if(badge.className="t9-badge",currentMode==="calc"?badge.textContent=i===0?`= ответ · ${acceptLabel}`:`с выраж. \
· ${acceptLabel}`:isAutocorrectRow?currentAutocorrectReason==="snippet"?badge.textContent=settings.snippetTriggerMode==="tab"?"сниппет · Ta\
b":"сниппет · Space":currentAutocorrectReason==="layout"?badge.textContent="раскл. · Space":currentAutocorrectReason==="yo"?badge.
textContent="ё · Space":currentAutocorrectReason==="context"?badge.textContent="контекст · Space":badge.textContent="авто · Space":
isMidWordFixRow?badge.textContent=`исправить · ${acceptLabel}`:!isAutocorrectRow&&!isMidWordFixRow&&currentMode!=="calc"&&!!(currentTranslitWord&&
word===currentTranslitWord)?badge.textContent=`транслит · ${acceptLabel}`:showKeyHints?settings.popupLayout==="ghost"&&word.indexOf(
" ")>0?badge.textContent=`${acceptLabel} · Ctrl+→`:currentMode==="next"?badge.textContent=`далее · ${acceptLabel}`:badge.textContent=
acceptLabel:(badge.textContent=currentMode==="next"?"далее":"",badge.hidden=currentMode!=="next"),badge.dataset.baseText=badge.textContent,
badge.dataset.baseHidden=badge.hidden?"1":"0",settings.popupLayout==="ghost"&&suggestions.length>1&&i===selectedIndex&&i>0){const baseText=badge.
textContent;badge.textContent=`${i+1}/${suggestions.length}${baseText?" · "+baseText:""}`,badge.hidden=!1}if(rightWrap.appendChild(badge),currentMode!==
"calc"&&!(isAutocorrectRow&&currentAutocorrectReason==="snippet")){const ignoreBtn=document.createElement("button");ignoreBtn.type="button",
ignoreBtn.className="t9-item-ignore",ignoreBtn.dataset.index=String(i),privateRowIndex.set(ignoreBtn,i),ignoreBtn.textContent="×",ignoreBtn.
title="Скрыть слово навсегда (в игнор) · Shift+Del",ignoreBtn.setAttribute("aria-label","Скрыть подсказку"),
rightWrap.appendChild(ignoreBtn)}li.appendChild(leftWrap),li.appendChild(rightWrap),listEl.appendChild(li)}lastRenderedPrefix=prefix||"";const footerEl=popupEl.
querySelector(".t9-footer");if(footerEl&&(footerEl.hidden=!showKeyHints&&!timingText),hintEl)if(!showKeyHints)hintEl.textContent="";else{const digitLabel=digitMode===
"alt_digits"?`Alt+1–${maxDigitShortcuts}`:bareDigitsActive?`1–${maxDigitShortcuts}`:"",quickKeys=digitLabel?`${acceptLabel} / ${digitLabel}`:
acceptLabel;!hasWords&&currentEmoji?hintEl.textContent="Клик или Alt+E · Esc":hasAutocorrect?hintEl.textContent=`Space авто · ${quickKeys}\
 · Esc`:currentMode==="calc"?hintEl.textContent=`↑↓ · ${quickKeys} · Esc`:currentMode==="next"?hintEl.textContent=`Далее · ${quickKeys}\
 · Esc`:hintEl.textContent=`↑↓ · ${quickKeys} · Esc`}latencyEl&&(latencyEl.textContent=timingText||"")}function getInputCaretRect(el,fieldRect,caretOffsetOverride){
if(!mirrorEl||typeof window.getComputedStyle!="function")return fieldRect;const w=el.offsetWidth||fieldRect.width,h=el.offsetHeight||fieldRect.
height,sx=fieldRect.width/w||1,sy=fieldRect.height/h||1,tag=(el.tagName||"").toUpperCase(),isTextarea=tag==="TEXTAREA";if(!mirrorStyleCache||
mirrorStyleCache.el!==el||mirrorStyleCache.width!==w||mirrorStyleCache.clientWidth!==el.clientWidth||mirrorStyleCache.height!==h||mirrorStyleCache.
tag!==tag){const computed=window.getComputedStyle(el);for(let i=0;i<MIRROR_STYLE_PROPS.length;i+=1){const prop=MIRROR_STYLE_PROPS[i];mirrorEl.
style[prop]=computed[prop]||""}mirrorEl.style.boxSizing="border-box";const borders=(parseFloat(computed.borderLeftWidth)||0)+(parseFloat(computed.
borderRightWidth)||0);mirrorEl.style.width=`${el.clientWidth?el.clientWidth+borders:w}px`,mirrorEl.style.height=isTextarea?"auto":`${h}px`,mirrorEl.
style.whiteSpace=isTextarea?computed.whiteSpace||"pre-wrap":"pre",mirrorEl.style.overflowWrap=isTextarea?computed.overflowWrap||"break-word":
"normal",mirrorEl.style.wordBreak=computed.wordBreak||"normal",mirrorStyleCache={el,width:w,clientWidth:el.clientWidth,height:h,tag,fontFamily:computed.
fontFamily||"",fontSize:computed.fontSize||"14px",fontWeight:computed.fontWeight||"400",fontStyle:computed.fontStyle||"normal",letterSpacing:computed.
letterSpacing||"normal",lineHeight:computed.lineHeight||"normal",color:computed.color||"",paddingTopNum:parseFloat(computed.paddingTop)||0,paddingBottomNum:parseFloat(
computed.paddingBottom)||0,borderTopNum:parseFloat(computed.borderTopWidth)||0,borderBottomNum:parseFloat(computed.borderBottomWidth)||0,lineHeightNum:parseFloat(
computed.lineHeight)||(parseFloat(computed.fontSize)||14)*1.25}}const rawPos=typeof caretOffsetOverride=="number"&&Number.isFinite(caretOffsetOverride)?
caretOffsetOverride:typeof el.selectionStart=="number"?el.selectionStart:0,val=el.value||"",caretPos=Math.max(0,Math.min(val.length,rawPos));
if(mirrorTextNode&&mirrorMarkerEl&&mirrorMarkerEl.parentNode===mirrorEl)mirrorTextNode.nodeValue=val.slice(0,caretPos),mirrorMarkerEl.textContent=
"​";else{mirrorEl.textContent=val.slice(0,caretPos);const marker=document.createElement("span");marker.textContent="​",mirrorEl.appendChild(
marker),mirrorMarkerEl=marker}let lineH,rawX,mirrorY;try{lineH=(mirrorMarkerEl.offsetHeight||mirrorStyleCache.lineHeightNum)*sy,rawX=fieldRect.
left+((mirrorMarkerEl.offsetLeft||0)-(el.scrollLeft||0))*sx,mirrorY=(mirrorMarkerEl.offsetTop||0)-(el.scrollTop||0)}finally{clearMirrorText()}
let rawY;if(isTextarea)rawY=fieldRect.top+mirrorY*sy;else{const contentTop=fieldRect.top+(mirrorStyleCache.borderTopNum+mirrorStyleCache.paddingTopNum)*
sy,contentBottom=fieldRect.bottom-(mirrorStyleCache.borderBottomNum+mirrorStyleCache.paddingBottomNum)*sy,contentH=Math.max(lineH,contentBottom-
contentTop);rawY=contentTop+(contentH-lineH)/2}return{left:rawX,right:rawX,top:rawY,bottom:rawY+lineH,width:0,height:lineH}}function getContentEditableCaretRect(root,fieldRect,wordRange){
const isNonZeroRect=r=>!!(r&&(r.height>0||r.top>0||r.left>0)),sel=getSelectionForNode(root);if(sel&&sel.rangeCount>0){const rawRange=editorRange(
root,sel);if(typeof root.contains!="function"||root.contains(rawRange.startContainer)){const range=rawRange.cloneRange();range.collapse(!0);
const clientRects=range.getClientRects?range.getClientRects():null;if(clientRects&&clientRects.length>0&&isNonZeroRect(clientRects[0]))return clientRects[0];
const bounding=range.getBoundingClientRect?range.getBoundingClientRect():null;if(isNonZeroRect(bounding))return bounding;if(rawRange.startContainer&&
rawRange.startContainer.nodeType===3&&rawRange.startOffset>0&&typeof document.createRange=="function")try{const probeRange=document.createRange();
probeRange.setStart(rawRange.startContainer,rawRange.startOffset-1),probeRange.setEnd(rawRange.startContainer,rawRange.startOffset);const probeRects=probeRange.
getClientRects?probeRange.getClientRects():null,probeRect=probeRects&&probeRects.length>0?probeRects[probeRects.length-1]:probeRange.getBoundingClientRect?
probeRange.getBoundingClientRect():null;if(isNonZeroRect(probeRect))return{left:probeRect.right,right:probeRect.right,top:probeRect.top,bottom:probeRect.
bottom,width:0,height:probeRect.height}}catch{}}}if(wordRange&&typeof wordRange.getClientRects=="function"){const wRects=wordRange.getClientRects();
if(wRects&&wRects.length>0){const last=wRects[wRects.length-1];if(isNonZeroRect(last))return{left:last.right,right:last.right,top:last.top,bottom:last.
bottom,width:0,height:last.height}}}if(wordRange&&typeof wordRange.getBoundingClientRect=="function"){const wBound=wordRange.getBoundingClientRect();
if(isNonZeroRect(wBound))return{left:wBound.right,right:wBound.right,top:wBound.top,bottom:wBound.bottom,width:0,height:wBound.height}}return fieldRect}
function getCaretRectForTarget(target,fieldRect,wordRange){return target.kind==="input"?getInputCaretRect(target.el,fieldRect):getContentEditableCaretRect(
target.el,fieldRect,wordRange)}function syncGhostTypography(target){if(!popupEl||!target||!target.el)return;let styleEl=target.el;if(target.
kind==="contenteditable"){const sel=getSelectionForNode(target.el);if(sel&&sel.rangeCount>0){const sc=sel.getRangeAt(0).startContainer,caretEl=sc&&
sc.nodeType===3?sc.parentElement:sc;caretEl&&caretEl.nodeType===1&&(caretEl===target.el||typeof target.el.contains=="function"&&target.el.contains(
caretEl))&&(styleEl=caretEl)}}let src=styleEl===target.el&&mirrorStyleCache&&mirrorStyleCache.el===target.el?mirrorStyleCache:null;if(!src&&
typeof window.getComputedStyle=="function"){const c=window.getComputedStyle(styleEl);c&&(src={fontFamily:c.fontFamily||"",fontSize:c.fontSize||
"14px",fontWeight:c.fontWeight||"400",fontStyle:c.fontStyle||"normal",letterSpacing:c.letterSpacing||"normal",lineHeight:c.lineHeight||"1.35",
color:c.color||""})}src&&(src.fontFamily&&popupEl.style.setProperty("--t9-ghost-font",src.fontFamily),src.fontSize&&popupEl.style.setProperty(
"--t9-ghost-size",src.fontSize),popupEl.style.setProperty("--t9-ghost-weight",src.fontWeight||"400"),popupEl.style.setProperty("--t9-ghost-s\
tyle",src.fontStyle||"normal"),popupEl.style.setProperty("--t9-ghost-spacing",src.letterSpacing||"normal"),popupEl.style.setProperty("--t9-g\
host-lh",src.lineHeight||"1.35"),src.color?popupEl.style.setProperty("--t9-ghost-color",src.color):typeof popupEl.style.removeProperty=="fun\
ction"&&popupEl.style.removeProperty("--t9-ghost-color"))}function hasTextAfterCaretOnLine(target){if(!target||!target.el)return!1;if(target.
kind==="input"){const pos=typeof target.el.selectionStart=="number"?target.el.selectionStart:0,after=(target.el.value||"").slice(pos),nlIdx=after.
indexOf(`
`);return(nlIdx!==-1?after.slice(0,nlIdx):after).trim().length>0}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||!sel.
isCollapsed)return!1;const caretRange=editorRange(target.el,sel),sc=caretRange.startContainer;if(sc&&sc.nodeType===3){const textAfter=(sc.data||
"").slice(caretRange.startOffset),nlIdx=textAfter.indexOf(`
`);if((nlIdx!==-1?textAfter.slice(0,nlIdx):textAfter).replace(/[\u200B-\u200D\uFEFF]/g,"").trim().length>0)return!0;if(nlIdx===-1){const nextText=findNextTextNodeInBlock(
sc,target.el);if(nextText&&nextText.data&&nextText.data.replace(/[\u200B-\u200D\uFEFF]/g,"").trim().length>0)return!0}}return!1}function ghostParent(el){
return el.assignedSlot||el.parentElement||el.getRootNode?.().host}function ghostVisible(el){return el&&el.isConnected!==!1&&(!el.checkVisibility||
el.checkVisibility({checkOpacity:!0,checkVisibilityCSS:!0,contentVisibilityAuto:!0}))}function ghostRoom(el,field,caret){if(document.hidden||
!ghostVisible(el)||caret===field||!caret.height)return-1;const vv=window.visualViewport;let left=vv?.offsetLeft||0,top=vv?.offsetTop||0,right=left+
(vv?.width||window.innerWidth),bottom=top+(vv?.height||window.innerHeight);const focus=el.isContentEditable&&getSelectionForNode(el)?.focusNode,
start=focus&&el.contains(focus)?focus.nodeType===3?focus.parentElement:focus:el;for(let node=start;node&&node!==document.documentElement;node=
ghostParent(node)){if(node.clientWidth==null||node.clientHeight==null)continue;const style=node===el?null:window.getComputedStyle(node),clipX=!style||
style.overflowX!=="visible",clipY=!style||style.overflowY!=="visible";if(!clipX&&!clipY)continue;const box=node===el?field:node.getBoundingClientRect(),
sx=node.offsetWidth?box.width/node.offsetWidth:1,sy=node.offsetHeight?box.height/node.offsetHeight:1,x=box.left+(node.clientLeft||0)*sx,y=box.
top+(node.clientTop||0)*sy;clipX&&(left=Math.max(left,x),right=Math.min(right,x+node.clientWidth*sx)),clipY&&(top=Math.max(top,y),bottom=Math.
min(bottom,y+node.clientHeight*sy))}return caret.left<left-1||caret.left>=right||caret.top<top-1||caret.bottom>bottom+1?-1:right-caret.left}
function ghostStillVisible(target){if(!isOpen||!ghostVisible(popupEl)||!popupEl.classList.contains("is-open"))return!1;const field=target.el.
getBoundingClientRect(),caret=getCaretRectForTarget(target,field,null),room=ghostRoom(target.el,field,caret);if(room<0)return!1;const inline=popupEl.
getAttribute("data-ghost-mode")==="inline";if(inline&&room<44)return!1;const word=popupEl.querySelector(".is-active .t9-word");if(suggestions.
length&&!word&&!popupEl.querySelector(".t9-word"))return!1;if(word){const box=word.getBoundingClientRect();if(!ghostVisible(word)||!box.width||
!box.height||inline&&(Math.abs(box.left-caret.left)>3||Math.abs(box.top+box.height/2-caret.top-caret.height/2)>3))return!1}return!0}const MIN_LONG_GHOST_CHARS=4;
function setProtectedAltExpanded(expanded){const apply=value=>{protectedAltExpanded!==value&&(protectedAltExpanded=value,isOpen&&activeTarget&&
(markProtectedRevision(),positionPopup(activeTarget,null)))};if(expanded){if(protectedAltExpanded||protectedAltTimer||!isOpen||!activeTarget||
suggestions.length<2||settings.popupLayout!=="ghost"||settings.digitSelectionMode!=="alt_digits")return;protectedAltTimer=setTimeout(()=>{protectedAltTimer=
null,isOpen&&activeTarget&&settings.popupLayout==="ghost"&&apply(!0)},60)}else clearTimeout(protectedAltTimer),protectedAltTimer=null,apply(
!1)}function positionPopup(target,wordRange){if(!popupEl||!target||!target.el)return;if(!privateDisplayFrame){hidePopup(!0,!0);return}const vv=window.
visualViewport,viewportW=vv&&vv.width>0?Math.min(window.innerWidth,vv.width):window.innerWidth,viewportH=vv&&vv.height>0?Math.min(window.innerHeight,
vv.height):window.innerHeight,fieldRect=target.el.getBoundingClientRect();if(fieldRect.width===0&&fieldRect.height===0||fieldRect.bottom<(vv?.
offsetTop||0)||fieldRect.top>viewportH+(vv?.offsetTop||0)){hidePopup(!0);return}const caretRect=getCaretRectForTarget(target,fieldRect,wordRange),
margin=10;let gap=6;const wasOpen=popupEl.classList.contains("is-open");if(popupEl.setAttribute("data-layout",protectedAltExpanded?"horizont\
al":settings.popupLayout),settings.popupLayout==="ghost"&&!protectedAltExpanded){const activeWord=suggestions[selectedIndex]||"",isAutoRow=selectedIndex===
0&&!!currentAutocorrect,isNonPrefixReplacement=currentMode==="prefix"&&!!lastRenderedPrefix&&!activeWord.toLowerCase().startsWith(lastRenderedPrefix.
toLowerCase()),isPrefixTail=!!lastRenderedPrefix&&activeWord.toLowerCase().startsWith(lastRenderedPrefix.toLowerCase())&&activeWord.length>lastRenderedPrefix.
length,isNextMode=currentMode==="next"&&activeWord.length>0,roomRight=ghostRoom(target.el,fieldRect,caretRect);if(roomRight<0){hidePopup(!0);
return}watchGhostGeometry(target.el);const useInline=!isAutoRow&&!isNonPrefixReplacement&&currentMode!=="calc"&&!currentMidWordFix&&!currentIsMidWord&&
(isPrefixTail||isNextMode)&&!hasTextAfterCaretOnLine(target)&&roomRight>=44;if((settings.ghostDisplay==="inline"||settings.ghostDisplay==="l\
ong")&&(!useInline||settings.ghostDisplay==="long"&&countChars(activeWord.slice(isNextMode?0:lastRenderedPrefix.length))<MIN_LONG_GHOST_CHARS)){
hidePopup(!0,!0);return}if(useInline){popupEl.setAttribute("data-ghost-mode","inline"),syncGhostTypography(target);const scale=target.el.offsetHeight?
fieldRect.height/target.el.offsetHeight:1;popupEl.style.transformOrigin="top left",popupEl.style.transform=`scale(${scale})`;const width=Math.
floor(roomRight/scale);popupEl.setAttribute("data-narrow",String(width<120)),popupEl.style.maxWidth=`${width}px`,popupEl.setAttribute("data-\
placement","inline"),measureProtectedLabels();const lineHeight=popupEl.querySelector(".is-active .t9-word")?.offsetHeight*scale||caretRect.height;
popupEl.style.top=`${caretRect.top+(caretRect.height-lineHeight)/2}px`,popupEl.style.left=`${caretRect.left}px`,popupEl.classList.remove("is\
-measuring"),wasOpen||popupEl.offsetWidth,popupEl.classList.add("is-open"),paintProtectedDisplay();return}popupEl.setAttribute("data-ghost-m\
ode","chip"),gap=4}else stopWatchingGhostGeometry(),popupEl.removeAttribute("data-ghost-mode");popupEl.style.transform="",popupEl.style.transformOrigin=
"",popupEl.style.maxWidth=`${Math.max(180,viewportW-margin*2)}px`,measureProtectedLabels(),popupEl.classList.add("is-measuring");const popupRect=popupEl.
getBoundingClientRect(),popupWidth=popupRect.width||244,popupHeight=popupRect.height||140,spaceBelow=viewportH-caretRect.bottom-margin,spaceAbove=caretRect.
top-margin;let placement="bottom",top=caretRect.bottom+gap;settings.popupPlacement==="above"?(spaceAbove>=popupHeight+gap||spaceAbove>=spaceBelow)&&
(placement="top",top=caretRect.top-gap-popupHeight):popupHeight+gap>spaceBelow&&(spaceAbove>=popupHeight+gap||spaceAbove>spaceBelow)&&(placement=
"top",top=caretRect.top-gap-popupHeight);const maxTop=Math.max(margin,viewportH-popupHeight-margin);top=Math.min(Math.max(top,margin),maxTop);
let left=caretRect.left;const maxLeft=Math.max(margin,viewportW-popupWidth-margin);left=Math.min(Math.max(left,margin),maxLeft),popupEl.setAttribute(
"data-placement",placement),popupEl.style.top=`${Math.round(top)}px`,popupEl.style.left=`${Math.round(left)}px`,popupEl.classList.remove("is\
-measuring"),wasOpen||popupEl.offsetWidth,popupEl.classList.add("is-open"),paintProtectedDisplay()}function hideAutocorrectToast(immediate){
toastTimer&&(clearTimeout(toastTimer),toastTimer=null),toastHovered=!1,toastEl&&(clearProtectedLabelsWithin(toastEl),hideProtectedDisplayImmediately(),
immediate?(toastEl.style.transition="none",toastEl.classList.remove("is-visible","is-interactive"),toastEl.offsetWidth,toastEl.style.transition=
""):toastEl.classList.remove("is-visible","is-interactive"),paintProtectedDisplay())}function showStatusToast(text,durationMs){if(!ensurePopup()||
!toastEl||!toastTextEl)return;applyThemeAttributes(),setProtectedText(toastTextEl,text),measureProtectedLabels(),toastUndoBtnEl&&(toastUndoBtnEl.
hidden=!0),toastNeverBtnEl&&(toastNeverBtnEl.hidden=!0),toastEl.classList.remove("is-interactive");const top=14,left=Math.max(12,Math.round(
(window.innerWidth-260)/2));toastEl.style.transition="none",toastEl.classList.remove("is-visible"),toastEl.style.top=`${top}px`,toastEl.style.
left=`${left}px`,toastEl.offsetWidth,toastEl.style.transition="",toastEl.classList.add("is-visible"),paintProtectedDisplay(),toastTimer&&clearTimeout(
toastTimer),toastTimer=setTimeout(()=>{toastTimer=null,toastEl&&hideAutocorrectToast(!0)},durationMs||1400)}function showAutocorrectToast(target,originalWord,replacedWord,isSnippet,customLabel){
if(!settings.showAutocorrectToast||!ensurePopup()||!toastEl||!toastTextEl||!target||!target.el)return;applyThemeAttributes(),setProtectedText(
toastTextEl,`${customLabel||(isSnippet?"сниппет":"исправлено")}: ${originalWord} → ${replacedWord}`),measureProtectedLabels();
const canInteractiveUndo=!!lastAutocorrect,canSuppressWord=canInteractiveUndo&&!isSnippet&&!customLabel&&!!(lastAutocorrect&&!lastAutocorrect.
isSnippet&&!lastAutocorrect.isComma&&lastAutocorrect.originalWord);toastUndoBtnEl&&(toastUndoBtnEl.hidden=!canInteractiveUndo),toastNeverBtnEl&&
(toastNeverBtnEl.hidden=!canSuppressWord),toastEl.classList.toggle("is-interactive",canInteractiveUndo);const fieldRect=target.el.getBoundingClientRect(),
caretRect=getCaretRectForTarget(target,fieldRect,null),margin=10,gap=8;toastEl.style.transition="none",toastEl.classList.remove("is-visible");
const toastRect=toastEl.getBoundingClientRect(),toastW=toastRect.width||250,toastH=toastRect.height||26;let top=caretRect.top-gap-toastH;top<
margin&&(top=Math.min(caretRect.bottom+gap,Math.max(margin,window.innerHeight-toastH-margin)));const maxLeft=Math.max(margin,window.innerWidth-
toastW-margin),left=Math.min(Math.max(caretRect.left,margin),maxLeft);toastEl.style.top=`${Math.round(top)}px`,toastEl.style.left=`${Math.round(
left)}px`,toastEl.offsetWidth,toastEl.style.transition="",toastEl.classList.add("is-visible"),paintProtectedDisplay(),toastTimer&&clearTimeout(
toastTimer),toastTimer=setTimeout(()=>{toastTimer=null,toastEl&&!toastHovered&&hideAutocorrectToast(!0)},Math.min(Math.max(Number(settings.toastDurationMs)||
1200,500),3e3))}function hidePopup(immediate,keepCorrection=!1){stopWatchingGhostGeometry(),suggestionContext=null,suggestionTarget=null,popupDelayTimer&&
(clearTimeout(popupDelayTimer),popupDelayTimer=null),scrollRepositionRaf&&typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(scrollRepositionRaf),
scrollRepositionRaf=0,isOpen=!1,clearProtectedLabelsWithin(popupEl),listEl&&(listEl.textContent=""),clearMirrorText(),hideProtectedDisplayImmediately(),
lastRenderedKey="",lastRenderedPrefix="",protectedSelectionIndex=-1,protectedAltExpanded=!1,clearTimeout(protectedAltTimer),protectedAltTimer=
null,suggestions=[],suggestionSources=[],selectedIndex=0,currentMode="prefix",currentEmoji=null,keepCorrection||(currentAutocorrect=null,currentAutocorrectReason=
null),currentTranslitWord=null,currentMidWordFix=null,currentIsMidWord=!1,typeof markUsagePopupClosed=="function"&&markUsagePopupClosed(),popupEl&&
(immediate?(popupEl.style.transition="none",popupEl.classList.remove("is-open"),popupEl.offsetWidth,popupEl.style.transition=""):popupEl.classList.
remove("is-open")),paintProtectedDisplay()}function hidePunctuationPreview(){selPunctuationPreview=null,punctPreviewEl&&(clearProtectedLabelsWithin(
punctPreviewEl),punctPreviewListEl&&(punctPreviewListEl.textContent=""),hideProtectedDisplayImmediately(),punctPreviewEl.classList.remove("i\
s-open"),punctPreviewEl.setAttribute("aria-hidden","true"),paintProtectedDisplay())}function hideSelectionToolbar(immediate){selToolbarOpen=
!1,selToolbarTarget=null,selToolbarInfo=null,selToolbarRequestId+=1,hidePunctuationPreview(),selToolbarEl&&(selToolbarEl.setAttribute("aria-\
hidden","true"),immediate?(selToolbarEl.style.transition="none",selToolbarEl.classList.remove("is-open"),selToolbarEl.offsetWidth,selToolbarEl.
style.transition=""):selToolbarEl.classList.remove("is-open"))}function collectContentEditableTextSegments(root){const segments=[];let position=0;
const walk=node=>{if(node){if(node.nodeType===3){const text=String(node.data||"");segments.push({node,start:position,end:position+text.length}),
position+=text.length;return}if(node.nodeType===1){const children=node.childNodes||[];for(let i=0;i<children.length;i+=1)walk(children[i])}}};
return walk(root),{segments,length:position}}function textLengthOfNode(node){if(!node)return 0;if(node.nodeType===3)return String(node.data||
"").length;let total=0;const children=node.childNodes||[];for(let i=0;i<children.length;i+=1)total+=textLengthOfNode(children[i]);return total}
function contentEditableBoundaryOffset(root,targetNode,targetOffset){if(!root||!targetNode)return-1;let position=0,found=-1;const walk=node=>{
if(found>=0||!node)return;if(node.nodeType===3){const length=String(node.data||"").length;if(node===targetNode){found=position+Math.max(0,Math.
min(Number(targetOffset)||0,length));return}position+=length;return}if(node.nodeType!==1)return;if(node===targetNode){const children2=node.childNodes||
[],limit=Math.max(0,Math.min(Number(targetOffset)||0,children2.length));let extra=0;for(let i=0;i<limit;i+=1)extra+=textLengthOfNode(children2[i]);
found=position+extra;return}const children=node.childNodes||[];for(let i=0;i<children.length;i+=1)if(walk(children[i]),found>=0)return};return walk(
root),found}function resolveTextSegmentPoint(segments,offset,preferPrevious){if(!Array.isArray(segments)||segments.length===0)return null;if(preferPrevious)
for(let i=0;i<segments.length;i+=1){const seg=segments[i];if(offset>=seg.start&&offset<=seg.end)return{node:seg.node,offset:offset-seg.start}}else{
for(let i=0;i<segments.length;i+=1){const seg=segments[i];if(offset>=seg.start&&offset<seg.end)return{node:seg.node,offset:offset-seg.start}}
const last=segments[segments.length-1];if(offset===last.end)return{node:last.node,offset:last.end-last.start}}return null}function isRichTextEditorRoot(root){
if(!root)return!1;try{const selector='.ProseMirror, .ql-editor, .DraftEditor-root, [data-slate-editor="true"], [data-lexical-editor="true"],\
 rich-textarea';return typeof root.matches=="function"&&root.matches(selector)?!0:typeof root.closest=="function"&&!!root.closest(selector)}catch{
return!1}}function findContentEditableBlock(node,root){let current=node&&node.nodeType===3?node.parentNode:node;for(;current&&current!==root;){
if(current.nodeType===1&&typeof BLOCK_TAGS<"u"&&BLOCK_TAGS.has(String(current.tagName||"").toUpperCase()))return current;current=current.parentNode}
return root}function buildContentEditableSelectionModel(root,range){if(!root||!range)return null;const absStart=contentEditableBoundaryOffset(
root,range.startContainer,range.startOffset),absEnd=contentEditableBoundaryOffset(root,range.endContainer,range.endOffset);if(absStart<0||absEnd<
absStart)return null;const items=[];let text="",position=0,included=!1,lastBlock=null;const appendSeparator=()=>{const last=items[items.length-
1];!last||last.type==="sep"||(items.push({type:"sep",analysisStart:text.length,analysisEnd:text.length+1}),text+=`
`)},walk=(node,block)=>{if(!node)return;if(node.nodeType===3){const data=String(node.data||""),nodeStart=position;position=position+data.length;
const from=Math.max(0,absStart-nodeStart),to=Math.min(data.length,absEnd-nodeStart);if(to<=from)return;included&&block!==lastBlock&&appendSeparator();
const analysisStart=text.length,slice=data.slice(from,to);items.push({type:"text",node,localStart:from,localEnd:to,analysisStart,analysisEnd:analysisStart+
slice.length}),text+=slice,included=!0,lastBlock=block;return}if(node.nodeType!==1)return;if(node.tagName==="BR"){included&&position>=absStart&&
position<=absEnd&&appendSeparator();return}let nextBlock=block;node!==root&&typeof BLOCK_TAGS<"u"&&BLOCK_TAGS.has(String(node.tagName||"").toUpperCase())&&
(nextBlock=node);const children=node.childNodes||[];for(let i=0;i<children.length;i+=1)walk(children[i],nextBlock)};return walk(root,root),{
text,items,absStart,absEnd}}function mapContentEditableModelEdit(model,start,end){if(!model||!Array.isArray(model.items)||end<start)return null;
const items=model.items;if(start===end){for(let i=items.length-1;i>=0;i-=1){const item=items[i];if(item.type==="text"&&start>=item.analysisStart&&
start<=item.analysisEnd){const local=item.localStart+(start-item.analysisStart);return{node:item.node,localStart:local,localEnd:local}}}for(let i=0;i<
items.length;i+=1){const item=items[i];if(item.type==="text"&&start>=item.analysisStart&&start<item.analysisEnd){const local=item.localStart+
(start-item.analysisStart);return{node:item.node,localStart:local,localEnd:local}}}return null}for(let i=0;i<items.length;i+=1){const item=items[i];
if(item.type==="text"&&start>=item.analysisStart&&end<=item.analysisEnd)return{node:item.node,localStart:item.localStart+(start-item.analysisStart),
localEnd:item.localStart+(end-item.analysisStart)}}return null}function setContentEditableSelectionByRootOffsets(root,absStart,absEnd){const data=collectContentEditableTextSegments(
root);if(!data.segments.length)return;const start=Math.max(0,Math.min(absStart,data.length)),end=Math.max(start,Math.min(absEnd,data.length)),
startPoint=resolveTextSegmentPoint(data.segments,start,!1)||resolveTextSegmentPoint(data.segments,start,!0),endPoint=resolveTextSegmentPoint(
data.segments,end,!0)||resolveTextSegmentPoint(data.segments,end,!1);if(!(!startPoint||!endPoint||typeof document.createRange!="function"))try{
const finalRange=document.createRange();finalRange.setStart(startPoint.node,startPoint.offset),finalRange.setEnd(endPoint.node,endPoint.offset);
const sel=getSelectionForNode(root);sel&&(sel.removeAllRanges(),sel.addRange(finalRange))}catch{}}function applyContentEditablePunctuation(target,info,state){
const root=target.el,range=info.range;if(!root||!range)return!1;const model=buildContentEditableSelectionModel(root,range);if(!model||model.
text!==state.expectedText)return!1;const edits=Array.isArray(state.edits)?state.edits:[];if(edits.length===0)return!1;const byNode=new Map,order=[];
let totalDelta=0;for(const edit of edits){const start=Number(edit.start),end=Number(edit.end),replacement=String(edit.replacement===void 0?"":
edit.replacement);if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start||end>model.text.length)return!1;const mapped=mapContentEditableModelEdit(
model,start,end);if(!mapped)return!1;let list=byNode.get(mapped.node);list||(list=[],byNode.set(mapped.node,list),order.push(mapped.node)),list.
push({localStart:mapped.localStart,localEnd:mapped.localEnd,replacement}),totalDelta+=replacement.length-(end-start)}if(byNode.size===0)return!1;
const rich=isRichTextEditorRoot(root),richPlans=[];for(const node of order){const list=byNode.get(node),original=String(node.data||"");let newData=original,
minStart=1/0,maxEnd=-1/0;list.sort((a,b)=>b.localStart-a.localStart||b.localEnd-a.localEnd);for(const item of list){if(item.localStart<0||item.
localEnd<item.localStart||item.localEnd>original.length)return!1;newData=newData.slice(0,item.localStart)+item.replacement+newData.slice(item.
localEnd),minStart=Math.min(minStart,item.localStart),maxEnd=Math.max(maxEnd,item.localEnd)}if(rich){const delta=newData.length-original.length;
richPlans.push({node,minStart,maxEnd,newSlice:newData.slice(minStart,maxEnd+delta)})}else node.data=newData}isProgrammaticEdit=!0;try{if(rich)
for(let i=richPlans.length-1;i>=0;i-=1){const plan=richPlans[i];if(!plan.node||!root.contains(plan.node))return!1;const domRange=document.createRange();
if(domRange.setStart(plan.node,plan.minStart),domRange.setEnd(plan.node,plan.maxEnd),!replaceContentEditableText(root,domRange,plan.newSlice))
return!1}else for(const node of order){const newData=String(node.data||"");dispatchInputEvent(root,newData,"insertReplacementText")}}finally{
isProgrammaticEdit=!1}const selectionEnd=model.absEnd+totalDelta;return setContentEditableSelectionByRootOffsets(root,model.absStart,selectionEnd),
!0}function applyPunctuationPreviewState(state,info){const target=state&&state.target;return!target||!target.el?!1:target.kind==="input"?replaceSelectionAndKeepSelected(
target,info,state.fixedText):target.kind==="contenteditable"?applyContentEditablePunctuation(target,info,state):!1}function positionPunctuationPreview(anchor){
if(!punctPreviewEl)return;const vv=window.visualViewport,viewportW=vv&&vv.width>0?Math.min(window.innerWidth,vv.width):window.innerWidth,viewportH=vv&&
vv.height>0?Math.min(window.innerHeight,vv.height):window.innerHeight,margin=8,gap=8,rect=typeof punctPreviewEl.getBoundingClientRect=="func\
tion"?punctPreviewEl.getBoundingClientRect():null,panelW=rect&&rect.width||340,panelH=rect&&rect.height||180;let top=anchor.bottom+gap;top+panelH>
viewportH-margin&&(top=Math.max(margin,anchor.top-gap-panelH)),top<margin&&(top=margin);const maxLeft=Math.max(margin,viewportW-panelW-margin),
desiredLeft=anchor.left+((anchor.width||0)-panelW)/2,left=Math.min(Math.max(desiredLeft,margin),maxLeft);punctPreviewEl.style.top=`${Math.round(
top)}px`,punctPreviewEl.style.left=`${Math.round(left)}px`}function showPunctuationPreview(target,info,data,expectedText){if(!punctPreviewEl)
return;applyThemeAttributes();const fixedText=String(data.fixedText||""),edits=Array.isArray(data.edits)?data.edits:[];if(selPunctuationPreview=
{target,expectedText:expectedText!==void 0?expectedText:info.text,fixedText,edits,selectionCheck:captureEditContext(target)},punctPreviewTitleEl&&
(punctPreviewTitleEl.textContent=`Пунктуация · изменений: ${edits.length||Number(data.changedCount)||1}`),punctPreviewTextEl&&
setProtectedText(punctPreviewTextEl,fixedText,!0),punctPreviewListEl){clearProtectedLabelsWithin(punctPreviewListEl),punctPreviewListEl.textContent=
"";for(const edit of edits.slice(0,8)){const item=document.createElement("div");item.className="t9-punct-item";const from=edit.original===""?
"∅":String(edit.original),to=edit.replacement===""?"∅":String(edit.replacement);setProtectedText(item,`${from} → ${to}${edit.reason?` \
· ${edit.reason}`:""}`),punctPreviewListEl.appendChild(item)}}punctPreviewEl.setAttribute("aria-hidden","false");const anchor=info.rect||target.
el.getBoundingClientRect();measureProtectedLabels(),positionPunctuationPreview(anchor),punctPreviewEl.classList.add("is-open"),paintProtectedDisplay()}
function runPunctuationPreviewAction(action){const state=selPunctuationPreview;if(!state)return;const target=state.target;if(action!=="accep\
t"){if(hidePunctuationPreview(),target&&target.el){const info=getEditableSelectionInfo(target);info?showSelectionToolbar(target,info):hideSelectionToolbar()}else
hideSelectionToolbar();return}if(!protectedViewReady(punctPreviewEl)||!target||!target.el||!state.selectionCheck||!state.selectionCheck()){hidePunctuationPreview(),
hideSelectionToolbar();return}const liveInfo=getEditableSelectionInfo(target);if(!liveInfo){hidePunctuationPreview(),hideSelectionToolbar();
return}let analysisText=liveInfo.text;if(target.kind==="contenteditable"&&liveInfo.range){const model=buildContentEditableSelectionModel(target.
el,liveInfo.range);model&&(analysisText=model.text)}if(analysisText!==state.expectedText){hidePunctuationPreview(),hideSelectionToolbar();return}
const applied=applyPunctuationPreviewState(state,liveInfo);if(hidePunctuationPreview(),applied){settings.showAutocorrectToast&&showStatusToast(
"Пунктуация применена",1200);const nextInfo=getEditableSelectionInfo(target);nextInfo?showSelectionToolbar(target,nextInfo):
hideSelectionToolbar()}else settings.showAutocorrectToast&&showStatusToast("Не удалось применить пунктуацию к выделению",
1600),hideSelectionToolbar()}function getEditableSelectionInfo(target){if(!settings.selectionToolbarEnabled||!target||!target.el||!isContextTargetAllowed(
target))return null;const fieldRect=target.el.getBoundingClientRect();if(target.kind==="input"){const el=target.el,start=typeof el.selectionStart==
"number"?el.selectionStart:-1,end=typeof el.selectionEnd=="number"?el.selectionEnd:-1;if(start<0||end<=start)return null;const text2=(el.value||
"").slice(start,end);if(text2.trim().length<2||text2.length>2e3)return null;const startRect=getInputCaretRect(el,fieldRect,start),endRect=getInputCaretRect(
el,fieldRect,end);let rect2=endRect||startRect||fieldRect;if(startRect&&endRect&&Math.abs(startRect.top-endRect.top)<4){const left=Math.min(
startRect.left,endRect.left),right=Math.max(startRect.right,endRect.right);rect2={left,right,top:Math.min(startRect.top,endRect.top),bottom:Math.
max(startRect.bottom,endRect.bottom),width:Math.abs(endRect.left-startRect.left),height:Math.max(startRect.height,endRect.height)}}return{target,
text:text2,start,end,range:null,rect:rect2}}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||sel.isCollapsed)return null;
const range=sel.getRangeAt(0);if(!target.el.contains(range.startContainer)||!target.el.contains(range.endContainer))return null;const text=range.
toString();if(text.trim().length<2||text.length>2e3)return null;const rawRect=typeof range.getBoundingClientRect=="function"?range.getBoundingClientRect():
null,rect=rawRect&&(rawRect.width>0||rawRect.height>0||rawRect.top>0||rawRect.left>0)?rawRect:fieldRect;return{target,text,start:-1,end:-1,range:range.
cloneRange(),rect}}function cycleSelectionCase(text){if(!text)return text;const letters=text.replace(/[^a-zA-Zа-яА-ЯёЁ]/g,"");return letters?
letters===letters.toUpperCase()&&letters!==letters.toLowerCase()?text.toLowerCase():letters===letters.toLowerCase()?text.toLowerCase().replace(
/[a-zа-яё]/,ch=>ch.toUpperCase()):text.toUpperCase():text}function replaceSelectionAndKeepSelected(target,info,nextText){if(!target||!target.
el)return!1;if(target.kind==="input"){if(!replaceInputFieldText(target.el,nextText,info.start,info.end))return!1;if(typeof target.el.setSelectionRange==
"function")try{target.el.setSelectionRange(info.start,info.start+nextText.length)}catch{}return!0}if(!info.range||!replaceContentEditableText(
target.el,info.range,nextText))return!1;if(nextText.indexOf(`
`)===-1){const sel=getSelectionForNode(target.el);if(sel&&sel.rangeCount>0){const endRange=sel.getRangeAt(0).cloneRange();endRange.collapse(
!1);const segs=collectBackwardSegments(target.el,endRange,nextText.length+4),newRange=buildRangeForSuffix(segs,endRange,nextText.length);newRange&&
(sel.removeAllRanges(),sel.addRange(newRange))}}return!0}function showSelectionToolbar(target,info){if(!info||!ensurePopup()||!selToolbarEl)
return;hidePunctuationPreview(),applyThemeAttributes(),hidePopup(!0),selToolbarTarget=target,selToolbarInfo=info,selToolbarOpen=!0,selToolbarEl.
setAttribute("aria-hidden","false");const vv=window.visualViewport,viewportW=vv&&vv.width>0?Math.min(window.innerWidth,vv.width):window.innerWidth,
viewportH=vv&&vv.height>0?Math.min(window.innerHeight,vv.height):window.innerHeight,margin=8,gap=8,tbRect=selToolbarEl.getBoundingClientRect?
selToolbarEl.getBoundingClientRect():null,tbW=tbRect&&tbRect.width||240,tbH=tbRect&&tbRect.height||30,anchor=info.rect||target.el.getBoundingClientRect();
let top=anchor.top-gap-tbH;top<margin&&(top=Math.min(anchor.bottom+gap,Math.max(margin,viewportH-tbH-margin)));const maxLeft=Math.max(margin,
viewportW-tbW-margin),desiredLeft=anchor.left+((anchor.width||0)-tbW)/2,left=Math.min(Math.max(desiredLeft,margin),maxLeft);selToolbarEl.style.
top=`${Math.round(top)}px`,selToolbarEl.style.left=`${Math.round(left)}px`,selToolbarEl.classList.add("is-open")}function updateSelectionToolbar(target){
if(!target||!isTargetFocused(target))return hideSelectionToolbar(),!1;const info=getEditableSelectionInfo(target);return info?(showSelectionToolbar(
target,info),!0):(hideSelectionToolbar(),!1)}function runSelectionToolbarAction(action){if(!selToolbarTarget||!selToolbarTarget.el){hideSelectionToolbar(
!0);return}const target=selToolbarTarget,liveInfo=getEditableSelectionInfo(target);if(!liveInfo||!liveInfo.text){hideSelectionToolbar(!0);return}
const structuralUnsupported=!!(liveInfo.range&&!canReplaceRange(target.el,liveInfo.range));if(action!=="punctuation"&&hidePunctuationPreview(),
action==="punctuation"){hidePunctuationPreview();const reqId=++selToolbarRequestId;let expectedText=liveInfo.text;if(target.kind==="contente\
ditable"&&liveInfo.range){const model=buildContentEditableSelectionModel(target.el,liveInfo.range);model&&model.text&&(expectedText=model.text)}
const selection=captureEditContext(target);sendBackgroundMessage({type:"T9_FIX_SELECTION",punctuationOnly:!0,text:expectedText,smartRussianCommas:settings.
smartRussianCommas,typographySpaces:settings.typographySpaces!==!1,typographyQuotes:settings.typographyQuotes!==!1,typographyEllipsis:settings.
typographyEllipsis!==!1,typographyDash:settings.typographyDash!==!1,typographyRanges:settings.typographyRanges!==!1,enabledLanguages:settings.
enabledLanguages},res=>{if(reqId!==selToolbarRequestId)return;if(!isTargetFocused(target)||!isExtensionActiveOnSite(target.el)){hidePunctuationPreview(),
hideSelectionToolbar();return}const currentInfo=getEditableSelectionInfo(target);let currentAnalysisText=currentInfo?currentInfo.text:"";if(currentInfo&&
target.kind==="contenteditable"&&currentInfo.range){const currentModel=buildContentEditableSelectionModel(target.el,currentInfo.range);currentModel&&
(currentAnalysisText=currentModel.text)}if(!currentInfo||currentAnalysisText!==expectedText||!selection()){hidePunctuationPreview(),hideSelectionToolbar();
return}if(!res||!res.ok){hidePunctuationPreview(),settings.showAutocorrectToast&&showStatusToast("Не удалось проверить пунктуацию",
1400);return}res.changedCount>0&&res.fixedText&&res.fixedText!==currentAnalysisText?showPunctuationPreview(target,currentInfo,res,expectedText):
(hidePunctuationPreview(),settings.showAutocorrectToast&&showStatusToast("Пунктуация уже верна",1200))});return}if(structuralUnsupported){
hideSelectionToolbar(!0);return}if(action==="layout"){const converted=toggleLayoutString(liveInfo.text);if(converted!==liveInfo.text){if(!replaceSelectionAndKeepSelected(
target,liveInfo,converted))return;settings.showAutocorrectToast&&showStatusToast("Раскладка переключена",1200)}const nextInfo=getEditableSelectionInfo(
target);nextInfo?showSelectionToolbar(target,nextInfo):hideSelectionToolbar();return}if(action==="case"){const cycled=cycleSelectionCase(liveInfo.
text);if(cycled!==liveInfo.text){if(!replaceSelectionAndKeepSelected(target,liveInfo,cycled))return;settings.showAutocorrectToast&&showStatusToast(
"Регистр изменён",1200)}const nextInfo=getEditableSelectionInfo(target);nextInfo?showSelectionToolbar(target,nextInfo):hideSelectionToolbar();
return}if(action==="fix"){const reqId=++selToolbarRequestId,expectedText=liveInfo.text,selection=captureEditContext(target);sendBackgroundMessage(
{type:"T9_FIX_SELECTION",text:expectedText,allowTypos:settings.autocorrectTypos,allowLayout:settings.autocorrectLayout,autoYo:settings.yoMode===
"force",yoMode:settings.yoMode,minAutocorrectLength:settings.minAutocorrectLength,aggressiveness:settings.autocorrectAggressiveness,keyboardProximity:settings.
keyboardProximity,hyphenSupport:settings.hyphenSupport,ignoreUppercase:settings.ignoreUppercase,ignoreWordsWithDigits:settings.ignoreWordsWithDigits,
protectSlang:settings.protectSlang,priorityLanguage:settings.priorityLanguage,layoutDirection:settings.layoutDirection,smartRussianCommas:settings.
smartRussianCommas,typographySpaces:settings.typographySpaces!==!1,typographyQuotes:settings.typographyQuotes!==!1,typographyEllipsis:settings.
typographyEllipsis!==!1,typographyDash:settings.typographyDash!==!1,typographyRanges:settings.typographyRanges!==!1,enabledLanguages:settings.
enabledLanguages,sessionWords:getRelevantSessionWords(target,"","next")},res=>{if(reqId!==selToolbarRequestId||!isTargetFocused(target)||!isExtensionActiveOnSite(
target.el))return;const currentInfo=getEditableSelectionInfo(target);if(!currentInfo||currentInfo.text!==expectedText||!selection()){hideSelectionToolbar();
return}if(res&&res.ok&&res.changedCount>0&&res.fixedText&&res.fixedText!==currentInfo.text){if(!replaceSelectionAndKeepSelected(target,currentInfo,
res.fixedText))return;settings.showAutocorrectToast&&showStatusToast(`Исправлено слов: ${res.changedCount}`,1400)}else settings.
showAutocorrectToast&&showStatusToast("Опечаток не найдено",1200);const nextInfo=getEditableSelectionInfo(target);nextInfo?
showSelectionToolbar(target,nextInfo):hideSelectionToolbar()});return}if(action==="translit"){const reqId=++selToolbarRequestId,expectedText=liveInfo.
text,selection=captureEditContext(target);sendBackgroundMessage({type:"T9_TRANSLIT_SELECTION",text:expectedText,yoMode:settings.yoMode,hyphenSupport:settings.
hyphenSupport,protectSlang:settings.protectSlang},res=>{if(reqId!==selToolbarRequestId||!isTargetFocused(target)||!isExtensionActiveOnSite(target.
el))return;const currentInfo=getEditableSelectionInfo(target);if(!currentInfo||currentInfo.text!==expectedText||!selection()){hideSelectionToolbar();
return}if(res&&res.ok&&res.changedCount>0&&res.transliteratedText&&res.transliteratedText!==currentInfo.text){if(!replaceSelectionAndKeepSelected(
target,currentInfo,res.transliteratedText))return;settings.showAutocorrectToast&&showStatusToast(`Транслит переведён (${res.
changedCount})`,1400)}else settings.showAutocorrectToast&&showStatusToast("Латинский транслит не найден",1200);const nextInfo=getEditableSelectionInfo(
target);nextInfo?showSelectionToolbar(target,nextInfo):hideSelectionToolbar()})}}const SPEED_IDLE_MS=2500;let speedBatch=null,speedTimer=null,
speedLast=null,speedBefore=null,speedComposition=null,speedSuggestion=null;const SPEED_EDIT_LIMIT=128;let speedEdits=new WeakMap,speedBases=new WeakMap;
function countChars(text){let length=0;for(const ch of text||"")length++;return length}function manualChars(data){if(!data)return 0;const length=countChars(
data);if(length<=4)return length;if(!/\p{Extended_Pictographic}/u.test(data)||typeof Intl.Segmenter!="function")return 0;const parts=new Intl.
Segmenter().segment(data)[Symbol.iterator]();return parts.next(),parts.next().done?length:0}function resetSpeedTracking(){clearTimeout(speedTimer),
speedEdits=new WeakMap,speedBases=new WeakMap,speedTimer=speedBatch=speedLast=speedBefore=speedComposition=speedSuggestion=null}function flushTypingStats(stop=!1){
clearTimeout(speedTimer),speedTimer=null,stop&&(speedLast=speedBefore=speedComposition=null);const speed=speedBatch;speedBatch=null,speed&&settings.
typingSpeedEnabled&&sendBackgroundMessage({type:"T9_REPORT_TYPING_STATS",speed},()=>{})}function canMeasureSpeed(target){return settings.typingSpeedEnabled&&
target&&!document.hidden&&!isSensitiveField(target.el)&&isTargetFocused(target)}function speedRangeChange(before,start,removed,inserted,data=null){
if(!Number.isInteger(start)||start<0)return{before,after:[],overlap:0};const end=start+removed,delta=inserted-removed;let overlap=0;const after=[];
function add(left,right,width){if(right<=left)return;const last=after.at(-1);last&&last[1]===left&&last[2]===width?last[1]=right:after.push(
[left,right,width])}for(const[left,right,width]of before)add(left,Math.min(start,right),width),overlap+=Math.floor(Math.max(0,Math.min(end,right)-
Math.max(start,left))/width);let pos=start;if(typeof data=="number")add(pos,pos+inserted,data);else if(data)for(const ch of data)add(pos,pos+
ch.length,ch.length),pos+=ch.length;for(const[left,right,width]of before)add(Math.max(left,end)+delta,right+delta,width);return after.length>
SPEED_EDIT_LIMIT&&after.splice(0,after.length-SPEED_EDIT_LIMIT),{before,after,overlap,start,removed,inserted}}function currentSpeedEdits(el){
const edits=speedEdits.get(el);return!edits||Date.now()<edits.expires?edits:(speedEdits.delete(el),speedSuggestion?.el===el&&(speedSuggestion=
null),null)}function speedRanges(target){return currentSpeedEdits(target.el)?.ranges||[]}function speedSelectionStart(target){const el=target.
el;if(target.kind==="input")return el.selectionStart;const selection=getSelectionForNode(el);if(!selection?.rangeCount)return null;const range=selection.
getRangeAt(0),node=range.startContainer;if(node.nodeType===3&&range.collapsed&&speedLast?.el===el&&speedBases.has(node))return speedBases.get(
node)+range.startOffset;const offset=contentEditableBoundaryOffset(el,node,range.startOffset);return speedBases=new WeakMap,node.nodeType===
3&&offset>=0&&speedBases.set(node,offset-range.startOffset),offset<0?null:offset}function appendSpeedEdit(stack,edit){const prev=stack.at(-1);
if(edit.merge&&prev?.merge&&prev.series===edit.series&&prev.change.start+prev.delta===edit.change.start){prev.delta+=edit.delta,prev.output+=
edit.output,prev.change.after=edit.change.after,prev.change.inserted+=edit.delta;return}stack.push(edit),stack.length>SPEED_EDIT_LIMIT&&stack.
shift()}function rememberSpeedEdit(el,delta,output,suggested,series,merge=!1,change=null){let edits=currentSpeedEdits(el);if(!edits){const expires=new Date(
Date.now()).setHours(24,0,0,0);speedEdits.set(el,edits={undo:[],redo:[],expires})}edits.redo.length=0,typeof el.selectionStart=="number"&&(edits.
length=el.value.length),change&&(edits.ranges=change.after),appendSpeedEdit(edits.undo,{delta,output,suggested,series,merge,change})}function excludeSpeedEdit(target,delta,change=null){
canMeasureSpeed(target)&&(speedLast=speedSuggestion=null,rememberSpeedEdit(target.el,delta,0,0,null,!1,change))}function applySpeedHistory(target,delta,undo){
const edits=currentSpeedEdits(target.el);if(!edits)return;target.kind==="input"&&(edits.length=target.el.value.length);const from=undo?edits.
undo:edits.redo,to=undo?edits.redo:edits.undo,sign=undo?-1:1;let remaining=sign*delta,first=from.length,partial=!1;for(;first>0;){const edit=from[--first];
if(edit.merge&&remaining>0&&remaining<edit.delta){partial=!0;break}if(remaining-=edit.delta,!remaining||first===0)break;const earlier=undo?from[first-
1]:edit,later=undo?edit:from[first-1];if(earlier.delta*later.delta<=0&&!(earlier.change?.removed&&earlier.change.inserted&&later.change?.removed===
0&&later.change.start===earlier.change.start+earlier.change.inserted))break}if(!from.length||remaining&&!partial){speedEdits.delete(target.el);
return}let output=0,suggested=0,activeOutput=0;for(let i=from.length-1;i>=first;i--){const edit=from[i];let part=edit;if(partial&&i===first){
const{before,after,start}=edit.change,split=undo?edit.delta-remaining:remaining,middle=speedRangeChange(after,start+split,edit.delta-split,0).
after,left={before,after:middle,start,removed:0,inserted:split},right={before:middle,after,start:start+split,removed:0,inserted:edit.delta-split};
part={...edit,delta:remaining,output:remaining,change:undo?right:left},edit.change=undo?left:right,edit.delta-=remaining,edit.output-=remaining}else
from.pop();part.change&&(edits.ranges=undo?part.change.before:part.change.after),appendSpeedEdit(to,part),output+=sign*part.output,part.series?.
active&&(activeOutput+=sign*part.output),suggested+=sign*part.suggested}(output||suggested)&&recordSpeed(target,0,output,suggested,!1,{activeOutput})}
function recordManualEdit(target,start,removed,data){const change=speedRangeChange(speedRanges(target),start,removed,data.length,data),manual=countChars(
data);recordSpeed(target,manual,manual-change.overlap,0,!0,null,change,data.length-removed)}function recordSpeed(target,manual,output,suggested=0,activity=!0,history=null,change=null,delta=output){
if(!canMeasureSpeed(target))return;if(!history&&!change&&delta){const caret=speedSelectionStart(target),added=Math.max(0,delta);change=speedRangeChange(
speedRanges(target),caret==null?null:caret-added,added-delta,added,1),delta<0&&(output=-change.overlap)}const now=Date.now(),date=new Date(now),
day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");if(speedBatch&&speedBatch.
day!==day&&flushTypingStats(!0),speedBatch||(speedBatch={day,manual:0,output:0,suggested:0,activeMs:0,activeManual:0,activeOutput:0}),history)
speedBatch.activeOutput+=history.activeOutput;else{const last=speedLast?.el===target.el&&speedLast.day===day?speedLast:null,gap=last?now-last.
at:1/0,series=last&&(!activity||gap>=0&&gap<=SPEED_IDLE_MS)?last.series:{active:!1,manual:0,output:0};activity&&(last&&last.series===series&&
gap>0&&(speedBatch.activeMs+=gap,series.active||(series.active=!0,speedBatch.activeManual+=series.manual,speedBatch.activeOutput+=series.output)),
speedLast={el:target.el,at:now,day,series}),series.active?(speedBatch.activeManual+=manual,speedBatch.activeOutput+=output):(series.manual+=
manual,series.output+=output),rememberSpeedEdit(target.el,delta,output,suggested,series,!suggested&&change?.removed===0&&manual===delta&&delta>
0&&output===delta,change)}speedBatch.manual+=manual,speedBatch.output+=output,speedBatch.suggested+=suggested,speedTimer||(speedTimer=setTimeout(
flushTypingStats,2800))}function speedLength(target){return target.kind==="input"?target.el.value.length:textLengthOfNode(target.el)}function recordSuggestionSpeed(target,gain){
canMeasureSpeed(target)&&(recordSpeed(target,0,gain,Math.max(0,gain)),speedSuggestion={el:target.el,series:speedLast.series,edit:speedEdits.
get(target.el).undo.at(-1)})}function reverseSuggestionSpeed(target,gain){if(!gain||speedSuggestion?.el!==target.el||!canMeasureSpeed(target)||
!currentSpeedEdits(target.el))return;const{series,edit}=speedSuggestion;speedSuggestion=speedLast=null;const suggested=-Math.max(0,gain),change=edit.
change&&{before:edit.change.after,after:edit.change.before};rememberSpeedEdit(target.el,-edit.delta,-edit.output,suggested,series,!1,change),
recordSpeed(target,0,-edit.output,suggested,!1,{activeOutput:series.active?-edit.output:0})}function captureSpeedBefore(event){if(isProgrammaticEdit||
composing||event.isComposing||!settings.typingSpeedEnabled)return;speedBefore=null;const node=getEventTarget(event);if(event.isTrusted===!1||
!isExtensionActiveOnSite(node))return;const target=resolveEditableTarget(node);if(!canMeasureSpeed(target))return;const type=event.inputType,
bulk=/^(insertFromPaste|insertFromDrop|insertReplacementText)/.test(type)||type==="insertText"&&!manualChars(event.data),el=target.el,edits=currentSpeedEdits(
el);edits&&target.kind==="input"&&edits.length!==el.value.length&&(speedEdits.delete(el),speedLast=speedSuggestion=null);const history=/^history/.
test(type),start=history?null:speedSelectionStart(target);let selected=0;if(!history&&target.kind==="input")selected=el.selectionEnd-start;else if(!history){
const sel=getSelectionForNode(el);if(sel?.rangeCount&&!sel.isCollapsed){const r=sel.getRangeAt(0);selected=contentEditableBoundaryOffset(el,
r.endContainer,r.endOffset)-start}}if(speedBefore={el,selected,type,start},type?.startsWith("delete")&&!selected&&target.kind!=="input"){const range=event.
getTargetRanges?.()[0];range?.startContainer?.nodeType===3&&range.startContainer===range.endContainer&&(speedBefore.removed=range.endOffset-
range.startOffset)}(bulk||history||type?.startsWith("delete")&&!selected&&!speedBefore.removed)&&(speedBefore.length=speedLength(target)),type===
"insertText"&&/^[\uDC00-\uDFFF]/u.test(event.data)&&start>0&&(speedBefore.pair=target.kind==="input"&&/[\uD800-\uDBFF]/u.test(el.value[start-
1]))}function recordTypingBurstActivity(target,event){const type=event.inputType,before=speedBefore;if(speedBefore=null,event.isTrusted===!1||
event.isComposing||composing)return;if(!canMeasureSpeed(target)){const edits=target&&speedEdits.get(target.el);edits&&document.hidden&&target.
kind==="input"&&!isSensitiveField(target.el)&&type==="insertText"&&target.el.selectionStart===edits.length+event.data?.length&&target.el.value.
length===target.el.selectionStart&&(edits.length=target.el.selectionStart);return}const matching=before&&before.el===target.el&&before.type===
type;if(speedSuggestion=null,type==="historyUndo"||type==="historyRedo"){speedLast=null,matching?applySpeedHistory(target,speedLength(target)-
before.length,type==="historyUndo"):speedEdits.delete(target.el);return}const selected=matching?before.selected:0,start=matching?before.start:
null;if(type==="insertText"&&manualChars(event.data))if(matching&&before.pair){const change=speedRangeChange(speedRanges(target),start-1,1,2,
2);recordSpeed(target,0,0,0,!1,null,change,1)}else recordManualEdit(target,start,selected,event.data);else if(type==="insertLineBreak"||type===
"insertParagraph")recordManualEdit(target,start,selected,`
`);else if(matching&&type?.startsWith("delete")){const removed=selected||before.removed||Math.max(0,before.length-speedLength(target)),pos=start!=
null&&!selected&&type.endsWith("Backward")?start-removed:start;recordManualEdit(target,pos,removed,"")}else if(matching&&before.length!=null){
const delta=speedLength(target)-before.length,change=speedRangeChange(speedRanges(target),start,selected,delta+selected);excludeSpeedEdit(target,
delta,change)}else type!=="insertFromComposition"&&(speedLast=null,speedEdits.delete(target.el))}function sendBackgroundMessage(payload,callback){
if(!settingsReady||!disclosureToken)return;const generation=disclosureGeneration;if(payload.disclosureToken=disclosureToken,typeof chrome>"u"||
!chrome.runtime||!chrome.runtime.sendMessage){callback(null);return}try{chrome.runtime.sendMessage(payload,response=>{if(generation===disclosureGeneration){
if(response?.reason==="disclosure_required"){stopEditor();return}if(chrome.runtime.lastError){callback(null);return}callback(response||null)}})}catch{
callback(null)}}function flushClientLatency(){if(latencyFlushTimer&&(clearTimeout(latencyFlushTimer),latencyFlushTimer=null),pendingLatencySamples.
length===0){pendingLatencySumMs=0,pendingLatencyCount=0;return}const entries=pendingLatencySamples.slice();pendingLatencySamples=[],pendingLatencySumMs=
0,pendingLatencyCount=0,sendBackgroundMessage({type:"T9_REPORT_LATENCY",entries},()=>{})}function reportClientLatency(ms,msgType,stage="clie\
nt"){if(!(!Number.isFinite(ms)||ms<0||ms>6e4)){if(stage==="client"&&(pendingLatencySumMs+=ms,pendingLatencyCount+=1),pendingLatencySamples.push(
{stage:stage==="render"?"render":"client",ms,msgType:msgType||""}),pendingLatencySamples.length>=8){flushClientLatency();return}latencyFlushTimer||
(latencyFlushTimer=setTimeout(()=>{latencyFlushTimer=null,flushClientLatency()},1500))}}function reportRenderLatency(renderStartMs,msgType){
if(Number.isFinite(renderStartMs))if(typeof requestAnimationFrame=="function")editorFrame(()=>{const dt=performance.now()-renderStartMs;Number.
isFinite(dt)&&dt>=0&&dt<6e4&&reportClientLatency(dt,msgType,"render")});else{const dt=performance.now()-renderStartMs;Number.isFinite(dt)&&dt>=
0&&dt<6e4&&reportClientLatency(dt,msgType,"render")}}let visibleView=null,viewTimer=null;function reportView(surface,event){sendBackgroundMessage(
{type:"T9_RECORD_USAGE_EVENT",kind:"suggestion_view",surface,event},()=>{})}function finishSuggestionView(event){if(!visibleView)return;clearTimeout(
viewTimer);const cur=visibleView;visibleView=null,reportView(cur.surface,cur.typing?"continued":event)}function continueSuggestionView(){visibleView&&
(visibleView.typing=!0,clearTimeout(viewTimer),viewTimer=setTimeout(()=>finishSuggestionView("continued"),450))}function observeSuggestionView(target,info){
const first=suggestions[0],request=activeUsagePopup;!first||!request||!popupEl||!isOpen||editorFrame(()=>{if(request!==activeUsagePopup||!isOpen||
!isTargetFocused(target)||document.hidden||!popupEl||!popupEl.classList.contains("is-open"))return;const rect=popupEl.getBoundingClientRect();
if(!rect.width||!rect.height||rect.right<=0||rect.bottom<=0||rect.left>=window.innerWidth||rect.top>=window.innerHeight)return;const surface=popupEl.
getAttribute("data-ghost-mode")||"popup";if(visibleView&&visibleView.el===target.el&&visibleView.start===info.start&&visibleView.first===first&&
visibleView.surface===surface){clearTimeout(viewTimer),visibleView.typing=!1;return}finishSuggestionView("closed"),visibleView={el:target.el,
start:info.start,first,surface,typing:!1},reportView(surface,"shown")})}function markUsagePopupShown(target,wordInfo,mode){if(!target||!target.
el||!wordInfo||isSensitiveField(target.el))return;const sig=mode==="next"?`${target.kind}:${wordInfo.start}:n:${wordInfo.prevWord||wordInfo.
prevPunct||""}`:`${target.kind}:${wordInfo.start}:p`;activeUsagePopup&&activeUsagePopup.el===target.el&&activeUsagePopup.sig===sig||(activeUsagePopup&&
!activeUsagePopup.accepted&&!activeUsagePopup.dismissed&&(activeUsagePopup.dismissed=!0,sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",
kind:"suggestion_dismissed"},()=>{})),activeUsagePopup={sig,el:target.el,accepted:!1,dismissed:!1},sendBackgroundMessage({type:"T9_RECORD_US\
AGE_EVENT",kind:"suggestion_shown"},()=>{}))}function markUsagePopupClosed(){if(visibleView&&!visibleView.typing&&finishSuggestionView("clos\
ed"),!activeUsagePopup)return;const cur=activeUsagePopup;activeUsagePopup=null,!cur.accepted&&!cur.dismissed&&(cur.dismissed=!0,sendBackgroundMessage(
{type:"T9_RECORD_USAGE_EVENT",kind:"suggestion_dismissed"},()=>{}))}function getCursorContextSnapshot(target){if(!target||!target.el)return null;
if(target.kind==="input"){const el=target.el;if(el.selectionStart!==el.selectionEnd)return null;const pos=typeof el.selectionStart=="number"?
el.selectionStart:0,val=el.value||"";return`in:${pos}:${val.slice(Math.max(0,pos-64),pos)}`}const sel=getSelectionForNode(target.el);if(!sel||
sel.rangeCount===0||!sel.isCollapsed)return null;const caretRange=editorRange(target.el,sel);return target.el.contains(caretRange.startContainer)?
`ce:${collectBackwardSegments(target.el,caretRange,64).map(s=>s.text).join("")}`:null}function captureEditContext(target){const el=target.el;
if(target.kind==="input"){const{value,selectionStart,selectionEnd}=el;return()=>isTargetFocused(target)&&el.value===value&&el.selectionStart===
selectionStart&&el.selectionEnd===selectionEnd}const sel=getSelectionForNode(el);if(!sel||!sel.rangeCount)return()=>!1;const{startContainer,
startOffset,endContainer,endOffset}=editorRange(el,sel),text=el.textContent;return()=>{const current=getSelectionForNode(el);if(!isTargetFocused(
target)||!current||!current.rangeCount||el.textContent!==text)return!1;const range=editorRange(el,current);return range.startContainer===startContainer&&
range.startOffset===startOffset&&range.endContainer===endContainer&&range.endOffset===endOffset}}let suggestionContext=null,suggestionTarget=null;
function canAcceptSuggestion(target,index=selectedIndex){return target&&activeTarget&&activeTarget.el===target.el&&!previewOnly(target.el)&&
protectedSuggestionViewReady(index)&&isContextTargetAllowed(target)&&suggestionContext&&suggestionContext()&&(settings.popupLayout!=="ghost"||
ghostStillVisible(target))}function updateForTarget(target,{ignoreDismissed=!1,continuation=null}={}){if(popupDelayTimer&&(clearTimeout(popupDelayTimer),
popupDelayTimer=null),!isExtensionActiveOnSite(target&&target.el)){debugLog("Пропуск updateForTarget: расширение неактивно на сайте/поле"),
resetRuntimeState();return}suggestionContext&&(!suggestionContext()||!activeTarget||activeTarget.el!==target.el)&&hidePopup(!0);const reqId=++latestRequestId,
wantSuggestions=settings.showSuggestions,wantTypos=settings.autocorrectTypos,wantLayout=settings.autocorrectLayout,wantYo=settings.yoMode===
"force",wantEmoji=settings.emojiSuggestions,limit=Math.min(Math.max(Number(settings.maxSuggestions)||5,3),MAX_LIMIT);if(!wantSuggestions&&!wantTypos&&
!wantLayout&&!wantYo&&!wantEmoji){debugLog("Скрытие плашки: все функции подсказок и автозамены отключены"),
hidePopup();return}const wordInfo=getTokenBeforeCursor(target);if(!wordInfo){latestRequestId+=1,dismissedSignature=null,hidePopup();return}watchTargetAttributes(
target.el);const matchesField=captureEditContext(target),signature=getFieldSignature(target,wordInfo),span=wordInfo.wordRange,startNode=span&&
span.startContainer,endNode=span&&span.endContainer,startOffset=span&&span.startOffset,endOffset=span&&span.endOffset;if(suggestionTarget=target,
suggestionContext=()=>{if(reqId!==latestRequestId||!matchesField())return!1;const current=getTokenBeforeCursor(target);return span&&(!current||
!current.wordRange||current.wordRange.startContainer!==startNode||current.wordRange.endContainer!==endNode||current.wordRange.startOffset!==
startOffset||current.wordRange.endOffset!==endOffset)?!1:current&&current.mode===wordInfo.mode&&current.start===wordInfo.start&&current.end===
wordInfo.end&&getFieldSignature(target,current)===signature},wordInfo.prefix&&ignoredWordsSet.has(wordInfo.prefix.toLowerCase())){debugLog("\
Слово в словаре исключений"),latestRequestId+=1,currentAutocorrect=null,currentAutocorrectReason=null,hidePopup();return}
if(wordInfo.mode==="calc"&&wordInfo.calcResult){if(!wantSuggestions){hidePopup();return}const expectedSignature2=getFieldSignature(target,wordInfo);
if(!ignoreDismissed&&dismissedSignature===expectedSignature2)return;ignoreDismissed&&(dismissedSignature=null);const resList=[wordInfo.calcResult.
valueText];wordInfo.calcResult.withExprText&&wordInfo.calcResult.withExprText!==wordInfo.calcResult.valueText&&resList.push(wordInfo.calcResult.
withExprText),activeTarget=target,currentMode="calc",currentEmoji=null,currentAutocorrect=null,currentAutocorrectReason=null,currentTranslitWord=
null,currentMidWordFix=null,currentIsMidWord=!1,suggestions=resList.slice(0,limit),suggestionSources=[],selectedIndex=0,isOpen=!0,renderSuggestions(
wordInfo.prefix,wordInfo.calcResult.kind==="convert"?"конвертер":"калькулятор"),positionPopup(target,wordInfo.wordRange||
null);return}if(wordInfo.mode==="next"){if(!wantSuggestions||!settings.bigramSuggestions||!wordInfo.prevWord&&wordInfo.prevPunct!==","){hidePopup();
return}const expectedSignature2=getFieldSignature(target,wordInfo);if(!ignoreDismissed&&dismissedSignature===expectedSignature2)return;ignoreDismissed&&
(dismissedSignature=null);const dispatchNextQuery=()=>{if(!isContextTargetAllowed(target)||!isTargetFocused(target)){resetRuntimeState();return}
const expectedCursorSnap=getCursorContextSnapshot(target),queryStartedAt=performance.now(),topicWords=collectTopicWords(target,null,`${wordInfo.
prev2Word||""}	${wordInfo.prevWord||""}	${wordInfo.prevPunct||""}`),sessionWords=getRelevantSessionWords(target,"","next");sendBackgroundMessage(
{type:"T9_NEXT_WORD",prevWord:wordInfo.prevWord||"",prev2Word:wordInfo.prev2Word||"",prev3Word:wordInfo.prev3Word||"",prev4Word:wordInfo.prev4Word||
"",leftContext:wordInfo.leftContext||[],prevPunct:wordInfo.prevPunct||"",prevClauseWord:wordInfo.prevClauseWord||"",isBOS:!!wordInfo.isBOS,sessionWords,
topicWords,semanticRerank:settings.semanticRerank,neuralRerank:settings.neuralRerank,siteHost:getCurrentSiteKey(),siteStyleAdaptation:settings.
siteStyleAdaptation,ghostCompose:!!(settings.ghostCompose&&settings.popupLayout==="ghost"),limit},response=>{if(reqId!==latestRequestId||!suggestionContext||
!suggestionContext())return;if(!isContextTargetAllowed(target)||!settings.showSuggestions||!settings.bigramSuggestions){hidePopup();return}if(!isTargetFocused(
target)||dismissedSignature===expectedSignature2||expectedCursorSnap&&getCursorContextSnapshot(target)!==expectedCursorSnap)return;const currentWordInfo=getTokenBeforeCursor(
target);if(!currentWordInfo||currentWordInfo.mode!=="next"||getFieldSignature(target,currentWordInfo)!==expectedSignature2)return;if(!response||
!response.ok||!Array.isArray(response.suggestions)||response.suggestions.length===0){hidePopup();return}const roundTripMs=performance.now()-
queryStartedAt,renderStartMs=performance.now();reportClientLatency(roundTripMs,"T9_NEXT_WORD","client");const searchMs=typeof response.tookMs==
"number"?response.tookMs:roundTripMs;activeTarget=target,currentMode="next",currentEmoji=null,currentAutocorrect=null,currentAutocorrectReason=
null,currentTranslitWord=null,suggestions=response.suggestions.slice(0,limit),settings.popupLayout==="ghost"&&settings.ghostCompose&&response.
composePhrase&&suggestions.length>0&&String(suggestions[0]).indexOf(" ")===-1&&(suggestions[0]=String(response.composePhrase)),suggestionSources=
Array.isArray(response.suggestionSources)?response.suggestionSources.slice(0,limit):[],selectedIndex=0,isOpen=!0,renderSuggestions("",`${searchMs.
toFixed(2)} мс`),positionPopup(target,currentWordInfo.wordRange||null),isOpen&&markUsagePopupShown(target,currentWordInfo,"next"),observeSuggestionView(
target,currentWordInfo),reportRenderLatency(renderStartMs,"T9_NEXT_WORD")})},delayMs2=!isOpen&&settings.popupDelayMs>0?settings.popupDelayMs:
0;delayMs2>0?popupDelayTimer=setTimeout(()=>{popupDelayTimer=null,isTargetFocused(target)&&dispatchNextQuery()},delayMs2):dispatchNextQuery();
return}if(wordInfo.mode==="snippet"&&wordInfo.snippet){if(!wantSuggestions){hidePopup();return}const formatted=formatSnippetExpansion(wordInfo.
snippet.expansion,wordInfo.prefix,wordInfo.snippet.caseSensitive);activeTarget=target,currentMode="prefix",currentEmoji=null,currentTranslitWord=
null,currentAutocorrect={signature:getFieldSignature(target,wordInfo),word:formatted,reason:"snippet"},currentAutocorrectReason="snippet",suggestions=
[formatted],selectedIndex=0,isOpen=!0,renderSuggestions(wordInfo.prefix,"сниппет"),positionPopup(target,wordInfo.wordRange||null);return}
const expectedSignature=getFieldSignature(target,wordInfo);if(!ignoreDismissed&&dismissedSignature===expectedSignature){debugLog("Плашка скр\
ыта пользователем (Esc)");return}ignoreDismissed&&(dismissedSignature=null);const allowAutocorrect=wordInfo.canAutocorrect&&
!wordInfo.isMidWord&&(wantTypos||wantLayout||wantYo)&&undoneSignature!==expectedSignature,matchedEmoji=wordInfo.isMidWord?null:getEmojiForWord(
wordInfo.prefix);if(!wantSuggestions&&!allowAutocorrect&&!matchedEmoji){currentAutocorrect=null,currentAutocorrectReason=null,hidePopup();return}
if(continuation&&settings.popupLayout==="ghost"&&wantSuggestions&&!wordInfo.isMidWord&&!wordInfo.snippet&&wordInfo.mode==="prefix"&&wordInfo.
prefix.length===continuation.prefix.length+1&&wordInfo.prefix.startsWith(continuation.prefix)&&continuation.word.startsWith(wordInfo.prefix)&&
continuation.word.length>wordInfo.prefix.length&&!ignoredWordsSet.has(continuation.word.toLowerCase())){const context=suggestionContext;activeTarget=
target,suggestions=[continuation.word],suggestionSources=[continuation.source],selectedIndex=0,isOpen=!0,renderSuggestions(wordInfo.prefix,""),
positionPopup(target,wordInfo.wordRange||null),isOpen?(markUsagePopupShown(target,wordInfo,"prefix"),observeSuggestionView(target,wordInfo)):
(suggestionContext=context,suggestionTarget=target)}const executeQuery=()=>{if(!isContextTargetAllowed(target)||!isTargetFocused(target)){resetRuntimeState();
return}const expectedCursorSnap=getCursorContextSnapshot(target),queryStartedAt=performance.now(),topicWords=collectTopicWords(target,wordInfo.
prefix.toLowerCase(),`${wordInfo.prev2Word||""}	${wordInfo.prevWord||""}	${wordInfo.prevPunct||""}`),sessionWords=getRelevantSessionWords(target,
wordInfo.prefix,wantSuggestions?"prefix":"autocorrect"),messagePayload=wantSuggestions?{type:"T9_QUERY",prefix:wordInfo.prefix,fullWord:wordInfo.
isMidWord?wordInfo.fullWord:"",prevWord:wordInfo.prevWord||"",prev2Word:wordInfo.prev2Word||"",prev3Word:wordInfo.prev3Word||"",prev4Word:wordInfo.
prev4Word||"",leftContext:wordInfo.leftContext||[],prevPunct:wordInfo.prevPunct||"",prevClauseWord:wordInfo.prevClauseWord||"",isBOS:!!wordInfo.
isBOS,sessionWords,topicWords,limit,allowAutocorrect,allowTypos:wantTypos,allowLayout:wantLayout,autoYo:wantYo,yoMode:settings.yoMode,minAutocorrectLength:settings.
minAutocorrectLength,aggressiveness:settings.autocorrectAggressiveness,keyboardProximity:settings.keyboardProximity,hyphenSupport:settings.hyphenSupport,
ignoreUppercase:settings.ignoreUppercase,protectSlang:settings.protectSlang,translitSuggestions:settings.translitSuggestions,semanticRerank:settings.
semanticRerank,neuralRerank:settings.neuralRerank,siteHost:getCurrentSiteKey(),siteStyleAdaptation:settings.siteStyleAdaptation,ghostCompose:!!(settings.
ghostCompose&&settings.popupLayout==="ghost"),priorityLanguage:settings.priorityLanguage,layoutDirection:settings.layoutDirection}:{type:"T9\
_AUTOCORRECT",word:wordInfo.prefix,prevWord:wordInfo.prevWord||"",prev2Word:wordInfo.prev2Word||"",prev3Word:wordInfo.prev3Word||"",prev4Word:wordInfo.
prev4Word||"",leftContext:wordInfo.leftContext||[],prevPunct:wordInfo.prevPunct||"",prevClauseWord:wordInfo.prevClauseWord||"",isBOS:!!wordInfo.
isBOS,sessionWords,topicWords,allowTypos:wantTypos,allowLayout:wantLayout,autoYo:wantYo,yoMode:settings.yoMode,minAutocorrectLength:settings.
minAutocorrectLength,aggressiveness:settings.autocorrectAggressiveness,keyboardProximity:settings.keyboardProximity,hyphenSupport:settings.hyphenSupport,
ignoreUppercase:settings.ignoreUppercase,protectSlang:settings.protectSlang,priorityLanguage:settings.priorityLanguage,layoutDirection:settings.
layoutDirection};sendBackgroundMessage(messagePayload,response=>{if(reqId!==latestRequestId||!suggestionContext||!suggestionContext())return;
if(!isContextTargetAllowed(target)){resetRuntimeState();return}if(!isTargetFocused(target)||dismissedSignature===expectedSignature||expectedCursorSnap&&
getCursorContextSnapshot(target)!==expectedCursorSnap)return;const currentWordInfo=getTokenBeforeCursor(target);if(!currentWordInfo||currentWordInfo.
mode!=="prefix"||getFieldSignature(target,currentWordInfo)!==expectedSignature)return;if(!response||!response.ok){response&&response.blocked?
(isSubframeWindow()&&(topSitePolicy.resolved=!0,topSitePolicy.allowed=!1),resetRuntimeState()):hidePopup();return}const autocorrectWord=response.
autocorrect?applyCase(response.autocorrect,currentWordInfo.prefix):null;currentAutocorrect=allowAutocorrect&&autocorrectWord&&autocorrectWord!==
currentWordInfo.prefix&&!ignoredWordsSet.has(autocorrectWord.toLowerCase())?{signature:expectedSignature,word:autocorrectWord,reason:response.
autocorrectReason||"typo"}:null,currentAutocorrectReason=currentAutocorrect?currentAutocorrect.reason:null;const liveEmoji=currentWordInfo.isMidWord?
null:getEmojiForWord(currentWordInfo.prefix);if(!settings.showSuggestions&&!liveEmoji){currentMidWordFix=null,hidePopup(!0,!0);return}const rawSugList=Array.
isArray(response.suggestions)?response.suggestions:[],rawSrcList=Array.isArray(response.suggestionSources)?response.suggestionSources:[],sourceByLower=new Map;
for(let si=0;si<rawSugList.length;si+=1)rawSrcList[si]&&sourceByLower.set(String(rawSugList[si]).toLowerCase(),rawSrcList[si]);let nextSuggestions=settings.
showSuggestions&&Array.isArray(response.suggestions)?response.suggestions.filter(w=>!ignoredWordsSet.has(String(w).toLowerCase())).map(word=>applyCase(
word,currentWordInfo.prefix)):[];currentIsMidWord=!!currentWordInfo.isMidWord;let nextMidWordFix=null;if(currentWordInfo.isMidWord&&currentWordInfo.
fullWord){const fullLower=currentWordInfo.fullWord.toLowerCase();if(nextSuggestions=nextSuggestions.filter(w=>w.toLowerCase()!==fullLower),response.
fullWordFix&&settings.showSuggestions){const midFix=applyCase(response.fullWordFix,currentWordInfo.fullWord);midFix&&midFix.toLowerCase()!==
fullLower&&!ignoredWordsSet.has(midFix.toLowerCase())&&(nextSuggestions=[midFix,...nextSuggestions.filter(w=>w.toLowerCase()!==midFix.toLowerCase())],
nextMidWordFix={word:midFix,reason:response.fullWordFixReason||"typo"})}}if(currentMidWordFix=nextMidWordFix,nextSuggestions=nextSuggestions.
slice(0,limit),settings.popupLayout==="ghost"&&settings.ghostCompose&&response.composePhrase&&!currentAutocorrect&&!currentMidWordFix&&!currentIsMidWord&&
nextSuggestions.length>0&&String(nextSuggestions[0]).indexOf(" ")===-1){const composed=applyCase(String(response.composePhrase),currentWordInfo.
prefix);composed.toLowerCase().startsWith(currentWordInfo.prefix.toLowerCase())&&(nextSuggestions[0]=composed)}if(nextSuggestions.length===0&&
!liveEmoji){hidePopup();return}const nextSources=nextSuggestions.map(w=>sourceByLower.get(String(w).toLowerCase())||""),roundTripMs=performance.
now()-queryStartedAt,renderStartMs=performance.now();reportClientLatency(roundTripMs,"T9_QUERY","client");const timingText=`${(typeof response.
tookMs=="number"?response.tookMs:roundTripMs).toFixed(2)} мс`;activeTarget=target,currentMode="prefix",currentEmoji=liveEmoji,currentTranslitWord=
settings.translitSuggestions&&response.translitWord?applyCase(response.translitWord,currentWordInfo.prefix):null,suggestions=nextSuggestions,
suggestionSources=nextSources,selectedIndex=0,isOpen=!0,renderSuggestions(currentWordInfo.prefix,timingText),positionPopup(target,currentWordInfo.
wordRange||null),isOpen&&suggestions.length&&markUsagePopupShown(target,currentWordInfo,"prefix"),observeSuggestionView(target,currentWordInfo),
reportRenderLatency(renderStartMs,"T9_QUERY")})},delayMs=!isOpen&&settings.popupDelayMs>0?settings.popupDelayMs:0;delayMs>0?(debugLog("Отлож\
енный показ",delayMs),popupDelayTimer=setTimeout(()=>{popupDelayTimer=null,isTargetFocused(target)&&executeQuery()},delayMs)):executeQuery()}
function applyEmojiSuggestion(){if(!canAcceptSuggestion(activeTarget)||!currentEmoji){hidePopup();return}const emojiText=` ${currentEmoji}`,
wordInfo=getTokenBeforeCursor(activeTarget);if(!wordInfo||wordInfo.mode!=="prefix"){hidePopup();return}if(latestRequestId+=1,lastAutocorrect=
null,activeTarget.kind==="input"){if(activeTarget.el.focus({preventScroll:!0}),!replaceInputFieldText(activeTarget.el,emojiText,wordInfo.end,
wordInfo.end))return!1}else{const endRange=wordInfo.wordRange.cloneRange();if(endRange.collapse(!1),!replaceContentEditableText(activeTarget.
el,endRange,emojiText))return!1}dismissedSignature=null,hidePopup()}function isLayoutDirAllowedClient(fromId,toId){const dir=settings.layoutDirection||
"both";return dir==="en_to_ru"?fromId==="en"&&toId==="ru":dir==="ru_to_en"?fromId==="ru"&&toId==="en":!0}function toggleLayoutString(text){if(REGISTRY){
const activeLangs=REGISTRY.getActiveLanguages(settings.enabledLanguages),activeSet=new Set(activeLangs.map(l=>l.id)),switchableLangs=REGISTRY.
languages.filter(lang=>lang.layoutFullMap&&lang.layoutSwitchTarget&&activeSet.has(lang.layoutSwitchTarget)&&isLayoutDirAllowedClient(lang.id,
lang.layoutSwitchTarget));if(switchableLangs.length>0){let dominantLang=switchableLangs[0],bestCount=-1;for(let l=0;l<switchableLangs.length;l+=
1){const matches=text.match(switchableLangs[l].singleLangLayoutTokensRe),cnt=matches?matches.length:0;cnt>bestCount&&(bestCount=cnt,dominantLang=
switchableLangs[l])}const map2=dominantLang.layoutFullMap;let result2="";for(let i=0;i<text.length;i+=1){const ch=text[i];result2+=map2[ch]||
ch}return result2}return text}let ruCount=0,enCount=0;for(let i=0;i<text.length;i+=1){const ch=text[i];/[а-яА-ЯёЁ]/.test(ch)?ruCount+=
1:/[a-zA-Z]/.test(ch)&&(enCount+=1)}const map=ruCount>enCount?FALLBACK_RU_TO_EN:FALLBACK_EN_TO_RU;let result="";for(let i=0;i<text.length;i+=
1){const ch=text[i];result+=map[ch]||ch}return result}function convertLayoutByHotkey(target){if(latestRequestId+=1,lastAutocorrect=null,lastAcceptedSuggestion=
null,hidePopup(),target.kind==="input"){const el=target.el,start=typeof el.selectionStart=="number"?el.selectionStart:0,end=typeof el.selectionEnd==
"number"?el.selectionEnd:0,value=el.value||"";if(start!==end){const selected=value.slice(start,end),converted=toggleLayoutString(selected);if(!replaceInputFieldText(
el,converted,start,end))return!1;if(typeof el.setSelectionRange=="function")try{el.setSelectionRange(start,start+converted.length)}catch{}converted!==
selected&&settings.showAutocorrectToast&&showStatusToast("Раскладка переключена",1200);return}const lineStart=value.lastIndexOf(
`
`,start-1)+1,lineBeforeCaret=value.slice(lineStart,start),trailingSpacesMatch=lineBeforeCaret.match(/[ \t]+$/),trailingLen2=trailingSpacesMatch?
trailingSpacesMatch[0].length:0,trimmedLine=lineBeforeCaret.slice(0,lineBeforeCaret.length-trailingLen2);if(!trimmedLine)return;sendBackgroundMessage(
{type:"T9_FIND_LAYOUT_SPAN",lineText:trimmedLine,layoutDirection:settings.layoutDirection},res=>{if(!res||!res.ok||res.startIdx<0||!isTargetFocused(
target)||(el.value||"")!==value||el.selectionStart!==start||el.selectionEnd!==end)return;const spanStart=lineStart+res.startIdx,spanEnd=start-
trailingLen2;if(spanEnd<=spanStart)return;const rawSpan=value.slice(spanStart,spanEnd),converted=toggleLayoutString(rawSpan);if(!replaceInputFieldText(
el,converted,spanStart,spanEnd))return!1;if(typeof el.setSelectionRange=="function")try{el.setSelectionRange(spanStart+converted.length+trailingLen2,
spanStart+converted.length+trailingLen2)}catch{}converted!==rawSpan&&settings.showAutocorrectToast&&showStatusToast("Раскладка переключена",
1200)});return}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0)return;const range=sel.getRangeAt(0);if(!target.el.contains(
range.startContainer))return;if(!sel.isCollapsed){const selected=range.toString();if(!selected)return;const converted=toggleLayoutString(selected);
if(!replaceContentEditableText(target.el,range,converted))return!1;converted!==selected&&settings.showAutocorrectToast&&showStatusToast("Рас\
кладка переключена",1200);return}const segments=collectBackwardSegments(target.el,range,256,32);if(segments.length===0)return;
const fullText=segments.map(s=>s.text).join("").replace(/\u00A0/g," "),trailingMatch=fullText.match(/[ \t]+$/),trailingLen=trailingMatch?trailingMatch[0].
length:0,trimmed=fullText.slice(0,fullText.length-trailingLen);if(!trimmed)return;const stillCurrent=captureEditContext(target);sendBackgroundMessage(
{type:"T9_FIND_LAYOUT_SPAN",lineText:trimmed,layoutDirection:settings.layoutDirection},res=>{if(!res||!res.ok||res.startIdx<0||!stillCurrent())
return;const charCount=fullText.length-res.startIdx,replaceRange=buildRangeForSuffix(segments,range,charCount);if(!replaceRange)return;const rawText=replaceRange.
toString().replace(/\u00A0/g," "),body=rawText.slice(0,rawText.length-trailingLen),tail=rawText.slice(rawText.length-trailingLen),convertedBody=toggleLayoutString(
body);if(!replaceContentEditableText(target.el,replaceRange,convertedBody+tail))return!1;convertedBody!==body&&settings.showAutocorrectToast&&
showStatusToast("Раскладка переключена",1200)})}function tryDoubleSpaceToDot(target){if(!settings.doubleSpaceDot)return!1;
if(target.kind==="input"){const el=target.el;if(typeof el.selectionStart!="number"||el.selectionStart!==el.selectionEnd)return!1;const caret=el.
selectionStart,before=(el.value||"").slice(0,caret);return!(!/[^\s.,!?;:…\-—–] $/.test(before)||!replaceInputFieldText(el,". ",caret-1,
caret))}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return!1;const caretRange=sel.getRangeAt(0);if(!target.
el.contains(caretRange.startContainer))return!1;const segments=collectBackwardSegments(target.el,caretRange,8);if(segments.length===0)return!1;
const rawText=segments.map(s=>s.text).join("").replace(/\u00A0/g," ");if(!/[^\s.,!?;:…\-—–] $/.test(rawText))return!1;const spaceRange=buildRangeForSuffix(
segments,caretRange,1);return!(!spaceRange||!replaceContentEditableText(target.el,spaceRange,". "))}function shouldAutoCapitalize(target){if(!settings.
autoCapitalize)return!1;if(target.kind==="input"){const el=target.el;if(typeof el.selectionStart!="number"||el.selectionStart!==el.selectionEnd)
return!1;const caret=el.selectionStart,val=el.value||"",before=val.slice(0,caret),after=val.slice(caret);return WORD_CHAR_RE.test(after)?!1:
before.trim()===""&&val.trim()===""?!0:/[.!?][ \t\r\n]+$/.test(before)}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||
!sel.isCollapsed)return!1;const caretRange=sel.getRangeAt(0);if(!target.el.contains(caretRange.startContainer))return!1;const nextChar=getCharAfterCaret(
target.el,caretRange);if(nextChar&&WORD_CHAR_RE.test(nextChar))return!1;const cleanText=collectBackwardSegments(target.el,caretRange,24).map(
s=>s.text).join("").replace(/[\u200B-\u200D\uFEFF\u00A0]/g," ");if(/[.!?][ \t\r\n]+$/.test(cleanText))return!0;const wholeClean=(target.el.textContent||
"").replace(/[\u200B-\u200D\uFEFF\u00A0]/g,"");return cleanText.trim()===""&&wholeClean.trim()===""}function replaceCompletionRange(el,range,replacement){
const node=range?.startContainer,offset=range?.startOffset;if(node?.nodeType===3&&node===range.endContainer&&node.data[offset-1]===`
`){const first=Array.from(range.toString())[0];first&&replacement.startsWith(first)&&(range=range.cloneRange(),range.setStart(node,offset+first.
length),replacement=replacement.slice(first.length))}return replaceContentEditableText(el,range,replacement)}function applySuggestion(index,options={}){
if(!protectedSuggestionViewReady(index))return!1;if(index<0||index>=suggestions.length||!canAcceptSuggestion(activeTarget,index))return hidePopup(),
!1;const acceptedTarget=activeTarget,rawCandidate=suggestions[index],acceptedRank=index+1,acceptedSource=suggestionSources[index]||"",wordInfo=getTokenBeforeCursor(
acceptedTarget);if(!wordInfo)return hidePopup(),!1;const isCalc=wordInfo.mode==="calc"||currentMode==="calc";if(wordInfo.mode==="snippet")return applyAutocorrectNow(
acceptedTarget,wordInfo,rawCandidate,settings.insertSpaceAfterAccept?" ":"",!0);const firstWordOnly=!!(options&&options.firstWordOnly)&&!isCalc,
firstSpaceIdx=firstWordOnly?String(rawCandidate||"").indexOf(" "):-1,word=firstSpaceIdx>0?String(rawCandidate).slice(0,firstSpaceIdx):rawCandidate,
isMidWord=!!wordInfo.isMidWord,originalPrefix=wordInfo.prefix||"",canBackspaceUndo=wordInfo.mode==="prefix"&&!isCalc&&!isMidWord&&!!originalPrefix&&
word.length>originalPrefix.length;let appendSpace="";if(!isCalc&&!isMidWord&&(settings.insertSpaceAfterAccept||firstWordOnly)){if(acceptedTarget.
kind==="input"){const nextChar=(acceptedTarget.el.value||"").slice(wordInfo.end,wordInfo.end+1);(!nextChar||!/^\s/.test(nextChar))&&(appendSpace=
" ")}else if(wordInfo.wordRange){const endProbe=wordInfo.wordRange.cloneRange();endProbe.collapse(!1);const nextChar=getCharAfterCaret(acceptedTarget.
el,endProbe);(!nextChar||!/^\s/.test(nextChar))&&(appendSpace=" ")}}const insertText=word+appendSpace;if(debugLog(isCalc?"Принят расчёт":
"Принята подсказка",!!appendSpace),!canAcceptSuggestion(acceptedTarget,index)||!(acceptedTarget.kind==="input"?replaceInputFieldText(
acceptedTarget.el,insertText,wordInfo.start,wordInfo.end):replaceCompletionRange(acceptedTarget.el,wordInfo.wordRange,insertText)))return!1;
if(!isTargetFocused(acceptedTarget))return resetRuntimeState(),!0;const speedGain=isCalc?0:countChars(insertText)-countChars(wordInfo.fullWord||
originalPrefix);if(isCalc||(finishSuggestionView("accepted"),recordSuggestionSpeed(acceptedTarget,speedGain)),latestRequestId+=1,lastAutocorrect=
null,lastAcceptedSuggestion=null,lastAutoInsertedSpace=null,undoneSignature=null,appendSpace===" "?lastAutoInsertedSpace={kind:acceptedTarget.
kind,el:acceptedTarget.el,caretAfterSpace:acceptedTarget.kind==="input"?wordInfo.start+insertText.length:-1}:lastAutoInsertedSpace=null,isCalc)
return sendBackgroundMessage({type:"T9_REPORT_TYPING_STATS",suggestionsAccepted:1,charsSaved:word.length},()=>{}),lastAcceptedSuggestion=null,
lastCompletedByT9Sig=null,dismissedSignature=null,hidePopup(),!0;for(const token of String(word||"").trim().split(/\s+/))recordSessionTopicWord(
token,acceptedTarget);const charsSaved=wordInfo.mode==="next"?word.length:Math.max(0,word.length-originalPrefix.length),selectionActionId=settings.
learningEnabled?`sel-${Date.now()}-${++selectionActionSeq}`:null;return settings.learningEnabled?sendBackgroundMessage({type:"T9_RECORD_SELE\
CTION",actionId:selectionActionId,word,prevWord:wordInfo.prevWord||null,prev2Word:wordInfo.prev2Word||null,acceptedSuggestion:!0,charsSaved,
rank:acceptedRank,source:acceptedSource},()=>{}):(sendBackgroundMessage({type:"T9_REPORT_TYPING_STATS",suggestionsAccepted:1,charsSaved},()=>{}),
sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",kind:"suggestion_accepted",rank:acceptedRank,source:acceptedSource},()=>{})),lastAcceptedSuggestion=
{actionId:selectionActionId,kind:acceptedTarget.kind,el:acceptedTarget.el,mode:wordInfo.mode,originalPrefix,word,appendSpace,insertedText:insertText,
speedGain,canBackspaceUndo,prevWord:wordInfo.prevWord||null,prev2Word:wordInfo.prev2Word||null,start:wordInfo.start,endWithSpace:acceptedTarget.
kind==="input"?wordInfo.start+insertText.length:-1,learned:!!settings.learningEnabled,timestamp:Date.now()},lastCompletedByT9Sig=`${wordInfo.
start}:${wordInfo.start+word.length}:${word}`,dismissedSignature=null,activeUsagePopup&&(activeUsagePopup.accepted=!0),hidePopup(),!isCalc&&
!isMidWord&&appendSpace===" "&&settings.showSuggestions&&settings.bigramSuggestions&&updateForTarget(acceptedTarget,{ignoreDismissed:!0}),!0}
function ignoreSuggestionAtIndex(index){if(!protectedSuggestionViewReady(index)||currentMode==="calc"||index<0||index>=suggestions.length)return;
const rawWord=String(suggestions[index]||"").trim();if(!rawWord||index===0&&currentAutocorrect&&currentAutocorrectReason==="snippet")return;
const lower=rawWord.toLowerCase();sessionIgnoredWordsSet.add(lower),ignoredWordsSet.add(lower),sendBackgroundMessage({type:"T9_IGNORED_ADD",
word:lower},res=>{res&&res.temporary&&showStatusToast(`«${rawWord}» скрыто только в этом приватном окне`,1400)}),
currentAutocorrect&&currentAutocorrect.word&&currentAutocorrect.word.toLowerCase()===lower&&(currentAutocorrect=null,currentAutocorrectReason=
null),suggestions=suggestions.filter((_,idx)=>idx!==index),lastRenderedKey="",suggestions.length===0&&!currentEmoji?hidePopup():(selectedIndex=
Math.min(selectedIndex,Math.max(0,suggestions.length-1)),renderSuggestions(lastRenderedPrefix,"")),showStatusToast(`«${rawWord}» скрыто (в \
исключениях)`,1400),debugLog("Слово добавлено в исключения из плашки")}function trySmartPunctuation(target,key){
if(!lastAutoInsertedSpace||!target||!target.el||lastAutoInsertedSpace.el!==target.el||lastAutoInsertedSpace.kind!==target.kind)return!1;const appendTrailingSpace=SMART_PUNCT_WITH_SPACE.
has(key),keepTight=SMART_PUNCT_NO_SPACE.has(key);if(!appendTrailingSpace&&!keepTight)return!1;const replacement=appendTrailingSpace?`${key} `:
key;if(target.kind==="input"){const el=target.el;if(typeof el.selectionStart!="number"||el.selectionStart!==el.selectionEnd)return!1;const caret=el.
selectionStart;if(lastAutoInsertedSpace.caretAfterSpace>=0&&caret!==lastAutoInsertedSpace.caretAfterSpace)return!1;const before=(el.value||"").
slice(0,caret);return!/[^\s.,!?;:…\-—–(\[«] $/.test(before)||!replaceInputFieldText(el,replacement,caret-1,caret)?!1:(lastAutoInsertedSpace=
null,debugLog("Умная пунктуация (input): съеден автопробел перед",key),!0)}const sel=getSelectionForNode(
target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return!1;const caretRange=sel.getRangeAt(0);if(!target.el.contains(caretRange.startContainer))
return!1;const segments=collectBackwardSegments(target.el,caretRange,6);if(segments.length===0)return!1;const rawText=segments.map(s=>s.text).
join("").replace(/\u00A0/g," ");if(!/[^\s.,!?;:…\-—–(\[«] $/.test(rawText))return!1;const spaceRange=buildRangeForSuffix(segments,caretRange,
1);return!spaceRange||!replaceContentEditableText(target.el,spaceRange,replacement)?!1:(lastAutoInsertedSpace=null,debugLog("Умная пунктуаци\
я (CE): съеден автопробел перед",key),!0)}function withPunctuationScroll(el,change){const top=el.scrollTop,left=el.scrollLeft;
try{return change()}finally{el.scrollTop!==top&&(el.scrollTop=top),el.scrollLeft!==left&&(el.scrollLeft=left)}}function computeSmartRussianCommaEdit(rawBeforeCaret,el,base=0){
const rules=globalThis.T9_PUNCTUATION_RULES;if(!rawBeforeCaret||!rules)return null;const before=rawBeforeCaret.replace(/\u00A0/g," "),exceptions=punctuationExceptions.
get(el),signature=(id,start)=>[id,base+start,before.slice(Math.max(0,start-16),start)].join(":"),edit=rules.findAtBoundary(before,{skipRule:id=>settings.
adaptiveAutocorrect&&settings.learningEnabled&&punctuationUndoCounts[id]>=rules.suppressionLimit,punctuationMode:settings.punctuationMode,typographySpaces:settings.
typographySpaces!==!1,typographyQuotes:settings.typographyQuotes!==!1,typographyEllipsis:settings.typographyEllipsis!==!1,typographyDash:settings.
typographyDash!==!1,typographyRanges:settings.typographyRanges!==!1});return!edit||edit.action==="suggest"||(edit.signatures=(edit.components||
[edit]).map(part=>signature(rules.ruleId(part),part.start)),exceptions&&edit.signatures.some(key=>exceptions.includes(key)))?null:(edit.ruleId=
rules.ruleId(edit),edit)}function tryApplySmartRussianComma(target){if(!settings.smartRussianCommas||!target||!target.el||Array.isArray(settings.
enabledLanguages)&&!settings.enabledLanguages.includes("ru")||isSensitiveField(target.el))return!1;if(target.kind==="input"){const el=target.
el;if(typeof el.selectionStart!="number"||el.selectionStart!==el.selectionEnd)return!1;const caret=el.selectionStart,val=el.value||"",windowStart=Math.
max(0,caret-140),before2=val.slice(windowStart,caret),edit2=computeSmartRussianCommaEdit(before2,el,windowStart);if(!edit2)return!1;const editStart=caret-
edit2.replaceLen;if(composing||!isTargetFocused(target)||el.value!==val||el.selectionStart!==caret||el.selectionEnd!==caret||!withPunctuationScroll(
el,()=>replaceInputFieldText(el,`${edit2.replacement} `,editStart,caret)))return!1;const punctId2=`punct-${Date.now()}-${++autocorrectLogSeq}`;
return sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",kind:"punctuation_applied",id:punctId2},()=>{}),recordSpeed(target,1,1+countChars(
edit2.replacement)-countChars(edit2.originalSlice)),recordPendingLateEdit(target,punctId2,edit2.replacement,"punctuation",editStart),lastAutocorrect=
{logId:punctId2,punctuationMetricId:punctId2,reason:"punctuation",kind:"input",el,originalWord:edit2.originalSlice,replacedWord:edit2.replacement,
prevWord:null,triggerChar:" ",isSnippet:!1,isComma:!0,undoSigOverride:edit2.signatures[0],punctuationSignatures:edit2.signatures,punctuationRule:edit2.
ruleId,start:editStart,endWithTrigger:editStart+edit2.replacement.length+1},dismissedSignature=null,undoneSignature=null,debugLog("Умная зап\
ятая"),showAutocorrectToast(target,edit2.displayFrom,edit2.displayTo,!1,"запятая"),!0}const sel=getSelectionForNode(target.el);if(!sel||
sel.rangeCount===0||!sel.isCollapsed)return!1;const caretRange=sel.getRangeAt(0);if(!target.el.contains(caretRange.startContainer))return!1;
const anchor=caretRange.startContainer,offset=caretRange.startOffset,segments=collectBackwardSegments(target.el,caretRange,140);if(segments.
length===0)return!1;const prefix=segments.map(s=>s.text).join(""),before=prefix.slice(-140),edit=computeSmartRussianCommaEdit(before,target.
el,prefix.length-before.length);if(!edit)return!1;const live=getSelectionForNode(target.el);if(composing||!isTargetFocused(target)||!live||!live.
isCollapsed||!live.rangeCount||live.getRangeAt(0).startContainer!==anchor||live.getRangeAt(0).startOffset!==offset||collectBackwardSegments(
target.el,caretRange,140).map(s=>s.text).join("").slice(-140)!==before)return!1;const targetRange=buildRangeForSuffix(segments,caretRange,edit.
replaceLen);if(!targetRange||targetRange.startContainer!==targetRange.endContainer||!withPunctuationScroll(target.el,()=>replaceContentEditableText(
target.el,targetRange,`${edit.replacement} `)))return!1;const punctId=`punct-${Date.now()}-${++autocorrectLogSeq}`;return sendBackgroundMessage(
{type:"T9_RECORD_USAGE_EVENT",kind:"punctuation_applied",id:punctId},()=>{}),recordSpeed(target,1,1+countChars(edit.replacement)-countChars(
edit.originalSlice)),recordPendingLateEdit(target,punctId,edit.replacement,"punctuation",-1),lastAutocorrect={logId:punctId,punctuationMetricId:punctId,
beforeCaret:before.replace(/\u00A0/g," "),reason:"punctuation",kind:"contenteditable",el:target.el,originalWord:edit.originalSlice,replacedWord:edit.
replacement,prevWord:null,triggerChar:" ",isSnippet:!1,isComma:!0,undoSigOverride:edit.signatures[0],punctuationSignatures:edit.signatures,punctuationRule:edit.
ruleId},dismissedSignature=null,undoneSignature=null,debugLog("Умная запятая (CE)"),showAutocorrectToast(target,edit.displayFrom,
edit.displayTo,!1,"запятая"),!0}function recordPendingLateEdit(target,logId,replacedWord,reason,startPos){if(!logId||!target||!target.
el||!replacedWord||isSensitiveField(target.el))return;const now=Date.now(),rec={id:logId,kind:target.kind,el:target.el,replacedWord,reason:reason||
"typo",start:typeof startPos=="number"?startPos:-1,beforeCtx:target.kind==="input"&&typeof startPos=="number"&&startPos>=0?(target.el.value||
"").slice(Math.max(0,startPos-12),startPos):"",at:now};pendingLateEditChecks.push(rec),pendingLateEditChecks.length>MAX_PENDING_LATE_EDITS&&
(pendingLateEditChecks=pendingLateEditChecks.slice(pendingLateEditChecks.length-MAX_PENDING_LATE_EDITS))}function cancelPendingLateEdit(logId){
!logId||pendingLateEditChecks.length===0||(pendingLateEditChecks=pendingLateEditChecks.filter(item=>item.id!==logId))}function checkPendingLateEdits(target){
if(!target||!target.el||pendingLateEditChecks.length===0)return;const now=Date.now(),kept=[];for(let i=0;i<pendingLateEditChecks.length;i+=1){
const rec=pendingLateEditChecks[i];if(!rec||now-rec.at>LATE_EDIT_WINDOW_MS||!rec.el||rec.el.isConnected===!1)continue;if(rec.el!==target.el||
rec.kind!==target.kind){kept.push(rec);continue}let edited=!1;if(rec.kind==="input"){const val=rec.el.value||"",wLen=rec.replacedWord.length;
if(rec.start>=0&&val.slice(rec.start,rec.start+wLen)===rec.replacedWord)edited=!1;else if(rec.beforeCtx){const idx=val.indexOf(rec.beforeCtx+
rec.replacedWord);idx!==-1?(rec.start=idx+rec.beforeCtx.length,edited=!1):edited=!0}else edited=val.indexOf(rec.replacedWord)===-1}else edited=
(rec.el.textContent||"").replace(/\u00A0/g," ").indexOf(rec.replacedWord)===-1;edited?sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",kind:"\
autocorrect_late_edit",id:rec.id,reason:rec.reason},()=>{}):kept.push(rec)}pendingLateEditChecks=kept}function recordLastAutocorrect(target,wordInfo,replacement,triggerChar,isSnippet,reason,presetIds=null){
const canTrack=!!(target&&target.el&&!isSensitiveField(target.el)),canLog=!isSnippet&&canTrack,effectiveReason=isSnippet?"snippet":String(reason||
"typo"),logId=presetIds&&presetIds.logId!==void 0?presetIds.logId:canLog?`ac-${Date.now()}-${++autocorrectLogSeq}`:null,actionId=presetIds&&
presetIds.actionId?presetIds.actionId:logId,snippetMetricId=isSnippet&&canTrack?`sn-${Date.now()}-${++autocorrectLogSeq}`:null;if(logId?(sendBackgroundMessage(
{type:"T9_LOG_AUTOCORRECT",id:logId,original:wordInfo.prefix,replaced:replacement,prevWord:wordInfo.prevWord||"",reason:effectiveReason,timestamp:Date.
now()},()=>{}),recordPendingLateEdit(target,logId,replacement,effectiveReason,wordInfo.start)):snippetMetricId&&sendBackgroundMessage({type:"\
T9_RECORD_USAGE_EVENT",kind:"snippet_applied",id:snippetMetricId},()=>{}),target.kind==="input"){lastAutocorrect={logId,actionId,snippetMetricId,
reason:effectiveReason,kind:"input",el:target.el,originalWord:wordInfo.prefix,replacedWord:replacement,prevWord:wordInfo.prevWord||null,triggerChar,
isSnippet:!!isSnippet,start:wordInfo.start,endWithTrigger:wordInfo.start+replacement.length+triggerChar.length};return}lastAutocorrect={logId,
actionId,snippetMetricId,reason:effectiveReason,kind:"contenteditable",el:target.el,originalWord:wordInfo.prefix,replacedWord:replacement,prevWord:wordInfo.
prevWord||null,triggerChar,isSnippet:!!isSnippet}}function applyAutocorrectNow(target,wordInfo,replacement,triggerChar,isSnippet,reason){latestRequestId+=
1,reason!=="layout"&&(layoutEpoch+=1),latestAutocorrectRequestId+=1,pendingAutoTrigger=null,lastAcceptedSuggestion=null,ignoreScrollUntil=performance.
now()+80;const textWithTrigger=replacement+triggerChar;if(target.kind==="input"){const{el}=target,{start,end}=wordInfo,v=el.value;if(!replaceInputFieldText(
el,textWithTrigger,start,end)){if(lastAutocorrect=null,hidePopup(!0),el.value===v){try{el.setSelectionRange(end,end)}catch{}return!1}const at=el.
selectionStart;return!!triggerChar&&at===el.selectionEnd&&at>start&&el.value.startsWith(v.slice(0,start))&&el.value.slice(at-triggerChar.length)===
triggerChar+v.slice(end)}}else if(!replaceContentEditableText(target.el,wordInfo.wordRange,textWithTrigger))return!1;if(!isTargetFocused(target))
return resetRuntimeState(),!0;if(isSnippet)excludeSpeedEdit(target,countChars(textWithTrigger)-countChars(wordInfo.prefix));else{const manual=countChars(
triggerChar);recordSpeed(target,manual,manual+countChars(replacement)-countChars(wordInfo.prefix))}!isSnippet&&!isSensitiveField(target.el)&&
recordSessionTopicWord(replacement,target);const canTrack=!!(target&&target.el&&!isSensitiveField(target.el)),logId=!isSnippet&&canTrack?`ac\
-${Date.now()}-${++autocorrectLogSeq}`:null,actionId=logId||(isSnippet?null:`ac-${Date.now()}-${++autocorrectLogSeq}`);return!isSnippet&&settings.
learningEnabled&&sendBackgroundMessage({type:"T9_COMMIT_WORD",actionId,word:replacement,prevWord:wordInfo.prevWord||null,prev2Word:wordInfo.
prev2Word||null,learningEnabled:settings.learningEnabled,autoLearnThreshold:settings.autoLearnThreshold},()=>{}),debugLog(isSnippet?"Раскрыт\
 сниппет":"Автозамена"),recordLastAutocorrect(target,wordInfo,replacement,triggerChar,isSnippet,reason,{logId,actionId}),dismissedSignature=
null,undoneSignature=null,hidePopup(!0),showAutocorrectToast(target,wordInfo.prefix,replacement,isSnippet),!isSnippet&&triggerChar===" "&&settings.
showSuggestions&&settings.bigramSuggestions&&updateForTarget(target,{ignoreDismissed:!0}),!0}function tryAsyncAutocorrectAfterTrigger(target,wordInfo,triggerChar,commitOpts=null){
const expectedSignature=getFieldSignature(target,wordInfo),wantYo=settings.yoMode==="force",autoReqId=++latestAutocorrectRequestId,epoch=layoutEpoch,
ceStart=wordInfo.wordRange?.startContainer,ceOffset=wordInfo.wordRange?.startOffset,ceParent=ceStart?.parentNode,expectedContextPrefix=target.
kind==="input"?(target.el.value||"").slice(Math.max(0,wordInfo.start-48),wordInfo.start):null;function sameContext(actual,expected,layout){if(actual===
expected)return!0;if(!layout||epoch!==layoutEpoch||actual.length!==expected.length)return!1;for(let i=0;i<actual.length;i++)if(actual[i]!==expected[i]&&
(!/[a-z]/i.test(expected[i])||FALLBACK_EN_TO_RU[expected[i]]!==actual[i]))return!1;return!0}let committedWord=!1;function commitFinalWord(wordToCommit,isReplacement,actionId){
committedWord||!commitOpts||!settings.learningEnabled||!wordToCommit||(isReplacement?!commitOpts.shouldCommit:!commitOpts.commitRawIfNoFix)||
(committedWord=!0,sendBackgroundMessage({type:"T9_COMMIT_WORD",actionId:actionId||void 0,word:wordToCommit,prevWord:wordInfo.prevWord||null,
prev2Word:wordInfo.prev2Word||null,skipBoostAndBigram:!isReplacement&&!!commitOpts.skipBoostAndBigram,learningEnabled:settings.learningEnabled,
autoLearnThreshold:settings.autoLearnThreshold},()=>{}))}pendingAutoTrigger={id:autoReqId,kind:target.kind,el:target.el,start:wordInfo.start,
endWithTrigger:wordInfo.end+triggerChar.length,slice:wordInfo.prefix+triggerChar,triggerChar,expectedContextPrefix,createdAt:Date.now()};const autoStartedAt=performance.
now();sendBackgroundMessage({type:"T9_AUTOCORRECT",word:wordInfo.prefix,prevWord:wordInfo.prevWord||"",prev2Word:wordInfo.prev2Word||"",prev3Word:wordInfo.
prev3Word||"",prev4Word:wordInfo.prev4Word||"",leftContext:wordInfo.leftContext||[],prevPunct:wordInfo.prevPunct||"",prevClauseWord:wordInfo.
prevClauseWord||"",isBOS:!!wordInfo.isBOS,sessionWords:getRelevantSessionWords(target,wordInfo.prefix,"autocorrect"),topicWords:collectTopicWords(
target,wordInfo.prefix.toLowerCase()),allowTypos:settings.autocorrectTypos,allowLayout:settings.autocorrectLayout,autoYo:wantYo,yoMode:settings.
yoMode,minAutocorrectLength:settings.minAutocorrectLength,aggressiveness:settings.autocorrectAggressiveness,keyboardProximity:settings.keyboardProximity,
hyphenSupport:settings.hyphenSupport,ignoreUppercase:settings.ignoreUppercase,protectSlang:settings.protectSlang,priorityLanguage:settings.priorityLanguage,
layoutDirection:settings.layoutDirection},response=>{response&&response.ok===!0&&reportClientLatency(performance.now()-autoStartedAt,"T9_AUT\
OCORRECT","client"),pendingAutoTrigger&&pendingAutoTrigger.id===autoReqId&&(pendingAutoTrigger=null);const layout=response&&(response.autocorrectReason===
"layout"||response.prevReplacement&&/^[a-z]{1,2}$/.test(wordInfo.prevWord||"")&&/^[а-яё]+$/iu.test(response.prevReplacement)),delayed=autoReqId!==
latestAutocorrectRequestId;if(delayed&&!layout||layout&&(epoch!==layoutEpoch||composing||!settings.autocorrectLayout||performance.now()-autoStartedAt>
1500)||!isContextTargetAllowed(target))return;if(!settings.autocorrectTypos&&!settings.autocorrectLayout&&!wantYo){commitFinalWord(wordInfo.
prefix,!1);return}if(!response||!response.ok||!response.autocorrect){commitFinalWord(wordInfo.prefix,!1);return}if(!isTargetFocused(target))
return;if(undoneSignature===expectedSignature){commitFinalWord(wordInfo.prefix,!1);return}if(ignoredWordsSet.has(wordInfo.prefix.toLowerCase()))
return;const replacePrevWord=!!(response.replacePrevWord&&wordInfo.prevWord),replacement=replacePrevWord?null:applyCase(response.autocorrect,
wordInfo.prefix);if(!replacePrevWord&&(replacement===wordInfo.prefix||ignoredWordsSet.has(replacement.toLowerCase()))){commitFinalWord(wordInfo.
prefix,!1);return}if(target.kind==="input"){const el=target.el,expectedSlice=wordInfo.prefix+triggerChar,expectedEnd=wordInfo.end+triggerChar.
length,val=el.value||"",caretNow=el.selectionStart;if(typeof caretNow!="number"||caretNow!==el.selectionEnd||caretNow<expectedEnd||caretNow>
expectedEnd+FAST_TYPING_ASYNC_MAX_AFTER||val.slice(wordInfo.start,expectedEnd)!==expectedSlice||(!replacePrevWord||layout)&&expectedContextPrefix!==
null&&!sameContext(val.slice(Math.max(0,wordInfo.start-48),wordInfo.start),expectedContextPrefix,layout))return;const typedAfter=val.slice(expectedEnd,
caretNow);if(delayed&&!typedAfter.length||/[\r\n]/.test(typedAfter))return;let replaceStart=wordInfo.start,originalSpan2=wordInfo.prefix,finalReplacement2=replacement;
if(replacePrevWord){const prevNeedLen=wordInfo.prevWord.length+1;if(wordInfo.start<prevNeedLen)return;const rawPrevWithSpace=val.slice(wordInfo.
start-prevNeedLen,wordInfo.start);if(!rawPrevWithSpace.endsWith(" ")||rawPrevWithSpace.slice(0,-1).toLowerCase()!==wordInfo.prevWord.toLowerCase())
return;const rawPrevWord=rawPrevWithSpace.slice(0,-1);if(replaceStart=wordInfo.start-prevNeedLen,originalSpan2=`${rawPrevWord} ${wordInfo.prefix}`,
response.prevReplacement?finalReplacement2=`${applyCase(response.prevReplacement,rawPrevWord)} ${wordInfo.prefix}`:finalReplacement2=applyCase(
response.autocorrect,rawPrevWord),finalReplacement2===originalSpan2||ignoredWordsSet.has(finalReplacement2.toLowerCase())){commitFinalWord(wordInfo.
prefix,!1);return}}const typedAfterLen=caretNow-expectedEnd,preservedCaret=caretNow+(finalReplacement2.length-originalSpan2.length);if(!replaceInputFieldText(
el,finalReplacement2+triggerChar,replaceStart,expectedEnd,preservedCaret))return!1;if(!isTargetFocused(target)){resetRuntimeState();return}recordSpeed(
target,0,countChars(finalReplacement2)-countChars(originalSpan2),0,!1),recordSessionTopicWord(finalReplacement2,target);const inLogId=`ac-${Date.
now()}-${++autocorrectLogSeq}`;commitFinalWord(finalReplacement2,!0,inLogId),recordLastAutocorrect(target,replacePrevWord?{...wordInfo,start:replaceStart,
prefix:originalSpan2}:wordInfo,finalReplacement2,triggerChar,!1,response.autocorrectReason||(replacePrevWord?"lookback":"typo"),{logId:inLogId,
actionId:inLogId}),showAutocorrectToast(target,originalSpan2,finalReplacement2),typedAfterLen===0?(hidePopup(!0),triggerChar===" "&&settings.
showSuggestions&&settings.bigramSuggestions&&updateForTarget(target,{ignoreDismissed:!0})):settings.showSuggestions&&updateForTarget(target,
{ignoreDismissed:!0});return}const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return;const caretRange=sel.
getRangeAt(0);if(!target.el.contains(caretRange.startContainer))return;const baseSuffix=wordInfo.prefix+triggerChar,prevExtraLen=replacePrevWord?
wordInfo.prevWord.length+1:0,segments=collectBackwardSegments(target.el,caretRange,prevExtraLen+baseSuffix.length+FAST_TYPING_ASYNC_MAX_AFTER+
(layout?32:4),layout?12:3),rawBack=segments.map(s=>s.text).join(""),normBack=rawBack.replace(/\u00A0/g," "),baseIdx=normBack.endsWith(baseSuffix)?
normBack.length-baseSuffix.length:normBack.lastIndexOf(baseSuffix);if(baseIdx<0)return;const anchor=buildRangeForSuffix(segments,caretRange,
normBack.length-baseIdx);if(!anchor||anchor.startContainer!==ceStart||anchor.startOffset!==ceOffset||ceStart.parentNode!==ceParent)return;if(layout&&
wordInfo.blockSignatureText){const left=wordInfo.blockSignatureText.slice(0,-wordInfo.prefix.length),actual=normBack.slice(Math.max(0,baseIdx-
left.length),baseIdx).replace(/[\u200B-\u200D\uFEFF]/g," ");if(!sameContext(actual,left,layout))return}const afterLen=normBack.length-(baseIdx+
baseSuffix.length);if(delayed&&!afterLen||afterLen<0||afterLen>FAST_TYPING_ASYNC_MAX_AFTER||afterLen>0&&/[\r\n]/.test(normBack.slice(baseIdx+
baseSuffix.length)))return;let spanStartIdx=baseIdx,originalSpan=wordInfo.prefix,finalReplacement=replacement;if(replacePrevWord){if(baseIdx<
prevExtraLen)return;const rawPrevWithSpace=normBack.slice(baseIdx-prevExtraLen,baseIdx);if(!rawPrevWithSpace.endsWith(" ")||rawPrevWithSpace.
slice(0,-1).toLowerCase()!==wordInfo.prevWord.toLowerCase())return;const rawPrevWord=rawPrevWithSpace.slice(0,-1);if(spanStartIdx=baseIdx-prevExtraLen,
originalSpan=`${rawPrevWord} ${wordInfo.prefix}`,response.prevReplacement?finalReplacement=`${applyCase(response.prevReplacement,rawPrevWord)}\
 ${wordInfo.prefix}`:finalReplacement=applyCase(response.autocorrect,rawPrevWord),finalReplacement===originalSpan||ignoredWordsSet.has(finalReplacement.
toLowerCase())){commitFinalWord(wordInfo.prefix,!1);return}}if(afterLen>0&&spanStartIdx>0&&WORD_CHAR_RE.test(normBack[spanStartIdx-1]))return;
const totalSuffixLen=normBack.length-spanStartIdx,expectedSpanWithAfter=normBack.slice(spanStartIdx),range=buildRangeForSuffix(segments,caretRange,
totalSuffixLen);if(!range||range.toString().replace(/\u00A0/g," ")!==expectedSpanWithAfter)return;const rawTypedAfter=afterLen>0?rawBack.slice(
rawBack.length-afterLen):"";if(!replaceContentEditableText(target.el,range,finalReplacement+triggerChar+rawTypedAfter))return!1;if(!isTargetFocused(
target)){resetRuntimeState();return}recordSpeed(target,0,countChars(finalReplacement)-countChars(originalSpan),0,!1),recordSessionTopicWord(
finalReplacement,target);const ceLogId=`ac-${Date.now()}-${++autocorrectLogSeq}`;commitFinalWord(finalReplacement,!0,ceLogId),afterLen===0?(recordLastAutocorrect(
target,replacePrevWord?{...wordInfo,prefix:originalSpan}:wordInfo,finalReplacement,triggerChar,!1,response.autocorrectReason||(replacePrevWord?
"lookback":"typo"),{logId:ceLogId,actionId:ceLogId}),hidePopup(!0)):settings.showSuggestions&&updateForTarget(target,{ignoreDismissed:!0}),showAutocorrectToast(
target,originalSpan,finalReplacement)})}function tryUndoLastAcceptedSuggestion(target){if(!settings.backspaceUndoEnabled||!target||!target.el)
return!1;const rec=lastAcceptedSuggestion;if(!rec||!rec.canBackspaceUndo||!rec.insertedText||!rec.originalPrefix||rec.el!==target.el||rec.kind!==
target.kind)return!1;if(Date.now()-rec.timestamp>8e3)return lastAcceptedSuggestion=null,!1;if(target.kind==="input"){const el=target.el;if(typeof el.
selectionStart!="number"||el.selectionStart!==el.selectionEnd||el.selectionStart!==rec.endWithSpace||(el.value||"").slice(rec.start,rec.endWithSpace)!==
rec.insertedText||!replaceInputFieldText(el,rec.originalPrefix,rec.start,rec.endWithSpace))return!1}else{const sel=getSelectionForNode(target.
el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return!1;const caretRange=editorRange(target.el,sel);if(!target.el.contains(caretRange.startContainer))
return!1;const len=rec.insertedText.length,segments=collectBackwardSegments(target.el,caretRange,len+16,4);if(segments.map(s=>s.text).join("").
replace(/\u00A0/g," ").slice(-len)!==rec.insertedText)return!1;const undoRange=buildRangeForSuffix(segments,caretRange,len);if(!undoRange||!replaceCompletionRange(
target.el,undoRange,rec.originalPrefix))return!1}reverseSuggestionSpeed(target,rec.speedGain),latestRequestId+=1,lastAcceptedSuggestion=null,
lastAutoInsertedSpace=null,lastCompletedByT9Sig=null;const restoredToken=getTokenBeforeCursor(target);if(dismissedSignature=restoredToken?getFieldSignature(
target,restoredToken):null,hidePopup(!0),rec.learned&&sendBackgroundMessage({type:"T9_ROLLBACK_SELECTION",actionId:rec.actionId||void 0,word:rec.
word,prevWord:rec.prevWord||null,prev2Word:rec.prev2Word||null},()=>{}),!isSensitiveField(target.el)&&rec.originalPrefix&&rec.word){const undoneTokens=new Set(
String(rec.word).trim().toLowerCase().split(/\s+/).filter(Boolean));undoneTokens.size>0&&sessionTopicWords.length>0&&(sessionTopicWords=sessionTopicWords.
filter(w=>!undoneTokens.has(w)),topicCacheState.at=0),settings.learningEnabled&&sendBackgroundMessage({type:"T9_RECORD_DISMISSAL",afterUndo:!0,
prefix:rec.originalPrefix,word:rec.word},()=>{})}return debugLog("One-Backspace Undo подсказки"),!0}function tryRollbackAcceptedSelection(target){
const rec=lastAcceptedSuggestion;if(!rec||!rec.learned||!target||!target.el)return!1;if(rec.el!==target.el||rec.kind!==target.kind||Date.now()-
rec.timestamp>8e3)return lastAcceptedSuggestion=null,!1;if(target.kind==="input"){const el=target.el;if(el.selectionStart!==el.selectionEnd||
el.selectionStart<=rec.start||el.selectionStart>rec.endWithSpace)return!1}else{const sel=getSelectionForNode(target.el);if(!sel||sel.rangeCount===
0||!sel.isCollapsed)return!1;const caretRange=sel.getRangeAt(0);if(!target.el.contains(caretRange.startContainer))return!1}return lastAcceptedSuggestion=
null,lastCompletedByT9Sig=null,sendBackgroundMessage({type:"T9_ROLLBACK_SELECTION",actionId:rec.actionId||void 0,word:rec.word,prevWord:rec.
prevWord||null,prev2Word:rec.prev2Word||null},()=>{}),debugLog("Откат обучения принятой подсказки (Backspace)"),
!0}function rememberPunctuationUndo(edit){const previous=punctuationExceptions.get(edit.el)||[];punctuationExceptions.set(edit.el,previous.concat(
edit.punctuationSignatures).slice(-32)),cancelPendingLateEdit(edit.punctuationMetricId),sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",
kind:"punctuation_undone",id:edit.punctuationMetricId,rule:edit.punctuationRule},()=>{})}let punctuationHistory=new WeakMap;function observePunctuationUndo(target){
if(!target)return;const edit=lastAutocorrect||punctuationHistory.get(target.el);if(!(!edit||!edit.isComma||target.el!==edit.el)){if(target.kind===
"input"){const unit=inputHistory.get(target.el);if(!unit||target.el.value!==unit.before||unit.start!==edit.start+edit.originalWord.length)return}else{
const sel=getSelectionForNode(edit.el);if(!sel||!sel.rangeCount)return;const range=sel.getRangeAt(0);if(!edit.el.contains(range.endContainer))
return;const end=range.cloneRange();if(end.collapse(!1),collectBackwardSegments(edit.el,end,140).map(s=>s.text).join("").replace(/\u00A0/g,"\
 ").slice(-140)!==edit.beforeCaret)return;sel.isCollapsed||sel.collapseToEnd()}punctuationHistory.get(edit.el)!==edit&&(punctuationHistory.set(
edit.el,edit),rememberPunctuationUndo(edit)),hideAutocorrectToast(!0)}}function tryUndoLastAutocorrect(target,options={}){const fromToastClick=!!(options&&
options.fromToastClick);if(!fromToastClick&&!settings.backspaceUndoEnabled||!lastAutocorrect||lastAutocorrect.el!==target.el)return!1;const expectedSlice=lastAutocorrect.
replacedWord+lastAutocorrect.triggerChar,restored=lastAutocorrect.originalWord+lastAutocorrect.triggerChar;if(lastAutocorrect.kind==="input"&&
target.kind==="input"){const el=target.el;if(el.selectionStart!==el.selectionEnd||!fromToastClick&&el.selectionStart!==lastAutocorrect.endWithTrigger||
fromToastClick&&el.selectionStart<lastAutocorrect.endWithTrigger||(el.value||"").slice(lastAutocorrect.start,lastAutocorrect.endWithTrigger)!==
expectedSlice)return!1;const preservedCaret=fromToastClick?el.selectionStart+(restored.length-expectedSlice.length):void 0,restore=()=>replaceInputFieldText(
el,restored,lastAutocorrect.start,lastAutocorrect.endWithTrigger,preservedCaret);if(!(lastAutocorrect.isComma?withPunctuationScroll(el,restore):
restore()))return!1;const originalWord=lastAutocorrect.originalWord,replacedWord=lastAutocorrect.replacedWord,undoLogId=lastAutocorrect.logId,
undoActionId=lastAutocorrect.actionId||undoLogId,undoSnippetId=lastAutocorrect.snippetMetricId,undoReason=lastAutocorrect.reason||"",wasSnippet=lastAutocorrect.
isSnippet,isComma=!!lastAutocorrect.isComma,commaUndoSig=lastAutocorrect.undoSigOverride||null,delta=countChars(originalWord)-countChars(replacedWord);
return wasSnippet?excludeSpeedEdit(target,delta):recordSpeed(target,0,delta),isComma&&rememberPunctuationUndo(lastAutocorrect),undoneSignature=
isComma&&commaUndoSig?commaUndoSig:`in:${lastAutocorrect.start}:${lastAutocorrect.start+originalWord.length}:${originalWord}`,lastAutocorrect=
null,layoutEpoch+=1,latestAutocorrectRequestId+=1,pendingAutoTrigger=null,cancelPendingLateEdit(undoLogId),hidePopup(),hideAutocorrectToast(
!0),debugLog(isComma?"Отмена умной запятой (Backspace)":"Отмена автозамены (Backspace)"),wasSnippet&&undoSnippetId?
sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",kind:"snippet_undone",id:undoSnippetId},()=>{}):!wasSnippet&&!isComma&&sendBackgroundMessage(
{type:"T9_MARK_AUTOCORRECT_UNDO",id:undoLogId,actionId:undoActionId,original:originalWord,replaced:replacedWord,reason:undoReason},res=>{!options.
skipAdaptiveToast&&settings.adaptiveAutocorrect!==!1&&settings.showAutocorrectToast&&res&&res.adaptive&&res.adaptive.suppressedNow&&showStatusToast(
"Замена отключена",1600)}),!wasSnippet&&!isComma&&settings.learnOnUndo&&sendBackgroundMessage({type:"T9_LEARN_WORD",word:originalWord,
source:"undo"},()=>{}),!0}if(lastAutocorrect.kind==="contenteditable"&&target.kind==="contenteditable"){const sel=getSelectionForNode(target.
el);if(!sel||sel.rangeCount===0||!sel.isCollapsed)return!1;const caretRange=editorRange(target.el,sel);if(!target.el.contains(caretRange.startContainer))
return!1;const len=expectedSlice.length,maxChars=fromToastClick?len+FAST_TYPING_ASYNC_MAX_AFTER+16:len+16,maxSpaces=fromToastClick?16:3,segments=collectBackwardSegments(
target.el,caretRange,maxChars,maxSpaces),rawBack=segments.map(s=>s.text).join(""),normBack=rawBack.replace(/\u00A0/g," ");let replaceTotalLen=len,
rawTypedAfter="";if(fromToastClick){const idx=normBack.endsWith(expectedSlice)?normBack.length-len:normBack.lastIndexOf(expectedSlice);if(idx<
0)return!1;const afterLen=normBack.length-(idx+len);if(afterLen<0||afterLen>FAST_TYPING_ASYNC_MAX_AFTER||afterLen>0&&/[\r\n]/.test(normBack.
slice(idx+len))||afterLen>0&&idx>0&&WORD_CHAR_RE.test(normBack[idx-1]))return!1;replaceTotalLen=len+afterLen,rawTypedAfter=afterLen>0?rawBack.
slice(rawBack.length-afterLen):""}else if(normBack.slice(-len)!==expectedSlice)return!1;const undoRange=buildRangeForSuffix(segments,caretRange,
replaceTotalLen);if(!undoRange)return!1;const originalWord=lastAutocorrect.originalWord,replacedWord=lastAutocorrect.replacedWord,undoLogId=lastAutocorrect.
logId,undoActionId=lastAutocorrect.actionId||undoLogId,undoSnippetId=lastAutocorrect.snippetMetricId,undoReason=lastAutocorrect.reason||"",wasSnippet=lastAutocorrect.
isSnippet,isComma=!!lastAutocorrect.isComma,commaUndoSig=lastAutocorrect.undoSigOverride||null;if(isComma&&undoRange.startContainer!==undoRange.
endContainer)return!1;const restore=()=>replaceContentEditableText(target.el,undoRange,restored+rawTypedAfter);if(!(isComma?withPunctuationScroll(
target.el,restore):restore()))return!1;const delta=countChars(originalWord)-countChars(replacedWord);wasSnippet?excludeSpeedEdit(target,delta):
recordSpeed(target,0,delta),isComma&&rememberPunctuationUndo(lastAutocorrect);const ceToken=isComma?null:getContentEditableTokenBeforeCursor(
target.el);return undoneSignature=isComma&&commaUndoSig?commaUndoSig:ceToken?getFieldSignature(target,ceToken):null,lastAutocorrect=null,layoutEpoch+=
1,latestAutocorrectRequestId+=1,pendingAutoTrigger=null,cancelPendingLateEdit(undoLogId),hidePopup(),hideAutocorrectToast(!0),debugLog(isComma?
"Отмена умной запятой CE (Backspace)":"Отмена автозамены CE (Backspace)"),wasSnippet&&undoSnippetId?sendBackgroundMessage(
{type:"T9_RECORD_USAGE_EVENT",kind:"snippet_undone",id:undoSnippetId},()=>{}):!wasSnippet&&!isComma&&sendBackgroundMessage({type:"T9_MARK_AU\
TOCORRECT_UNDO",id:undoLogId,actionId:undoActionId,original:originalWord,replaced:replacedWord,reason:undoReason},res=>{!options.skipAdaptiveToast&&
settings.adaptiveAutocorrect!==!1&&settings.showAutocorrectToast&&res&&res.adaptive&&res.adaptive.suppressedNow&&showStatusToast("Замена отк\
лючена",1600)}),!wasSnippet&&!isComma&&settings.learnOnUndo&&sendBackgroundMessage({type:"T9_LEARN_WORD",word:originalWord,source:"und\
o"},()=>{}),!0}return!1}function refreshAfterRender(target){const generation=++latestRequestId;editorFrame(()=>{generation===latestRequestId&&
!composing&&isTargetFocused(target)&&(pendingContinuation=null,updateForTarget(target,{ignoreDismissed:!0}))})}let pendingContinuation=null;
function captureContinuation(event){if(event.isTrusted===!1||isProgrammaticEdit||composing||event.isComposing||isFromOwnHost(event)||event.inputType===
"insertCompositionText"||event.inputType==="insertFromComposition"||(pendingContinuation=null,!isOpen||currentMode!=="prefix"||selectedIndex!==
0||!lastRenderedPrefix||!suggestions[0]||!activeTarget||!suggestionContext||popupEl?.getAttribute("data-ghost-mode")!=="inline"||event.type!==
"compositionstart"&&event.inputType!=="insertText"))return;const{el,kind}=activeTarget;if(previewOnly(el)||!suggestionContext())return;const text=kind===
"input"?el.value:el.textContent;if(!(!text.endsWith(lastRenderedPrefix)||kind==="input"&&el.selectionStart!==text.length)&&(pendingContinuation=
{el,text,prefix:lastRenderedPrefix,word:suggestions[0],source:suggestionSources[0]},event.type==="beforeinput")){const pending=pendingContinuation;
editorFrame(()=>{pendingContinuation===pending&&(pendingContinuation=null)})}}function handlePreviewInput(event){if(isProgrammaticEdit||composing||
event.isComposing)return;const node=getEventTarget(event);if(!previewOnly(node)||!isExtensionActiveOnSite(node))return;const target=resolveEditableTarget(
node);target&&(hidePopup(!0),refreshAfterRender(target))}function handleInput(event){if(isProgrammaticEdit||isFromOwnHost(event)||(["insertT\
ext","insertCompositionText","insertFromComposition"].includes(event.inputType)||(layoutEpoch+=1),checkSpaNavigation(),suggestionContext&&event.
inputType==="insertText"&&!event.isComposing&&continueSuggestionView(),suggestionContext&&hidePopup(!0),event.isComposing||composing))return;
const continuation=pendingContinuation;pendingContinuation=null,selToolbarOpen&&hideSelectionToolbar(!0);const rawNode=getEventTarget(event),
target=resolveEventEditableTarget(rawNode);if(!isExtensionActiveOnSite(rawNode||target&&target.el)){resetRuntimeState();return}if(!target||!isContextTargetAllowed(
target)){resetRuntimeState();return}if(event.isTrusted===!1){latestAutocorrectRequestId+=1,layoutEpoch+=1,pendingAutoTrigger=null,pendingContinuation=
null,lastAutocorrect=null,lastAcceptedSuggestion=null,watchTargetAttributes(target.el),updateForTarget(target,{ignoreDismissed:!0});return}if(recordTypingBurstActivity(
target,event),target&&event.inputType!=="historyUndo"&&event.inputType!=="historyRedo"&&(punctuationHistory.delete(target.el),punctuationExceptions.
has(target.el)&&!(target.kind==="input"?target.el.value:target.el.textContent)&&punctuationExceptions.delete(target.el)),target&&target.kind===
"input"&&restoreInputSelection(target.el,event.inputType),event.inputType==="historyUndo"||event.inputType==="historyRedo"||event.inputType===
"insertFromPaste"){event.inputType==="historyUndo"&&observePunctuationUndo(target),checkPendingLateEdits(target),latestRequestId+=1,layoutEpoch+=
1,latestAutocorrectRequestId+=1,pendingAutoTrigger=null,lastAutocorrect=null,hidePopup();return}if(!target){resetRuntimeState();return}if(watchTargetAttributes(
target.el),pendingAutoTrigger){let matchesExpectedTrigger=!1;if((typeof pendingAutoTrigger.createdAt!="number"||Date.now()-pendingAutoTrigger.
createdAt<=1500)&&pendingAutoTrigger.el===target.el&&pendingAutoTrigger.kind===target.kind)if(target.kind==="input"){const el=target.el,val=el.
value||"",caret=el.selectionStart,endWithTrig=pendingAutoTrigger.endWithTrigger;typeof caret=="number"&&caret===el.selectionEnd&&caret>=endWithTrig&&
caret<=endWithTrig+FAST_TYPING_ASYNC_MAX_AFTER&&val.slice(pendingAutoTrigger.start,endWithTrig)===pendingAutoTrigger.slice&&(pendingAutoTrigger.
expectedContextPrefix==null||val.slice(Math.max(0,pendingAutoTrigger.start-48),pendingAutoTrigger.start)===pendingAutoTrigger.expectedContextPrefix)&&
!/[\r\n]/.test(val.slice(endWithTrig,caret))&&(matchesExpectedTrigger=!0)}else{const sel=getSelectionForNode(target.el);if(sel&&sel.rangeCount>
0&&sel.isCollapsed){const caretRange=sel.getRangeAt(0);if(target.el.contains(caretRange.startContainer)){const normBack=collectBackwardSegments(
target.el,caretRange,pendingAutoTrigger.slice.length+FAST_TYPING_ASYNC_MAX_AFTER+4).map(s=>s.text).join("").replace(/\u00A0/g," "),idx=normBack.
lastIndexOf(pendingAutoTrigger.slice);if(idx>=0){const afterLen=normBack.length-(idx+pendingAutoTrigger.slice.length);afterLen>=0&&afterLen<=
FAST_TYPING_ASYNC_MAX_AFTER&&!/[\r\n]/.test(normBack.slice(idx+pendingAutoTrigger.slice.length))&&(idx===0||!WORD_CHAR_RE.test(normBack[idx-
1]))&&(matchesExpectedTrigger=!0)}}}}matchesExpectedTrigger||(pendingAutoTrigger=null,latestAutocorrectRequestId+=1)}else latestAutocorrectRequestId+=
1;if(lastAutocorrect=null,lastAcceptedSuggestion=null,lastAutoInsertedSpace=null,undoneSignature=null,lastCommittedTokenSig=null,lastCompletedByT9Sig=
null,checkPendingLateEdits(target),target.kind==="contenteditable"&&target.el.closest&&target.el.closest('.ProseMirror, [data-slate-editor="\
true"]')){refreshAfterRender(target);return}const appended=continuation&&continuation.el===target.el&&event.data?.length===1&&["insertText",
"insertCompositionText","insertFromComposition"].includes(event.inputType)&&(target.kind==="input"?target.el.value:target.el.textContent)===
continuation.text+event.data;updateForTarget(target,{ignoreDismissed:!0,continuation:appended?continuation:null})}let composing=!1;function handleKeyDown(event){
if(event.isTrusted===!1||isProgrammaticEdit||!settingsReady||isFromOwnHost(event)||event.isComposing)return;checkSpaNavigation();const rawNode=getEventTarget(
event),target=resolveEventEditableTarget(rawNode),targetNode=rawNode||target&&target.el;if(target&&watchTargetAttributes(target.el),settings.
enabled&&settings.pauseTabHotkey&&!(targetNode&&targetNode.closest&&targetNode.closest('[data-t9-ignore="true"]'))&&SETTINGS_MOD&&SETTINGS_MOD.
eventMatchesShortcut(event,settings.pauseTabHotkey)){event.preventDefault(),event.stopPropagation(),isTabPaused=!isTabPaused,isTabPaused?(resetRuntimeState(),
showStatusToast("Т9 на паузе на этой вкладке",1600),debugLog("Пауза вкладки включена")):(showStatusToast(
"Т9 снова активен на этой вкладке",1600),debugLog("Пауза вкладки снята"));return}if(!isExtensionActiveOnSite(
targetNode)||(event.key==="Escape"&&!composing&&(!isOpen||previewOnly(targetNode))&&(latestRequestId+=1,pendingContinuation=null,(isOpen||suggestionContext)&&
hidePopup(!0)),composing||previewOnly(targetNode)||event.key==="AltGraph"||event.getModifierState&&event.getModifierState("AltGraph"))||(suggestionContext&&
!suggestionContext()&&hidePopup(!0),event.key==="Alt"&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&setProtectedAltExpanded(!0),event.key===
"Control"||event.key==="Alt"||event.key==="Shift"||event.key==="Meta"))return;if(settings.layoutHotkey&&target){const matchedCustom=SETTINGS_MOD?
SETTINGS_MOD.eventMatchesShortcut(event,settings.layoutHotkey):!1,isDefaultPauseFallback=settings.layoutHotkey==="Alt+R"&&!event.ctrlKey&&!event.
altKey&&!event.metaKey&&event.key==="Pause";if(matchedCustom||isDefaultPauseFallback){if(target.kind==="contenteditable"){const sel=getSelectionForNode(
target.el);if(sel&&sel.rangeCount&&!sel.isCollapsed&&!canReplaceRange(target.el,sel.getRangeAt(0)))return}event.preventDefault(),event.stopPropagation(),
convertLayoutByHotkey(target);return}}if(settings.emojiSuggestions&&isOpen&&currentEmoji&&event.altKey&&!event.ctrlKey&&!event.metaKey&&(event.
code==="KeyE"||(event.key||"").toLowerCase()==="e"||(event.key||"").toLowerCase()==="у")){event.preventDefault(),event.stopPropagation(),applyEmojiSuggestion();
return}if(settings.digitSelectionMode==="alt_digits"&&isOpen&&suggestions.length>0&&target&&activeTarget&&target.el===activeTarget.el&&event.
altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey){let digitNum=0;/^Digit[1-8]$/.test(event.code||"")?digitNum=Number(event.code.slice(
5)):event.key>="1"&&event.key<="8"&&(digitNum=Number(event.key));const maxDigits2=Math.min(settings.maxSuggestions||5,8);if(digitNum>=1&&digitNum<=
maxDigits2){const digitIdx=digitNum-1;if(digitIdx<suggestions.length){applySuggestion(digitIdx)&&(event.preventDefault(),event.stopPropagation());
return}}}if(event.key==="ArrowRight"&&!!event.ctrlKey!=!!event.altKey&&!event.shiftKey&&!event.metaKey&&isOpen&&activeTarget&&target&&target.
el===activeTarget.el&&currentMode!=="calc"&&suggestions[selectedIndex]&&String(suggestions[selectedIndex]).indexOf(" ")>0&&!hasTextAfterCaretOnLine(
activeTarget)){applySuggestion(selectedIndex,{firstWordOnly:!0})&&(event.preventDefault(),event.stopPropagation());return}if(event.ctrlKey||
event.altKey||event.metaKey){isOpen&&hidePopup();return}if(!target){isOpen||selToolbarOpen||lastAutocorrect||lastAcceptedSuggestion||pendingAutoTrigger?
resetRuntimeState():hideSelectionToolbar();return}if(selToolbarOpen){if(event.key==="Escape"){event.preventDefault(),event.stopPropagation(),
hideSelectionToolbar();return}event.key!=="Shift"&&event.key!=="ArrowLeft"&&event.key!=="ArrowRight"&&event.key!=="ArrowUp"&&event.key!=="Ar\
rowDown"&&event.key!=="Home"&&event.key!=="End"&&hideSelectionToolbar(!0)}if(event.key==="Backspace"&&!event.shiftKey){if(tryUndoLastAutocorrect(
target)){event.preventDefault(),event.stopPropagation();return}if(tryUndoLastAcceptedSuggestion(target)){event.preventDefault(),event.stopPropagation();
return}tryRollbackAcceptedSelection(target)}if(lastAutoInsertedSpace&&(SMART_PUNCT_WITH_SPACE.has(event.key)||SMART_PUNCT_NO_SPACE.has(event.
key))&&trySmartPunctuation(target,event.key)){recordSpeed(target,1,SMART_PUNCT_WITH_SPACE.has(event.key)?1:0),event.preventDefault(),event.stopPropagation(),
lastAutocorrect=null,hidePopup();return}if(event.key===" "&&!event.shiftKey&&tryDoubleSpaceToDot(target)){recordSpeed(target,1,1),event.preventDefault(),
event.stopPropagation(),lastAutocorrect=null,lastAutoInsertedSpace=null,hidePopup();return}if(!event.shiftKey&&LOWERCASE_LETTER_RE.test(event.
key||"")&&shouldAutoCapitalize(target)){const upper=event.key.toUpperCase();if(target.kind==="input"){const caret=target.el.selectionStart;if(!replaceInputFieldText(
target.el,upper,caret,caret))return}else{const sel=getSelectionForNode(target.el);if(sel&&sel.rangeCount>0){const caretRange=sel.getRangeAt(
0).cloneRange();if(caretRange.collapse(!0),!replaceContentEditableText(target.el,caretRange,upper))return}else return}recordSpeed(target,1,1),
event.preventDefault(),event.stopPropagation(),updateForTarget(target,{ignoreDismissed:!0});return}if(event.key==="Tab"&&!event.shiftKey&&settings.
snippetsEnabled&&(settings.snippetTriggerMode==="tab"||settings.snippetTriggerMode==="both")){const wordInfo=getTokenBeforeCursor(target);if(wordInfo&&
!wordInfo.isMidWord&&wordInfo.snippet){const snipExpanded=formatSnippetExpansion(wordInfo.snippet.expansion,wordInfo.snippet.rawTrigger,wordInfo.
snippet.caseSensitive),snipSig=getFieldSignature(target,wordInfo);if(undoneSignature!==snipSig){applyAutocorrectNow(target,wordInfo,snipExpanded,
"",!0)&&(event.preventDefault(),event.stopPropagation());return}}}const wantTabAccept=settings.acceptKey==="tab"||settings.acceptKey==="both",
wantEnterAccept=settings.acceptKey==="enter"||settings.acceptKey==="both";if(event.key==="Enter"&&!event.shiftKey&&wantEnterAccept&&isOpen&&
suggestions.length>0&&activeTarget&&target.el===activeTarget.el){applySuggestion(selectedIndex)&&(event.preventDefault(),event.stopPropagation());
return}if(AUTOCORRECT_TRIGGERS.has(event.key)||event.key==="Enter"){lastAutocorrect=null;const wordInfo=getTokenBeforeCursor(target);if(wordInfo&&
wordInfo.mode==="calc"&&event.key!=="Enter"||settings.autocorrectLayout&&settings.layoutDirection!=="ru_to_en"&&(!Array.isArray(settings.enabledLanguages)||
settings.enabledLanguages.length===0||settings.enabledLanguages.includes("ru"))&&EN_TO_RU_LAYOUT_PUNCT_TRIGGERS.has(event.key)&&!(wordInfo&&
/[bt]i$/i.test(wordInfo.prefix)&&/[.,]/.test(event.key))&&wordInfo&&wordInfo.mode==="prefix"&&!wordInfo.isMidWord&&EN_TO_RU_LAYOUT_CHARS_RE.
test(wordInfo.prefix)&&(currentAutocorrect&&currentAutocorrect.signature===getFieldSignature(target,wordInfo)&&currentAutocorrect.reason==="\
layout"||EN_TO_RU_LAYOUT_PUNCT_RE.test(wordInfo.prefix)||!/[aeiouy]/i.test(wordInfo.prefix)))return;if(event.key!=="Enter"&&settings.snippetsEnabled&&
(settings.snippetTriggerMode==="space"||settings.snippetTriggerMode==="both")&&wordInfo&&!wordInfo.isMidWord&&wordInfo.snippet){const snipExpanded=formatSnippetExpansion(
wordInfo.snippet.expansion,wordInfo.snippet.rawTrigger,wordInfo.snippet.caseSensitive),snipSig=getFieldSignature(target,wordInfo);if(undoneSignature!==
snipSig){applyAutocorrectNow(target,wordInfo,snipExpanded,event.key,!0)&&(event.preventDefault(),event.stopPropagation());return}}if(wordInfo&&
wordInfo.mode==="prefix"&&!wordInfo.isMidWord){const signature=getFieldSignature(target,wordInfo),wantYo=settings.yoMode==="force",isIgnored=ignoredWordsSet.
has(wordInfo.prefix.toLowerCase()),canAuto=!isIgnored&&wordInfo.canAutocorrect&&(settings.autocorrectTypos||settings.autocorrectLayout||wantYo);
if(event.key!=="Enter"&&canAuto&&undoneSignature!==signature&&currentAutocorrect&&currentAutocorrect.signature===signature&&currentAutocorrect.
word!==wordInfo.prefix&&!ignoredWordsSet.has(currentAutocorrect.word.toLowerCase())){applyAutocorrectNow(target,wordInfo,currentAutocorrect.
word,event.key,currentAutocorrect.reason==="snippet",currentAutocorrect.reason)&&(event.preventDefault(),event.stopPropagation());return}!isIgnored&&
!isSensitiveField(target.el)&&recordSessionTopicWord(wordInfo.prefix,target);const isDuplicateWordTrigger=event.key===" "&&settings.autocorrectTypos&&
!isIgnored&&!(settings.ignoreUppercase&&isAllUppercaseToken(wordInfo.prefix))&&!!(wordInfo.prevWord&&wordInfo.prevWord.toLowerCase()===wordInfo.
prefix.toLowerCase()),isPotentialBrokenJoin=event.key===" "&&settings.autocorrectTypos&&!isIgnored&&!(settings.ignoreUppercase&&isAllUppercaseToken(
wordInfo.prefix))&&wordInfo.prefix.length>=2&&!!(wordInfo.prevWord&&wordInfo.prevWord.length>=2&&wordInfo.prevWord.length+wordInfo.prefix.length>=
5),prevLowTrigger=wordInfo.prevWord?wordInfo.prevWord.toLowerCase():"",currLowTrigger=wordInfo.prefix.toLowerCase(),isPotentialLookbackOrShortEn=settings.
autocorrectLayout&&settings.layoutDirection!=="ru_to_en"&&settings.autocorrectAggressiveness!=="soft"&&!isIgnored&&!!(prevLowTrigger&&wordInfo.
prevWord===prevLowTrigger&&/^(?:b|d|c|r|e|j|z|yf|yt|gj|pf|yj|jn|lj|bp|bv|jy|ns|vs|ds|nj|lf|ye)$/.test(prevLowTrigger))||settings.autocorrectTypos&&
settings.autocorrectAggressiveness!=="soft"&&!isIgnored&&!(settings.ignoreUppercase&&isAllUppercaseToken(wordInfo.prefix))&&(currLowTrigger===
"im"||!!(prevLowTrigger&&(prevLowTrigger==="a"||prevLowTrigger==="an"||prevLowTrigger==="i"||prevLowTrigger==="im"||prevLowTrigger==="ive"||
prevLowTrigger==="ill"||prevLowTrigger==="its"||prevLowTrigger==="were"||prevLowTrigger==="well"||prevLowTrigger==="все"||prevLowTrigger===
"всё"||prevLowTrigger==="ни"||currLowTrigger==="то"||currLowTrigger==="таки"))),willRunAsyncAuto=event.key!=="Enter"&&undoneSignature!==
signature&&(canAuto||isDuplicateWordTrigger||isPotentialBrokenJoin||isPotentialLookbackOrShortEn),commitSig=`${wordInfo.start}:${wordInfo.end}\
:${wordInfo.prefix}`,shouldCommit=!isIgnored&&!wordInfo.isLayoutPunct&&settings.learningEnabled&&lastCommittedTokenSig!==commitSig,skipBoostAndBigram=lastCompletedByT9Sig===
commitSig,commitRawNow=()=>{!shouldCommit||!isContextTargetAllowed(target)||(lastCommittedTokenSig=commitSig,lastCompletedByT9Sig=null,sendBackgroundMessage(
{type:"T9_COMMIT_WORD",word:wordInfo.prefix,prevWord:wordInfo.prevWord||null,prev2Word:wordInfo.prev2Word||null,skipBoostAndBigram,learningEnabled:settings.
learningEnabled,autoLearnThreshold:settings.autoLearnThreshold},()=>{}))};if(event.key===" "&&tryApplySmartRussianComma(target)){commitRawNow(),
event.preventDefault(),event.stopPropagation(),hidePopup();return}willRunAsyncAuto?(shouldCommit&&(lastCommittedTokenSig=commitSig,lastCompletedByT9Sig=
null),tryAsyncAutocorrectAfterTrigger(target,wordInfo,event.key,{shouldCommit:!isIgnored&&settings.learningEnabled,commitRawIfNoFix:shouldCommit,
skipBoostAndBigram})):(commitRawNow(),wordInfo.canAutocorrect||debugLog("Пропуск автозамены (короткое слово или КАПС)"))}else if(event.
key===" "&&tryApplySmartRussianComma(target)){event.preventDefault(),event.stopPropagation(),hidePopup();return}event.key===" "&&!event.defaultPrevented&&
visibleView?.el===target.el&&finishSuggestionView("continued"),hidePopup();return}if(!isOpen||suggestions.length===0||!activeTarget||target.
el!==activeTarget.el)return;if(event.key==="Tab"&&!event.shiftKey&&wantTabAccept){applySuggestion(selectedIndex)&&(event.preventDefault(),event.
stopPropagation());return}if(event.key==="ArrowRight"&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&settings.popupLayout===
"ghost"&&popupEl&&popupEl.getAttribute("data-ghost-mode")==="inline"&&!hasTextAfterCaretOnLine(activeTarget)){applySuggestion(selectedIndex)&&
(event.preventDefault(),event.stopPropagation());return}const maxDigits=Math.min(settings.maxSuggestions||5,8);if(!event.shiftKey&&!event.ctrlKey&&
!event.altKey&&!event.metaKey&&(event.key>="0"&&event.key<="9"||/^Numpad[0-9]$/.test(event.code||""))){const isNumpad=/^Numpad/.test(event.code||
"");if(settings.digitSelectionMode==="digits"&&currentMode!=="next"&&currentMode!=="calc"&&!isNumpad&&event.key>="1"&&event.key<=String(maxDigits)){
const digitIdx=Number(event.key)-1;if(digitIdx>=0&&digitIdx<suggestions.length){applySuggestion(digitIdx)&&(event.preventDefault(),event.stopPropagation());
return}}return}if(event.key==="ArrowDown"){event.preventDefault(),event.stopPropagation(),selectedIndex=(selectedIndex+1)%suggestions.length,
updateSelectionClasses();return}if(event.key==="ArrowUp"){event.preventDefault(),event.stopPropagation(),selectedIndex=(selectedIndex-1+suggestions.
length)%suggestions.length,updateSelectionClasses();return}if(event.key==="Delete"&&event.shiftKey){event.preventDefault(),event.stopPropagation(),
ignoreSuggestionAtIndex(selectedIndex);return}if(event.key==="Escape"){event.preventDefault(),event.stopPropagation(),latestRequestId+=1;const wordInfo=getTokenBeforeCursor(
activeTarget);if(currentMode==="prefix"&&suggestions.length>0&&wordInfo&&wordInfo.mode==="prefix"&&wordInfo.prefix&&!(currentAutocorrect&&currentAutocorrectReason===
"snippet")&&!isSensitiveField(activeTarget.el)){const dismissedWord=suggestions[selectedIndex]||suggestions[0];dismissedWord&&(activeUsagePopup&&
(activeUsagePopup.dismissed=!0),settings.learningEnabled?sendBackgroundMessage({type:"T9_RECORD_DISMISSAL",prefix:wordInfo.prefix,word:dismissedWord},
()=>{}):sendBackgroundMessage({type:"T9_RECORD_USAGE_EVENT",kind:"suggestion_dismissed",count:1},()=>{}))}dismissedSignature=wordInfo?getFieldSignature(
activeTarget,wordInfo):null,debugLog("Плашка закрыта по Esc"),hidePopup()}}function handleKeyUp(event){if(event.isTrusted!==!1&&
event.key==="Alt"){setProtectedAltExpanded(!1);return}if(isProgrammaticEdit||isFromOwnHost(event)||event.isComposing)return;const rawNode=getEventTarget(
event),target=resolveEventEditableTarget(rawNode);if(!target||!isExtensionActiveOnSite(target.el)||!isTargetFocused(target)){selToolbarOpen&&
hideSelectionToolbar();return}const key=event.key||"";if((event.ctrlKey||event.metaKey)&&!event.altKey&&key.toLowerCase()==="a"||(key==="Shi\
ft"||key==="Control"||key==="Meta")){updateSelectionToolbar(target);return}event.ctrlKey||event.altKey||event.metaKey||key!=="ArrowLeft"&&key!==
"ArrowRight"&&key!=="Home"&&key!=="End"&&!(event.shiftKey&&(key==="ArrowUp"||key==="ArrowDown"))||(lastAutocorrect=null,!updateSelectionToolbar(
target)&&(key==="ArrowLeft"||key==="ArrowRight"||key==="Home"||key==="End")&&updateForTarget(target))}function handleMouseUp(event){if(isFromOwnHost(
event))return;checkSpaNavigation();const rawNode=getEventTarget(event);if(rawNode&&isPrivateContextBranch(rawNode)){resetRuntimeState();return}
const directTarget=resolveEditableTarget(rawNode);if(!directTarget){const activeFallback=resolveEditableTarget(getDeepActiveElement());if(activeFallback&&
isExtensionActiveOnSite(activeFallback.el)){lastAutocorrect=null,lastAcceptedSuggestion=null,editorFrame(()=>{isTargetFocused(activeFallback)&&
isExtensionActiveOnSite(activeFallback.el)?updateSelectionToolbar(activeFallback)||hidePopup():(hidePopup(),hideSelectionToolbar())});return}
hidePopup(),hideSelectionToolbar();return}const target=directTarget;if(!isExtensionActiveOnSite(target.el)){hidePopup(),hideSelectionToolbar();
return}lastAutocorrect=null,lastAcceptedSuggestion=null,editorFrame(()=>{if(isTargetFocused(target)&&isExtensionActiveOnSite(target.el)){if(updateSelectionToolbar(
target))return;updateForTarget(target,{ignoreDismissed:!0})}})}function handleFocusOut(event){isFromOwnHost(event)||(pendingContinuation=null,
finishSuggestionView("closed"),composing=!1,suggestionContext&&hidePopup(!0),editorFrame(()=>{const activeFocused=activeTarget&&isTargetFocused(
activeTarget),selFocused=selToolbarTarget&&isTargetFocused(selToolbarTarget);selFocused||hideSelectionToolbar(),activeFocused||(selFocused||
resetContextPrivacyState(),selFocused||stopWatchingTargetAttributes(),latestRequestId+=1,layoutEpoch+=1,latestAutocorrectRequestId+=1,pendingAutoTrigger=
null,mirrorStyleCache=null,dismissedSignature=null,lastAutocorrect=null,lastAcceptedSuggestion=null,flushClientLatency(),flushTypingStats(!0),
hideAutocorrectToast(!0),hidePopup())}))}function handleImmediateDismiss(){performance.now()<ignoreScrollUntil||(latestRequestId+=1,layoutEpoch+=
1,latestAutocorrectRequestId+=1,pendingAutoTrigger=null,hidePopup(!0),hideAutocorrectToast(!0),hideSelectionToolbar(!0))}function isInternalTargetScroll(scrollTarget){
if(!scrollTarget||scrollTarget===document||scrollTarget===window||scrollTarget===document.documentElement||scrollTarget===document.body||scrollTarget.
nodeType!==1)return!1;const matchesEl=el=>!!(el&&(el===scrollTarget||typeof el.contains=="function"&&el.contains(scrollTarget)));if(matchesEl(
activeTarget&&activeTarget.el)||matchesEl(selToolbarTarget&&selToolbarTarget.el)||matchesEl(pendingAutoTrigger&&pendingAutoTrigger.el))return!0;
const queryEl=suggestionTarget&&suggestionTarget.el;if(!queryEl||!suggestionContext)return!1;let relevant=matchesEl(queryEl);if(!relevant&&settings.
popupLayout==="ghost"){for(let node=ghostParent(queryEl);node;node=ghostParent(node))if(node===scrollTarget){relevant=!0;break}}return relevant&&
suggestionContext()}let ghostObserver=null,ghostStyleObserver=null,ghostField=null;const ghostRoots=[];function stopWatchingGhostGeometry(){
ghostObserver?.disconnect(),ghostObserver=null,ghostStyleObserver?.disconnect(),ghostStyleObserver=null,ghostField=null;for(const root of ghostRoots)
root.removeEventListener?.("scroll",handleScrollEvent,!0);ghostRoots.length=0}function watchGhostGeometry(el){if(ghostField!==el){if(stopWatchingGhostGeometry(),
ghostField=el,typeof ResizeObserver=="function"){const reposition=()=>{ghostField===el&&isOpen&&(mirrorStyleCache=null,scheduleReposition())};
ghostObserver=new ResizeObserver(reposition),ghostObserver.observe(el),ghostStyleObserver=new MutationObserver(reposition);for(let node=ghostParent(
el);node;node=ghostParent(node))ghostObserver.observe(node),ghostStyleObserver.observe(node,{attributes:!0,attributeFilter:["style","class"]})}
for(let root=el.getRootNode?.();root?.host;root=root.host.getRootNode())root.addEventListener("scroll",handleScrollEvent,{capture:!0,passive:!0}),
ghostRoots.push(root)}}function scheduleReposition(){if(scrollRepositionRaf||typeof requestAnimationFrame!="function")return;let ran=!1;const id=editorFrame(
()=>{ran=!0,scrollRepositionRaf=0,isOpen&&activeTarget&&isTargetFocused(activeTarget)&&positionPopup(activeTarget,null),selToolbarOpen&&selToolbarTarget&&
isTargetFocused(selToolbarTarget)&&updateSelectionToolbar(selToolbarTarget)});ran||(scrollRepositionRaf=id||0)}function handleScrollEvent(event){
if(!ghostField&&performance.now()<ignoreScrollUntil)return;const scrollTarget=event?getEventTarget(event)||event.target:null;if(isInternalTargetScroll(
scrollTarget)||ghostField&&scrollTarget?.nodeType===1){scheduleReposition();return}latestRequestId+=1,(!pendingAutoTrigger||!isTargetFocused(
{kind:pendingAutoTrigger.kind,el:pendingAutoTrigger.el}))&&(layoutEpoch+=1,latestAutocorrectRequestId+=1,pendingAutoTrigger=null),hidePopup(
!0),hideAutocorrectToast(!0),hideSelectionToolbar(!0)}function handleCompositionEnd(event){composing=!1;const session=speedComposition;if(speedComposition=
null,event.isTrusted===!1||isProgrammaticEdit||isFromOwnHost(event))return;const rawNode=getEventTarget(event),target=resolveEventEditableTarget(
rawNode);!target||!isExtensionActiveOnSite(target.el)||(session&&session.el===target.el&&event.data&&recordManualEdit(target,session.start,session.
selected,event.data),refreshAfterRender(target))}function activateRuntime(){if(runtimeActivated)return;runtimeActivated=!0,initSettingsSync(),
typeof document.removeEventListener=="function"&&(document.removeEventListener("focusin",handleFocusInBootstrap,!0),document.removeEventListener(
"input",handleInputBootstrap,!0));function listen(source,event,callback,options){source?.addEventListener?.(event,e=>{settingsReady?callback(
e):checkingDisclosure&&event==="input"&&(pendingPolicyRefresh=!0)},options)}listen(document,"focusin",event=>{if(isFromOwnHost(event))return;
checkSpaNavigation();const rawNode=getEventTarget(event),target=resolveEventEditableTarget(rawNode);target&&isExtensionActiveOnSite(target.el)?
(contextScopeEl!==target.el&&resetContextPrivacyState(target.el),watchTargetAttributes(target.el)):resetRuntimeState()},!0),listen(document,
"beforeinput",captureSpeedBefore,!0),listen(document,"beforeinput",captureContinuation,!0),listen(document,"beforeinput",handlePreviewInput,
!0),listen(document,"input",handleInput,!0),listen(document,"compositionstart",event=>{event.isTrusted!==!1&&(captureContinuation(event),captureSpeedBefore(
event),speedComposition=speedBefore,speedBefore=null,composing=!0,latestRequestId+=1,latestAutocorrectRequestId+=1,pendingAutoTrigger=null,hidePopup(
!0))},!0),listen(document,"selectionchange",()=>{if(isProgrammaticEdit||!suggestionContext||suggestionContext())return;hidePopup(!0);const el=getDeepActiveElement();
if(!composing&&el?.classList?.contains("ProseMirror")){const sel=getSelectionForNode(el);sel?.rangeCount&&sel.isCollapsed&&el.contains(sel.focusNode)&&
sel.focusNode.nodeType===1&&editorRange(el,sel).startContainer.nodeType===3&&refreshAfterRender({kind:"contenteditable",el})}},!0),listen(document,
"compositionend",handleCompositionEnd,!0),listen(document,"keydown",handleKeyDown,!0),listen(document,"keyup",handleKeyUp,!0),listen(document,
"mouseup",handleMouseUp,!0),listen(document,"focusout",handleFocusOut,!0),listen(document,"visibilitychange",()=>{document.hidden&&(resetContextPrivacyState(),
lastAutocorrect=null,flushClientLatency(),flushTypingStats(!0),handleImmediateDismiss())}),window.addEventListener("pagehide",e=>{e.persisted&&
stopEditor()}),window.addEventListener("pageshow",e=>{e.persisted&&checkDisclosure()}),listen(window,"popstate",checkSpaNavigation),listen(window,
"hashchange",checkSpaNavigation);try{typeof navigation<"u"&&navigation&&typeof navigation.addEventListener=="function"&&listen(navigation,"c\
urrententrychange",checkSpaNavigation)}catch{}listen(window,"blur",()=>{resetContextPrivacyState(),lastAutocorrect=null,lastAcceptedSuggestion=
null,flushClientLatency(),flushTypingStats(!0),handleImmediateDismiss()}),listen(window,"scroll",handleScrollEvent,{capture:!0,passive:!0}),
listen(window,"resize",()=>{mirrorStyleCache=null,ghostField?scheduleReposition():handleImmediateDismiss()},{passive:!0}),listen(window.visualViewport,
"resize",scheduleReposition,{passive:!0}),listen(window.visualViewport,"scroll",scheduleReposition,{passive:!0}),debugLog("Ленивая инициализ\
ация: настройки и обработчики ввода активированы при первом фокусе")}function potentialEditor(el){
return el&&(el.tagName==="INPUT"||el.tagName==="TEXTAREA"||el.isContentEditable||el.getAttribute?.("contenteditable")==="true")}function handleFocusInBootstrap(event){
if(!(runtimeActivated||!potentialEditor(getEventTarget(event)))&&(activateRuntime(),settingsReady)){const target=resolveEventEditableTarget(
getEventTarget(event));target&&isExtensionActiveOnSite(target.el)&&watchTargetAttributes(target.el)}}function handleInputBootstrap(event){runtimeActivated||
(activateRuntime(),settingsReady?handleInput(event):checkingDisclosure&&(pendingPolicyRefresh=!0))}document.addEventListener("focusin",handleFocusInBootstrap,
!0),document.addEventListener("input",handleInputBootstrap,!0),potentialEditor(getDeepActiveElement())&&activateRuntime()})();
