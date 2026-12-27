import {weeks} from './pathData.js'
import {cards,catalog,pathView,pathResult,courseSession,recommended,progress} from './pathUI.js'
import {accountBox,btn,details,esc,home,library,playlist,stats,shell,currentLevel} from './views.js'
import {nav,routeLink} from './links.js'
import {book,topicView,theorySession} from './theory.js'
import {sections,lessonPath,topicPath,exercisePath} from './routes.js'
import {log,prefs} from './storage.js'
import {activity,levels,repertoire,schedule} from './material.js'
import {icon,hero} from './art.js'
import {summary} from './playerView.js'

function courseIntro(){
 const id=recommended(),c=cards[id],p=progress(id),done=prefs.courseMarks.length===cards.length
 const text=done?'Курс пройден':p.started?'Продолжить занятие':id===0?'Начать обучение':'Открыть занятие'
 return `<article class="hero learnHero">${hero()}<div>
 <div class="overline">Первые шаги за пианино</div>
 <h1>${esc(done?'Курс пройден':c.name)}</h1>
 <p>${done?'Можно повторить любое занятие.':'Раздел '+(c.week+1)+' · Занятие '+(id+1)+' из '+cards.length+' · 6 шагов'}</p>
 <div class="row">${routeLink(done?sections.syllabus:lessonPath(id),'pathOpen',icon('book',19)+(done?'Повторить курс':text),'cta lime')}
 ${done?'':nav('page:syllabus','Программа курса','link')}</div>
 </div></article>`
}
function syllabus(){
 const id=recommended()
 return `<div class="pathTop">${nav('courseCatalog','‹ Все курсы','link')}<span>Пройдено занятий · ${prefs.courseMarks.length} из ${cards.length}</span></div>
 <div class="heading"><div><h1>Первые шаги за пианино</h1>
 <p>За восемь разделов разберёшь пьесу «Течение» для двух рук и попробуешь прочитать незнакомый нотный текст. Выбирай свой темп.</p></div>
 ${routeLink(lessonPath(id),'pathOpen',icon('play',16)+'К занятию '+(id+1),'cta mini')}</div>
 <div class="two curriculum">${weeks.map((w,i)=>`<section class="paper pad"><div class="micro">Раздел ${i+1}</div><h2>${esc(w.name)}</h2><p>${esc(w.goal)}</p>
 ${cards.filter(c=>c.week===i).map(c=>{
 const done=prefs.courseMarks.includes(c.id),active=c.id===id&&!done
 return nav('pathDay:'+c.id,`<span class="number">${c.id+1}</span><span class="stretch">${esc(c.name)}${active?'<small>Текущее занятие</small>':''}</span>${done?'<span class="srOnly">Пройдено</span>':''}${icon(done?'check':'right',17)}`,'outlineRow'+(active?' current':done?' passed':''))
 }).join('')}</section>`).join('')}</div>`
}
function profile(status){
 return `<div class="heading"><h1>Профиль</h1>${btn('settings',icon('sliders',18)+'Настройки','secondary')}</div>
 ${accountBox()}<div class="two profileGrid"><section class="paper pad"><h2>Мои занятия</h2>
 <p>${levels[currentLevel()]} · ${prefs.bpm} уд/мин</p>
 ${nav('page:syllabus',icon('book')+'Программа курса','link')}
 ${nav('page:stats',icon('bars')+'Прогресс и история','link')}
 ${btn('backup',icon('download',18)+'Скачать историю','secondary full')}</section>
 <section class="paper pad"><h2>Инструмент</h2>
 <p>${status.state==='connected'?'Подключено · '+esc(status.name):'Подключи цифровое пианино или играй на экранных клавишах.'}</p>
 ${btn('midi',icon('piano')+'Проверить MIDI','secondary full')}
 ${btn('notifications',icon('bell',18)+'Уведомления','link')}</section></div>`
}
export function recovery(title,text,action){
 return `<article class="paper recovery"><span class="tile t2">${icon('help')}</span><h1>${esc(title)}</h1>
 <p>${esc(text)}</p><div class="row">${action||nav('page:home','На главную','cta mini')}</div></article>`
}
export function missing(){
 return recovery('Страница не найдена','Проверь адрес или выбери раздел в меню.',nav('page:home','На главную','cta mini')+nav('page:library','Практика','secondary'))
}
function recordScreen(at,report){
 const row=log.rows.find(r=>r.at===at)
 if(!row)return recovery('Занятие не найдено','В этом профиле нет такой записи.',nav('page:stats','Мой прогресс','cta mini'))
 if(row.blocks[0]?.courseDay!=null)return pathResult(row)
 if(report?.record.id===row.id)return summary(report)
 const key=row.blocks[0]?.key
 return `<div class="pathTop">${nav('page:stats','‹ История занятий','link')}</div>
 <article class="paper pad"><div class="micro">${new Date(row.at).toLocaleString('ru-RU')}</div>
 <h1>${esc(row.title)}</h1>${details(row)}
 ${row.lesson!=null?routeLink(topicPath(row.lesson),'lessonReturn','К теории','cta mini'):key&&activity(key)?routeLink(exercisePath(key),'repeatTask','Открыть первое задание','cta mini'):''}</article>`
}
export function screen(route,status,report){
 const views={
  home:()=>home(courseIntro()),library:()=>library(route.filter,catalog()),
  path:()=>pathView(route.day),syllabus,course:book,topic:topicView,pieces:()=>playlist(route.favs),
  stats,profile:()=>profile(status),result:()=>recordScreen(route.at,report),missing
 }
 const active={path:'library',syllabus:'library',topic:'course',result:'stats'}[route.view]||route.view
 return shell(active,views[route.view](),status)
}
export function buildSession(route){
 switch(route.mode){
  case 'course':return courseSession(route)
  case 'topic':return theorySession(route.topic)
  case 'quick':return {plan:schedule(route.minutes,log.rows,currentLevel()),title:route.title}
  case 'single':return {plan:[{key:route.key,limit:route.seconds??(route.key==='flash'?45:0)}],title:route.title}
  case 'sequence':return {plan:(route.favs?prefs.queue:repertoire().flatMap(([,items])=>items.map(p=>p.id))).map(key=>({key})),title:route.title}
  default:throw Error('Missing session')
 }
}
