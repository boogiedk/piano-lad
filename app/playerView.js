import {hints,hintSettings,modeButtons,barsOf} from './coaching.js'
import {icon} from './art.js'
import {pitch,score,keyboard,sections} from './score.js'
import {keyboardSpan,activity,accuracy,levels} from './material.js'
import {clock,isQuiz,allowsHand,hasChoices,mask,percent} from './play.js'
import {btn,ctl,ib,esc,details,connection} from './views.js'
import {nav,routeLink} from './links.js'
import {topicPath} from './routes.js'
import {log,prefs} from './storage.js'

const directions=['Ниже','Та же нота','Выше']
export function keyRange(s){
  if(s.key==='echo'||s.key==='ear')return [60,72]
  if(s.key==='flash'&&s.level===2||s.key==='review'&&s.weak.some(n=>n<60))return [48,72]
  return keyboardSpan(s.events)
}
export function questionBox(s,playing){
  const ear=s.key==='ear'
  const q=ear?{q:'Как звучит вторая нота?',options:directions,why:s.events.map(e=>pitch(e.notes[0])).join('  →  ')}:s.question
  return `<article class="paper quiz"><div class="overline">Вопрос ${ear?s.round+1:s.pos+1}${s.isTimed?'':' из 8'}</div>
  <h2>${esc(q.q)}</h2>
  ${ear?btn('listen',icon('volume')+(playing?'Звучит…':'Послушать пару'),'secondary',playing?'disabled':''):''}
  <div class="answers">${q.options.map((o,i)=>{
   const c=s.answer?.expected===i?'yes':s.answer?.i===i?'no':''
   return btn('answer:'+i,`<b>${i+1}</b>${esc(o)} ${c?icon(c==='yes'?'check':'close'):''}`,c,s.answer||ear&&(!s.listened||playing)?'disabled':'')
  }).join('')}</div>
  ${s.answer?`<div class="notice"><b>${s.feedback}.</b> ${ear&&s.level>0?'Теперь найди второй звук на клавишах.':esc(q.why)}</div>${btn('more',(ear&&s.level>0?'Найти ноту':(ear?s.round:s.pos)===7?'К результатам':'Дальше')+icon('arrow'),'cta full')}`:''}</article>`
}
export function player(s,status){
 const choice=hasChoices(s.key)&&s.earStage!=='note',piece=s.item.type==='piece',h=hints(s)
 const labels=h.names!=null
 return `<div class="studio outer">
 <div class="playtop"><div class="row gap8">${ib('pause','pause','Приостановить')}<div><div class="overline">${s.inCourse?'Курс · Занятие '+(s.block.courseDay+1)+' · '+(s.block.slot+1)+'/6':s.plan.length>1?'Часть '+(s.index+1)+' из '+s.plan.length:s.item.tag}</div><h2>${s.plan[s.index].tech||s.item.name}</h2></div></div>
 <div class="row gap8"><span id="counter"></span>${choice?'':`<span id="connect">${connection(status)}</span>`}${ib('exit','close','Закончить')}</div></div>
 <div id="track" class="track"><i></i></div>
 <div class="playTools"><div id="summary"></div><div class="row gap8">
 ${!choice?ib('playingSettings','sliders','Настроить упражнение'):''}${ib('tip','help','Как играть')}
 ${s.inCourse||s.isTimed||s.plan.length>1?btn('skip',(s.inCourse?'Пропустить':'Дальше')+icon('skip',16),'secondary small'):''}</div></div>
 ${s.inCourse?`<div class="stageHint" id="stageHint">${esc(s.roundTask||s.plan[s.index].cue)}</div>`:''}
 ${choice?'<div id="question"></div>':`<article class="paper scorebox">
   ${modeButtons(s)}
   <div id="goal"></div><div id="score"></div><div id="lyrics" class="lyrics" hidden></div><div id="feedback" aria-live="polite"></div>
   ${s.earStage==='note'&&s.answer?btn('more','Продолжить'+icon('arrow',18),'cta mini'):''}</article>
   <div class="tools">
   ${piece?btn('listenAll',icon('volume',18)+'Целиком','secondary','id="listenAll"'):''}
   ${s.graded&&!s.silent&&!piece||['exam','flash','dynamics'].includes(s.key)?'':btn('listen',icon('volume',18)+(piece?'Фрагмент':'Послушать'),'secondary','id="listen"')}
   ${s.item.hasLyrics?btn('words','Слова','secondary'):''}
   ${mask(s.key)?'':btn('hint',icon('eye',18)+'Подсказки','secondary '+(h.target||h.names?'on':''))}
   ${s.silent||s.key==='flash'?'':btn('metro',icon('metro',18)+s.bpm+' уд/мин','secondary '+(s.metro?'on':''),'id="metro"')}
   ${ib('again','repeat','Начать упражнение сначала')}
   ${piece?btn('restartBar','К началу такта','secondary'):''}
   </div>
   <div class="row between keysHeader"><small id="incoming">Играй на инструменте или здесь</small><span class="overline" id="pedal"></span></div>
   <div class="keyboard" id="keys">${keyboard(...keyRange(s),h.names||'ru',labels,h.shortcuts)}</div>
   <div class="row between below"><small>${s.key==='echo'?'Первая цепочка начинается с до (C4).':'На ПК играй по буквам на клавишах.'} </small>${btn('exit','Завершить','link')}</div>`}</div>`
}
export function goalText(s,preview){
  const key=s.key,target=s.target||s.events.at(-1),h=hints(s)
  const name=n=>h.names?pitch(n,h.names):'Сыграй ноту'
  if(preview)return s.silent?'Слушай внимательно':'Слушай и следи за нотами'
  if(key==='ear')return 'Первый звук — '+pitch(s.earReference,prefs.names)+'. Найди второй.'
  if(s.pieceTimed&&s.phase==='ready')return 'Нажми «Играть с отсчётом»'
  if(s.phase==='countIn')return 'Приготовься · '+s.countIn
  if(key==='echo')return s.listened?'Повтори по памяти · '+(s.pos+1)+' из '+s.events.length:'Нажми «Послушать»'
  if(key==='exam')return 'Сыграй с листа · одна попытка на ноту'
  if(key==='flash')return 'Найди ноту · серия '+s.streak
  if(key==='dynamics')return name(target.notes[0])+(target.loud?' · ярко, от 72':' · тихо, до 71')
  if(key==='hold')return name(target.notes[0])+' · держи '+({1:'одну долю',2:'две доли',4:'четыре доли'})[target.beats]
  if(s.isPulse&&!target.notes.length)return 'Пауза · на «три» не играй'
  if(s.isPulse)return s.beatAt===null?(h.names?'Начни с '+name(target.notes[0]):'Начни на первую долю'):'Следуй за пульсом'
  const prefix=target.notes.length>1?(target.notes[0]<60&&target.notes.at(-1)>=60?'Обе руки':'Вместе'):
    (!s.item.scoreBars&&target.notes[0]<60||s.hand==='left'?'Левая рука':'Правая рука')
  return prefix+(h.names?'   ·   '+target.notes.map(n=>name(n)).join(' + '):'   ·   Сыграй выделенные ноты')
}
export function drawScore(s,preview,whole=null){
 if(whole)return score(whole,preview,{compact:innerWidth<=640||innerHeight<=540,hints:hints(s).fingers,meter:s.meter,clefs:s.item.scoreBars?['g']:null})
 let flash=s.key==='flash', events=flash?[s.target]:s.events
 let offset=s.from-1,cursor=flash?0:preview??s.pos
 if(s.key==='warm'&&s.hand==='both'&&innerHeight<=540){
  const half=cursor>=8
  events=half?s.events.slice(8):s.events.slice(0,8)
  if(half){cursor-=8;offset+=2}
 }
 return score(events,cursor,{
  compact:innerWidth<=640||innerHeight<=540, hints:hints(s).fingers,
  hide:s.silent,wrong:s.wrong&&!s.silent,verdicts:flash?[]:s.results.slice(s.key==='warm'&&offset===2?8:0),
  meter:s.meter,numberOffset:offset,clefs:s.hand==='left'?['f']:s.item.scoreBars?['g']:null
 })
}
export function feedback(s){
 if(s.feedback)return s.feedback
 if(s.key==='ear')return 'Слушай расстояние от первого звука. Попробуй спеть второй.'
 if(s.item.type==='piece'&&s.pieceTimed)return 'Играй без остановок. После фразы проверим ноты и ритм.'
 if(s.item.type==='piece')return 'Разбор · жду верную клавишу. Когда будешь готов, выбери «В темпе».'
 if(s.key==='balance')return 'Левая рука тише правой. На ПК удерживай Shift при нажатии верхней ноты.'
 if(s.key==='echo')return 'Начни от до (C4). Если нужно, послушай ещё раз.'
 if(s.key==='dynamics')return 'Касание выше — тише, ниже — ярче. На ПК громче с Shift.'
 if(s.key==='hold')return 'Отпусти клавишу, когда закончится последняя доля.'
 if(s.key==='triple')return s.events[0].beats===1?'Считай «раз, два, три».':'Считай «раз-и, два, три».'
 if(s.key==='rest')return 'Сыграй на «раз», «два» и «четыре».'
 if(s.key==='pulse')return 'Держи четверть одну долю, половинную две. Важно и время отпускания.'
 if(s.key==='exam')return 'Только высота и октава. Темп выбираешь сам.'
 if(s.key==='flash')return 'Отсчёт начнётся с первого нажатия.'
 if(s.item.bass&&s.hand==='both')return 'Держи бас весь такт, пока правая рука играет.'
 return s.key==='warm'?'Цифры — пальцы. Большой — 1, мизинец — 5.':s.item.help.split('. ')[0]+'.'
}
export function refreshInfo(s){
 const b=s.block, el=document.querySelector('#counter')
 if(!el)return
 const dur=s.isTimed?s.left:Math.floor(b.seconds)
 const val=clock(dur)
 if(el.textContent!==val)el.textContent=val
 let ratio=s.isTimed?b.seconds/s.limit:s.key==='ear'?s.round/8:s.pos/s.events.length
 const summary=`${b.ok} верно · ошибок ${b.miss}${s.item.type==='game'?' · очки '+b.points:''}`
 const summaryEl=document.querySelector('#summary')
 if(summaryEl.textContent!==summary)summaryEl.textContent=summary
 document.querySelector('#track i').style.width=100*Math.min(1,ratio)+'%'
}
export function config(s){
 const bars=barsOf(s.item)
 const field=(id,v)=>`<select aria-label="${id==='from'?'С такта':'До такта'}" id="${id}">${Array.from({length:bars},(_,i)=>`<option ${i+1===v?'selected':''}>${i+1}</option>`).join('')}</select>`
 return `<p>${esc(s.item.help)}</p>
 ${(!s.inCourse||bars)&&allowsHand(s.key)?`<label class="field">Рука<select id="hand">${[['both',s.item.bass||s.key==='hands'?'Обе руки':s.key==='warm'?'По очереди':'По умолчанию'],['right','Правая'],['left','Левая']].filter(([id])=>id!=='both'||s.item.bass||['hands','warm'].includes(s.key)).map(([id,t])=>`<option value="${id}" ${s.hand===id?'selected':''}>${t}</option>`).join('')}</select></label>`:''}
 ${bars?`<div class="field">Такты <div class="row gap8">${field('from',s.from)} — ${field('to',s.to||bars)}</div></div>`:''}
 <label>Темп · <b id="bpmValue">${s.bpm}</b> уд/мин<input id="bpm" type="range" min="40" max="140" step="2" value="${s.bpm}"></label>
 ${hintSettings(s)}
 <label>Громкость · <b id="volValue">${prefs.volume}</b>%<input id="vol" type="range" value="${prefs.volume}"></label>
 ${btn('apply','Применить','cta full')}<p class="tiny">${s.inCourse?'Подсказки сохраняются только для этого занятия. Для зачёта сыграй заданную фразу целиком.':bars?'При смене руки или тактов начнёшь фрагмент сначала. Можно включить цикл.':'Выбранные подсказки будут действовать в свободной игре.'}</p>
 ${!s.inCourse&&s.item.type==='piece'?btn('loop',icon('repeat',18)+(s.loop?'Выключить цикл':'Повторять фрагмент по кругу'),'secondary full'):''}`
}
export function summary(s){
 const row=s.record, result=s.summary, b=row.blocks.find(b=>b.retryBar)
 const key=row.blocks.find(b=>b.miss)?.key
 const retry=b||row.blocks.find(b=>b.key===key)
 return `<article class="result outer"><div class="paper pad"><span class="tile t0">${icon('check')}</span><h1>${row.complete?'Готово!':'Итоги занятия'}</h1><p class="tiny" data-save>${esc(log.state)}</p>
 <p>${esc(row.title)}</p>${details(row)}
 ${retry?`<div class="notice">${b?'Разбери такт '+b.retryBar+' в пьесе «'+activity(b.key).name+'» отдельно. Затем верни его в целую фразу.':'Для закрепления попробуй ещё раз «'+activity(key).name+'».'}</div>`:''}
 <div class="resultBtns">${row.lesson!=null?routeLink(topicPath(row.lesson),'lessonReturn','К теории','cta'):nav('home','На главную','cta')}${btn('retry',b?'Повторить такт '+b.retryBar:retry?'Закрепить':'Сыграть снова','secondary')}</div></div></article>`
}
