import assert from 'node:assert/strict'
import {test} from 'node:test'
import {questions} from './app/course.js'
import {activity,analysis} from './app/material.js'
import {weeks} from './app/pathData.js'
import {cards,catalog,completeLesson,pathView,progress,recommended,restTime} from './app/pathUI.js'
import {Session,hasChoices,mask} from './app/play.js'
import {sections} from './app/score.js'
import {log,merge,prefs} from './app/storage.js'

const budgets = new Map([
  [30,[4,4,6,4,5,6,1]],
  [40,[5,5,8,5,7,8,2]],
  [45,[6,5,9,5,8,10,2]],
  [60,[8,7,12,7,10,13,3]]
])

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

function playNext(session, clock) {
  const {t,release} = clock
  const block = session.block
  const key = session.key
  const event = session.target
  assert.ok(event)
  for(const [note,at] of release) {
    if(at <= t + .001) {
      session.lift(note,Math.min(at,t))
      release.delete(note)
    }
  }
  const wait = event.beats * session.quarter
  if(session.isPulse && event.notes.length === 0) {
    clock.t += wait
    session.tick(clock.t)
  } else {
    session.tick(t)
    if(session.block === block && !session.ended) {
      if(session.silent) session.listened = true
      if(hasChoices(session.key)) {
        assert.equal(session.choose(correctAnswer(session),t),'choice')
        session.more(t + 300)
        clock.t += 1200
      } else {
        for(const note of event.notes) {
          assert.ok(Number.isInteger(note) && note >= 48 && note <= 72)
          session.down(note,t,event.loud ? 100 : 40)
          clock.notes++
        }
        clock.t += wait
        if(key === 'hold') {
          session.tick(clock.t)
          if(!session.ended && session.block === block) session.lift(event.notes[0],clock.t)
        } else if(event.bassHold) {
          release.set(event.notes[0],t + event.bassHold * session.quarter)
        }
      }
    }
  }
  if(session.block !== block || session.ended) {
    release.clear()
    clock.t += 1000
  }
}

function playStage(session, clock) {
  const index = session.index
  for(let i = 0; !session.ended && session.index === index; i++) {
    assert.ok(i < 10000,`Этап ${session.block.courseDay + 1}.${session.block.slot + 1} не завершился`)
    playNext(session,clock)
  }
}

for(const [budget,allocation] of budgets) {
  test(`40 занятий по ${budget} минут проходят с правильными ответами`, t => {
    const previous = prefs.budget
    prefs.budget = budget
    t.after(() => { prefs.budget = previous })
    assert.deepEqual(weeks.map(week => week.days.length),Array(8).fill(5))
    assert.equal(cards.length,40)
    assert.equal(cards.filter(card => card.check).length,8)
    const spent = []
    const clock = timing()
    const covered = new Set()
    for(const card of cards) {
      const {plan,left,length} = progress(card.id,spent)
      assert.equal(length,budget)
      assert.deepEqual(left.map(step => step.slot),[0,1,2,3,4,5])
      assert.deepEqual(plan.map(step => step.minutes),allocation.slice(0,6))
      assert.equal(restTime(budget),allocation[6])
      assert.equal(plan.reduce((sum,step) => sum + step.limit,restTime(budget) * 60),budget * 60)
      assert.ok(plan.every(step => step.limit === step.minutes * 60))
      const session = player(plan)
      for(const stage of plan) {
        covered.add(stage.key)
        assert.equal(session.block.slot,stage.slot)
        assert.equal(session.block.courseDay,card.id)
        assert.equal(session.graded,card.check)
        assert.equal(session.level,stage.level)
        assert.equal(session.bpm,weeks[card.week].tempo)
        if(stage.to) assert.equal(sections(session.events).length,stage.to - stage.from + 1)
        if(stage.hand === 'left') assert.ok(session.events.every(event => event.notes.every(note => note < 60)))
        if(stage.hand === 'right') assert.ok(session.events.every(event => event.notes.every(note => note >= 60)))
        if(stage.key === 'chords') assert.ok(session.events.every(event => event.notes.length === 2))
        if(stage.key === 'exam') assert.equal(session.events.length,16)
        const block = session.block
        playStage(session,clock)
        assert.equal(session.index,stage.slot + 1)
        assert.equal(block.seconds,stage.limit)
        assert.equal(block.complete,true)
        assert.ok(block.rounds > 0 && block.ok > 0)
        assert.equal(block.miss,0)
        assert.equal(block.first,100)
        assert.equal(block.best,100)
        if(stage.hand === 'both' && activity(stage.key).bass) {
          assert.ok(block.bassHeld > 0,`Удержание баса в занятии ${card.id + 1}, этап ${stage.slot + 1}`)
          assert.equal(block.bassShort ?? 0,0)
          assert.equal(block.longGaps ?? 0,0)
        }
      }
      const saved = session.checkpoint()
      assert.equal(session.ended,true)
      assert.equal(saved.complete,true)
      assert.equal(saved.blocks.length,6)
      assert.equal(saved.duration,(budget - restTime(budget)) * 60)
      spent.unshift(saved)
      assert.equal(progress(card.id,spent).left.length,0)
    }
    assert.equal(spent.reduce((sum,row) => sum + row.blocks.length,0),240)
    assert.equal(analysis(spent).auto,0)
    for(const key of ['rest','triple','exam','theory','theory2','ear','echo']) assert.ok(covered.has(key),key)
    t.diagnostic(`240 этапов, ${clock.notes} нажатий, 8 проверочных занятий`)
  })
}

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
    assert.equal(rhythm.beatAt,index === 0 ? null : onset)
    rhythm.tick(onset)
    rhythm.down(rhythm.target.notes[0],onset)
  }
  assert.equal(rhythm.block.ok,5)
  assert.equal(rhythm.block.miss,0)
})

test('Отпускание баса после последней верхней ноты учитывается в повторе такта', () => {
  const stage = progress(15,[]).steps.find(item =>
    item.key === 'piece5' && item.hand === 'both' && item.from === 1 && item.to === 1)
  assert.ok(stage)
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

test('Таймер начинается с действия и сам по себе этап не завершает', () => {
  const [stage] = progress(0,[]).plan
  const session = player([{...stage,limit:1}])
  assert.equal(session.tick(10000),undefined)
  assert.equal(session.block.seconds,0)
  session.down(session.target.notes[0],11000)
  session.tick(13000)
  assert.equal(session.block.seconds,1)
  assert.equal(session.block.rounds,0)
  assert.equal(session.block.complete,false)
  assert.equal(session.ended,undefined)
  const paused = session.checkpoint()
  assert.equal(progress(0,[paused]).left.length,6)
  const clock = {...timing(),t:13001}
  playStage(session,clock)
  assert.equal(session.block.rounds,1)
  assert.equal(session.block.complete,true)
  assert.equal(session.ended,true)
})

test('Продолжение берёт сохранённое время, длительность и только оставшиеся этапы', t => {
  const previous = prefs.budget
  prefs.budget = 30
  t.after(() => { prefs.budget = previous })
  const day = 0
  const plan = progress(day,[]).plan
  const initial = player(plan)
  const clock = timing()
  playStage(initial,clock)
  for(let i = 0; i < 10; i++) playNext(initial,clock)
  const saved = JSON.parse(JSON.stringify(initial.checkpoint()))
  assert.equal(saved.complete,false)
  const first = saved.blocks[0]
  const partial = saved.blocks[1]
  assert.equal(first.complete,true)
  assert.equal(partial.complete,false)
  assert.ok(partial.seconds > 0 && partial.seconds < plan[1].limit)

  prefs.budget = 60
  const remaining = progress(day,merge(saved))
  assert.equal(remaining.length,30)
  assert.equal(remaining.started,true)
  assert.deepEqual(remaining.plan.map(step => step.slot),[1,2,3,4,5])
  assert.equal(remaining.plan[0].limit,plan[1].limit - partial.seconds)
  assert.equal(remaining.plan[0].spent,partial.seconds)

  const resumed = player(remaining.plan)
  while(!resumed.ended) playStage(resumed,clock)
  const history = merge(saved,resumed.checkpoint(),saved)
  assert.equal(history.length,2)
  const finished = progress(day,history)
  assert.equal(finished.left.length,0)
  assert.equal(finished.length,30)
  assert.deepEqual(finished.steps.map(step => step.spent),plan.map(step => step.limit))
  assert.equal(finished.done,false)
})

test('Порог 80% и полная попытка обязательны на проверочном занятии', t => {
  const previous = prefs.budget
  prefs.budget = 30
  t.after(() => { prefs.budget = previous })
  const day = 39
  const plan = progress(day,[]).plan
  const success = player(plan)
  const clock = timing()
  while(!success.ended) playStage(success,clock)
  const record = success.checkpoint()
  const [first,...rest] = record.blocks
  const withFirst = fields => [{...record,blocks:[{...first,...fields},...rest]}]
  assert.equal(progress(day,[record]).left.length,0)
  const invalidRecords = [
    {complete:false},{rounds:0},{seconds:first.seconds - 1},
    {ok:0,miss:100},{ok:79,miss:21},{ok:159,miss:41}
  ]
  for(const invalid of invalidRecords) {
    assert.deepEqual(progress(day,withFirst(invalid)).left.map(step => step.slot),[0])
  }
  assert.equal(progress(day,withFirst({ok:80,miss:20})).left.length,0)
})

test('Движок отказывает в зачёте при 79,5% и засчитывает ровно 80%', () => {
  const exam = progress(39,[]).plan.find(stage => stage.key === 'exam')
  for(const [correct,credited] of [[159,false],[160,true]]) {
    const session = player([{...exam,limit:200,tempo:60}])
    for(let i = 0; i < 200; i++) {
      const t = 1000 + i * 1000
      session.tick(t)
      session.down(i < correct ? session.target.notes[0] : 61,t)
    }
    session.tick(201000)
    assert.equal(session.ended,true)
    assert.equal(session.block.complete,true)
    assert.equal(session.block.ok,correct)
    assert.equal(session.block.miss,200 - correct)
    assert.equal(session.block.done,credited)
  }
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
  assert.match(pathView(last),/Да, получилось/)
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

test('Первая ошибка в пьесе переносится в упражнение и выбор соседних тактов', () => {
  const day = 35
  const plan = progress(day,[]).plan
  const transition = plan.find(stage => stage.transition)
  assert.deepEqual([transition.from,transition.to],[4,6])
  const session = player([plan[0],transition])
  const clock = timing()
  const [start] = sections(session.events)[6]
  while(session.pos < start) playNext(session,clock)
  const expected = [...session.target.notes]
  session.down(61,clock.t)
  assert.equal(session.block.miss,1)
  assert.deepEqual(session.block.weak,expected)
  assert.equal(session.block.retryBar,7)
  playStage(session,clock)
  assert.equal(session.index,1)
  assert.equal(session.key,'piece6')
  assert.deepEqual([session.from,session.to],[6,8])
  assert.equal(sections(session.events).length,3)

  const history = [session.checkpoint()]
  const resumed = progress(day,history).steps.find(stage => stage.transition)
  assert.deepEqual([resumed.from,resumed.to],[6,8])
  const {weak} = analysis(history)
  assert.deepEqual(weak,expected)
  const review = player([{key:'review'}],weak)
  assert.ok(review.events.filter((_,index) => index % 2 === 0)
    .every((event,index) => event.notes[0] === weak[index % weak.length]))
})
