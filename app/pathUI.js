import {lessonScope,hintSettings,saveHints} from './coaching.js'
import {nav,routeLink} from './links.js'
import {sections,lessonPath} from './routes.js'
import {stageNames,weeks} from './pathData.js'
import {topics} from './theoryData.js'
import {activity} from './material.js'
import {btn,esc,details,tile} from './views.js'
import {prefs,persist,log} from './storage.js'
import {icon,cover} from './art.js'

export const cards=weeks.flatMap((section,week)=>section.days.map((lesson,day)=>({
 ...lesson,week,day,check:day===4,id:week*5+day
})))

const hands={right:'Правая рука',left:'Левая рука',both:'Обе руки'}
const marks=()=>prefs.courseMarks
const nextDay=()=>cards.findIndex(c=>!marks().includes(c.id))
export const recommended=()=>{
 const id=log.rows.find(r=>r.blocks[0]?.courseDay!=null)?.blocks[0].courseDay
 if(cards[id]&&!marks().includes(id))return id
 const next=nextDay()
 return next<0?cards.length-1:next
}

function sameExercise(block,step){
 return block.slot===step.slot &&
  block.key===step.key &&
  (block.level==null||block.level===step.level) &&
  (block.hand==null||block.hand===step.hand) &&
  (block.from==null||block.from===step.from) &&
  (block.to==null||step.to==null||block.to===step.to) &&
  (activity(step.key).type!=='piece'||!!block.timed===step.timed)
}

function plannedStep(lesson,exercise,slot,courseLength){
 const {key,hand,from=1,to=null,level=0,timed=false,cue}=exercise
 const item=activity(key),piece=item.type==='piece'
 const range=to==null?'':from===to?'такт '+from:'такты '+from+'–'+to
 const label=piece?[hands[hand],range,timed?'В темпе':'Разбор'].filter(Boolean).join(' · ')
  :key==='ear'||key==='echo'?item.tag:hands[hand]+' · '+item.tag
 const stage=lesson.id===0&&slot===0?'Поймать пульс':stageNames[slot]
 return {key,hand,from,to,level,timed,cue,slot,stage,label,tech:item.name,
  independent:lesson.check||slot===5||slot===0&&lesson.id>0,
  tempo:prefs.courseTempo||weeks[lesson.week].tempo,courseDay:lesson.id,courseLength,limit:0}
}

export function progress(id,rows=log.rows){
 const lesson=cards[id]
 const history=rows.flatMap(r=>r.blocks).filter(b=>b.courseDay===id)
 const started=history.some(b=>b.ok+b.miss>0)
 const length=history.find(b=>b.ok+b.miss>0&&b.courseLength)?.courseLength??prefs.budget
 const steps=lesson.steps.map((exercise,slot)=>{
  const step=plannedStep(lesson,exercise,slot,length)
  const records=history.filter(b=>sameExercise(b,step))
  const scored=records.filter(b=>b.complete&&b.rounds>0&&b.ok>0)
  const best=scored.length?Math.max(...scored.map(b=>b.best??Math.floor(100*b.ok/(b.ok+b.miss)))):null
  const first=records.filter(b=>b.complete&&b.rounds>0).sort((a,b)=>(a.at??0)-(b.at??0))[0]?.first
  const ok=best!=null&&(!lesson.check||best>=80)
  return {...step,ok,best,first}
 })
 const left=steps.filter(step=>!step.ok)
 const done=marks().includes(id)
 return {steps,left,plan:left.length&&!done?left:steps,length,started,done}
}

export function catalog(){
 const id=recommended(),c=cards[id],n=marks().length
 return `<div class="section-title"><h2>Курсы</h2></div><article class="paper catalog">
 ${cover(5)}<div class="stretch"><div class="micro">Начальный уровень · 40 занятий</div>
 <h2>${routeLink(sections.syllabus,'syllabus','Первые шаги за пианино','courseTitle')}</h2>
 <p>Пульс, чтение нот и игра на слух. От первой фразы правой руки до двух голосов в «Течении».</p>
 <div class="pathMeter"><i style="width:${n*100/cards.length}%"></i></div><small>Пройдено ${n} из ${cards.length} · ${n===cards.length?'Курс завершён':esc(c.name)}</small></div>
 ${routeLink(lessonPath(id),'pathOpen',(n===cards.length?'Повторить':log.rows.some(r=>r.blocks[0]?.courseDay!=null)?'Продолжить':'Открыть курс')+icon('right',17),'cta mini')}</article>`
}

function reflection(c,done){
 return `<div class="selfcheck"><strong>${done?'Занятие пройдено':'Проверь себя'}</strong><p>${esc(c.question)}</p>
 <label>Что вспомнить в следующий раз<textarea id="reflection" data-day="${c.id}" maxlength="300" rows="2" placeholder="Например, сыграть медленнее второй такт">${esc(prefs.notes[c.id]||'')}</textarea></label>
 ${done?nextDay()<0?nav('courseCatalog','К списку курсов','cta mini'):routeLink(lessonPath(recommended()),'pathOpen','Дальше · '+esc(cards[recommended()].name),'cta mini'):btn('pathYes','Отметить занятие пройденным','cta mini')}
 ${routeLink(lessonPath(c.id)+'/repeat','pathWhole','Сыграть ещё раз','link')}</div>`
}
function picker(id,label,opts,value){
 return `<label>${label}<select id="${id}">${opts.map(([i,name])=>`<option value="${i}" ${value===i?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`
}

export function pathView(day){
 const c=cards[day],w=weeks[c.week],{steps,left,done,started}=progress(c.id)
 const n=marks().length,need=left.length&&!done
 const reminder=prefs.notes[c.id-1]
 return `<div class="pathTop">${nav('courseCatalog','‹ Все курсы','link')}${routeLink(sections.syllabus,'syllabus','Программа курса · '+n+' из '+cards.length,'link')}</div>
 <div class="pathMeter"><i style="width:${100*n/cards.length}%"></i></div>
 ${n===cards.length?'<div class="notice"><strong>Курс пройден.</strong> Вернись к любому занятию, чтобы проверить, что запомнилось.</div>':''}
 <div class="pathGrid"><section>
 <div class="pathNav">
 ${picker('pathWeek','Раздел',weeks.map((w,i)=>[i,(i+1)+' · '+w.name]),c.week)}
 <div class="pathDays">${w.days.map(({name},i)=>{
 const id=c.week*5+i
 return nav('pathDay:'+id,(marks().includes(id)?'✓ ':'')+(i===4?'Проверка':'Занятие '+(i+1)),c.day===i?'on':'',`title="${esc(name)}" aria-current="${c.day===i?'page':'false'}"`)
 }).join('')}</div></div>
 <div class="pathLead"><div class="micro">Занятие ${c.id+1} · ${c.check?'Проверка раздела':'Раздел '+(c.week+1)}</div>
 <h1>${esc(c.name)}</h1><p>${esc(c.intro)}</p>
 ${reminder?`<p class="memo">Твоя заметка · ${esc(reminder)}</p>`:''}
 ${need?`${started?`<p class="memo">Зачтено ${steps.length-left.length} из ${steps.length} этапов</p>`:''}
 ${routeLink(lessonPath(c.id)+'/play','pathStart',icon('play',20)+(started?'Продолжить занятие':'Начать занятие'),'cta lime')}
 <div class="pathTip">${c.check?'На каждом этапе нужна полная попытка с результатом от 80%.':'Для зачёта сыграй каждый этап до конца и дай хотя бы один верный ответ. Повтори место, где ошибся.'}</div>`:reflection(c,done)}
 </div>
 <div class="linksBox"><strong>К этому занятию</strong>${c.topics.map(i=>nav('lesson:'+i,icon('book',18)+esc(topics[i].title),'link')).join('')}</div>
 ${c.id!==recommended()?routeLink(lessonPath(recommended()),'pathOpen','К текущему занятию','link'):''}
 </section>
 <section class="pathSide"><div class="paper pathSteps"><div class="row between"><h2>План занятия</h2></div>
 ${steps.map(a=>routeLink(lessonPath(c.id)+'/steps/'+(a.slot+1),'pathStep:'+a.slot,`${tile(activity(a.key))}<span class="stretch"><strong>${esc(a.stage)} · ${esc(a.tech)}</strong><small>${esc(a.label)}${a.independent?' · без подсветки':''}</small>${a.first!=null||a.best!=null?`<small>${a.first!=null?'Первая проба '+a.first+'%':''}${a.first!=null&&a.best!=null?' · ':''}${a.best!=null?'Лучший результат '+a.best+'%':''}</small>`:''}</span><span class="pathResult">${a.ok?'✓':a.best!=null?'Повтор':'Открыть'}</span>`,'listrow')).join('')}
 <p class="tiny">Можно открыть отдельный этап. Перед самостоятельной пробой прочитай задание в плеере.</p>
 </div>
 <details class="paper pathSettings"><summary>${icon('sliders',17)} Темп и подсказки</summary>
 ${picker('pathTempo','Начальный темп',[[0,'По программе · '+w.tempo+' уд/мин'],...[40,44,48,52,56,60,64,72,80].map(x=>[x,x+' уд/мин'])],prefs.courseTempo||0)}
 ${hintSettings(lessonScope(c.id))}
 <p class="tiny">Темп действует на весь курс. Подсказки сохраняются только для этого занятия. В самостоятельной пробе цель скрыта.</p>
 </details>
 </section></div>
 <div class="pathGoals"><div><h3>Цель раздела</h3><p>${esc(w.goal)}</p></div><div><h3>Как проверить себя</h3><p>${esc(w.check)}</p></div></div>
 <details class="paper pathSettings"><summary>Восемь разделов курса</summary>
 ${weeks.map((section,i)=>nav('pathDay:'+(i*5),`<span class="stretch"><strong>${i+1} · ${esc(section.name)}</strong><small>${esc(section.goal)}</small></span>${icon('right',18)}`,'listrow')).join('')}</details>
 <p class="tiny pathStatus"><span data-save>${esc(log.state)}</span> · В разборе пьес оцениваются клавиши, в игре в темпе — ещё и ритм. Звучание и посадку оценивай самостоятельно.</p>`
}

export function pathResult(record){
 const c=cards[record.blocks[0].courseDay],{steps,left,done}=progress(c.id)
 const b=record.blocks.find(x=>x.retryBar)
 return `<article class="result outer"><div class="paper pad"><div class="micro">Раздел ${c.week+1} · Занятие ${c.id+1}</div><h2>${esc(c.name)}</h2>
 ${details(record)}
 ${b?`<p>В пьесе «${esc(activity(b.key).name)}» вернись к такту ${b.retryBar}. Проверь его отдельно, затем сыграй вместе с соседним.</p>`:''}
 ${left.length&&!done?`<div class="notice">Зачтено этапов — ${steps.length-left.length} из ${steps.length}. ${c.check?'Для проверки нужно 80% на каждом этапе. ':''}Дальше — «${esc(left[0].stage)} · ${esc(left[0].tech)}».</div>
 <div class="resultBtns">${routeLink(lessonPath(c.id),'pathBack','К плану','cta')}${routeLink(lessonPath(c.id)+'/play','pathStart','Продолжить','secondary')}</div>`:reflection(c,done)+routeLink(lessonPath(c.id),'pathBack','К плану','link')}
 <p class="tiny" data-save>${esc(log.state)}</p></div></article>`
}
export function pathChange(el,refresh,navigate){
 if(el.id==='pathWeek'){
  const i=+el.value*5
  return navigate(lessonPath(cards.slice(i,i+5).find(c=>!marks().includes(c.id))?.id??i))
 }
 if(el.hasAttribute('data-hint')){
   const group=el.closest('.support')
   saveHints(lessonScope(Number(group.dataset.day)),group.querySelectorAll('[data-hint]'))
   persist()
   return
 }
 if(el.id!=='pathTempo')return
 prefs.courseTempo=+el.value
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
 if(!cards[day])return false
 if(!marks().includes(day)&&progress(day).left.length)return false
 saveNote()
 prefs.courseMarks=[...new Set([...marks(),day])]
 persist()
 return true
}
export function courseSession({day,slot,whole}){
 const c=cards[day],{steps,plan}=progress(day)
 const part=steps[slot]
 return {plan:part?[part]:whole?steps:plan,title:'Курс · '+(c.id+1)+' · '+c.name}
}
