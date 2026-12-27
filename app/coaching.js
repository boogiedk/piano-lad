import {prefs} from './storage.js'
import {mask} from './play.js'
import {btn,esc} from './views.js'
import {icon} from './art.js'

const options=[
  ['ru','Названия · до, ре, ми'], ['latin','Буквы · C4, D4, E4'],
  ['target','Подсветка следующей клавиши'], ['fingers','Номера пальцев'],
  ['shortcuts','Кнопки клавиатуры компьютера'], ['pressed','Подсветка нажатых клавиш'],
  ['lyrics','Слова песни']
]
export const independent=s=>s.graded||s.plan[s.index]?.independent||mask(s.key)
export function hintMask(s){
  const local=s.inCourse?prefs.lessonHints[s.block.courseDay]:undefined
  if(local!=null)return local
  if(prefs.support>=0)return prefs.support
  const names=prefs.names==='both'?3:prefs.names==='ru'?1:2
  return 112|(prefs.hints?12|names:0)
}
export function hints(s) {
  const bits=hintMask(s), locked=independent(s)
  const enabled=Object.fromEntries(options.map(([name],index)=>[name,!!(bits&(1<<index))&&(!locked||index>3)]))
  enabled.names=enabled.ru&&enabled.latin?'both':enabled.ru?'ru':enabled.latin?'latin':null
  return enabled
}
export const lessonScope=courseDay=>({inCourse:true,block:{courseDay},key:'',plan:[],index:0})
export function hintSettings(s){
  const bits=hintMask(s)
  return `<fieldset class="support" data-day="${s.inCourse?s.block.courseDay:''}"><legend>Подсказки · ${s.inCourse?'занятие '+(s.block.courseDay+1):'свободная игра'}</legend>
    ${independent(s)?'<p class="tiny">На этом шаге сыграй самостоятельно. Подписи нот, номера пальцев и подсветка цели вернутся при разборе.</p>':''}
    ${options.map(([name,label],i)=>`<label class="field">${label}<input type="checkbox" id="show-${name}" data-hint="${1<<i}" ${bits&(1<<i)?'checked':''}></label>`).join('')}
  </fieldset>`
}
export function saveHints(s,inputs){
  const bits=[...inputs].reduce((sum,el)=>sum|(el.checked?Number(el.dataset.hint):0),0)
  if(s.inCourse)prefs.lessonHints[s.block.courseDay]=bits
  else{
    prefs.support=bits
    prefs.hints=!!(bits&4)
    if(bits&3)prefs.names=(bits&3)===3?'both':bits&1?'ru':'latin'
  }
}
export const barsOf=item=>item.bars??item.pattern?.split(' ').length
export function rangeLabel(from,to){
  return from===to?'Такт '+from:'Такты '+from+'–'+to
}
export function modeButtons(s){
  if(s.item.type!=='piece')return ''
  const specific=s.to||barsOf(s.item)
  const mode=(value,label)=>btn('mode:'+value,label,s.pieceTimed===!!value?'chosen':'',`aria-pressed="${s.pieceTimed===!!value}"`)
  return `<div class="pieceMode"><div class="segments">${mode(0,'Разбор')}${mode(1,'В темпе')}</div>
    ${btn('playingSettings',rangeLabel(s.from,specific)+icon('sliders',15),'link')}
    ${s.practice?btn('restore',s.inCourse?'К заданию':'Вся фраза','link'):''}
    ${s.pieceTimed?btn('countIn',icon('play',16)+'Играть с отсчётом','cta mini','id="start-count"'):''}</div>`
}
export function lyrics(events,cursor,all=false) {
  const current=events[cursor]?.line??events.slice(0,cursor+1).findLast(e=>e.line!=null)?.line
  const lines=new Map()
  events.forEach(({line,lyric},index)=>{
    if(!lyric||(!all&&(line!==current||!events[cursor]?.lyric&&events.slice(0,cursor).at(-1)?.line!==line)))return
    if(!lines.has(line))lines.set(line,[])
    const parts=lines.get(line)
    const previous=parts.at(-1)
    parts.push({spaced:previous&&!/[-‐‑]$/.test(previous.text),text:lyric,index})
  })
  return [...lines.values()].map(parts=>`<div>${parts.map(({index,text,spaced})=>
    (spaced?' ':'')+(index===cursor?`<mark>${esc(text)}</mark>`:esc(text))).join('')}</div>`).join('')
}
const reason={
  missed:'пропущен звук',pitch:'другая клавиша',early:'раньше доли',late:'позже доли',
  short:'отпустил рано',long:'передержал звук',extra:'лишнее нажатие',rest:'нажатие во время паузы'
}
export function resultPanel(s){
  const a=s.attempt, piece=s.item.type==='piece', following=s.plan[s.index+1]
  const detail=a.errors?.[0]
  const measures=(s.pieceTimed||s.isPulse)?[['Ноты',a.pitch],['В ритме',a.timing],['Длительность',a.release]]:[]
  const parts=measures.filter(([,score])=>score?.total>0)
  const row=parts.length?parts.map(([name,r])=>`<div><b>${r.ok} / ${r.total}</b>${name}</div>`).join(''):`<div><b>${a.ok} / ${a.ok+a.miss}</b>Верно</div>`
  const action=a.practice?'Вернуться к заданию':following?'Дальше · '+(following.tech||'следующая часть'):'К итогам'
  const warning=s.inCourse&&!a.practice&&(!s.block.complete||!s.block.ok||s.graded&&s.block.best<80)
  const retry=btn('retryRound',icon('repeat',18)+'Ещё раз',warning?'cta full':'secondary full')
  const go=btn('continueRound',esc(action)+icon('arrow',18),warning?'link full':'cta full')
  const bar=a.retryBar||detail?.bar
  const help=detail&&(piece||s.isPulse)?`<p>${bar?'Такт '+bar+' · ':''}${esc(reason[detail.reason]||'проверь переход')}. ${piece?'Послушай переход и сыграй его медленнее.':s.isPulse?'Считай вслух и держи звук до следующей ноты.':''}</p>`:''
  return `<div class="milestone"><div class="measurements">${row}</div>
    ${help}${warning?`<p class="tiny">Шаг пока не зачтён. ${s.graded?'Для зачёта нужно 80% за полную попытку.':'Попробуй ещё раз или вернись к нему позже.'}</p>`:''}
    ${a.practice?'<p class="tiny">Фрагмент разобран. Теперь сыграй задание целиком.</p>':''}
    ${s.inCourse&&s.block.slot===2&&!a.practice?'<p class="tiny">Середина занятия. Дай рукам немного отдохнуть.</p>':''}
    ${following&&!a.practice&&following.cue?`<div class="nextCue"><small>Дальше · ${esc(following.tech)}</small>${esc(following.cue)}</div>`:''}
    ${warning?retry+go:go+retry}
    ${piece&&bar&&!a.practice?btn('fixBar','Разобрать переход · такт '+bar,'secondary full'):''}
    ${following||a.practice?btn('finish','Закончить на сегодня','link full'):''}</div>`
}
