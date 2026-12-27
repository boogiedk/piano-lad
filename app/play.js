import {activity,generate,shuffle,accuracy} from './material.js'
import {pitch} from './score.js'
import {questions} from './course.js'

export const clock=sec=>Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0')
export const percent=v=>v==null?'—':v+'%'
export const total=blocks=>blocks.reduce((a,b)=>({ok:a.ok+b.ok,miss:a.miss+b.miss,seconds:a.seconds+b.seconds}),{ok:0,miss:0,seconds:0})
const tools=['warm','hands','scale','steps','chords','pulse']
export function allowsHand(key){return tools.includes(key)||key.startsWith('piece')}
export function hasChoices(key){return key==='ear'||key.startsWith('theory')}
export function mask(key){return ['ear','echo','exam','flash','theory','theory2'].includes(key)}
export const unitTime=bpm=>60000/bpm
export const isQuiz=key=>key.startsWith('theory')
export const uuid=()=>globalThis.crypto?.randomUUID?.()||'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
  const n=Math.floor(Math.random()*16)
  return(c==='x'?n:(n&3)|8).toString(16)
})

export class Session{
  constructor(plan,level,weak,title,bpm=64){
    this.plan=plan;this.level=level;this.weak=weak;this.defaultBpm=bpm
    this.record={id:uuid(),title,at:Date.now(),updated:Date.now(),duration:0,blocks:[],complete:false}
    this.index=-1
    this.next()
  }
  get key(){return this.plan[this.index].key}
  get item(){return activity(this.key)}
  get block(){return this.record.blocks.at(-1)}
  get limit(){return this.plan[this.index].limit||0}
  get left(){return Math.max(0,this.limit-Math.floor(this.block.seconds))}
  get target(){return this.events[this.pos]}
  get silent(){return this.key==='echo'||this.key==='ear'}
  get isPulse(){return ['pulse','rest','triple'].includes(this.key)}
  get quarter(){return unitTime(this.bpm)}
  get isTimed(){return this.limit>0}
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
    this.lastCorrect=0;this.lastMiss=0;this.loop=false;this.round=0;this.streak=0;this.hand=p.hand||'both';this.from=p.from||1;this.to=p.to||null
    if(p.transition){
      const bar=this.record.blocks.findLast(b=>b.key==='piece6'&&b.retryBar)?.retryBar
      if(bar){this.from=Math.max(1,bar-1);this.to=Math.min(8,bar+1)}
    }
    this.inCourse=p.courseDay!=null
    this.graded=this.inCourse&&p.courseDay%5===4
    if(this.inCourse)this.level=p.level
    this.bpm=p.tempo||this.item.bpm||this.defaultBpm
    this.lastTime=null;this.lastAction=null;this.paused=false;this.metro=this.isPulse
    this.record.blocks.push({key:this.key,at:Date.now(),level:this.level,ok:0,miss:0,seconds:0,weak:[],points:0,rounds:0,complete:false,done:false,from:this.from,to:this.to,hand:this.hand})
    if(this.inCourse)Object.assign(this.block,{courseDay:p.courseDay,slot:p.slot,courseLength:p.courseLength,minutes:p.minutes,tempo:this.bpm})
    this.reset()
    return 'block'
  }
  reset(chain){
    this.roundTask='';this.bassWatch=null;this.lastOnset=null;this.pos=0;this.wrong=false;this.answer=null;this.feedback='';this.bad=false;this.results=[]
    this.chord={};this.beatAt=null;this.nextClick=null;this.listened=false;this.pressAt=null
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
    }else{
      let level=this.level
      if(this.inCourse&&!this.graded&&this.round&&this.key==='warm'&&this.block.ok>=this.block.miss*4){
        level=[0,0,1,1,2,0][this.round%6]
        this.roundTask=level?'Порядок нот изменился. Оставь пальцы на тех же пяти клавишах.':'Вернись к движению по соседним клавишам. Следи за ровностью.'
      }
      if(this.inCourse&&!this.graded&&this.item.type==='piece'&&this.round){
        const {from,to,hand,retryBar}=this.block
        this.from=from;this.to=to;this.hand=hand
        if(retryBar&&this.round%3===1&&from<to){
          this.from=Math.max(from,retryBar-1);this.to=Math.min(to,retryBar+1)
          this.roundTask='Сбой в такте '+retryBar+'. Проверь переход медленно, прежде чем собирать фразу.'
        }else if(this.item.bass&&hand==='both'&&this.round%6===2){
          this.hand='left';this.roundTask='Сейчас только бас. Найди следующую клавишу, пока звучит предыдущая.'
        }else if(this.item.bass&&hand==='both'&&this.round%6===3){
          this.hand='right';this.roundTask='Теперь только мелодия. Послушай, как связаны соседние звуки.'
        }else if(this.block.courseDay===0&&this.round>=2&&this.round%4!==1&&this.block.ok>=this.block.miss*4){
          this.to=2;this.roundTask='Добавь второй такт. На одинаковых нотах успевай отпустить клавишу перед новым нажатием.'
        }else if(this.round%4===0){
          this.roundTask='Вернись к исходной фразе. Проверь счёт без остановок.'
        }
      }
      this.events=generate(this.key,{level,hand:this.hand,weak:this.weak,round:this.round,from:this.from,to:this.to,chain:chain||[60]})
    }
  }
  configure(opts){
    Object.assign(this,opts)
    Object.assign(this.block,{from:this.from,to:this.to,hand:this.hand})
    this.reset()
    this.halt()
  }
  halt(){
    this.bassWatch=null;this.lastOnset=null;this.lastTime=null;this.lastAction=null;this.beatAt=null;this.nextClick=null;this.chord={};this.pressAt=null
  }
  action(t){
    if(this.lastTime==null)this.lastTime=t
    this.lastAction=t
  }
  tick(t){
    if(this.ended||this.paused||this.lastTime==null)return
    if(t<this.lastTime)return
    if(t-this.lastAction>18000&&this.key!=='flash'){
      this.halt()
      this.paused=true
      return 'idle'
    }
    const gap=(t-this.lastTime)/1000
    this.block.seconds+=gap
    this.record.duration+=gap
    this.lastTime=t
    if(this.isTimed && this.block.seconds>=this.limit){
      this.record.duration-=this.block.seconds-this.limit;this.block.seconds=this.limit
      if(!this.inCourse||this.block.rounds>0)return this.finishBlock(this.block.ok+this.block.miss>0)
    }
    if(this.isPulse&&this.beatAt!=null&&!this.target.notes.length){
      if(t>=this.beatAt+this.quarter-this.margin){
        this.grade(true,this.wrong?'Возвращайся в пульс':'Пауза выдержана',false)
        this.beatAt+=this.quarter
        return this.advance()
      }
      return
    }
    if(this.isPulse&&this.beatAt!=null&&t>this.beatAt+this.margin){
      const offset=this.beatAt
      this.grade(false,'Пропуск. Продолжай в пульсе.',false)
      this.beatAt=offset+this.target.beats*this.quarter
      return this.advance()
    }
  }
  get margin(){return this.quarter*[.28,.22,.16][this.level]}
  release(note){delete this.chord[note]}
  lift(n,t){
    this.release(n)
    if(this.bassWatch?.n===n&&!this.paused&&!this.ended){
      const metric=t-this.bassWatch.at>=this.bassWatch.expected*.8?'bassHeld':'bassShort'
      this.block[metric]=(this.block[metric]||0)+1
      if(metric==='bassShort')this.feedback='Бас отпущен рано. Считай до четырёх.'
      this.bassWatch=null
    }
    if(this.ended||this.paused||this.key!=='hold'||this.pressAt==null||this.target.notes[0]!==n)return
    this.action(t)
    const actual=Math.max(0,t-this.pressAt), expected=this.target.beats*this.quarter
    const err=Math.round(actual-expected)
    this.pressAt=null
    const pass=Math.abs(err)<=Math.max(120,expected*[.28,.2,.14][this.level])
    this.grade(pass,(pass?'Вовремя':err<0?'Слишком коротко':'Слишком долго')+' · '+Math.round(actual)+' из '+Math.round(expected)+' мс',false)
    return this.advance()
  }
  down(n,t,velocity=80){
    if(this.ended||this.paused||hasChoices(this.key)||!this.target||this.silent&&!this.listened)return
    this.action(t)
    const ns=this.target.notes
    if(this.isPulse){
      if(this.beatAt===null){
        if(!ns.includes(n)){this.feedback='Начни с '+pitch(ns[0]);this.bad=true;return 'update'}
        this.beatAt=t;this.nextClick=t+this.quarter
      }
      if(!ns.length){
        if(t>=this.beatAt+this.quarter-this.margin){
          this.grade(true,'Пауза выдержана',false);this.beatAt+=this.quarter;this.advance()
          return this.down(n,t,velocity)
        }
        this.grade(false,'На эту долю нужна тишина.',false)
        return 'update'
      }
      const dt=t-this.beatAt
      if(dt< -this.margin){
        this.grade(false,'Рано. Дождись следующей доли.',false)
        return 'update'
      }
      const pass=Math.abs(dt)<=this.margin&&ns.includes(n)
      this.grade(pass,!ns.includes(n)?'Нужна другая клавиша':dt>this.margin?'Поздно':(Math.abs(dt)<30?'В пульсе':(dt<0?'Чуть раньше':'Чуть позже')+' · '+Math.round(Math.abs(dt))+' мс'),false)
      this.beatAt+=this.target.beats*this.quarter
      return this.advance()
    }
    if(!ns.includes(n)){
      this.chord={}
      const hint=this.key==='echo'?'Послушай цепочку ещё раз':this.key==='exam'||this.key==='flash'?'Было '+pitch(ns[0]) : 'Сыграно '+pitch(n)+' · попробуй ещё'
      this.grade(false,hint)
      if(this.key==='exam'||this.key==='flash')return this.advance()
      if(this.key==='echo'){this.pos=0;this.listened=false;this.wrong=false;this.results=[];return 'listen'}
      return 'update'
    }
    if(this.key==='hold'){
      this.pressAt=t;this.feedback='Держи клавишу…';this.bad=false
      return 'update'
    }
    if(this.key==='dynamics'){
      const pass=this.target.loud?velocity>=72:velocity<72
      this.grade(pass,(pass?'Верно':this.target.loud?'Сыграй ярче':'Сыграй тише')+' · скорость '+velocity,false)
      return this.advance()
    }
    this.strength??={};this.strength[n]=velocity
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
      this.grade(pass,pass?'Мелодия громче баса':'Сыграй левую руку тише',false)
      return this.advance()
    }
    if(this.target.bassHold)this.bassWatch={n:ns[0],at:t,expected:this.target.bassHold*this.quarter}
    if(this.item.type==='piece'||this.key==='exam'){
      if(this.lastOnset!=null&&t-this.lastOnset>this.previous*1.8)this.block.longGaps=(this.block.longGaps||0)+1
      this.lastOnset=t;this.previous=this.quarter*this.target.beats
    }
    this.grade(true,this.wrong?'Исправлено':'Верно')
    return this.advance()
  }
  grade(correct,text,track=true){
    if(!this.wrong){
      const b=this.block
      if(correct){
        b.ok++;this.streak++
        if(this.item.type==='game')b.points+=Math.min(this.streak,5)*10
      }else{
        this.streak=0;b.miss++
        if(track)b.weak.push(...this.target.notes)
        if(this.item.type==='piece' && !b.retryBar){
          let past=this.events.slice(0,this.pos).reduce((a,e)=>a+e.beats,0)
          b.retryBar=this.from+Math.floor(past/4)
        }
      }
      this.results[this.pos]=correct
    }
    this.wrong=!correct
    this.feedback=text;this.bad=!correct
  }
  choose(i,t){
    if(this.paused||this.ended||this.answer!==null||!hasChoices(this.key))return
    if(this.key==='ear'&&!this.listened)return
    this.action(t)
    const expected=this.key==='ear'?Math.sign(this.events[1].notes[0]-this.events[0].notes[0])+1:this.question.answer
    this.answer={i,expected}
    this.grade(i===expected,i===expected?'Верно':'Пока нет',false)
    return 'choice'
  }
  more(t){
    if(!this.answer)return
    this.answer=null;this.action(t)
    if(this.key==='ear')this.pos=1
    return this.advance()
  }
  advance(){
    this.pos++;this.wrong=false;this.chord={}
    if(this.pos<this.events.length)return 'update'
    this.block.rounds++
    if(this.inCourse){
      this.block.first??=accuracy(this.block)
      const roundAccuracy=accuracy({ok:this.block.ok-(this.lastCorrect||0),miss:this.block.miss-(this.lastMiss||0)})
      this.block.best=Math.max(roundAccuracy||0,this.block.best||0)
      this.lastCorrect=this.block.ok;this.lastMiss=this.block.miss
      if(this.isTimed&&this.block.seconds>=this.limit)return this.finishBlock(true)
    }
    const chain=this.key==='echo'?this.events.map(e=>e.notes[0]):null
    const repeat=this.loop||this.isTimed||this.key==='ear'&&this.round<7||this.key==='echo'&&chain.length<6
    if(!repeat)return this.finishBlock(true)
    this.round++
    const next=this.beatAt, click=this.nextClick, previousBass=this.bassWatch
    this.reset(chain&&chain.length<6?chain:null)
    this.bassWatch=previousBass
    if(this.isPulse){this.beatAt=next;this.nextClick=click}
    return this.silent?'listen':'round'
  }
  finishBlock(complete){
    this.block.complete=complete
    this.block.done=!!(this.block.rounds>0 && this.block.ok>0 && this.block.ok*5>=4*(this.block.ok+this.block.miss))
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
