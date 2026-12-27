import {resolveRoute,loginPath,safeNext,sections} from './routes.js'

const missing=path=>({view:'missing',path,title:'Страница не найдена'})
const authorizedPath=()=>location.pathname==='/login'
 ?safeNext(new URLSearchParams(location.search).get('next')):location.pathname

// History хранит только навигацию. Прогресс и права всегда берутся из профиля.
export function createRouter({loggedIn,leave,enter,failed}){
 let current=null,ready=false
 // Храним позиции в памяти, чтобы не переписывать историю перед каждым переходом.
 const offsets=new Map()
 const entryId=()=>performance.timeOrigin+'-'+performance.now()
 history.scrollRestoration='manual'
 function transition(path,kind='push',detail={}){
  const guest=!loggedIn()
  let route=resolveRoute(path)
  if(guest&&route){
   path=loginPath(path)
   route=resolveRoute(sections.login)
  }else if(route?.view==='login'){
   path='/'
   route=resolveRoute(path)
  }else if(route)path=route.path
  if(!route)route=missing(location.pathname)
  const previous=current
  if(previous?.entryKey)offsets.set(previous.entryKey,window.scrollY)
  if(offsets.size>120)offsets.delete(offsets.keys().next().value)
  const wasPush=kind==='push'
  const state=wasPush?{}:history.state||{}
  const source=wasPush?previous?.path:state.source
  const from=resolveRoute(source)
  let origin=wasPush?previous?.origin:state.origin
  if(wasPush&&route.view==='topic'&&from?.view!=='topic')origin=source
  if(!['home','path'].includes(resolveRoute(origin)?.view))origin=sections.course
  const context={
   source:from&&from.view!=='login'?from.path:null,
   origin,entryKey:state.entryKey||entryId()
  }
  if(guest||kind==='auth'){context.source=null;context.origin=sections.course;offsets.clear()}
  try{
   if(previous)leave(previous,route,kind)
   const pushed=wasPush&&path!==location.pathname+location.search
   if(route.view!=='missing'&&(!state.entryKey||path!==location.pathname+location.search||kind==='auth'||kind==='replace')){
    try{
     history[pushed?'pushState':'replaceState'](context,'',path)
    }catch(error){
     // При временном отказе History API стандартная ссылка остаётся рабочей.
     if(error.name!=='SecurityError'||!resolveRoute(path.split('?')[0]))throw error
     if(path!==location.pathname+location.search){
      location[pushed?'assign':'replace'](path)
      return
     }
    }
   }
   current={...route,...context}
   document.title=route.title+' · Лад'
   enter(current,{...detail,kind})
   if(!guest){
    const focus=document.querySelector('#root h1,#root [data-heading],#root h2')
    if(focus){focus.setAttribute('tabindex','-1');focus.focus({preventScroll:true})}
   }
   window.scrollTo(0,kind==='pop'?offsets.get(context.entryKey)||0:0)
  }catch(error){failed(error,route)}
 }
 function restore(kind='boot',detail){
  ready=true
  transition(authorizedPath(),kind,detail)
 }
 window.addEventListener('popstate',()=>{if(ready)restore('pop')})
 document.addEventListener('click',event=>{
  const link=event.target.closest('a[data-route]')
  if(!link||!ready||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||link.target||link.origin!==location.origin)return
  event.preventDefault()
  transition(link.pathname)
 })
 return {
  get current(){return current},
  restore,go:(path,detail)=>transition(path,'push',detail),
  replace:(path,detail)=>transition(path,'replace',detail),
  lock(detail){
   ready=true
   transition(detail?.reason==='signed-out'?'/':authorizedPath(),'auth',detail)
  },
  cancel(){
   if(current.source&&current.source!==current.path)history.back()
   else transition(current.parent||'/','replace')
  },
 }
}
