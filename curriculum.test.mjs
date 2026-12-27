import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {activity,generate} from './app/material.js'
import {weeks} from './app/pathData.js'
import {cards,catalog,courseSession,pathView,progress} from './app/pathUI.js'
import {Session} from './app/play.js'
import {lessonPath,resolveRoute} from './app/routes.js'
import {log,prefs} from './app/storage.js'

const itemContext = (card,step) => 'Занятие '+(card.id+1)+', этап '+(step.slot+1)

test('Все 40 занятий имеют шесть связанных заданий с теорией и самостоятельной пробой', () => {
  assert.equal(weeks.length,8)
  assert.ok(weeks.every(section=>section.days.length===5&&section.goal&&section.check))
  assert.equal(cards.length,40)
  const cues=new Set()
  for (const [id,card] of cards.entries()){
    assert.equal(card.id,id)
    assert.equal(card.week,Math.floor(id/5))
    assert.equal(card.day,id%5)
    assert.equal(card.check,id%5===4)
    assert.ok(card.intro&&card.question)
    const {steps}=progress(id,[])
    assert.equal(steps.length,6)
    assert.equal(steps[5].independent,true)
    if(card.id>0)assert.equal(steps[0].independent,true)
    if(card.check)assert.ok(steps.every(step=>step.independent))
    for (const [slot,step] of steps.entries()){
      const context=itemContext(card,step)
      assert.equal(step.courseDay,id,context)
      assert.equal(step.slot,slot,context)
      assert.equal(step.limit,0,context)
      assert.ok(step.tempo>=40,context)
      assert.match(step.cue,/[.!?] .+[.!?]$/,context)
      assert.equal(cues.has(step.cue),false,context)
      cues.add(step.cue)
      const item=activity(step.key)
      assert.ok(item,context)
      assert.equal(typeof step.timed,'boolean',context)
      const events=generate(step.key,step)
      assert.ok(events.length>0,context)
      if(item.type==='piece'){
        const count=item.pattern.split(' ').length
        assert.ok(step.from>=1&&step.to>=step.from&&step.to<=count,context)
        assert.equal(events.reduce((beats,event)=>beats+event.beats,0),4*(step.to-step.from+1),context)
        if(step.hand==='left')assert.ok(events.every(event=>event.notes.every(note=>note<60)),context)
        if(step.hand==='right')assert.ok(events.every(event=>event.notes.every(note=>note>=60)),context)
      }else{
        assert.equal(step.timed,false,context)
      }
      const route=resolveRoute(lessonPath(id)+'/steps/'+(slot+1))
      assert.equal(route.day,id,context)
      assert.equal(route.slot,slot,context)
    }
  }
})

test('Урок 1 сначала даёт четверти, затем половинные и игру целой фразы в темпе', () => {
  const {steps}=progress(0,[])
  assert.deepEqual(steps.map(step=>step.key),['pulse','ear','piece0','piece0','piece0','piece0'])
  assert.deepEqual(steps.map(step=>step.timed),[false,false,false,false,true,true])
  assert.deepEqual(steps.slice(2).map(step=>[step.from,step.to]),[[1,2],[3,4],[1,4],[1,4]])
  assert.ok(generate(steps[0].key,steps[0]).every(event=>event.beats===1))
  assert.ok(generate(steps[2].key,steps[2]).every(event=>event.beats===1))
  assert.ok(generate(steps[3].key,steps[3]).some(event=>event.beats===2))
  assert.equal(steps[5].independent,true)
})

function playRhythm(s,start){
  if(s.pieceTimed){
    s.start(start)
    assert.equal(s.phase,'countIn')
    start=s.playAt
    s.tick(start)
  }
  let at=start
  for(const event of s.events){
    s.tick(at)
    for(const note of event.notes)s.down(note,at)
    const length=event.beats*s.quarter
    for(const note of event.notes)s.lift(note,at+length-2)
    at+=length
  }
  s.tick(at+1)
}

function playFirstLessonStep(s){
  if(s.pieceTimed||s.isPulse){
    playRhythm(s,1000)
  }else if(s.key==='ear'){
    for(let i=0;i<8;i++){
      const time=1000+i*1200
      s.beginListen(time)
      s.endListen(time+800)
      const [first,second]=s.events
      s.choose(Math.sign(second.notes[0]-first.notes[0])+1,time+850)
      s.more(time+900)
    }
  }else{
    for(const [i,event] of s.events.entries()){
      const time=1000+i*600
      for(const note of event.notes)s.down(note,time)
      for(const note of event.notes)s.lift(note,time+400)
    }
  }
}

test('Первое занятие проходит от пульса до зачёта фразы и возвращается к нужному этапу при выходе', () => {
  const {plan}=courseSession({day:0,whole:true})
  const session=new Session(plan,0,[],'Первое занятие')
  for(let slot=0;slot<plan.length;slot++){
    playFirstLessonStep(session)
    assert.equal(session.phase,'result',itemContext(cards[0],plan[slot]))
    assert.equal(session.block.best,100,itemContext(cards[0],plan[slot]))
    assert.equal(session.block.rounds,1)
    if(slot===1)assert.deepEqual(progress(0,[session.checkpoint()]).left.map(step=>step.slot),[2,3,4,5])
    session.continue()
  }
  assert.ok(session.ended)
  assert.deepEqual(progress(0,[session.checkpoint()]).left,[])
})

function scored(step,extra={}){
  return {
    key:step.key,slot:step.slot,courseDay:step.courseDay,level:step.level,
    hand:step.hand,from:step.from,to:step.to,timed:step.timed,
    at:1000,seconds:0,complete:true,rounds:1,ok:1,miss:99,first:1,best:1,...extra
  }
}

test('Зачёт обычного этапа зависит от полной попытки и верного ответа, а не времени', () => {
  const stage=progress(0,[]).steps[0]
  const take=extra=>progress(0,[{blocks:[scored(stage,extra)]}]).steps[0]
  assert.equal(take({seconds:0,ok:1,miss:999,best:0}).ok,true)
  assert.equal(take({seconds:999,complete:false}).ok,false)
  assert.equal(take({seconds:999,rounds:0}).ok,false)
  assert.equal(take({seconds:999,ok:0,best:0}).ok,false)
})

test('Проверочный порог сравнивается с лучшей полной попыткой и не округляется вверх', () => {
  const stage=progress(39,[]).steps[0]
  const take=extra=>progress(39,[{blocks:[scored(stage,extra)]}]).steps[0]
  assert.equal(take({ok:159,miss:41,first:79,best:undefined}).ok,false)
  assert.equal(take({ok:160,miss:40,first:80,best:undefined}).ok,true)
  assert.equal(take({ok:81,miss:119,first:0,best:81,rounds:2}).ok,true)
  assert.equal(take({ok:200,miss:0,first:100,best:100,complete:false}).ok,false)
})

test('История несовпадающей руки, режима, такта и упражнения не засчитывает новый этап', () => {
  const stage=progress(0,[]).steps[4]
  const take=extra=>progress(0,[{blocks:[scored(stage,extra)]}]).steps[4]
  assert.equal(take({}).ok,true)
  for(const extra of [{timed:false},{timed:undefined},{hand:'left'},{from:2},{to:3},{key:'piece2'},{level:1},{slot:3}]){
    assert.equal(take(extra).ok,false,JSON.stringify(extra))
  }
})

test('Старые отметки и заметки доступны вместе с новым планом', t => {
  const originalMarks=prefs.courseMarks, originalNotes=prefs.notes, originalRows=log.rows
  t.after(()=>{
    prefs.courseMarks=originalMarks
    prefs.notes=originalNotes
    log.rows=originalRows
  })
  prefs.courseMarks=[0,1]
  prefs.notes={0:'Проверить переход'}
  const pending=progress(2,[]).steps[0]
  log.rows=[{blocks:[scored(pending,{best:undefined,first:undefined,timed:undefined,courseLength:40,seconds:1})]}]
  assert.equal(progress(0).done,true)
  assert.equal(progress(1).done,true)
  assert.ok(pathView(1).includes('Проверить переход'))
  assert.match(pathView(0),/Занятие пройдено/)
  assert.equal(progress(2).steps[0].ok,true)
  assert.equal(progress(2).length,40)
  assert.deepEqual(courseSession({day:2}).plan.map(step=>step.slot),[1,2,3,4,5])
  assert.deepEqual(courseSession({day:2,whole:true}).plan.map(step=>step.slot),[0,1,2,3,4,5])
  assert.deepEqual(courseSession({day:2,slot:0}).plan.map(step=>step.slot),[0])
})

test('Экран плана убрал таймер, а руководство описывает каждое занятие', () => {
  assert.doesNotMatch(catalog()+pathView(0),/\d+ мин|pathBudget|pathTime/)
  const doc=readFileSync(new URL('./docs/course.md',import.meta.url),'utf8')
  assert.match(doc,/^<!-- STATUS: DONE -->/)
  for(const lesson of cards)assert.ok(doc.includes('| '+(lesson.id+1)+'. '+lesson.name+' |'))
})
