const tones = ['до','до♯','ре','ре♯','ми','фа','фа♯','соль','соль♯','ля','ля♯','си']
const letters = 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')
const degree = [0,0,1,1,2,3,3,4,4,5,5,6]
export const white = n => !letters[n%12].includes('♯')
export const octave = n => Math.floor(n/12)-1
export const pitch = (n,mode='both') => {
  const latin=(n===63?'E♭':n%12===10?'B♭':letters[n%12])+octave(n)
  if(n%12===10)return mode==='ru'?'си♭':mode==='latin'?latin:'си♭ · '+latin
  if(n===63)return mode==='ru'?'ми♭':mode==='latin'?latin:'ми♭ · '+latin
  return mode==='ru' ? tones[n%12] : mode==='latin' ? latin : tones[n%12]+' · '+latin
}
export const staffStep = (n,clef)=>7*octave(n)+degree[n%12]-(clef==='g'?30:18) // E4 and G2
export function sections(events,meter=4) {
  let beats=0, start=0, bars=[]
  for(let i=0;i<events.length;i++){
    beats+=events[i].beats
    if(events[i].bar!=null ? events[i].bar!==events[i+1]?.bar : beats>=meter || i===events.length-1){bars.push([start,i+1]); start=i+1; beats=0}
  }
  return bars
}
const label=(x,y,t,cls='')=>`<text x="${x}" y="${y}" class="${cls}" text-anchor="middle">${t}</text>`
const path=(d,cls='')=>`<path d="${d}" class="${cls}" fill="none" stroke="currentColor"/>`
const glyph=(x,y,g)=>`<text class="symbol" x="${x}" y="${y}">${g}</text>`
function group(pitches,clef,x,base,beats,fingers){
  let s='', low=Infinity, high=-Infinity
  const positions=pitches.map(n=>staffStep(n,clef)+(n===63||n%12===10?1:0))
  const down=Math.min(...positions)+Math.max(...positions)>=8

  for(const [j,n] of pitches.entries()){
    const step=positions[j], y=base-step*6
    low=Math.min(y,low);high=Math.max(y,high)
    for(let i=-2;i>=step;i-=2) s+=path(`M${x-12} ${base-i*6}h24`,'ledger')
    for(let i=10;i<=step;i+=2) s+=path(`M${x-12} ${base-i*6}h24`,'ledger')
    const cx=j && step===positions[j-1]+1 ? x+13 : x

    if(!white(n))s+=glyph(cx-22,y,n===63||n%12===10?'\uE260':'\uE262')
    if(beats===1.5||beats===3)s+=`<circle cx="${cx+14}" cy="${y-(step%2===0?6:0)}" r="2.3" fill="currentColor"/>`
    s+=glyph(cx-(beats===4?10:7),y,beats===4?'\uE0A2':beats>=2?'\uE0A3':'\uE0A4')
  }
  if(beats<4){
    const stem=down?x-6.3:x+6.3, edge=down?high+39:low-39
    s+=path(`M${stem} ${down?low+1:high-1}V${edge}`,'stem')
    if(beats===.5) s+=glyph(stem-.6,edge,down?'\uE241':'\uE240')
  }
  if(fingers?.length) s+=label(x,down?Math.min(base-62,low-16):Math.max(base+24,high+24),fingers.join('·'),'digit')
  return s
}
// Layout uses 12 SVG units per staff space. The music font uses 4 spaces per em.
export function score(events,idx,{compact=false,hints=true,hide=false,wrong=false,all=false,clefs=null,verdicts=[],numberOffset=0,meter=4}={}){
  const bars=sections(events,meter)
  let bar=bars.findIndex(([a,b])=>idx>=a&&idx<b)
  if(bar<0)bar=bars.length-1
  const crowded=bars.some(([a,b])=>b-a>5)
  const per=compact?1:crowded?2:3
  const first=all?0:Math.floor(bar/per)*per
  const page=bars.slice(first,all?undefined:first+per)
  const lo=page[0][0],hi=page.at(-1)[1]
  const notes=events.flatMap(e=>e.notes)
  const lines=clefs || (notes.some(n=>n<60)?notes.some(n=>n>=60)?['g','f']:['f']:['g'])
  const dual=lines.length===2, width=compact?(crowded?460:370):Math.max(520,page.length*225+95)
  const base=105, gap=141, height=dual?312:170, stop=base+(dual?gap:0)
  const barW=(width-88)/page.length
  let s=dual?path('M1 57 C-19 78 7 125 -12 151 C7 175 -19 220 1 246','brace'):''
  for(const [row,c] of lines.entries()){
    const y=base+row*gap
    for(let k=0;k<5;k++)s+=path(`M6 ${y-12*k}H${width-7}`,'staffline')
    s+=glyph(12,y-(c==='g'?12:36),c==='g'?'\uE050':'\uE062')
    s+=glyph(51,y-36,meter===2?'\uE082':meter===3?'\uE083':'\uE084')+glyph(51,y-12,'\uE084')
    if(dual)s+=path(`M6 ${base-48}V${stop}`,'ledger')
  }
  for(const [j,[a,b]] of page.entries()){
    const x0=78+j*barW
    const weight=e=>Math.sqrt(e.beats)
    const sum=events.slice(a,b).reduce((s,e)=>s+weight(e),0)
    let offset=0
    if(bars.length>1)s+=label(x0+5,19,first+j+1+numberOffset,'measure')
    for(let i=a;i<b;i++){
      const e=events[i],x=x0+barW*(offset+.47*weight(e))/sum
      offset+=weight(e)
      const active=i===idx
      const state=active?(wrong?'bad':'now'):verdicts[i]===false?'bad':i<idx?'good':''
      s+=`<g class="${state}" data-event="${i}">`
      if(active)s+=`<rect class="cursor" x="${x-17}" y="28" width="34" height="${height-48}" rx="14"/>`
      for(const [k,c] of lines.entries()){
        const baseY=base+k*gap
        const part=e.notes.filter(n=>!dual || (c==='g'?n>=60:n<60))
        if(hide){if(k===0)s+=label(x,baseY-17,'?','mystery');continue}
        if(dual&&c==='f'&&e.bassSilent)continue
        if(e.dot&&part.length)s+=`<circle cx="${x}" cy="${baseY-staffStep(part[0],c)*6+14}" r="2.3" fill="currentColor"/>`
        if(!part.length){
          s+=glyph(x-6,baseY-24,({4:'\uE4E3',2:'\uE4E4',1:'\uE4E5',.5:'\uE4E6'})[e.beats])
        }else{
          s+=group(part,c,x,baseY,c==='f'&&e.bassHold?e.bassHold:e.beats,hints && e.fingers?part.map(n=>e.fingers[e.notes.indexOf(n)]).filter(Boolean):[])
        }
      }
      s+='</g>'
    }
    const bx=x0+barW
    s+=path(`M${bx} ${base-48}V${stop}`,'ledger')
    if(j+first===bars.length-1)s+=path(`M${bx+4} ${base-48}V${stop}`,'endline')
  }
  if(events[0]?.slur&&first===0)s+=path('M'+(78+barW*.12)+' 126 q'+(barW*.375)+' 25 '+(barW*.75)+' -10','ledger')
  const desc=hide?'Сыграй по памяти':events.slice(lo,hi).map(e=>e.notes.length?e.notes.map(n=>pitch(n,'latin')).join('+'):'пауза').join(', ')
  return `<svg class="staff ${dual?'double':''}" viewBox="${dual?-18:0} 0 ${width+(dual?18:0)} ${height}" role="img" aria-label="${desc}" data-first="${lo}" data-last="${hi-1}">${s}</svg>`
}
export function keyboard(from=60,to=72,mode='both',labels=true,shortcuts=true){
  const ns=Array.from({length:to-from+1},(_,i)=>from+i), count=ns.filter(white).length
  let k=0,blackKey=0
  return ns.map(n=>{
    const w=white(n), width=(w?1:.61)*100/count
    const left=k*100/count-(w?0:width/2)
    if(w) k++
    const show=w&&labels
    const short=w?['A','S','D','F','G','H','J','K','L',';',"\'",'[',']','\\','↵'][k-1]:['W','E','T','Y','U','O','P'][blackKey++]
    return `<button type="button" class="key ${w?'white':'black'}" data-note="${n}" style="width:${width}%;left:${left}%" aria-label="${pitch(n)}">${short&&shortcuts?`<i class="shortcut">${short}</i>`:''}${show?`<span>${pitch(n,mode==='latin'?'latin':'ru')}${mode==='both'?`<small>${pitch(n,'latin')}</small>`:''}</span>`:''}</button>`
  }).join('')
}
