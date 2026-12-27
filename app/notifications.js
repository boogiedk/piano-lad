import {faultDetails} from './diagnostics.js'
import {esc,routeLink} from './links.js'
import {icon} from './art.js'
const $=q=>document.querySelector(q)
const time=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'})
const requestId=id=>/^[a-f0-9]{12}$/.test(id)?id:''
const items=[],recent=new Map()
let timer,unread=0,generation=0

export function hideToast(){
 clearTimeout(timer)
 $('#toast').classList.remove('visible')
}
export function toast(text){
 const box=$('#toast')
 box.textContent=text
 box.classList.add('visible')
 clearTimeout(timer)
 timer=setTimeout(hideToast,3400)
}
export function bell(){
 return `<button type="button" class="iconbtn bell" data-act="notifications" aria-label="Уведомления${unread?', новых '+unread:''}" title="Уведомления">${icon('bell',21)}${unread?'<i></i>':''}</button>`
}
function refresh(){
 if($('#alertsButton'))$('#alertsButton').innerHTML=bell()
 if($('#feed'))$('#feed').innerHTML=feed()
}
function feed(){
 if(!items.length)return '<p class="emptyFeed">Здесь появятся результаты занятий, сообщения о подключении и сохранении. История уведомлений доступна до выхода или обновления страницы.</p>'
 return items.map(x=>`<article class="feedItem ${x.level}">
 <span class="tile ${x.level==='warn'?'t2':'t0'}">${icon(x.symbol,18)}</span><div class="stretch">
 <strong>${esc(x.text)}</strong><small>${time.format(x.at)}${x.id?' · Код '+x.id:''}</small>
 ${x.path?routeLink(x.path,'openNotice',esc(x.label||'Открыть'),'link'):''}</div></article>`).join('')
}
export function notifications(){
 unread=0;refresh()
 return `<div id="feed">${feed()}</div><button type="button" class="link full" data-act="clearNotices">Очистить уведомления</button>`
}
export function clearNotices(){
 items.length=0;unread=0;refresh()
}
export function resetNotices(){
 generation++;recent.clear();clearNotices();hideToast()
 for(const el of document.querySelectorAll('#alerts>div')){el.hidden=true;el.replaceChildren()}
}
export function notice(text,{level='ok',symbol=level==='ok'?'check':'help',path='',label='',id='',quiet=false}={}){
 const last=items[0],at=Date.now()
 if(last?.text===text&&at-last.at<15000)return last
 const entry={text,level,symbol,path,label,id:requestId(id),at}
 items.unshift(entry)
 if(items.length>30)items.pop()
 if(!$('#modal[open] #feed'))unread++
 refresh()
 if(!quiet)toast(text)
 return entry
}
// Сеть и журнал получают только категории. Не передаём stack, текст ошибки,
// URL страницы, идентификатор профиля, нажатия MIDI или тело запроса.
export async function diagnose(area,code,id='',entry,error){
 const key=area+'-'+code,now=Date.now(),epoch=generation
 if(now-(recent.get(key)||0)<30000)return
 recent.set(key,now)
 try{
  const body={event:'client_error',area,code,...faultDetails(error)}
  if(requestId(id))body.requestId=id
  const response=await fetch('/api/diagnostics',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify(body),credentials:'same-origin',signal:AbortSignal.timeout(5000)})
  if(epoch!==generation||!response.ok)return
  const reference=requestId(response.headers.get('X-Request-Id'))
  if(entry&&reference&&!entry.id){entry.id=reference;refresh()}
  return reference
 }catch{/* Ошибка диагностики не мешает занятиям. */}
}
function banner(selector,message,act,label,id=''){
 const el=$(selector)
 el.hidden=!message
 el.innerHTML=message?`<div class="outer"><span>${esc(message)}${requestId(id)?' <small>Код '+id+'</small>':''}</span>
 <button type="button" data-act="${act}">${label}</button></div>`:''
}
export function describe(error,operation){
 const save=operation==='save'
 switch(error?.kind){
  case 'credentials':return 'Проверь логин и пароль.'
  case 'rate-limited':return 'Слишком много попыток. Подожди немного и попробуй снова.'
  case 'forbidden':return 'Доступ к профилю изменился. Войди снова.'
  case 'timeout':return 'Сервер долго не отвечает.'
  case 'invalid-response':return 'Не удалось прочитать ответ сервера.'
  case 'request':return save?'Сервер не принял изменения. Проверь код ошибки в уведомлениях.':'Проверь введённые данные.'
  case 'server':return 'На сервере произошла ошибка.'
  default:return 'Нет связи с приложением. Проверь, запущен ли Лад.'
 }
}
export function handleIssue({operation,error,retryAt}){
 if(['auth','credentials'].includes(error?.kind))return
 const text=describe(error,operation),save=operation==='save'
 const id=requestId(error?.requestId)
 const kind=({'invalid-response':'invalid_response',network:'network_error',timeout:'timeout'})[error?.kind]||'http_error'
 const entry=notice((save?'Прогресс пока не сохранён. ':'')+text,{level:'warn',quiet:true,id})
 diagnose(save?'storage':'api',save?'save_failed':kind,id,entry)
 if(save)banner('#saveIssue',text+' Не закрывай вкладку.'+(retryAt?' Повторим сохранение автоматически.':''),'retrySave','Сохранить снова',id)
 else if(operation==='state')banner('#connectionIssue',text,'sync','Проверить связь',id)
 else if(operation==='logout')banner('#connectionIssue','Не удалось выйти. '+text,'signout','Повторить выход',id)
}
export function saved(){
 if($('#saveIssue').hidden)return
 banner('#saveIssue','')
 notice('Изменения снова сохраняются. Прогресс обновлён.')
}
export function connectionOk(){
 if($('#connectionIssue').hidden)return
 banner('#connectionIssue','')
 notice('Связь с приложением восстановлена.')
}
export function clientWarning(area,code,message,error){
 const entry=notice(message,{level:'warn',quiet:true})
 banner('#appIssue',message,'dismissIssue','Понятно')
 diagnose(area,code,'',entry,error).then(id=>{
  if(id&&$('#appIssue span')?.textContent===message)banner('#appIssue',message,'dismissIssue','Понятно',id)
 })
}
