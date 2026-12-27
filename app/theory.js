import {nav,routeLink} from './links.js'
import {topicPath,sections} from './routes.js'
import {notice,diagnose} from './notifications.js'
import {topics} from './theoryData.js'
import {prefs,persist} from './storage.js'
import {btn,esc} from './views.js'
import {icon} from './art.js'
import {picture,demo} from './illustrations.js'
import {pitch} from './score.js'

const chapters=[
 ['Знакомство с инструментом',0,3,'piano'],
 ['Чтение первых нот',3,5,'treble'],
 ['Пульс и нотная запись',5,10,'pulse'],
 ['Координация рук',10,12,'hands'],
 ['Гамма и созвучия',12,16,'stack'],
 ['Как звучит музыка',16,20,'music']
]
const drills=['warm','warm','read','read','steps','pulse','hold','bass','rest','triple','hands','pedalnote','halfstep','scale','chords','quality','touch','balance','piece5','exam']
const practice=['Пять пальцев','Найди до','Прочитай ноты','Скрипичный ключ','Шаги и повторы','Ровный пульс','Длина звука','Басовый ключ','Пауза на третью долю','Восьмые в размере 3/4','Руки вместе','Удержи бас','Целый тон и полутон','Гамма до мажор','Два звука вместе','Мажор и минор','Два штриха в одной фразе','Баланс рук','Переход между тактами','Чтение с листа']
const serial=n=>String(n+1).padStart(2,'0')
const completed=i=>prefs.lessons.includes(i)
const nextTopic=()=>topics.findIndex((t,i)=>!completed(i))
export function book(){
 const next=nextTopic()
 return `<div class="heading"><div><h1>Теория</h1><p>Короткие объяснения, примеры со звуком и задания у клавиш.</p></div>
 ${nav('lesson:'+Math.max(next,0),icon('book',18)+(next<0?'Повторить':next===0?'Начать с первой темы':'Продолжить изучение'),'cta mini')}</div>
 <div class="studyTrack"><b>Пройдено тем · ${prefs.lessons.length} из ${topics.length}</b><div class="pathMeter"><i style="width:${100*prefs.lessons.length/topics.length}%"></i></div></div>
 <div class="chapters">${chapters.map(([name,from,to,symbol],i)=>`<section class="paper chapter">
 <div class="row"><span class="tile t${i%5}">${icon(symbol,22)}</span><h2>${name}</h2></div>
 ${topics.slice(from,to).map((t,j)=>nav('lesson:'+(from+j),`<small>${serial(from+j)}</small><span class="stretch">${esc(t.title)}</span>${icon(completed(from+j)?'check':'right',18)}`,'subject'+(completed(from+j)?' mastered':''),completed(from+j)?'title="Пройдено"':'')).join('')}</section>`).join('')}</div>`
}
let pos=0,from=sections.course,answer=null,playNonce=0,active=false
export function openTopic(i,back){pos=i;from=back;answer=null}
const fromLesson=()=>from.startsWith(sections.syllabus+'/lessons/')
function topicLink(action,title,cls){
 const url=action==='topicBack'?from:action==='topicPrev'?topicPath(pos-1):action==='topicNext'?topicPath(pos+1):sections.course
 return routeLink(url,action,title,cls)
}
export function theorySession(i){
 const opt=i===18?{from:2,to:3}:i===0||i===1?{hand:'right'}:{}
 return {plan:[{key:drills[i],...opt}],title:practice[i],options:{lesson:i,level:0}}
}
function quiz(){
 const t=topics[pos],passed=answer===t.correct
 return `<div class="micro">Проверь себя</div><h3>${esc(t.question)}</h3>
 <div class="tAnswers">${t.answers.map((v,j)=>btn('respond:'+j,esc(v),answer===j?(passed?'correct':'incorrect'):'',passed?'disabled':'')).join('')}</div>
 <div aria-live="polite">${answer===null?'':`<div class="explain ${passed?'':'oops'}"><b>${passed?'Верно.':'Попробуй ещё раз.'}</b> ${esc(t.why)}</div>`}</div>
 ${passed?topicLink(fromLesson()?'topicBack':pos===topics.length-1?'page:course':'topicNext',fromLesson()?'К занятию':pos===topics.length-1?'Все темы':'Следующая тема'+icon('arrow',18),'cta full'):''}`
}
export function topicView(){
 const t=topics[pos]
 return `<div class="pathTop">${topicLink('topicBack',fromLesson()?'‹ К занятию':from===sections.home?'‹ На главную':'‹ Все темы','link')}<span>Теория · ${pos+1} из ${topics.length}${completed(pos)?' · Пройдено':''}</span></div>
 <section class="reader"><header><h1>${esc(t.title)}</h1><p>${esc(t.lead)}</p></header>
 <div class="learnGrid"><div><article class="paper learnText"><ol>${t.steps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol>
 <a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">Источник · ${esc(t.source)} ${icon('external',15)}</a></article>
 <article class="try"><h3>Попробуй на пианино</h3><p>${esc(t.tryIt)}</p>
 ${routeLink(topicPath(pos)+'/practice','practiceTheory',icon('play',17)+practice[pos],'cta mini')}</article></div>
 <div>${picture(pos)}<article class="paper tQuiz">${quiz()}</article></div></div>
 <div class="pathExtras">${pos?topicLink('topicPrev','‹ Предыдущая тема','link'):'<span></span>'}${pos<topics.length-1?topicLink('topicNext','Следующая тема ›','link'):topicLink('page:course','К списку тем','link')}</div></section>`
}
function highlight(ns,index){
 for(const el of document.querySelectorAll('.ink [data-event]'))el.classList.toggle('sounding',+el.dataset.event===index)
 for(const el of document.querySelectorAll('.ink .key'))el.classList.toggle('pressed',ns.includes(+el.dataset.note))
 const msg=document.querySelector('.keyRead')
 if(msg&&ns.length)msg.textContent=ns.map(n=>n===63?'ми♭':n===61?'до♯ · ре♭':pitch(n,'ru')).join(' · ')
}
export function silenceDemo(){
 playNonce++;active=false;highlight([],-1)
 const b=document.querySelector('.ink button span')
 if(b)b.textContent='Слушать'
}
export async function theoryAction(act,v,{audio,toast}){
 if(act==='respond'){
  answer=+v
  if(answer===topics[pos].correct){
   if(!completed(pos)){
    prefs.lessons.push(pos)
    notice('Тема пройдена · '+topics[pos].title,{path:topicPath(pos),quiet:true,symbol:'book'})
   }
   prefs.answers[pos]=(prefs.answers[pos]||0)+1;persist()
   document.querySelector('.pathTop span').textContent='Теория · '+(pos+1)+' из '+topics.length+' · Пройдено'
  }
  document.querySelector('.tQuiz').innerHTML=quiz()
  return
 }
 const wasActive=active
 audio.stop();silenceDemo()
 if(act==='demonstrate'&&wasActive)return
 const nonce=playNonce
 if(!await audio.unlock()||!prefs.volume){if(prefs.volume)diagnose('audio','unavailable');toast('Проверь громкость в настройках');return}
 if(nonce!==playNonce)return
 const events=act==='soundKey'?[{notes:[+v],beats:1}]:demo(pos)
 active=act==='demonstrate'
 if(active)document.querySelector('.ink button span').textContent='Стоп'
 const ok=audio.play(events,[9,8,6].includes(pos)?68:82,{
  onStep:i=>{if(nonce===playNonce)highlight(events[i].notes,i)},
  onEnd:()=>{if(nonce===playNonce)silenceDemo()}
 })
 if(!ok){diagnose('audio','operation_failed');silenceDemo();toast('Не удалось воспроизвести пример')}
}
