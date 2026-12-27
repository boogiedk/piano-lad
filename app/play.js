import {activity,generate,shuffle} from './material.js'
import {pitch} from './score.js'
import {questions} from './course.js'
import {Rhythm} from './timing.js'

export const clock=sec=>Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0')
export const percent=v=>v==null?'—':v+'%'
export const total=blocks=>blocks.reduce((a,b)=>({ok:a.ok+b.ok,miss:a.miss+b.miss,seconds:a.seconds+b.seconds}),{ok:0,miss:0,seconds:0})
const handTools=['warm','hands','scale','steps','chords','pulse']
export function allowsHand(key){return handTools.includes(key)||key.startsWith('piece')}
export function hasChoices(key){return key==='ear'||key.startsWith('theory')}
export function mask(key){return ['ear','echo','exam','flash','theory','theory2'].includes(key)}
export const unitTime=bpm=>60000/bpm
export const isQuiz=key=>key.startsWith('theory')
export const uuid=()=>globalThis.crypto?.randomUUID?.()||'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
  const n=Math.floor(Math.random()*16)
  return(c==='x'?n:(n&3)|8).toString(16)
})

const metric=()=>({ok:0,total:0})
const stats=()=>({ok:0,miss:0,weak:[],points:0})
const extraStats=['bassHeld','bassShort','longGaps']
const errorText={missed:'Пропуск',pitch:'Другая клавиша',early:'Рано',late:'Поздно',
  short:'Клавиша отпущена рано',long:'Клавиша отпущена поздно',extra:'Лишнее нажатие',rest:'На этой доле нужна тишина'}
const durationText={.5:'половину доли',1:'одну долю',2:'две доли',4:'четыре доли'}

export class Session{
  constructor(plan,level,weak,title,bpm=64){
    this.plan=plan;this.level=level;this.weak=weak;this.defaultBpm=bpm;this.idleSeconds=30
    this.record={id:uuid(),title,at:Date.now(),updated:Date.now(),duration:0,blocks:[],complete:false}
    this.index=-1
    this.next()
  }
  get key(){return this.plan[this.index]?.key ?? this.block?.key}
  get item(){return activity(this.key)}
  get block(){return this.record.blocks.at(-1)}
  get limit(){return this.plan[this.index]?.limit||0}
  get left(){return Math.max(0,this.limit-Math.floor(this.block.seconds))}
  get target(){return this.events[this.pos]??this.events.at(-1)}
  get silent(){return this.key==='echo'||this.key==='ear'}
  get wantsNotes(){return !hasChoices(this.key)||this.key==='ear'&&this.earStage==='note'}
  get earReference(){return this.key==='ear'?this.events[0].notes[0]:null}
  get isPulse(){return ['pulse','rest','triple'].includes(this.key)}
  get quarter(){return unitTime(this.bpm)}
  get meter(){return this.item.meter?.beats??(this.key==='triple'?3:4)}
  get bars(){return this.item.bars?.length??this.item.bars??this.item.pattern?.split(' ').length??1}
  get isTimed(){return !this.inCourse&&this.limit>0}
  get pieceTimed(){return this.item.type==='piece'&&this.timed}
  get beatAt(){return this.rhythm?.slots[this.pos]?.at??null}
  get playAt(){return this.rhythm?.start??null}
  get currentBar(){return this.eventBar(this.pos)}
  get question(){return this.deck?.[this.pos]}
  get summary(){return total(this.record.blocks)}

  next(){
    this.index++
    if(this.index>=this.plan.length){
      this.record.complete=this.record.blocks.every(b=>b.complete)
      this.ended=true
      return 'finished'
    }
    const p=this.plan[this.index]
    let from=p.from||1, to=p.to||null
    if(p.transition){
      const bar=this.record.blocks.findLast(b=>b.key===this.key&&b.retryBar)?.retryBar
      if(bar){from=Math.max(1,bar-1);to=Math.min(this.bars,bar+1)}
    }
    this.inCourse=p.courseDay!=null
    this.graded=this.inCourse&&p.courseDay%5===4
    this.level=p.level??this.level
    this.bpm=p.tempo||this.item.bpm||this.defaultBpm
    this.fullRange={from,to,hand:p.hand||'both',timed:!!p.timed}
    Object.assign(this,this.fullRange)
    this.practice=false;this.paused=false;this.loop=false;this.lastAttempt=null
    this.metro=this.isPulse||this.pieceTimed
    this.committed=stats()
    this.record.blocks.push({key:this.key,at:Date.now(),level:this.level,...stats(),seconds:0,rounds:0,complete:false,done:false,from,to,hand:this.hand})
    if(this.inCourse)Object.assign(this.block,{courseDay:p.courseDay,slot:p.slot,courseLength:p.courseLength,minutes:p.minutes,tempo:this.bpm})
    this.reset()
    return 'block'
  }

  reset(){
    this.halt()
    this.rhythm=null;this.countIn=0;this.pausedAt=null;this.listening=false;this.playingAt=null
    this.phase='ready';this.round=0;this.pos=0;this.streak=0;this.roundTask=''
    this.wrong=false;this.answer=null;this.feedback='';this.bad=false;this.results=[]
    this.listened=false;this.earStage='direction';this.bassWatch=null;this.lastOnset=null
    this.attempt={...stats(),length:0,pitch:metric(),timing:metric(),release:metric(),errors:[],retryBar:null,practice:this.practice,complete:false}
    this.makeEvents()
    this.attempt.length=this.key==='ear'?8*(this.level>0?2:1):this.events.length
    if(!this.block.complete)this.publish(this.committed)
  }

  makeEvents(chain){
    if(isQuiz(this.key)){
      let pool=questions[this.key]
      if(this.inCourse){
        const week=Math.floor(this.block.courseDay/5)
        if(this.key==='theory')pool=pool.slice(0,week===0?9:12)
        else pool=pool.filter((_,i)=>[0,1,2,3,5,11,12,13,...(week>=3?[9,10,14]:[]),...(week>=2&&this.block.courseDay>=13?[4]:[])].includes(i))
      }
      this.deck=shuffle(pool).slice(0,8).map(q=>{
        const opts=shuffle(q.options)
        return {...q,options:opts,answer:opts.indexOf(q.options[q.answer])}
      })
      this.events=this.deck.map(()=>({notes:[],beats:1}))
      return
    }
    let level=this.level
    if(!this.inCourse&&this.plan[this.index].level==null&&['pulse','triple'].includes(this.key))level=Math.max(1,level)
    this.events=generate(this.key,{level,hand:this.hand,weak:this.weak,round:this.round,from:this.from,to:this.to,chain:chain||[60]})
  }

  configure({hand=this.hand,from=this.from,to=this.to,timed=this.timed,bpm=this.bpm,practice}={}){
    const modeChanged=timed!==this.timed
    Object.assign(this,{hand,from,to,timed,bpm})
    if(modeChanged)this.metro=this.isPulse||this.pieceTimed
    if(practice??(this.practice&&!this.inCourse))this.practice=true
    else if(this.inCourse){
      const base=this.fullRange
      this.practice=hand!==base.hand||from!==base.from||(to??this.bars)!==(base.to??this.bars)||timed!==base.timed
    }else{
      this.fullRange={hand,from,to,timed}
      if(!this.block.complete)Object.assign(this.block,{hand,from,to})
      this.practice=false
    }
    this.reset()
    return 'update'
  }

  restore(){
    this.practice=false
    const modeChanged=this.timed!==this.fullRange.timed
    Object.assign(this,this.fullRange)
    if(modeChanged)this.metro=this.isPulse||this.pieceTimed
    this.reset()
    return this.silent?'listen':'update'
  }

  retry(practice=false){
    if(this.ended)return
    if(practice){
      const bar=this.attempt.retryBar??this.block.retryBar
      if(bar==null||this.item.type!=='piece')return
      this.from=Math.max(this.fullRange.from,bar-1)
      this.to=Math.min(this.fullRange.to??this.bars,bar)
      this.practice=true
      this.timed=false;this.metro=false
    }
    this.reset()
    return this.silent?'listen':'update'
  }

  continue(){
    if(this.phase!=='result'||this.ended)return
    if(this.attempt.practice)return this.restore()
    return this.next()
  }

  halt(){
    this.lastTime=null;this.lastAction=null;this.nextClick=null;this.clickBeat=0
    this.chord={};this.strength={};this.pressAt=null
  }

  suspend(t){
    this.pausedAt=this.lastTime==null?null:Math.max(this.lastTime,t??this.lastTime)
    this.chord={};this.strength={};this.pressAt=null;this.lastOnset=null
  }

  pause(t){
    if(this.paused)return
    if(!this.listening)this.suspend(t)
    this.paused=true
  }

  resumeClock(t){
    if(this.pausedAt!=null&&this.lastTime!=null){
      const resumeAt=Math.max(this.pausedAt,t??this.pausedAt)
      const pauseLength=resumeAt-this.pausedAt
      this.rhythm?.shift(pauseLength,this.pausedAt)
      if(this.playingAt!=null)this.playingAt+=pauseLength
      if(this.nextClick!=null)this.nextClick+=pauseLength
      if(this.bassWatch)this.bassWatch.at+=pauseLength
      this.lastTime=resumeAt;this.lastAction=resumeAt
    }
    this.pausedAt=null
  }

  resume(t){
    this.paused=false
    this.resumeClock(t)
  }

  beginListen(t){
    if(this.listening||this.paused||this.phase==='result')return
    this.suspend(t)
    this.listening=true
  }

  endListen(t, heard=true){
    if(!this.listening)return
    this.listening=false
    if(heard)this.listened=true
    if(!this.paused)this.resumeClock(t)
  }

  countTime(t){
    if(this.lastTime==null||t<this.lastTime)return
    if(this.phase==='playing'){
      const end=this.rhythm?.end??t
      const gap=Math.max(0,Math.min(t,end)-Math.max(this.lastTime,this.playingAt??this.lastTime))/1000
      this.block.seconds+=gap
      this.record.duration+=gap
    }
    this.lastTime=t
  }

  action(t){
    this.countTime(t)
    if(this.lastTime==null){this.lastTime=t;this.playingAt=t}
    this.lastAction=Math.max(this.lastAction??t,t)
    if(this.phase==='ready')this.phase='playing'
  }

  checkIdle(t){
    if(this.lastTime==null||t-this.lastAction<this.idleSeconds*1000)return
    this.pause(this.lastTime)
    return 'idle'
  }

  start(t){
    if(!this.pieceTimed||this.phase!=='ready'||this.ended||this.paused||this.listening)return
    this.beginRhythm(t,true)
    return 'update'
  }

  beginRhythm(t,count){
    const clickStart=t+(count?100:0)
    const start=clickStart+(count?this.meter*this.quarter:0)
    this.rhythm=new Rhythm(this.events,start,this.quarter,this.level,this.meter,this.from,this.key==='pulse')
    this.lastTime=t;this.lastAction=t;this.playingAt=start;this.countIn=count?this.meter:0
    this.phase=count?'countIn':'playing'
    this.nextClick=clickStart;this.clickBeat=0
  }

  takeClick(t){
    if(this.ended||this.paused||this.listening||(!this.metro&&this.phase!=='countIn')||this.lastTime==null||this.phase==='result')return null
    if(t-this.lastAction>=this.idleSeconds*1000)return null
    if(this.nextClick==null){
      if(this.rhythm){
        const first=this.rhythm.start-(this.phase==='countIn'?this.meter*this.quarter:0)
        this.clickBeat=Math.max(0,Math.ceil((t-100-first)/this.quarter))
        this.nextClick=first+this.clickBeat*this.quarter
      }else{
        this.clickBeat=0;this.nextClick=t
      }
    }
    if(this.nextClick<t-100){
      const skip=Math.ceil((t-100-this.nextClick)/this.quarter)
      this.nextClick+=skip*this.quarter;this.clickBeat+=skip
    }
    if(this.nextClick>t+65||this.rhythm&&this.nextClick>=this.rhythm.end-.001)return null
    const click={accent:this.clickBeat%this.meter===0,delay:Math.max(0,this.nextClick-t)}
    this.nextClick+=this.quarter;this.clickBeat++
    return click
  }

  tick(t){
    if(this.ended||this.paused||this.listening||this.phase==='result'||this.lastTime==null||t<this.lastTime)return
    if(this.checkIdle(t))return 'idle'
    if(this.key==='flash'&&this.isTimed&&this.block.seconds+(t-this.lastTime)/1000>=this.limit){
      const stopAt=this.lastTime+Math.max(0,this.limit-this.block.seconds)*1000
      this.countTime(stopAt)
      return this.completeRound(stopAt)
    }
    let change
    if(this.rhythm){
      if(this.phase==='countIn'){
        const left=Math.max(0,Math.ceil((this.rhythm.start-t)/this.quarter))
        if(left<this.countIn){this.countIn=left;change='update'}
        if(t>=this.rhythm.start){this.phase='playing';change='update'}
      }
      const pos=this.rhythm.move(t)
      if(pos!==this.pos){this.pos=pos;change='update'}
      for(const result of this.rhythm.drain(t)){
        this.gradeBeat(result)
        change='update'
      }
      this.countTime(t)
      if(this.rhythm.reviewed===this.events.length&&t>=this.rhythm.end)return this.completeRound(t)
      return change
    }
    this.countTime(t)
  }

  release(note){delete this.chord[note]}

  lift(n,t){
    this.release(n)
    if(this.ended||this.paused||this.listening)return
    if(this.checkIdle(t))return 'idle'
    if(this.bassWatch?.n===n){
      const metric=t-this.bassWatch.at>=this.bassWatch.expected*.8?'bassHeld':'bassShort'
      this.addExtra(metric)
      if(metric==='bassShort')this.feedback='Бас отпущен рано. Считай до конца такта.'
      this.bassWatch=null
    }
    if(this.phase==='result')return
    if(this.rhythm&&this.rhythm.release(n,t))this.action(t)
    if(this.key!=='hold'||this.pressAt==null||this.target.notes[0]!==n)return
    this.action(t)
    const actual=Math.max(0,t-this.pressAt), expected=this.target.beats*this.quarter
    const err=Math.round(actual-expected)
    this.pressAt=null
    const pass=Math.abs(err)<=Math.max(120,expected*[.28,.2,.14][this.level])
    this.grade(pass,(pass?'Вовремя':err<0?'Слишком коротко':'Слишком долго')+' · '+Math.round(actual)+' из '+Math.round(expected)+' мс',{release:pass,reasons:pass?[]:[err<0?'short':'long'],track:false})
    return this.advance(t)
  }

  down(n,t,velocity=80){
    if(this.ended||this.paused||this.listening||this.phase==='result'||!this.wantsNotes||!this.target||this.silent&&!this.listened)return
    if(this.checkIdle(t))return 'idle'
    if(this.key==='ear')return this.answerNote(n,t)
    if(this.pieceTimed&&this.phase==='ready')return
    if(this.isPulse&&!this.rhythm){
      if(!this.target.notes.includes(n)){this.feedback='Начни с '+pitch(this.target.notes[0]);this.bad=true;return 'update'}
      this.beginRhythm(t,false)
    }
    if(this.rhythm){
      const played=this.rhythm.press(n,t)
      if(!played)return
      if(this.phase!=='countIn')this.action(t)
      const {slot,first}=played
      if(slot.event.bassHold&&n===slot.event.notes[0]&&first)this.watchBass(slot.event,n,t)
      if(!first){this.feedback='Лишнее нажатие';this.bad=true}
      else if(this.key==='pulse'&&slot.event.notes.includes(n)){this.feedback='Держи '+durationText[slot.event.beats];this.bad=false}
      return 'update'
    }
    this.action(t)
    const ns=this.target.notes
    if(!ns.includes(n)){
      this.chord={}
      const hint=this.key==='echo'?'Неточная нота. Продолжай цепочку.':
        this.key==='exam'||this.key==='flash'?'Было '+pitch(ns[0]):'Сыграно '+pitch(n)+' · попробуй ещё'
      this.grade(false,hint)
      if(['exam','flash','echo'].includes(this.key))return this.advance(t)
      return 'update'
    }
    if(this.key==='hold'){
      this.pressAt??=t;this.feedback='Держи клавишу…';this.bad=false
      return 'update'
    }
    if(this.key==='dynamics'){
      const pass=this.target.loud?velocity>=72:velocity<72
      this.grade(pass,(pass?'Верно':this.target.loud?'Сыграй ярче':'Сыграй тише')+' · скорость '+velocity,{track:false})
      return this.advance(t)
    }
    this.strength[n]=velocity
    this.chord[n]=t
    if(ns.length>1){
      const captured=ns.filter(x=>this.chord[x]!=null)
      if(captured.length<ns.length){this.feedback='Держи и добавь ещё '+(ns.length-captured.length);this.bad=false;return 'update'}
      if(t-Math.min(...captured.map(x=>this.chord[x]))>450){
        this.chord={};this.grade(false,'Отпусти и нажми вместе');return 'update'
      }
    }
    if(this.key==='balance'){
      const pass=this.strength[ns[0]]<this.strength[ns[1]]
      this.grade(pass,pass?'Мелодия громче баса':'Сыграй левую руку тише',{track:false})
      return this.advance(t)
    }
    if(this.target.bassHold)this.watchBass(this.target,ns[0],t)
    if(this.item.type==='piece'||this.key==='exam'){
      if(this.lastOnset!=null&&t-this.lastOnset>this.previous*1.8)this.addExtra('longGaps')
      this.lastOnset=t;this.previous=this.quarter*this.target.beats
    }
    this.grade(true,this.wrong?'Исправлено':'Верно')
    return this.advance(t)
  }

  watchBass(event,n,t){
    this.bassWatch={n,at:t,expected:event.bassHold*this.quarter}
  }

  addExtra(key){
    this.attempt[key]=(this.attempt[key]||0)+1
    if(this.attempt.complete&&!this.attempt.practice){
      this.committed[key]=(this.committed[key]||0)+1
      this.publish(this.committed)
    }else this.publishLive()
  }

  eventBar(pos){
    if(this.events[pos]?.bar!=null)return this.events[pos].bar
    const beats=this.events.slice(0,pos).reduce((sum,event)=>sum+event.beats,0)
    return this.from+Math.floor(beats/this.meter)
  }

  gradeBeat({pos,bar,pitch,timing,release,reasons}){
    const correct=!reasons.length
    this.addVerdict(pos,correct,{bar,pitch,timing,release,reasons,track:pitch===false&&!reasons.includes('extra')})
    this.feedback=correct?(this.key==='pulse'?'В пульсе, длительность выдержана':'В пульсе'):errorText[reasons[0]]+' · такт '+bar
    this.bad=!correct
  }

  grade(correct,text,{pitch=correct,timing=null,release=null,reasons=correct?[]:['pitch'],track=true}={}){
    if(!this.wrong)this.addVerdict(this.pos,correct,{bar:this.eventBar(this.pos),pitch,timing,release,reasons,track})
    this.wrong=!correct
    this.feedback=text;this.bad=!correct
  }

  addVerdict(pos,correct,{bar,pitch,timing,release,reasons,track}){
    const a=this.attempt
    if(correct){
      a.ok++;this.streak++
      if(this.item.type==='game')a.points+=Math.min(this.streak,5)*10
    }else{
      a.miss++;this.streak=0
      if(track)a.weak.push(...this.events[pos].notes)
      a.errors.push({bar,pos,reason:reasons[0],reasons})
      if((this.item.type==='piece'||this.isPulse)&&!a.retryBar)a.retryBar=bar
    }
    for(const [key,value] of Object.entries({pitch,timing,release})){
      if(value!=null){a[key].total++;if(value)a[key].ok++}
    }
    this.results[pos]=correct
    this.publishLive()
  }

  choose(i,t){
    if(this.paused||this.ended||this.listening||this.phase==='result'||this.answer!==null||!hasChoices(this.key))return
    if(this.key==='ear'&&(!this.listened||this.earStage!=='direction'))return
    if(this.checkIdle(t))return 'idle'
    this.action(t)
    const expected=this.key==='ear'?Math.sign(this.events[1].notes[0]-this.events[0].notes[0])+1:this.question.answer
    this.answer={i,expected}
    this.grade(i===expected,i===expected?'Верно':'Пока нет',{pitch:null,reasons:i===expected?[]:['choice'],track:false})
    return 'choice'
  }

  answerNote(n,t){
    if(this.answer!==null)return
    this.action(t)
    const expected=this.events[1].notes[0]
    this.answer={i:n,expected}
    this.grade(n===expected,n===expected?'Верно':'Искомая нота · '+pitch(expected),{track:false})
    return 'choice'
  }

  more(t){
    if(this.paused||this.ended||this.listening||!this.answer)return
    if(this.checkIdle(t))return 'idle'
    this.answer=null;this.action(t)
    if(this.key!=='ear')return this.advance(t)
    this.wrong=false;this.bad=false;this.feedback=''
    if(this.earStage==='direction'&&this.level>0){
      this.earStage='note';this.pos=1
      return 'choice'
    }
    if(this.round===7)return this.completeRound(t)
    this.round++;this.pos=0;this.listened=false;this.earStage='direction';this.results=[]
    this.makeEvents()
    return 'listen'
  }

  advance(t){
    this.wrong=false;this.chord={}
    if(this.pos<this.events.length-1){this.pos++;return 'update'}
    if(this.key==='echo'&&this.attempt.miss===0&&this.events.length<6){
      this.round++;this.pos=0;this.listened=false;this.results=[]
      this.makeEvents(this.events.map(e=>e.notes[0]))
      this.attempt.length+=this.events.length
      return 'listen'
    }
    if(this.key==='flash'&&this.isTimed&&this.block.seconds<this.limit){
      this.round++;this.pos=0;this.results=[]
      this.makeEvents()
      this.attempt.length+=this.events.length
      return 'round'
    }
    return this.completeRound(t)
  }

  combine(){
    const metrics={ok:this.committed.ok+this.attempt.ok,miss:this.committed.miss+this.attempt.miss,
      points:this.committed.points+this.attempt.points,weak:[...this.committed.weak,...this.attempt.weak],
      retryBar:this.committed.retryBar??(this.item.type==='piece'?this.attempt.retryBar:null)}
    for(const key of extraStats)metrics[key]=(this.committed[key]||0)+(this.attempt[key]||0)
    return metrics
  }

  publish(metrics){
    const block=this.block
    Object.assign(block,{ok:metrics.ok,miss:metrics.miss,weak:metrics.weak,points:metrics.points})
    for(const key of ['retryBar',...extraStats]){
      if(metrics[key])block[key]=metrics[key]
      else delete block[key]
    }
  }

  publishLive(){
    if(!this.attempt.practice&&!this.block.complete)this.publish(this.combine())
  }

  completeRound(t){
    const a=this.attempt, b=this.block, count=a.ok+a.miss
    a.complete=true
    a.length=count
    a.percent=count?Math.floor(a.ok*100/count):0
    this.lastAttempt=a
    if(!a.practice&&count){
      this.committed=this.combine()
      this.publish(this.committed)
      b.complete=true;b.rounds++
      b.first??=a.percent
      b.best=Math.max(b.best??0,a.percent)
      b.done=b.best>=80
      Object.assign(b,{hand:this.hand,from:this.from,to:this.to})
      if(this.inCourse)b.tempo=this.bpm
      if(this.item.type==='piece')b.timed=this.pieceTimed
      if(this.item.type==='piece'||this.isPulse){
        b.pitch={...a.pitch};b.timing={...a.timing};b.release={...a.release}
      }
    }
    this.phase='result';this.halt()
    const quickLoop=this.isTimed&&this.block.seconds<this.limit&&!this.silent&&this.key!=='flash'
    const selectedLoop=this.loop&&!this.inCourse&&this.item.type==='piece'
    if(!a.practice&&(quickLoop||selectedLoop)){
      this.reset()
      if(this.pieceTimed)this.start(t)
      return 'round'
    }
    return 'result'
  }

  finishBlock(){
    this.halt()
    return this.next()
  }

  checkpoint(){
    this.record.updated=Math.max(Date.now(),this.record.updated+1)
    const out=structuredClone(this.record)
    for(const b of out.blocks){
      b.weak=b.weak.slice(-100)
      b.seconds=Math.round(b.seconds)
    }
    out.duration=Math.round(out.duration)
    return out
  }
}
