import assert from 'node:assert/strict'
import {test} from 'node:test'
import {pieces} from './app/material.js'
import {Session} from './app/play.js'
import {validateSave} from './security.mjs'

const session=(block,level=0)=>new Session([{tempo:60,...block}],level,[],'Проверка',60)
const piece=(options={})=>session({key:'piece0',hand:'right',from:1,to:1,...options})
const course={courseDay:4,slot:0,courseLength:30,minutes:1,level:0}

function attack(s,note,t,duration=110){
  s.down(note,t)
  s.lift(note,t+duration)
}

function playTimed(s,start,changes={}){
  assert.equal(s.start(start),'update')
  const phrase=s.playAt
  let time=phrase
  for(const [index,event] of s.events.entries()){
    s.tick(time)
    if(index in changes)changes[index](s,event,time)
    else for(const n of event.notes)attack(s,n,time)
    time+=event.beats*s.quarter
  }
  s.tick(time-.1)
  assert.equal(s.phase,'playing')
  assert.equal(s.tick(time),'result')
  return phrase
}

test('Разбор ждёт правильную клавишу и считает только первую ошибку',()=>{
  const s=piece()
  const [first]=s.target.notes
  s.down(first+1,1000)
  s.down(first+2,1050)
  assert.equal(s.pos,0)
  assert.equal(s.block.miss,1)
  attack(s,first,1100)
  assert.equal(s.pos,1)
  assert.equal(s.block.miss,1)
  while(s.phase!=='result')attack(s,s.target.notes[0],1100+s.pos*500)
  assert.deepEqual([s.attempt.ok,s.attempt.miss,s.attempt.retryBar],[3,1,1])
  assert.equal(s.ended,undefined)
  assert.equal(s.continue(),'finished')
})

test('Темповая пьеса начинает после одного такта отсчёта и завершается после последней доли',()=>{
  const s=piece({timed:true})
  assert.equal(s.tick(50000),undefined)
  assert.equal(s.down(s.target.notes[0],50000),undefined)
  assert.equal(s.start(51000),'update')
  assert.equal(s.phase,'countIn')
  assert.equal(s.countIn,4)
  assert.equal(s.takeClick(51000),null)
  assert.deepEqual(s.takeClick(51050),{accent:true,delay:50})
  assert.deepEqual(s.takeClick(52050),{accent:false,delay:50})
  assert.equal(s.tick(52100),'update')
  assert.equal(s.countIn,3)
  let time=s.playAt
  for(const event of s.events){
    s.tick(time)
    attack(s,event.notes[0],time)
    time+=event.beats*s.quarter
  }
  assert.equal(s.phase,'playing')
  assert.equal(s.block.complete,false)
  assert.equal(s.tick(time),'result')
  assert.deepEqual(s.attempt.pitch,{ok:4,total:4})
  assert.deepEqual(s.attempt.timing,{ok:4,total:4})
  assert.deepEqual([s.block.seconds,s.block.rounds,s.block.complete,s.block.timed],[4,1,true,true])
  assert.doesNotThrow(()=>validateSave({userId:'test',session:s.checkpoint()}))
})

test('Темп различает высоту и время, продолжает после ошибок и считает один промах на позицию',()=>{
  const s=piece({from:2,to:2,timed:true})
  playTimed(s,1000,{
    0:(run,event,t)=>{attack(run,event.notes[0]+1,t);attack(run,event.notes[0]+2,t+130)},
    1:(run,event,t)=>attack(run,event.notes[0],t+350),
    2:()=>{},
  })
  assert.deepEqual([s.attempt.ok,s.attempt.miss],[1,3])
  assert.deepEqual(s.attempt.pitch,{ok:2,total:4})
  assert.deepEqual(s.attempt.timing,{ok:2,total:4})
  assert.deepEqual(s.attempt.errors.map(({bar,pos,reason})=>[bar,pos,reason]),[[2,0,'pitch'],[2,1,'late'],[2,2,'missed']])
})

test('Разбор и повтор трудного такта не заменяют полное исполнение на зачёте',()=>{
  const s=piece({...course,timed:true,from:1,to:2,limit:1})
  s.configure({timed:false})
  assert.equal(s.practice,true)
  while(s.phase!=='result')attack(s,s.target.notes[0],1000+s.pos*600)
  assert.equal(s.block.complete,false)
  assert.equal(s.block.rounds,0)
  assert.equal(s.continue(),'update')
  assert.equal(s.pieceTimed,true)
  const errors=Object.fromEntries([4,5,6].map(i=>[i,()=>{}]))
  playTimed(s,9000,errors)
  assert.equal(s.block.complete,true)
  assert.equal(s.block.done,false)
  assert.equal(s.block.first,62)
  assert.equal(s.attempt.retryBar,2)
  assert.equal(s.retry(true),'update')
  assert.deepEqual([s.from,s.to,s.practice],[1,2,true])
  assert.equal(s.pieceTimed,false)
  while(s.phase!=='result')attack(s,s.target.notes[0],24000+s.pos*600)
  assert.equal(s.block.rounds,1)
  assert.equal(s.block.done,false)
  assert.equal(s.continue(),'update')
  playTimed(s,39000)
  assert.equal(s.block.rounds,2)
  assert.equal(s.block.first,62)
  assert.equal(s.block.best,100)
  assert.equal(s.block.done,true)
})

test('Свободное упражнение возвращается из выбранного такта в диапазон целой фразы',()=>{
  const s=piece({timed:true,from:1,to:4})
  s.configure({hand:'left',from:3,to:3,timed:false,practice:true})
  assert.deepEqual([s.from,s.to,s.hand,s.pieceTimed,s.practice],[3,3,'left',false,true])
  s.configure({timed:true})
  assert.equal(s.practice,true)
  assert.equal(s.retry(),'update')
  assert.deepEqual([s.from,s.to],[3,3])
  assert.equal(s.restore(),'update')
  assert.deepEqual([s.from,s.to,s.hand,s.pieceTimed,s.practice],[1,4,'right',true,false])
})

test('На проверке восемь из десяти засчитываются, семь из десяти требуют повтора',()=>{
  for(const misses of [2,3]){
    const s=piece({...course,timed:true,from:2,to:4})
    assert.equal(s.events.length,10)
    const errors=Object.fromEntries(Array.from({length:misses},(_,i)=>[i,()=>{}]))
    playTimed(s,1000,errors)
    assert.equal(s.block.best,100-10*misses)
    assert.equal(s.block.done,misses===2)
  }
})

test('Размер 2/4 даёт два удара отсчёта и сохраняет номер такта выбранного фрагмента',()=>{
  const song=pieces.find(item=>item.song&&item.meter?.beats===2&&item.bars>=3)
  assert.ok(song)
  const s=session({key:song.id,from:2,to:3,timed:true})
  assert.equal(s.bars,song.bars)
  s.start(1000)
  assert.equal(s.countIn,2)
  assert.deepEqual(s.takeClick(1050),{accent:true,delay:50})
  assert.deepEqual(s.takeClick(2050),{accent:false,delay:50})
  assert.deepEqual(s.takeClick(3050),{accent:true,delay:50})
  assert.equal(s.tick(s.rhythm.slots[0].close+50),'update')
  assert.equal(s.attempt.errors[0].bar,2)
})

test('Пульс проверяет длительность половинной и лишний повтор отдельно от попадания в доли',()=>{
  function run(short){
    const s=session({key:'pulse',level:1})
    const half=s.events.findIndex(event=>event.beats===2)
    assert.ok(half>=0)
    let time=1000
    for(const [i,event] of s.events.entries()){
      s.tick(time)
      const duration=event.beats*s.quarter
      attack(s,event.notes[0],time,short&&i===half?60:duration-60)
      if(short&&i===half)attack(s,event.notes[0],time+170,60)
      time+=duration
    }
    assert.equal(s.tick(time),'result')
    return {s,half}
  }
  const {s:correct}=run(false)
  assert.ok(correct.attempt.ok>0)
  assert.equal(correct.attempt.miss,0)
  assert.equal(correct.attempt.release.ok,correct.attempt.length)
  const {s:short,half}=run(true)
  assert.equal(short.attempt.miss,1)
  assert.equal(short.attempt.timing.ok,short.attempt.length)
  assert.equal(short.attempt.release.ok,short.attempt.length-1)
  assert.deepEqual(short.attempt.errors.map(({pos,reasons})=>[pos,reasons]),[[half,['extra','short']]])
})

test('Упражнение на удержание по-прежнему проверяет время отпускания',()=>{
  const s=session({key:'hold'})
  const first=s.target.notes[0]
  s.down(first,1000)
  assert.equal(s.pos,0)
  assert.equal(s.lift(first,2000),'update')
  assert.equal(s.block.ok,1)
  const second=s.target.notes[0]
  s.down(second,2100)
  assert.equal(s.lift(second,2150),'update')
  assert.equal(s.block.miss,1)
  assert.equal(s.attempt.errors[0].reason,'short')
})

test('Пауза 3-й доли проверяется один раз, варианты 3/4 начинают с четвертей или восьмых',()=>{
  for(const mistake of [false,true]){
    const s=session({key:'rest'})
    let time=1000
    for(const event of s.events){
      s.tick(time)
      if(event.notes.length)attack(s,event.notes[0],time)
      if(mistake&&time===3000){attack(s,60,time);attack(s,60,time+180)}
      time+=s.quarter
    }
    assert.equal(s.tick(time),'result')
    assert.equal(s.attempt.miss,mistake?1:0)
    assert.deepEqual(s.attempt.errors.map(error=>error.reason),mistake?['rest']:[])
  }
  for(const level of [0,1]){
    const s=session({key:'triple',level},level)
    let beats=0
    assert.equal(s.meter,3)
    assert.equal(s.events[0].beats,level ? .5 : 1)
    for(const event of s.events){
      const t=1000+beats*s.quarter
      s.tick(t)
      attack(s,event.notes[0],t)
      beats+=event.beats
    }
    assert.equal(s.tick(1000+beats*s.quarter),'result')
    assert.equal(s.attempt.miss,0)
  }
})

test('Ожидание, прослушивание и автопауза не засчитывают пропуски',()=>{
  const s=piece({timed:true})
  assert.equal(s.tick(100000),undefined)
  assert.equal(s.start(110000),'update')
  const first=s.playAt
  s.tick(first)
  attack(s,s.target.notes[0],first)
  s.tick(first+510)
  s.tick(first+550)
  assert.equal(s.attempt.ok,1)
  s.beginListen(first+550)
  assert.equal(s.tick(first+45000),undefined)
  s.endListen(first+45000)
  assert.equal(s.playAt,first+44450)
  assert.equal(s.tick(first+76000),'idle')
  assert.equal(s.attempt.miss,0)
  assert.equal(s.paused,true)
  s.resume(first+90000)
  const restart=s.playAt
  for(const [i,event] of s.events.entries())if(i>0){
    s.tick(restart+i*s.quarter)
    attack(s,event.notes[0],restart+i*s.quarter)
  }
  assert.equal(s.tick(restart+4*s.quarter),'result')
  assert.equal(s.attempt.ok,4)
  assert.equal(s.attempt.miss,0)
})

test('Слух проходит восемь пар, на уровнях 1–2 отдельно проверяет клавишу после направления',()=>{
  for(const level of [0,1,2]){
    const s=session({key:'ear',level},level)
    for(let i=0;i<8;i++){
      const t=1000+2000*i
      s.beginListen(t)
      assert.equal(s.choose(0,t+100),undefined)
      s.endListen(t+200)
      const [reference,second]=s.events.map(event=>event.notes[0])
      const answer=Math.sign(second-reference)+1
      assert.equal(s.choose(answer,t+500),'choice')
      const next=s.more(t+600)
      if(level>0){
        assert.equal(next,'choice')
        assert.equal(s.earStage,'note')
        assert.equal(s.wantsNotes,true)
        assert.equal(s.earReference,reference)
        assert.equal(s.answer,null)
        assert.equal(s.choose(answer,t+650),undefined)
        assert.equal(s.down(i===0?second+1:second,t+800),'choice')
        assert.equal(s.down(second,t+900),undefined)
        assert.equal(s.more(t+1000),i===7?'result':'listen')
      }else assert.equal(next,i===7?'result':'listen')
    }
    assert.equal(s.block.rounds,1)
    assert.deepEqual([s.attempt.ok,s.attempt.miss],level?[15,1]:[8,0])
  }
})

test('Эхо доигрывает цепочку с ошибкой и ограничивает чистый проход шестью звуками',()=>{
  const mistake=session({key:'echo'})
  mistake.listened=true
  assert.equal(mistake.down(61,1000),'update')
  assert.equal(mistake.down(mistake.target.notes[0],1300),'result')
  assert.deepEqual([mistake.attempt.ok,mistake.attempt.miss],[1,1])
  const correct=session({key:'echo'})
  for(let length=2;length<=6;length++){
    assert.equal(correct.events.length,length)
    correct.listened=true
    const changes=correct.events.map((event,i)=>correct.down(event.notes[0],length*2000+i*300))
    assert.equal(changes.at(-1),length===6?'result':'listen')
  }
  assert.deepEqual([correct.attempt.ok,correct.attempt.miss],[20,0])
})

test('Быстрое занятие завершает фразу после срока, обычный курс не повторяется до минут',()=>{
  const quick=piece({limit:3})
  for(let round=0;round<2;round++){
    const change=quick.events.map((event,i)=>quick.down(event.notes[0],1000+round*4000+i*750))
    assert.equal(change.at(-1),round===0?'round':'result')
  }
  assert.equal(quick.block.rounds,2)
  const coursePiece=piece({...course,limit:120})
  const change=coursePiece.events.map((event,i)=>coursePiece.down(event.notes[0],1000+i*750))
  assert.equal(change.at(-1),'result')
  assert.equal(coursePiece.block.rounds,1)
  assert.ok(coursePiece.block.seconds<120)
})
