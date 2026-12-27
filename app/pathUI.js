import {nav,routeLink} from './links.js'
import {sections,lessonPath} from './routes.js'
import {weeks} from './pathData.js'
import {topics} from './theoryData.js'
import {activity} from './material.js'
import {btn,esc,details,tile} from './views.js'
import {prefs,persist,log} from './storage.js'
import {icon,cover} from './art.js'
import {clock} from './play.js'

// Each row adds a related task and a transfer task to the four authored activities.
const pairs=[
 ['pulse.R steps.R','warm.L read','warm.R hold','steps.R piece0.R.2.3','pulse.R steps.R'],
 ['read piece0.R.1.2','warm.L piece0.L.2.3','bass pulse.L','warm.R piece2.L.1.1','sight.R pulse.L'],
 ['hold sight.R','pulse.R piece2.R.4.5','sight.L hold','rest.R sight.R','rest.L sight.R'],
 ['pulse.L piece5.B.1.1','hold piece5.L.1.1','hands piece5.B.2.3','sight.R piece5.L.1.4','pulse.L hold'],
 ['sight.R piece10.R.2.3','bass piece10.L.2.3','hands piece10.L.3.4','sight.L hold','pulse.R chords.R'],
 ['sight.L piece6.R.2.3','sight.R piece6.L.1.2','hold piece6.B.2.3','steps.L piece6.L.1.4','sight.R hold'],
 ['sight.R piece6.B.4.5','hold piece6.L.5.8','sight.L piece6.R.5.8','hands piece6.L.4.5','sight.L pulse.R'],
 ['sight.R piece6.L.4.6','piece9.R.1.2 hold','sight.L piece6.L.1.4','piece6.L.4.5 sight.R','hold piece10.B.1.4']
]
const guides=[[1,4,5,3,4],[2,7,6,7,7],[5,6,8,9,5],[10,11,11,18,10],[4,14,14,18,19],[10,11,11,18,19],[11,6,16,18,19],[18,19,17,18,19]]
const extra=[[0,2],[3,5],[7],[5],[3],[0],[2],[5],[4],[2],[6],[7],[5],[6],[8,9],[7],[10],[7],[11],[19],[12,13],[15],[15],[11],[13,15],[4],[10],[7],[11],[10],[7],[11],[17],[16],[18],[19],[16],[11],[17],[17]]
export const cards=weeks.flatMap((w,i)=>w.days.map(([name,intro,list,question],j)=>{
 const [a,b,c,d]=list.split(' '),[x,y]=pairs[i][j].split(' ')
 const tokens=[a,x,b,c,y,d]
 if(i===7&&j===4)tokens.splice(0,6,a,b,c,x,y,d)
 return {name,intro,tokens,question,week:i,day:j,check:j===4,id:i*5+j,topics:[guides[i][j],...extra[i*5+j]]}
}))
const budgets={30:[4,4,6,4,5,6],40:[5,5,8,5,7,8],45:[6,5,9,5,8,10],60:[8,7,12,7,10,13]}
const games=['ear','echo','read','bass','theory']
const hands={R:'right',L:'left',B:'both'}
const labels={right:'Правая рука',left:'Левая рука',both:'Обе руки'}
const marks=()=>prefs.courseMarks
const nextDay=()=>cards.findIndex(c=>!marks().includes(c.id))
export const recommended=()=>{
 const id=log.rows.find(r=>r.blocks[0]?.courseDay!=null)?.blocks[0].courseDay
 if(cards[id]&&!marks().includes(id))return id
 return nextDay()<0?cards.length-1:nextDay()
}
export const restTime=minutes=>minutes-budgets[minutes].reduce((a,b)=>a+b,0)
const cueList=['Вспомни знакомое движение до прослушивания. Затем проверь себя.','Начни медленно. Держи одинаковое расстояние между долями.','Сначала разберись, где меняется движение. Повтори переход под счёт.','Сначала попробуй сам. После ошибки послушай или прочитай разбор.','Начни с первого звука новой фразы. Сохрани темп на стыке тактов.','Закончи фразу без остановок. В последней пробе обойдись без подсветки.']
function cue(key,slot,c){
 if(key==='ear')return 'Слушай вторую ноту. Если сомневаешься, повтори пару.'
 if(key==='echo')return 'Сначала пропой цепочку про себя, потом повтори её на клавишах.'
 if(key==='exam')return 'Прочитай строку без подсветки. Проверяем высоту нот. Счёт веди самостоятельно.'
 if(key.startsWith('theory'))return 'Ответь на вопрос, затем проверь объяснение. Вспомни пример на клавишах.'
 if(key==='rest'||key==='triple'||key==='pulse'||key==='hold'||key==='dynamics')return activity(key).help
 if(key==='hands')return 'Услышь, одновременно ли начинаются два звука. После ошибки снизь темп.'
 if(key==='warm')return 'Расслабь плечи. Играй по одной клавише на каждое число, считая до четырёх.'
 if(key==='read'||key==='bass'||key==='steps')return 'Сначала назови ноту, затем сыграй. Если стало легко, отключи подсказки.'
 if(key==='chords')return 'Поставь оба пальца на клавиши и только потом нажми. Услышь единое начало.'
 if(c.check&&slot===0)return 'Первая попытка без разыгрывания. Затем проверь только то место, где сбился.'
 if(key.startsWith('piece')&&slot===4)return 'Сохрани пульс при смене такта. Начинай без предварительного прослушивания.'
 return cueList[slot]
}
export function progress(id,rows=log.rows){
 const c=cards[id],history=rows.flatMap(r=>r.blocks).filter(b=>b.courseDay===id)
 const started=history.find(b=>b.seconds>0&&budgets[b.courseLength])
 const length=started?.courseLength??prefs.budget
 const steps=c.tokens.map((token,slot)=>{
  let [raw,h,f,t]=token.split('.')
  if(['ear','echo'].includes(raw)&&games.includes(prefs.game)&&!c.check)raw=prefs.game
  const transition=raw==='review'&&c.week>=6
  if(transition){
   const b=rows.flatMap(r=>r.blocks).find(b=>b.key==='piece6'&&b.retryBar)
   const bar=b?.retryBar||5
   raw='piece6';h='B';f=Math.max(1,bar-1);t=Math.min(8,bar+1)
  }
  const key=raw==='sight'?'exam':raw
  const item=activity(key),hand=hands[h]||(key==='bass'?'left':'both')
  const tech=transition?'Течение · переход':key==='chords'?'Два звука':item.name
  const label=(h?labels[hand]:item.tag)+(f?' · '+(f===t?'такт '+f:'такты '+f+'–'+t):'')
  const minutes=budgets[length][slot],recs=history.filter(b=>b.slot===slot&&(b.key===key||games.includes(key)&&games.includes(b.key)))
  const spent=recs.reduce((sum,b)=>sum+(b.ok+b.miss?b.seconds:0),0)
  const scored=recs.filter(b=>b.complete&&b.rounds&&b.ok)
  const best=scored.length?Math.max(...scored.map(b=>Math.floor(100*b.ok/(b.ok+b.miss)))):null
  const first=recs.findLast(b=>b.first!=null)?.first
  const limit=Math.max(0,minutes*60-spent)
  const ok=limit===0&&best!=null&&(!c.check||best>=80)
  return {transition,key,hand,from:+f||1,to:+t||null,level:0,tempo:prefs.courseTempo||weeks[c.week].tempo,courseDay:id,courseLength:length,minutes,slot,tech,label,cue:cue(key,slot,c),limit,spent,ok,best,first}
 })
 const left=steps.filter(x=>!x.ok)
 const plan=left.length?left:steps.map(s=>({...s,limit:s.minutes*60}))
 return {steps,left,plan,length,started:!!started,done:marks().includes(id)}
}
export function catalog(){
 const c=cards[recommended()],n=marks().length
 return `<div class="section-title"><h2>Курсы</h2></div><article class="paper catalog">
 ${cover(5)}<div class="stretch"><div class="micro">Начальный уровень · 8 недель</div>
 <h2>${routeLink(sections.syllabus,'syllabus','Первые шаги за пианино','courseTitle')}</h2>
 <p>От первых пяти клавиш до пьесы с мелодией и басом. Занятия по 30, 40, 45 или 60 минут.</p>
 <div class="pathMeter"><i style="width:${n*100/cards.length}%"></i></div><small>Пройдено ${n} из ${cards.length} · ${n===cards.length?'Курс завершён':c.name}</small></div>
 ${routeLink(lessonPath(recommended()),'pathOpen',(n===cards.length?'Повторить':log.rows.some(r=>r.blocks[0]?.courseDay!=null)?'Продолжить':'Открыть курс')+icon('right',17),'cta mini')}</article>`
}
function reflection(c,done){
 return `<div class="selfcheck"><strong>${done?'Занятие пройдено':'Проверь себя'}</strong><p>${c.question}</p>
 <label>Что вспомнить в следующий раз<textarea id="reflection" data-day="${c.id}" maxlength="300" rows="2" placeholder="Например, сыграть медленнее второй такт">${esc(prefs.notes[c.id]||'')}</textarea></label>
 ${done?nextDay()<0?nav('courseCatalog','К списку курсов','cta mini'):routeLink(lessonPath(recommended()),'pathOpen','Дальше · '+cards[recommended()].name,'cta mini'):btn('pathYes','Да, получилось','cta mini')}
 ${routeLink(lessonPath(c.id)+'/repeat','pathWhole','Сыграть ещё раз','link')}</div>`
}
function picker(id,label,opts,value){
 return `<label>${label}<select id="${id}">${opts.map(([i,name])=>`<option value="${i}" ${value===i?'selected':''}>${name}</option>`).join('')}</select></label>`
}
export function pathView(day){
 const c=cards[day], w=weeks[c.week], {steps,left,done,started,length}=progress(c.id)
 const n=marks().length,need=left.length&&!done
 const reminder=prefs.notes[c.id-1],rest=restTime(length)
 return `<div class="pathTop">${nav('courseCatalog','‹ Все курсы','link')}${routeLink(sections.syllabus,'syllabus','Программа курса · '+n+' из '+cards.length,'link')}</div>
 <div class="pathMeter"><i style="width:${100*n/cards.length}%"></i></div>
 ${n===cards.length?'<div class="notice"><strong>Курс пройден.</strong> Вернись к любому занятию, чтобы проверить, что запомнилось.</div>':''}
 <div class="pathGrid"><section>
 <div class="pathNav">
 ${picker('pathWeek','Неделя',weeks.map((w,i)=>[i,(i+1)+' · '+w.name]),c.week)}
 <div class="pathDays">${w.days.map(([title],i)=>{
 const id=c.week*5+i
 return nav('pathDay:'+id,(marks().includes(id)?'✓ ':'')+(i===4?'Проверка':'День '+(i+1)),c.day===i?'on':'',`title="${esc(title)}" aria-current="${c.day===i?'page':'false'}"`)
 }).join('')}</div></div>
 <div class="pathLead"><div class="micro">Занятие ${c.id+1} · ${c.check?'Проверка недели':'Неделя '+(c.week+1)}</div>
 <h1>${c.name}</h1><p>${c.intro}</p>
 ${reminder?`<p class="memo">Твоя заметка · ${esc(reminder)}</p>`:''}
 ${need?`${started?`<p class="memo">План на ${length} мин · Выполнено ${6-left.length} из 6</p>`:`<div class="pathBudget">${Object.keys(budgets).map(Number).map(n=>btn('pathTime:'+n,n+' мин',n===length?'on':'',`aria-pressed="${n===length}"`)).join('')}</div>`}
 ${routeLink(lessonPath(c.id)+'/play','pathStart',icon('play',20)+(started?'Продолжить занятие':'Начать занятие'),'cta lime')}
 <div class="pathTip">Время идёт с первого нажатия. Если прервёшься, оставшееся время сохранится. После третьего задания — пауза.</div>`:reflection(c,done)}
 </div>
 <div class="linksBox"><strong>К этому занятию</strong>${c.topics.map(i=>nav('lesson:'+i,icon('book',18)+esc(topics[i].title),'link')).join('')}</div>
 ${c.id!==recommended()?routeLink(lessonPath(recommended()),'pathOpen','К текущему занятию','link'):''}
 </section>
 <section class="pathSide"><div class="paper pathSteps"><div class="row between"><h2>План занятия</h2><b>${length} мин</b></div>
 ${steps.map(a=>(a.slot===3?`<div class="restLabel">Перерыв · ${rest} мин</div>`:'')+routeLink(lessonPath(c.id)+'/steps/'+(a.slot+1),'pathStep:'+a.slot,`${tile(activity(a.key))}<span class="stretch"><strong>${a.tech}</strong><small>${a.label}</small>${a.first!=null?`<small>Первая проба ${a.first}%${a.best!=null?' · лучший результат '+a.best+'%':''}</small>`:''}</span><span class="pathResult">${a.ok?'✓':a.spent?a.limit?clock(a.limit):'Повтор':a.minutes+' мин'}</span>`,'listrow')).join('')}
 <p class="tiny">${c.check?'На проверке ориентир — 80% за каждый этап. Если не вышло, повтори только его.':'Можно открыть любой этап отдельно. После всех заданий оцени своё исполнение.'}</p>
 </div>
 <details class="paper pathSettings"><summary>${icon('sliders',17)} Настроить курс</summary>
 ${picker('pathTempo','Начальный темп',[[0,'По программе · '+w.tempo+' уд/мин'],...[40,44,48,52,56,60,64,72,80].map(x=>[x,x+' уд/мин'])],prefs.courseTempo||0)}
 ${picker('pathGame','Вместо слуховых игр на обычных занятиях',[['','По программе'],...games.map(x=>[x,activity(x).name])],prefs.game||'')}
 <p class="tiny">Проверочные задания остаются прежними. Продолжительность выбирай до начала занятия.</p></details>
 </section></div>
 <div class="pathGoals"><div><h3>Цель недели</h3><p>${w.goal}</p></div><div><h3>Как проверить себя</h3><p>${w.check}</p></div></div>
 <details class="paper pathSettings"><summary>Программа на восемь недель</summary>
 <p>В финале сыграй восемь тактов «Течения» двумя руками без остановок и прочитай по новой строке каждой рукой. Занимайся в своём темпе. После перерыва начни с первой попытки без прослушивания.</p>
 ${weeks.map((w,i)=>nav('pathDay:'+(i*5),`<span class="stretch"><strong>${i+1} · ${w.name}</strong><small>${w.goal}</small></span>${icon('right',18)}`,'listrow')).join('')}</details>
 <p class="tiny pathStatus"><span data-save>${esc(log.state)}</span> · В пьесах проверяем верные клавиши. В заданиях на пульс — попадание в доли. Звучание и посадку оценивай самостоятельно.</p>`
}
export function pathResult(record){
 const c=cards[record.blocks[0].courseDay], {left,done}=progress(c.id)
 const b=record.blocks.find(x=>x.retryBar)
 return `<article class="result outer"><div class="paper pad"><div class="micro">Неделя ${c.week+1} · День ${c.day+1}</div><h2>${c.name}</h2>
 ${details(record)}
 ${b?`<p>В пьесе «${activity(b.key).name}» вернись к такту ${b.retryBar}. Проверь его отдельно, затем сыграй вместе с соседним.</p>`:''}
 ${left.length?`<div class="notice">Зачтено заданий — ${6-left.length} из 6. ${c.check?'Для проверки нужно 80% в каждом. ':''}Следующее задание — «${left[0].tech}».</div>
 <div class="resultBtns">${routeLink(lessonPath(c.id),'pathBack','К плану','cta')}${routeLink(lessonPath(c.id)+'/play','pathStart','Продолжить','secondary')}</div>`:reflection(c,done)+routeLink(lessonPath(c.id),'pathBack','К плану','link')}
 <p class="tiny" data-save>${esc(log.state)}</p></div></article>`
}
export function pathChange(el,refresh,navigate){
 if(el.id==='pathWeek'){
  const i=+el.value*5
  return navigate(lessonPath(cards.slice(i,i+5).find(c=>!marks().includes(c.id))?.id??i))
 }
 if(el.id==='pathGame')prefs.game=el.value
 else if(el.id==='pathTempo')prefs.courseTempo=+el.value
 else return
 persist();refresh()
 document.querySelector('.pathSettings').open=true
}
export function saveNote(){
 const el=document.querySelector('#reflection')
 if(el&&log.user&&cards[el.dataset.day]){
  const value=el.value.trim().slice(0,300)
  if((prefs.notes[el.dataset.day]||'')!==value){prefs.notes[el.dataset.day]=value;persist()}
 }
}
export function completeLesson(day){
 if(!cards[day]||progress(day).left.length)return false
 saveNote()
 prefs.courseMarks=[...new Set([...marks(),day])]
 persist()
 return true
}
export function courseSession({day,slot,whole}){
 const c=cards[day],{steps,plan}=progress(day)
 const part=steps[slot]
 const set=part?[part.ok?{...part,limit:0}:part]:whole?steps.map(a=>({...a,limit:a.minutes*60})):plan
 return {plan:set,title:'Курс · '+(c.id+1)+' · '+c.name}
}
