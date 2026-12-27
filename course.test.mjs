import assert from 'node:assert/strict'
import {test} from 'node:test'
import {questions} from './app/course.js'
import {activity,analysis} from './app/material.js'
import {weeks} from './app/pathData.js'
import {cards,catalog,completeLesson,pathView,progress,recommended} from './app/pathUI.js'
import {Session,hasChoices,mask} from './app/play.js'
import {sections} from './app/score.js'
import {log,merge,prefs} from './app/storage.js'

function player(plan, weak = []) {
  return new Session(plan,0,weak,'Проверка курса',60)
}

function timing() {
  return {t:1000,release:new Map(),notes:0}
}

function correctAnswer(session) {
  if(session.key === 'ear') {
    const [first,second] = session.events
    return first.notes[0] === second.notes[0] ? 1 : first.notes[0] < second.notes[0] ? 2 : 0
  }
  const card = questions[session.key].find(q => q.q === session.question.q)
  assert.ok(card)
  assert.equal(session.question.why,card.why)
  const index = session.question.options.indexOf(card.options[card.answer])
  assert.notEqual(index,-1)
  return index
}

function playStage(s,clock) {
  const block=s.block
  let t=clock.t
  const label=()=>JSON.stringify([block.courseDay,block.slot,s.key,s.pos,s.feedback])
  if(s.silent)s.listened=true
  if(s.key==='ear'||s.key.startsWith('theory')){
    for(let i=0;i<8;i++){
      s.listened=true
      assert.equal(s.choose(correctAnswer(s),t),'choice',label())
      s.more(t+=300)
      if(s.earStage==='note'){
        assert.equal(s.down(s.events[1].notes[0],t+=400),'choice',label())
        s.more(t+=400)
      }
      t+=1200
    }
  }else{
    if(s.pieceTimed){
      s.start(t)
      t=s.playAt
    }
    const releases=new Map()
    const releaseDue=until=>{
      for(const [note,at] of releases)if(at<=until+.001){s.lift(note,at);releases.delete(note)}
    }
    for(let i=0;s.phase!=='result'&&i<160;i++){
      releaseDue(t)
      s.tick(t)
      if(s.phase==='result')break
      if(s.silent)s.listened=true
      const e=s.target
      assert.ok(e,label())
      const next=t+e.beats*s.quarter
      for(const [j,n] of e.notes.entries()){
        assert.ok(Number.isInteger(n)&&n>=48&&n<=72,label())
        s.down(n,t,e.softBass?j===0?36:96:e.loud?100:40)
        releases.set(n,t+((j===0&&e.bassHold)||e.beats)*s.quarter)
      }
      t=next
      releaseDue(t)
      s.tick(t)
    }
    releaseDue(Infinity)
  }
  assert.equal(s.phase,'result',label())
  assert.equal(s.block,block,'Переход без согласия игрока')
  assert.equal(s.attempt.miss,0,JSON.stringify([label(),s.attempt.errors]))
  assert.ok(s.block.complete&&s.block.rounds>0&&s.block.ok>0,label())
  s.continue()
  clock.t=t+1800
}

test('Весь курс можно сыграть без ожидания таймера и без внезапного перехода',()=>{
  const keys=new Set()
  assert.equal(cards.length,40)
  for(const card of cards){
    const stages=progress(card.id,[]).plan
    assert.equal(stages.length,6)
    const s=player(stages), clock=timing()
    for(const stage of stages){
      keys.add(stage.key)
      assert.equal(s.key,stage.key)
      assert.equal(s.bpm,stage.tempo)
      assert.equal(s.limit,0)
      playStage(s,clock)
    }
    assert.ok(s.ended)
    const snapshot=s.checkpoint()
    assert.equal(progress(card.id,[snapshot]).left.length,0,'Занятие '+(card.id+1))
    assert.ok(snapshot.blocks.every(b=>b.best===100))
  }
  for(const key of ['rest','triple','pulse','hold','exam','ear','echo','piece6'])assert.ok(keys.has(key),key)
})

test('Пауза проходит без клавиши, нажатие на третью долю даёт ошибку', () => {
  for(const mistake of [false,true]) {
    const rhythm = player([{key:'rest',tempo:60}])
    assert.deepEqual(rhythm.events.slice(0,4).map(event => event.notes.length),[1,1,0,1])
    const [note] = rhythm.target.notes
    rhythm.down(note,1000)
    rhythm.tick(2000)
    rhythm.down(note,2000)
    rhythm.tick(3000)
    assert.equal(rhythm.pos,2)
    assert.deepEqual(rhythm.target.notes,[])
    if(mistake) assert.equal(rhythm.down(note,3000),'update')
    rhythm.tick(4000)
    assert.equal(rhythm.pos,3)
    rhythm.down(note,4000)
    rhythm.tick(4600)
    assert.equal(rhythm.pos,3)
    rhythm.tick(5000)
    assert.equal(rhythm.pos,4)
    assert.equal(rhythm.block.ok,mistake ? 3 : 4)
    assert.equal(rhythm.block.miss,mistake ? 1 : 0)
  }
})

test('В 3/4 две восьмые делят первую долю, такт занимает три доли', () => {
  const rhythm = player([{key:'triple',tempo:60}])
  assert.equal(sections(rhythm.events,3).length,4)
  assert.deepEqual(rhythm.events.slice(0,4).map(event => event.beats),[.5,.5,1,1])
  for(const [index,onset] of [1000,1500,2000,3000,4000].entries()) {
    rhythm.tick(onset)
    assert.equal(rhythm.beatAt,index === 0 ? null : onset)
    rhythm.down(rhythm.target.notes[0],onset)
  }
  rhythm.tick(4320)
  assert.equal(rhythm.block.ok,5)
  assert.equal(rhythm.block.miss,0)
})

test('Отпускание баса после последней верхней ноты учитывается в повторе такта', () => {
  const stage={key:'piece5',hand:'both',from:1,to:1}
  for(const [releaseAt,metric] of [[2000,'bassShort'],[5000,'bassHeld']]) {
    const session = player([{...stage,tempo:60}])
    const notes = session.target.notes
    for(const note of notes) session.down(note,1000)
    if(releaseAt < 3000) session.lift(notes[0],releaseAt)
    session.tick(3000)
    session.down(session.target.notes[0],3000)
    if(releaseAt >= 3000) session.lift(notes[0],releaseAt)
    assert.equal(session.block.rounds,1)
    assert.equal(session.block[metric],1)
  }
})

test('Чтение без подсказок проверяет октаву и принимает одну попытку', () => {
  const session = player([{key:'exam',hand:'left',tempo:60}])
  assert.equal(mask(session.key),true)
  assert.equal(session.events.length,16)
  assert.ok(session.events.every(event => event.notes[0] < 60))
  const [note] = session.target.notes
  session.down(note + 12,1000)
  assert.equal(session.pos,1)
  assert.deepEqual(session.block.weak,[note])
  assert.equal(session.block.miss,1)
  assert.equal(session.block.ok,0)
  session.down(session.target.notes[0],2000)
  assert.equal(session.pos,2)
  assert.equal(session.block.ok,1)
})

test('В обеих викторинах засчитывается первый ответ и показывается объяснение', () => {
  for(const key of ['theory','theory2']) {
    const session = player([{key}])
    const right = correctAnswer(session)
    const wrong = (right + 1) % session.question.options.length
    assert.equal(session.choose(wrong,1000),'choice')
    assert.deepEqual(session.answer,{i:wrong,expected:right})
    assert.equal(session.choose(right,1050),undefined)
    assert.equal(session.pos,0)
    session.more(1300)
    assert.equal(session.pos,1)
    const second = correctAnswer(session)
    assert.equal(session.choose(second,2000),'choice')
    assert.deepEqual(session.answer,{i:second,expected:second})
    assert.equal(session.block.ok,1)
    assert.equal(session.block.miss,1)
    assert.ok(session.question.why)
  }
})

test('Сохранённая незаконченная фраза остаётся в плане, целая зачтена',()=>{
  const plan=progress(0,[]).plan
  const s=player(plan), clock=timing()
  s.tick(clock.t+90000)
  assert.equal(s.block.seconds,0)
  assert.equal(s.block.rounds,0)
  playStage(s,clock)
  s.listened=true
  s.choose(correctAnswer(s),clock.t)
  s.more(clock.t+400)
  const history=[s.checkpoint()]
  const p=progress(0,history)
  assert.deepEqual(p.left.map(x=>x.slot),[1,2,3,4,5])
  assert.equal(p.plan[0].key,plan[1].key)
  assert.equal(p.plan[0].limit,0)
  assert.equal(history[0].blocks[1].complete,false)
})

test('Зачёт требует полную попытку с точностью от 80%, время не влияет',()=>{
  const s=player(progress(4,[]).plan)
  const clock=timing()
  while(!s.ended)playStage(s,clock)
  function remaining(patch){
    const record=s.checkpoint()
    Object.assign(record.blocks[0],patch)
    return progress(4,[record]).left.length
  }
  for(const patch of [{best:79},{complete:false},{rounds:0},{ok:0,miss:10,best:0}])assert.equal(remaining(patch),1)
  assert.equal(remaining({best:80,seconds:0}),0)
  assert.equal(remaining({best:undefined,ok:159,miss:41}),1)
})

test('Подтверждение занятия и всего курса требует шести завершённых этапов', t => {
  const scope = log.scope
  const rows = log.rows
  const marks = prefs.courseMarks
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis,'document')
  Object.defineProperty(globalThis,'document',{configurable:true,value:{querySelector:() => null}})
  prefs.courseMarks = []
  log.scope = 'course-test'
  log.rows = []
  t.after(() => {
    log.scope = scope
    log.rows = rows
    prefs.courseMarks = marks
    if(originalDocument) Object.defineProperty(globalThis,'document',originalDocument)
    else delete globalThis.document
  })

  completeLesson(0)
  assert.deepEqual(prefs.courseMarks,[])
  const plan = progress(0).plan
  const skipped = player(plan)
  skipped.finishBlock(false)
  const clock = timing()
  while(!skipped.ended) playStage(skipped,clock)
  log.rows = [skipped.checkpoint()]
  assert.deepEqual(progress(0).left.map(step => step.slot),[0])
  completeLesson(0)
  assert.deepEqual(prefs.courseMarks,[])
  const resumed = player(progress(0).plan)
  playStage(resumed,clock)
  log.rows = merge(log.rows,resumed.checkpoint())
  completeLesson(0)
  assert.deepEqual(prefs.courseMarks,[0])
  assert.equal(progress(0).done,true)
  assert.equal(recommended(),1)

  const last = cards.at(-1).id
  const beforeFinal = cards.slice(0,-1).map(card => card.id)
  prefs.courseMarks = beforeFinal
  log.rows = []
  completeLesson(last)
  assert.deepEqual(prefs.courseMarks,beforeFinal)
  assert.equal(recommended(),last)
  assert.doesNotMatch(catalog(),/Курс завершён/)

  const finalPlan = progress(last).plan
  assert.deepEqual(finalPlan.slice(0,3).map(({key,hand,from,to}) => [key,hand,from,to]),[
    ['piece6','both',1,8],['exam','right',1,null],['exam','left',1,null]
  ])
  const final = player(finalPlan)
  while(!final.ended) playStage(final,clock)
  log.rows = [final.checkpoint()]
  assert.equal(progress(last).left.length,0)
  assert.match(pathView(last),/Отметить занятие пройденным/)
  assert.doesNotMatch(catalog(),/Курс завершён/)

  completeLesson(last)
  assert.deepEqual(prefs.courseMarks,cards.map(card => card.id))
  assert.equal(progress(last).done,true)
  assert.match(pathView(last),/Курс пройден/)
  assert.match(pathView(last),/К списку курсов/)
  assert.match(catalog(),/Пройдено 40 из 40 · Курс завершён/)
})

test('Номера пьес соответствуют названиям и упражнениям курса', () => {
  assert.equal(activity('piece9').name,'Письмо из мая')
  assert.equal(activity('piece10').name,'У тихой пристани')
  assert.ok(weeks[4].goal.includes(activity('piece10').name))
  for(const card of cards.filter(card => card.week === 4)) {
    assert.ok(progress(card.id,[]).steps.some(stage => stage.key === 'piece10'))
  }
  assert.ok(progress(36,[]).steps.some(stage => stage.key === 'piece9'))
})

test('Место первой ошибки в пьесе сохраняется в истории и возвращается при повторении',()=>{
  const session=player([{key:'piece6',hand:'both',from:6,to:8,tempo:60}])
  const wanted=[...session.target.notes]
  session.down(47,1000)
  assert.equal(session.block.retryBar,6)
  assert.deepEqual(session.block.weak,wanted)
  const {weak}=analysis([session.checkpoint()])
  assert.deepEqual(weak,wanted)
  const review=player([{key:'review'}],weak)
  assert.ok(review.events.filter((_,index)=>index%2===0).every((e,i)=>e.notes[0]===weak[i%weak.length]))
})
