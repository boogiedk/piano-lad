import assert from 'node:assert/strict'
import {test} from 'node:test'
import {resolveRoute,safeNext,loginPath,exercisePath,topicPath,lessonPath,quickPath,isAppPath,sections,filters} from './app/routes.js'
import {activities,pieces,times} from './app/material.js'
import {topics} from './app/theoryData.js'
import {cards} from './app/pathUI.js'
import {openTopic} from './app/theory.js'
import {buildSession,screen} from './app/screens.js'
import {faultDetails} from './app/diagnostics.js'
import {mergePreferences} from './db.mjs'
import {Session} from './app/play.js'

function checkLinks(route){
 const html=screen(route,{state:'idle'})
 assert.ok(html.includes('data-route'))
 for(const [,path] of html.matchAll(/href="([^"]*)" data-route/g)){
  assert.ok(isAppPath(path),route.path+' → '+path)
  assert.ok(!path.includes('undefined'))
 }
}
test('Переходы по всем видимым разделам, темам и каждому дню ведут в существующие экраны',()=>{
 for(const path of [...Object.values(sections),...Object.values(filters),'/pieces/playlist']){
  if(path!=='/login')checkLinks(resolveRoute(path))
 }
 const all=new Set()
 for(const i of topics.keys()){
  const path=topicPath(i)
  assert.equal(resolveRoute(path).topic,i)
  assert.equal(buildSession(resolveRoute(path+'/practice')).options.lesson,i)
  all.add(path)
  openTopic(i,sections.course)
  checkLinks(resolveRoute(path))
 }
 assert.equal(all.size,topics.length)
 for(const c of cards){
  const path=lessonPath(c.id)
  assert.equal(resolveRoute(path).day,c.id)
  checkLinks(resolveRoute(path))
  assert.equal(buildSession(resolveRoute(path+'/play')).plan.length,6)
  assert.equal(buildSession(resolveRoute(path+'/repeat')).plan.length,6)
  for(let n=1;n<=6;n++){
   const {plan}=buildSession(resolveRoute(path+'/steps/'+n))
   assert.equal(plan.length,1)
   assert.equal(plan[0].courseDay,c.id)
   assert.equal(plan[0].slot,n-1)
  }
 }
})
test('Каждое отдельное упражнение и пьеса запускаются с тем же идентификатором, включая задания по времени',()=>{
 for(const a of [...activities,...pieces]){
  for(const seconds of [0,60,180]){
   const route=resolveRoute(exercisePath(a.id,seconds))
   assert.equal(route.key,a.id)
   const {plan,title}=buildSession(route)
   const session=new Session(plan,0,[],title)
   assert.equal(session.item,a)
   if(seconds)assert.equal(session.limit,seconds)
  }
 }
 for(const time of times)assert.equal(buildSession(resolveRoute(quickPath(time))).plan.reduce((sum,p)=>sum+p.limit,0),time*60)
})
test('Гость возвращается только на допустимую страницу, чужие адреса и несуществующие занятия отклоняются',()=>{
 const path=lessonPath(4)
 assert.equal(loginPath(path),'/login?next=%2Fcourses%2Fbeginner%2Flessons%2F5')
 assert.equal(safeNext(path+'/'),path)
 for(const bad of ['https://outside.invalid','//outside.invalid','/\\\\outside.invalid','/api/state','/login?next=/','/theory/%2f','/practice/quick/4',
 '/courses/beginner/lessons/0','/courses/beginner/lessons/41',path+'/steps/7','/pieces/0','/progress/session/0','/theory/no-such-topic','/profile#tab','/data/lad.sqlite',null]){
  assert.equal(resolveRoute(bad),null)
  assert.equal(safeNext(bad),'/')
 }
 assert.equal(safeNext('/login'),'/')
})
test('В диагностике исключения остаются только проверенные модуль, строка и тип',()=>{
 const stack='TypeError: fixture-secret\n    at render (http://127.0.0.1:9100/play.js:54:18)\n@http://127.0.0.1:9100/app.js:1:2'
 assert.deepEqual(faultDetails({name:'TypeError',stack}),{errorType:'TypeError',source:'play',line:54})
 assert.deepEqual(faultDetails({name:'fixture-secret',stack:'f@http://127.0.0.1:9000/private.js:30:12'}),{})
 assert.deepEqual(faultDetails({name:'Error',stack:'x@https://outside.invalid/app.js:1:3'}),{errorType:'Error'})
})
test('Независимые изменения в нескольких вкладках сохраняют уроки, заметки и плейлист',()=>{
 const before={courseMarks:[0,1],lessons:[5],notes:{0:'счёт',2:'бас'},answers:{5:2},queue:['piece1','piece2']}
 const changes={courseMarks:[0,2],lessons:[3],notes:{2:'',3:'мягче'},answers:{3:1,5:1},queue:['piece3']}
 const after=mergePreferences(before,changes,['piece1'])
 assert.deepEqual(after,{courseMarks:[0,1,2],lessons:[5,3],notes:{0:'счёт',2:'',3:'мягче'},answers:{3:1,5:2},queue:['piece2','piece3']})
 assert.deepEqual(mergePreferences(after,changes,['piece1']),after)
})
