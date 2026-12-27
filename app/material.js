import {white,sections} from './score.js'
import {songbook} from './songbook.js'

export const levels=['Первые шаги','Уверенная игра','Две руки']
export const times=[5,10,15,20,30]
const catalog=[
  ['warm','Пять пальцев','Разминка','Поставь пальцы на пять соседних белых клавиш. Играй по одной, не ускоряясь на обратном пути. Цифра 1 означает большой палец, 5 — мизинец.','hand'],
  ['steps','Шаги и повторы','Чтение с листа','Посмотри, куда идёт следующая нота. Одинаковая высота — повтор, соседняя линия и промежуток — шаг. Сыграй строку под счёт.','stairs'],
  ['read','Скрипичный ключ','Правая рука','Начни от до первой октавы (C4) на добавочной линии снизу. Сперва назови ноту, затем нажми клавишу.','treble'],
  ['bass','Басовый ключ','Левая рука','Найди до малой октавы (C3), на октаву левее центрального до. Фа (F3) — линия между точками басового ключа.','bass'],
  ['pulse','Ровный пульс','Ритм','Начни на любой удар и считай до четырёх. Нажимай вовремя и держи звук до следующей доли. Половинная длится две доли. Играй без педали.','pulse'],
  ['rest','Пауза','Ритм','Считай до четырёх. Играй на «раз», «два» и «четыре». На «три» не нажимай клавишу.','pulse'],
  ['triple','Три доли','Размер 3/4','Считай «раз, два, три». Если видишь пару восьмых, раздели первую долю на «раз-и».','pulse'],
  ['scale','Гамма до мажор','Техника','Играй на белых клавишах. Правой рукой после ми вверх подведи большой палец к фа. Левой после соль вверх перенеси третий палец на ля.','stairs'],
  ['chords','Созвучия','Гармония','Ноты друг над другом играются вместе. Сначала поставь пальцы на клавиши без звука, затем нажми их одним движением.','stack'],
  ['hands','Вместе по октавам','Координация','Найди до в соседних октавах. Веди руки в одну сторону и нажимай обе клавиши одновременно. Для разбора выбери одну руку.','hands'],
  ['pedalnote','Держим бас','Две руки','Начни двумя руками. Держи нижнее до без педали четыре доли, пока правая играет четыре четверти.','hands'],
  ['halfstep','Тон и полутон','Чёрные клавиши','Сначала сыграй до, до-диез, ре. Затем сравни расстояния ми–фа и до–ре. Чёрные клавиши можно нажать на экране.','piano'],
  ['quality','Мажор и минор','Гармония','Сыграй до, ми и соль одновременно. Теперь передвинь средний палец на ми-бемоль. Слушай, как меняется аккорд.','stack'],
  ['touch','Два штриха','Артикуляция','Сыграй первую группу связно, вторую отрывисто. Контролируй длину звука на слух. Здесь проверяются клавиши.','music'],
  ['balance','Баланс рук','Динамика','Сыграй пару звуков вместе. Нижняя нота должна быть тише верхней. На экране нажми левую ближе к верху и правую ближе к низу. На ПК добавь Shift для правой руки.','waves'],
  ['review','Трудные места','Повторение','Здесь чаще встречаются ноты, на которых ты ошибался. Перед каждой назови её и только потом нажми. Если истории ещё нет, начни с ориентиров.','repeat'],
  ['dynamics','Тихо и ярко','Динамика','Чередуй тихие и более яркие звуки. MIDI передаёт скорость нажатия. Для опыта на экране трогай клавишу ближе к верху или к нижнему краю. На ПК удерживай Shift для громкого звука.','waves'],
  ['hold','Длина звука','Длительности','Зажми клавишу на указанное число долей и вовремя отпусти. Не пользуйся педалью. Считаем время между нажатием и отпусканием, а не затухание звука.','clock'],
  ['flash','Поймай ноту','Игра на скорость','За 45 секунд найди как можно больше нот. Каждая серия верных ответов увеличивает очки за следующий. Ошибка сбрасывает серию.','bolt','game'],
  ['echo','Эхо','Музыкальная память','Послушай и повтори без подсказок. Каждый верный ответ удлиняет цепочку. Слушай с начала и повторяй все звуки по порядку.','ear','game'],
  ['ear','Выше или ниже?','Игра на слух','Послушай два звука. Куда движется второй относительно первого? Ответь кнопкой. На следующих уровнях найди второй звук на клавишах.','waves','game'],
  ['exam','Чтение без подсказок','Тест на клавишах','Сыграй незнакомую строку. На каждую ноту даётся одна попытка. Оценивается высота с учётом октавы, темп свободный.','target','test'],
  ['theory','Ноты и клавиши','Тест на знания','Определи ноты и ориентиры на клавиатуре. После каждого ответа будет короткое объяснение.','book','test'],
  ['theory2','Ритм и гармония','Тест на знания','Проверь, как ты считаешь длительности и понимаешь созвучия. После каждого ответа будет короткое объяснение.','pulse','test']
]
export const activities=catalog.map(([id,name,tag,help,icon,type='drill'],i)=>({id,name,tag,help,icon,type,tone:i%5}))
export const activity=id=>activities.find(x=>x.id===id) || pieces.find(x=>x.id===id)
const right=[60,62,64,65,67,69,71,72]
const left=right.map(n=>n-12)
export const event=(n,beats=1,fingers=[])=>({notes:Array.isArray(n)?n:[n],beats,fingers})
const choose=a=>a[Math.floor(Math.random()*a.length)]
const seq=(length,fn)=>Array.from({length},(_,i)=>fn(i))
export const shuffle=arr=>{const a=arr.slice();for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}

// Compact study patterns. Each cell represents a four-beat bar, digits are scale degrees.
// A pair of digits makes two half notes. The optional lower voice sustains for a bar.
const drills=[
 ['Тёплый свет','Шаг и возврат','1232 3322 1232 31 3454 3232 2132 1',0,62],
 ['Фонари','Тихий конец фразы','1332 41 2443 52 3453 24 3232 1',0,66],
 ['Два берега','Два звука на длинную долю','15 43 2443 2 13 54 3232 1',0,60],
 ['По крышам','Маленькие скачки','1354 2532 3513 42 4235 3153 2423 1',1,76],
 ['Ночная линия','Гамма и смена позиции','3456 7543 4234 53 5678 6534 5432 1',1,68],
 ['Северный сад','Первые басы','35 43 21 32 35 42 23 1',1,62,'13121351'],
 ['Течение','Мелодия над басом','1235 43 2423 52 3453 24 3232 1',2,72,'14151351'],
 ['Часы на площади','Смена опоры','5356 73 6543 42 2354 63 5654 32 1354 2532 4323 1',2,80,'135124151451'],
 ['После дождя','Две руки и смена позиции','31 2453 42 3532 3456 78 6534 52 15 4253 2432 1',2,70,'141513451451'],
 ['Письмо из мая','Ответ на короткую фразу','31 2234 54 3 21 3324 32 1',0,64],
 ['У тихой пристани','Плавная смена баса','32 1353 43 2 53 2124 31 1',1,58,'14151351']
]
export const pieces=[...drills.map(([name,tag,pattern,level,bpm,bass],i)=>({
  name,tag,pattern,level,bpm,bass,tone:i%5,type:'piece',id:'piece'+i,icon:'music',
  bars:pattern.split(' ').length,song:false,hasLyrics:false,
  help:'Прочитай первый такт и начни медленно. '+(bass?'Нижнюю ноту держи четыре доли, пока правая рука играет верхнюю строку. Разучи руки по очереди.':'Мелодия написана для правой руки. Можно разучить её и левой, на октаву ниже.')+' Для повтора выбери такты в настройках.'
})),...songbook]
export function study(p,hand='both'){
  if(p.scoreBars){
    const shift=hand==='left'?-12:0
    return p.scoreBars.flatMap((bar,i)=>bar.map(({pitch,beats,lyric,line})=>({
      ...event(pitch+shift,beats),bar:i+1,...(lyric?{lyric,line}:{})
    })))
  }
  return p.pattern.split(' ').flatMap((bar,i)=>{
    const b=p.bass?left[+p.bass[i]-1]:null
    if(b && hand==='left')return [event(b,4,[6-Number(p.bass[i])])]
    return [...bar].map((k,j)=>{
      const n=right[+k-1]
      const f=p.pattern.match(/[678]/)?null:Number(k)
      if(!b && hand==='left')return event(n-12,4/bar.length,f?[6-f]:[])
      if(!b || hand==='right')return event(n,4/bar.length,f?[f]:[])
      const e=event(j===0?[b,n]:[n],4/bar.length,j===0?[6-Number(p.bass[i]),f]:[f])
      if(j===0)e.bassHold=4
      else e.bassSilent=true
      return e
    })
  })
}
export const keyboardSpan=events=>{
  const ns=events.flatMap(e=>e.notes)
  let a=Math.min(...ns),b=Math.max(...ns)
  const lo=a>=60?60:Math.min(48,a),hi=b<60?60:Math.max(a<60&&b<=67?67:72,b)
  return [white(lo)?lo:lo-1,white(hi)?hi:hi+1]
}
const handHints=(n,base)=>{
  const offset=(base===60?right:left).indexOf(n)
  return offset>=0 && offset<5?[base===60?offset+1:5-offset]:[]
}
export function generate(id,opts={}){
  const {level=0,hand='both',weak=[],round=0}=opts
  if(id.startsWith('piece')){
    const es=study(activity(id),hand),bounds=sections(es,activity(id).meter?.beats)
    return es.slice(bounds[(opts.from||1)-1]?.[0]||0,bounds[(opts.to||bounds.length)-1]?.[1]||es.length)
  }
  const low=id==='bass'||(hand==='left'&&!['read','flash','echo','review'].includes(id))
  const plane=low?left:right
  const spread=level===0?5:8
  if(id==='warm'||id==='hands'){
    const up=[0,1,2,3,4,3,2,1], moves=level===0?up:level===1?[0,2,1,3,2,4,3,1]:[0,2,4,1,3,4,2,1]
    return [...moves,...moves.slice(0,6),0].map((i,j)=>{
      const both=id==='hands'&&hand==='both'
      const lh=low||(id==='warm'&&hand==='both'&&j>=8)
      return event(both?[left[i],right[i]]:lh?left[i]:right[i],j===14?2:1,both?[5-i,i+1]:[lh?5-i:i+1])
    })
  }
  if(id==='scale'){
    const fingers=low?[5,4,3,2,1,3,2,1]:[1,2,3,1,2,3,4,5]
    return [...plane,...plane.slice(0,-1).reverse()].map((n,i)=>event(n,i===14?2:1,[fingers[plane.indexOf(n)]]))
  }
  if(id==='chords'){
    const pairs=level===0?[[0,2],[0,4],[1,3],[2,4]]:[[0,2,4],[1,3,5],[2,4,6],[3,5,7]]
    return seq(8,i=>{
      const shape=pairs[(i+round)%4]
      return event(shape.map(j=>plane[j]),2,level===0?shape.map(v=>low?5-v:1+v):low?[5,3,1]:[1,3,5])
    })
  }
  if(id==='pedalnote')return Array.from({length:3},()=>[{...event([48,60]),bassHold:4,bassVolume:47},...[0,1,2].map(()=>({...event(60),bassSilent:true}))]).flat()
  if(id==='halfstep')return [60,61,62,61,64,65,60,62].map(n=>event(n))
  if(id==='quality')return [64,63,64,63].map(n=>event([60,n,67],4))
  if(id==='balance')return [0,1,2,1].map(n=>({...event([left[n],right[n]],2),softBass:true,bassVolume:36,velocity:95}))
  if(id==='touch')return [60,62,64,62,60,62,64,62].map((n,i)=>({...event(n),slur:i===0,dot:i>=4,gate:i<4?1:.35}))
  if(id==='dynamics')return [0,1,1,0,1,0,0,1].map((loud,i)=>({...event(right[i%4],1),loud:!!loud}))
  if(id==='hold')return [1,1,2,2,2,4,1,1,2].map((d,i)=>event(right[i%3],d))
  if(id==='rest'||id==='triple'){
    return Array.from({length:4},()=>id==='rest'?[event(plane[0]),event(plane[0]),event([]),event(plane[0])]:(level?[.5,.5,1,1]:[1,1,1]).map(d=>event(plane[0],d))).flat()
  }
  if(id==='pulse'){
    // Сохраняем один темп, меняем расположение длинной ноты в следующей фразе.
    const patterns=level===0?[[1,1,1,1]]:level===1?[[1,1,2],[2,1,1],[1,2,1],[2,2]]:[[1,.5,.5,2],[.5,.5,1,1,1],[2,1,.5,.5],[1,2,1]]
    return seq(level?4:2,i=>patterns[(round+i)%patterns.length]).flat().map(d=>event(plane[0],d))
  }
  if(id==='ear'){
    const start=choose([2,3,4]), direction=choose([-1,0,1]), distance=level===0?2:level===1?1:choose([1,2])
    return [event(right[start]),event(right[start+direction*distance])]
  }
  if(id==='echo'){
    const data=opts.chain || []
    return [...data,choose(plane.slice(0,level===0?3:spread))].map(n=>event(n))
  }
  if(id==='steps'||id==='exam'){
    let pos=Math.floor(Math.random()*Math.min(spread,4))
    return seq(16,i=>{
      if(i)pos=Math.min(spread-1,Math.max(0,pos+choose(level===0?[-1,-1,0,1,1]:[-2,-1,0,1,2])))
      return event(plane[pos],1,level===0?handHints(plane[pos],plane[0]):[])
    })
  }
  const pool=(id==='flash'&&level===2)?left.slice(0,7).concat(right):plane.slice(0,low?Math.min(spread,7):spread)
  const trouble=weak.filter(n=>Number.isInteger(n)&&n>=48&&n<=72&&white(n))
  return seq(id==='flash'?4:12,i=>{
    if(id==='review'&&i%2===0&&trouble.length)return event(trouble[(i/2+round)%trouble.length])
    return event(choose(pool))
  })
}
export function repertoire(){
  return [
    ['Песни со словами',pieces.filter(p=>p.hasLyrics)],
    ['Классическая музыка',pieces.filter(p=>p.scoreBars&&!p.hasLyrics)],
    ['Учебные миниатюры',pieces.filter(p=>!p.scoreBars)]
  ]
}
export function accuracy(block){
  const attempts=block.ok+block.miss
  return attempts?Math.round(100*block.ok/attempts):null
}
export function analysis(rows){
  const blocks=rows.flatMap(r=>r.blocks).sort((a,b)=>(b.at||0)-(a.at||0))
  const ranked=new Map()
  for(const [i,b] of blocks.slice(0,20).entries()){
    for(const n of b.weak||[]) ranked.set(n,(ranked.get(n)||0)+1/(i+1))
  }
  const weak=[...ranked].sort((a,b)=>b[1]-a[1]).slice(0,5).map(x=>x[0])
  const challenge=blocks.filter(b=>b.courseDay==null&&b.key==='exam'&&b.complete&&b.ok+b.miss>=16)
  let auto=0
  for(const b of [...challenge].reverse()){
    if(b.level===auto && accuracy(b)>=85)auto=Math.min(2,auto+1)
  }
  const recent=blocks.filter(b=>b.ok+b.miss>=4&&['read','bass','chords','hands','steps','pulse','scale','hold','dynamics'].includes(b.key)).slice(0,10)
  const focus=recent.filter((b,i)=>recent.findIndex(x=>x.key===b.key)===i && accuracy(b)<80).sort((a,b)=>accuracy(a)-accuracy(b))[0]?.key
  const done=new Set(blocks.filter(b=>b.complete&&b.done!==false&&accuracy(b)>=80&&(!b.from||b.from===1)&&(!b.to||b.to===(activity(b.key)?.bars??activity(b.key)?.pattern?.split(" ").length))&&(!activity(b.key)?.bass||b.hand==="both")).map(b=>b.key))
  const suggested=pieces.find(p=>p.level<=auto&&!done.has(p.id))||pieces.filter(p=>p.level<=auto).at(-1)
  return {weak,auto,challenge,focus,done,suggested,blocks}
}
export function schedule(minutes,rows,level){
  const {focus,weak,done}=analysis(rows)
  const options=pieces.filter(p=>p.level<=level)
  const song=(options.find(p=>!done.has(p.id))||options[rows.length%options.length]).id
  const rotation=['steps','read','bass','pulse',level?'hands':'chords','scale','hold','dynamics']
  const work=focus||(weak.length?'review':rotation[rows.length%rotation.length])
  const game=rows.length%2?'echo':'ear'
  const sets={
    5:[['warm',1],[work,3],['exam',1]],
    10:[['warm',2],[work,3],[game,2],[song,3]],
    15:[['warm',2],[work,4],[work==='pulse'?'read':'pulse',2],['exam',2],[song,5]],
    20:[['warm',3],[work,5],[work==='pulse'?'bass':'pulse',3],[game,2],[song,5],['exam',2]],
    30:[['warm',3],[work,5],[work==='pulse'?'scale':'pulse',4],[work==='chords'||work==='hands'?'hold':level?'hands':'chords',4],[game,3],['exam',3],[song,8]]
  }
  return sets[minutes].map(([key,min])=>({key,limit:min*60}))
}
