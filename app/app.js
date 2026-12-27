import {createRouter} from './navigation.js'
import {lessonPath,resultPath,exercisePath,resolveRoute} from './routes.js'
import {screen,buildSession,recovery,missing} from './screens.js'
import {createPlayer} from './playerController.js'
import {createAudio} from './audio.js'
import {saveNote,pathChange,recommended,completeLesson,progress,cards} from './pathUI.js'
import {log,prefs,persist} from './storage.js'
import {activity,study} from './material.js'
import {btn} from './views.js'
import {nav} from './links.js'
import {openTopic,theoryAction} from './theory.js'
import {signInView} from './signin.js'
import {icon} from './art.js'
import {
 toast,hideToast,notice,notifications,clearNotices,resetNotices,diagnose,clientWarning,
 describe,handleIssue,connectionOk,saved
} from './notifications.js'

const $=sel=>document.querySelector(sel)
const root=$('#root'),audio=createAudio()
let report=null,sample='',noteTimer
const player=createPlayer({audio,onEnd,updateShell})
const router=createRouter({loggedIn:()=>!!log.user,leave,enter,failed})
// Между вкладками передаём только сигнал. Данные выдаёт сервер после проверки сессии.
const tabs=typeof BroadcastChannel==='function'?new BroadcastChannel('lad:profile'):null
tabs?.addEventListener('message',({data})=>{
 if(data==='signout')log.invalidateSession()
 if(data==='login'&&log.user)log.sync()
})

function leave(){
 clearTimeout(noteTimer)
 saveNote()
 hideToast()
 sample=''
 report=null
 player.leave()
}
function enter(route,detail){
 if(route.view==='missing'&&!log.user){root.innerHTML=missing();return}
 if(!log.user){
  root.innerHTML=signInView()
  const msg={
   'session-expired':'Срок входа истёк. Войди снова, чтобы продолжить.',
   'account-changed':'В другой вкладке сменился профиль. Войди заново.',
   forbidden:'Нет доступа к профилю. Войди снова.',
   'startup-error':describe(detail.error,'state')
  }[detail.reason]
  if(msg)$('#loginError').textContent=msg+(detail.recoveryPending?' Для восстановления несохранённых изменений войди в прежний профиль в течение 30 минут. Оставь вкладку открытой.':'')
  return
 }
 if(route.view==='topic')openTopic(route.topic,route.origin)
 if(route.view==='result')report=detail.report||null
 if(route.view==='play'){
  const {plan,title,options}=detail.session||buildSession(route)
  if(!plan.length){
   root.innerHTML=recovery('Плейлист пуст','Добавь пьесы с помощью сердечка в каталоге.',nav('page:pieces','Выбрать пьесы','cta mini'))
   return
  }
  player.run(plan,title,options)
  return
 }
 updateShell()
}
function updateShell(){
 const route=router.current
 if(!log.user||!route||['play','login'].includes(route.view))return
 const keepOpen=$('.pathSettings[open] #pathTempo')
 root.innerHTML=screen(route,player.status(),report)
 if(keepOpen&&$('#pathTempo'))$('#pathTempo').closest('details').open=true
}
function failed(error,route){
 player.leave()
 const entry=notice('Не удалось открыть страницу',{level:'warn',quiet:true})
 root.innerHTML=recovery('Не удалось открыть страницу','Попробуй ещё раз или вернись на главную.',
  btn('reloadRoute','Попробовать снова','cta mini')+nav('page:home','На главную','secondary'))
 diagnose(route.view==='play'?'player':'router','render_failed','',entry,error).then(id=>{
  if(id&&$('#root .recovery [data-act="reloadRoute"]'))$('#root .recovery p').append(' Код '+id)
 })
}
function onEnd(session){
 if(!session){router.cancel();return}
 const path=resultPath(session.record.at),source=router.current.path
 router.replace(path,{report:{record:session.record,plan:session.plan,source}})
 notice('Итоги · '+session.record.title,{path,label:'Результаты',quiet:true})
}
function retry(){
 if(!report)return
 const b=report.record.blocks.find(x=>x.retryBar)||report.record.blocks.find(x=>x.miss)
 if(!b)return router.go(report.source,{session:{plan:report.plan,title:report.record.title}})
 const options=b.retryBar?{from:b.retryBar,to:b.retryBar,loop:true,hand:b.hand}:{}
 const route=exercisePath(b.key)
 const session=buildSession(resolveRoute(route))
 Object.assign(session.plan[0],options)
 router.go(route,{session:{...session,options}})
}
function beforeLock(){clearTimeout(noteTimer);saveNote();player.checkpoint()}
window.addEventListener('lad:beforeLock',beforeLock)
window.addEventListener('lad:locked',e=>{
 player.reset()
 resetNotices()
 router.lock(e.detail)
})
window.addEventListener('lad:history',()=>{
 connectionOk()
 player.activate()
 if(!router.current||router.current.view==='login')router.restore()
 else if(!player.active&&!player.popup&&!$('#reflection:focus'))updateShell()
})
window.addEventListener('lad:saveState',({detail})=>{
 if(detail.status==='saved')saved()
 const retry=$('#saveIssue [data-act="retrySave"]')
 if(retry)retry.disabled=!detail.canRetry
})
window.addEventListener('lad:saveConflict',()=>notice('В другой вкладке уже есть изменения. Проверь заметки и настройки профиля.',{level:'warn',path:'/profile'}))
for(const name of ['saveError','apiError'])window.addEventListener('lad:'+name,({detail})=>{
 if(!log.user&&detail.operation!=='state'||detail.error.kind==='auth')return
 handleIssue(detail)
 const retry=$('#saveIssue [data-act="retrySave"]')
 if(retry)retry.disabled=!log.saveStatus.canRetry
})
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){saveNote();player.hide()}
 else if(log.user&&(!player.popup||player.active))log.sync()
})
window.addEventListener('pagehide',beforeLock)
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
window.addEventListener('beforeunload',event=>{
 if(log.pending){event.preventDefault();event.returnValue=true}
})
window.addEventListener('online',async()=>{if(log.pending)await log.retrySave();await log.sync()})
window.addEventListener('offline',()=>{if(log.user)notice('Браузер сообщает, что нет сети. Локальное приложение может продолжать работу.',{level:'warn',quiet:true})})
document.addEventListener('input',e=>{
 if(e.target.id==='reflection'){clearTimeout(noteTimer);noteTimer=setTimeout(saveNote,500)}
})
document.addEventListener('change',e=>{
 if(e.target.id.startsWith('path')||e.target.matches('.pathSettings [data-hint]'))pathChange(e.target,updateShell,router.go)
 if(e.target.id==='reflection')saveNote()
})
document.addEventListener('submit',async e=>{
 if(e.target.id!=='loginForm')return
 e.preventDefault()
 const form=e.target,submit=form.querySelector('[type=submit]')
 if(submit.disabled)return
 const err=$('#loginError')
 err.textContent='';submit.disabled=true;submit.textContent='Входим…'
 try{
  await log.login($('#login').value.trim(),$('#password').value)
 }catch(error){
  err.textContent=describe(error,'login')+(/^[a-f0-9]{12}$/.test(error.requestId)&&error.kind!=='credentials'?' Код '+error.requestId:'')
  submit.disabled=false;submit.textContent='Войти'
  return
 }
 form.reset()
 tabs?.postMessage('login')
 connectionOk()
 player.activate()
 router.restore('auth')
})
function download(){
 const data=JSON.stringify({app:'Лад',sessions:log.rows,course:prefs.courseMarks||[],notes:prefs.notes,lessons:prefs.lessons,playlist:prefs.queue},null,2)
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}))
 a.download='lad-practice-'+new Date().toISOString().slice(0,10)+'.json'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
async function action(el){
 const [act,v]=el.dataset.act.split(':')
 if(act==='sync')return log.sync()
 if(act==='reloadRoute')return router.restore()
 if(act==='dismissIssue'){$('#appIssue').hidden=true;return}
 if(act==='reveal'){
  const field=$('#password')
  field.type=field.type==='password'?'text':'password'
  el.setAttribute('aria-pressed',String(field.type==='text'))
  el.setAttribute('aria-label',field.type==='text'?'Скрыть пароль':'Показать пароль')
  return
 }
 if(!log.user)return
 if(sample){
  audio.stop()
  document.querySelectorAll('.listening').forEach(b=>{b.classList.remove('listening');b.innerHTML=icon('volume')})
  const same=sample===v;sample=''
  if(act==='sample'&&same)return
 }
 switch(act){
  case 'respond':case 'demonstrate':case 'soundKey':return theoryAction(act,v,{audio,toast})
  case 'notifications':player.modal('notifications','Уведомления',notifications());break
  case 'clearNotices':clearNotices();player.close();break
  case 'retrySave':await log.retrySave();break
  case 'signout':
   el.disabled=true
   if(await log.signout())tabs?.postMessage('signout')
   else if(log.user){
    player.close()
    toast('Не удалось выйти. Проверь связь и повтори выход.')
    el.disabled=false
   }
   break
  case 'duration':prefs.duration=+v;persist();updateShell();break
  case 'pathTime':{
   const day=router.current.day
   if(!progress(day).started){prefs.budget=+v;persist();updateShell()}
   break
  }
  case 'pathYes':{
   const day=+$('#reflection').dataset.day
   if(!completeLesson(day))return
   router.go(lessonPath(recommended()))
   notice('Занятие пройдено · '+cards[day].name,{symbol:'book',path:lessonPath(day)})
   break
  }
  case 'fav':
   prefs.queue=prefs.queue.includes(v)?prefs.queue.filter(k=>k!==v):[...prefs.queue,v]
   persist();updateShell();toast(prefs.queue.includes(v)?'Добавлено в плейлист':'Убрано из плейлиста');break
  case 'sample':{
   sample=v;const p=activity(v)
   if(!await audio.unlock()||!prefs.volume){
    if(prefs.volume)diagnose('audio','unavailable')
    toast('Проверь громкость приложения');sample='';return
   }
   if(sample!==v)return
   el.classList.add('listening');el.innerHTML=icon('pause')
   const reset=()=>{el.classList.remove('listening');el.innerHTML=icon('volume');sample=''}
   if(!audio.play(study(p),p.bpm,{onEnd:reset})){
    reset();diagnose('audio','operation_failed');toast('Не удалось воспроизвести пьесу')
   }
   break
  }
  case 'backup':download();break
  case 'retry':retry();break
  default:await player.perform(act,v,el)
 }
}
function handleFailure(code,error){
 const active=player.active
 if(active)player.pause(false)
 const area=active?'player':({topic:'theory',path:'course'}[router.current?.view]||'app')
 clientWarning(area,code,active?'Занятие приостановлено из-за ошибки. Попробуй продолжить или вернись к плану.':'Не удалось выполнить действие. Повтори попытку или открой другой раздел.',error)
 if(active)player.modal('interrupted','Игра приостановлена','<p>Произошла ошибка во время занятия. Можно продолжить с этого места или перейти к итогам.</p>'+btn('resume','Продолжить','cta full')+btn('finish','Завершить занятие','secondary full'))
}
document.addEventListener('click',e=>{
 const el=e.target.closest('button[data-act]')
 if(!el||el.disabled||e.defaultPrevented)return
 action(el).catch(error=>handleFailure('operation_failed',error))
})
window.addEventListener('error',e=>handleFailure('unhandled_error',e.error))
window.addEventListener('unhandledrejection',e=>handleFailure('unhandled_rejection',e.reason))
log.sync()
