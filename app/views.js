import {icon,logo,cover} from './art.js'
import {activities,activity,pieces,repertoire,levels,times,schedule,analysis,accuracy} from './material.js'
import {log,prefs,week} from './storage.js'
import {clock,total,percent} from './play.js'
import {pitch,score,keyboard} from './score.js'
import {topics as lessons} from './theoryData.js'
import {esc,routeLink,nav} from './links.js'
import {sections,resultPath,quickPath,playlistPath} from './routes.js'
import {bell} from './notifications.js'
export {esc}
export const btn=(act,text,cls='',attrs='')=>`<button type="button" class="${cls}" data-act="${act}" ${attrs}>${text}</button>`
export const ib=(act,symbol,label,cls='')=>btn(act,icon(symbol),'iconbtn '+cls,`aria-label="${label}" title="${label}"`)
export const ctl=(act,text,chosen)=>act.startsWith('duration:')?btn(act,text,chosen?'chosen':'',`aria-pressed="${chosen}"`):nav(act,text,chosen?'chosen':'',chosen?'aria-current="page"':'')
export const tile=(a)=>`<span class="tile t${a.tone}">${icon(a.icon,23)}</span>`
export const link=(text,action)=>nav(action,text+icon('right',16),'link')
const tabs=[['home','Главная','home'],['library','Практика','grid'],['course','Теория','book'],['pieces','Пьесы','music'],['stats','Прогресс','bars']]
export const currentLevel=()=>prefs.level<0?analysis(log.rows).auto:prefs.level
export const daily=()=>schedule(prefs.duration,log.rows,currentLevel())
export function connection(status){
 return btn('midi',`<i class="led ${status.state}"></i><span>${status.state==='connected'?esc(status.name):'MIDI'}</span>`,'midibtn','aria-label="Подключение MIDI"')
}
const subhead=(title,body='')=>`<div class="section-title"><h2>${title}</h2>${body}</div>`
const head=(title,body,extra='')=>`<div class="heading"><div><h1>${title}</h1><p>${body}</p></div>${extra}</div>`
const navigation=page=>tabs.map(([id,text,sym])=>nav('page:'+id,icon(sym,20)+text,page===id?'active':'',page===id?'aria-current="page"':'')).join('')
export function shell(page,body,status){
 return `<header class="top outer">${nav('page:home',logo+'Лад','brand')}<nav aria-label="Основное меню">${navigation(page)}</nav><div class="row gap8"><span id="connect">${connection(status)}</span><span id="alertsButton">${bell()}</span>${nav('page:profile',icon('user',21),'iconbtn userLink'+(page==='profile'?' selected':''),'aria-label="Профиль" title="Профиль"')}</div></header>
 <section class="page outer">${body}</section><nav class="phone" aria-label="Основное меню">${navigation(page)}</nav>`
}
const stamp=(date,opts)=>new Date(date).toLocaleDateString('ru-RU',opts)
function barChart(){
 const days=week(log.rows), sum=days.reduce((a,b)=>a+b.seconds,0)
 const max=Math.max(300,...days.map(d=>d.seconds))
 return `<div class="paper activityChart"><div class="row between"><b>За семь дней</b>${icon('bars',20)}</div><h2>${Math.floor(sum/60)} <small>мин</small> ${sum%60?Math.round(sum%60)+' <small>с</small>':''}</h2><div class="days">${days.map(d=>`<div title="${stamp(d.date,{day:'numeric',month:'short'})} · ${clock(d.seconds)}"><div><i style="height:${d.count?Math.max(6,100*d.seconds/max):0}%"></i></div>${d.name}</div>`).join('')}</div></div>`
}
export function home(resume=''){
 const {weak,focus}=analysis(log.rows),plan=daily()
 const today=stamp(Date.now(),{weekday:'long',day:'numeric',month:'long'})
 const next=lessons.findIndex((l,i)=>!prefs.lessons.includes(i))
 return `<div class="startGrid">${resume}
 <section class="paper quick"><div class="micro">${today}</div><h2>Быстрая практика</h2>
 <div class="duration">${times.map(n=>ctl('duration:'+n,n+' <small>мин</small>',prefs.duration===n)).join('')}</div>
 ${routeLink(quickPath(prefs.duration),'daily',icon('play',21)+'Начать практику','cta lime')}
 </section></div>
 <div class="homegrid"><section>${subhead('План практики',btn('settings',levels[currentLevel()]+icon('right',16),'link'))}
 <div class="paper list">${plan.map(({key,limit},i)=>{
 const a=activity(key),desc=(key==='review'&&weak.length)?weak.slice(0,3).map(n=>pitch(n,'latin')).join(' · '):key===focus?'Закрепим после ошибок':a.tag
 return nav('part:'+key+':'+limit,`${a.type==='piece'?cover(pieces.indexOf(a)):tile(a)}<span class="stretch"><strong>${a.name}</strong><small>${desc}</small></span><span class="time">${limit/60} мин</span>${icon('right',18)}`,'listrow')
 }).join('')}</div>
 </section><aside>${subhead('Твой прогресс',link('Подробнее','page:stats'))}${barChart()}
 ${next<0?nav('page:course','Повторить теорию','lessonNow'):nav('lesson:'+next,`<div class="row between micro">Теория · ${next+1} из ${lessons.length} ${icon('arrow',19)}</div><h3>${lessons[next].title}</h3><span>${lessons[next].lead}</span>`,'lessonNow')}
 </aside></div>
 ${subhead('Сыграть сейчас',link('Вся практика','page:library'))}
 <div class="three">${activities.filter(a=>a.type==='game').map(card).join('')}</div>`
}
function card(a){
 return nav('single:'+a.id,`<div class="row between">${tile(a)}${icon('arrow',20)}</div><h3>${a.name}</h3><span>${a.tag}</span>`,'paper card')
}
export function library(filter,catalog){
 const sets=[['all','Всё'],['drill','Упражнения'],['game','Игры'],['test','Тесты'],['courses','Курсы']]
 return head('Практика','Выбери задание или открой курс с последовательными занятиями.',routeLink(quickPath(prefs.duration),'daily',icon('play',17)+'Быстрая практика · '+prefs.duration+' мин','cta mini'))+
 `<div class="segments">${sets.map(([id,text])=>ctl('filter:'+id,text,id===filter)).join('')}</div>`+
 sets.slice(1,4).filter(([id])=>filter==='all'||filter===id).map(([id,t])=>subhead(t)+`<div class="three">${activities.filter(a=>a.type===id).map(card).join('')}</div>`).join('')+(filter==='courses'||filter==='all'?catalog:'')
}

export function playlist(only){
 const {done}=analysis(log.rows)
 const groups=only?[['',prefs.queue.map(activity).filter(Boolean)]]:repertoire()
 const list=groups.flatMap(([,items])=>items)
 return head('Пьесы','Послушай пьесу целиком, разбери трудные такты и сыграй в темпе. В песнях можно подпевать.',list.length?routeLink((only?playlistPath:sections.pieces)+'/play','sequence',icon('playList')+(only?'Играть плейлист':'Играть подряд'),'cta mini'):'')+
 `<div class="segments">${ctl('tab:all','Все пьесы',!only)}${ctl('tab:fav','Мой плейлист · '+prefs.queue.length,only)}</div>
 ${groups.filter(([,items])=>items.length).map(([title,items])=>`<section class="repertoire">${title?`<h2>${title}</h2>`:''}<div class="two">${items.map(p=>`<article class="paper piece">
 ${nav('single:'+p.id,cover(pieces.indexOf(p))+`<span class="stretch"><small>${p.hasLyrics?'Со словами':p.bass?'Две руки':'Одна рука'} · ${p.bpm} уд/мин</small><h3>${p.name} ${done.has(p.id)?icon('check',16):''}</h3><span>${esc(p.source||p.tag)}</span></span>`,'pieceBtn')}
 <div class="pieceActions">${ib('fav:'+p.id,'heart',prefs.queue.includes(p.id)?'Убрать из плейлиста':'В плейлист',prefs.queue.includes(p.id)?'liked':'')}${ib('sample:'+p.id,'volume','Послушать пьесу')}</div>
 </article>`).join('')}</div></section>`).join('')}${!list.length?`<div class="paper blank"><h2>Собери свой плейлист</h2><p>Отметь пьесы сердечком в нужном порядке.</p>${nav('tab:all','Выбрать пьесы','cta')}</div>`:''}`
}
function cells(info){
 return `<div class="metrics">${info.map(([v,k])=>`<div><h2>${esc(v)}</h2><small>${k}</small></div>`).join('')}</div>`
}
function blockNote(b){
 const parts=[]
 if(b.best!=null&&b.rounds>1)parts.push('Лучшая проба '+Number(b.best)+'%')
 if(b.timed)parts.push('В темпе')
 for(const [key,name] of [['pitch','Ноты'],['timing','Ритм'],['release','Длительность']]){
   const value=b[key]
   if(value?.total)parts.push(name+' '+Number(value.ok)+' из '+Number(value.total))
 }
 if(b.first!=null)parts.push('Первая проба '+Number(b.first)+'%')
 if(b.bassHeld||b.bassShort)parts.push('Бас выдержан '+Number(b.bassHeld||0)+' из '+(Number(b.bassHeld||0)+Number(b.bassShort||0)))
 if(b.longGaps)parts.push('Длинных пауз при выбранном темпе — '+Number(b.longGaps))
 if(['pulse','triple','rest','hold'].includes(b.key))parts.push('Проверка ритма')
 return parts.length?'<small>'+esc(parts.join(' · '))+'</small>':''
}
export function details(record){
 const stats=total(record.blocks)
 return cells([[clock(record.duration),'Время'],[stats.ok,'Сразу верно'],[stats.miss,'Ошибки'],[percent(accuracy(stats)),'Точность']])+
 `<div class="list">${record.blocks.map(b=>{
 const a=activity(b.key)
 if(!a)return ''
 return `<div class="listrow">${tile(a)}<span class="stretch"><strong>${a.name}${b.points?' · Очки '+Number(b.points):''}</strong><small>${Number(b.ok)} из ${Number(b.ok)+Number(b.miss)} · ${clock(b.seconds)}${b.retryBar?' · такт '+Number(b.retryBar):''}${b.complete?'':' · не завершено'}</small>${blockNote(b)}</span><b>${percent(b.courseDay!=null&&b.ok+b.miss?Math.floor(b.ok*100/(b.ok+b.miss)):accuracy(b))}</b></div>`
 }).join('')}</div>`
}
export function accountBox(){
 return '<article class="paper account"><div class="stretch"><strong>'+esc(log.user?.login)+'</strong><p data-save>'+esc(log.state)+'</p></div>'+btn('signout','Выйти из профиля','secondary')+'</article>'
}
export function stats(){
 const a=analysis(log.rows)
 const tests=a.challenge.slice(0,5)
 const all=total(a.blocks)
 return head('Прогресс','Правильные ответы с первой попытки. В упражнениях можно исправлять ошибки.',btn('backup',icon('download',18)+'Скачать историю','secondary'))+
 `${accountBox()}<div class="recordProgress">
 ${routeLink(sections.syllabus,'pathOpen',`<span class="stretch"><small>Курс · Первые шаги за пианино</small><strong>Занятия · ${prefs.courseMarks.length} из 40</strong></span>${icon('right',18)}`,'paper')}
 ${nav('page:course',`<span class="stretch"><small>Теория</small><strong>Темы · ${prefs.lessons.length} из ${lessons.length}</strong></span>${icon('right',18)}`,'paper')}
 </div><div class="paper">${cells([[log.rows.length,'Занятий'],[Math.round(log.rows.reduce((s,r)=>s+r.duration,0)/60),'Минут'],[all.ok,'Сразу верно'],[percent(accuracy(all)),'Точность']])}</div>
 <div class="two statsrow">${barChart()}<article class="paper pad"><div class="row between"><b>Чтение с листа</b>${icon('target')}</div><h3>${levels[a.auto]}</h3>
 <p>${tests.length?'Последние проверки · '+tests.map(b=>percent(accuracy(b))).join(' / '):'Сыграй незнакомую строку из 16 нот без подсказок.'}${a.auto<2?' От 85% верных ответов на своём уровне — переход дальше.':''}</p>
 ${link('Пройти тест','single:exam')}</article></div>
 ${a.weak.length?`<article class="paper pad row between weak"><div><b>Повтори эти ноты</b><p>${a.weak.map(n=>pitch(n,'latin')).join(' · ')}</p></div>${nav('single:review','Повторить','secondary')}</article>`:''}
 ${subhead('История',`<small data-save id="sync">${esc(log.state)}</small>`)}
 <div class="paper list">${log.rows.length?log.rows.slice(0,100).map((r,i)=>routeLink(resultPath(r.at),'record:'+i,`<span class="stretch"><strong>${esc(r.title)}</strong><small>${stamp(r.at,{day:'numeric',month:'long'})} · ${new Date(r.at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}${r.complete?'':' · часть занятия'}</small></span>${clock(r.duration)}${icon('right',18)}`,'listrow')).join(''):`<div class="blank"><h3>Здесь появятся твои результаты</h3><p>Начни с короткой тренировки. Таймер пойдёт с первой клавиши.</p>${routeLink(quickPath(prefs.duration),'daily','Начать занятие','cta')}</div>`}</div>`
}
