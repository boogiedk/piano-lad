import {restTime} from './pathUI.js'
import {createMidi} from './midi.js'
import {prefs,persist,log} from './storage.js'
import {activity,analysis,levels} from './material.js'
import {Session,hasChoices,mask,clock} from './play.js'
import {accountBox,connection,currentLevel,btn,ib,esc} from './views.js'
import {player,questionBox,drawScore,goalText,feedback,refreshInfo,config} from './playerView.js'
import {silenceDemo} from './theory.js'
import {icon} from './art.js'
import {pitch} from './score.js'
import {toast,notice,diagnose,hideToast} from './notifications.js'

// Одно подключение MIDI на вкладку. Время упражнения и ноты живут в Session.
export function createPlayer({audio,onEnd,updateShell}){
const $=sel=>document.querySelector(sel)
const root=$('#root'),dialog=$('#modal')
let s=null,popup='',held=new Map(),notes=new Map(),recent='',pedal=false
let selectedInput='',wake=null,breakTick=null,previousMidi='idle'
let preview=null,nonce=0,lastSync=0,compact=innerWidth<=640,visualBeat=0
let midi=createMidi({onInput:input,onStatus:statusChanged})
function roundHint(session){
 if(session.roundTask)return session.roundTask
 const b=session.block
 if(b.miss>0&&session.round%3===1)return 'После ошибки замедли темп. Сыграй переход ещё раз и верни ровный счёт.'
 if(b.bassShort&&session.round%2===0)return 'Удерживай бас до следующего такта. Вслух считай все четыре доли.'
 if(session.item.type==='piece'&&!session.graded&&session.round%4===2)return 'Сохрани тот же темп. Теперь попробуй сыграть без подсказок на клавишах.'
 if(session.round%3===0)return session.plan[session.index].cue
 return session.isPulse?'Следи за первой долей такта. Продолжай в общем пульсе.':'Взгляни на следующую ноту заранее. Играй ровно, без спешки.'
}
function intermission(){
 pause(false)
 const until=Date.now()+restTime(s.plan[s.index].courseLength)*60000
 modal('break','Перерыв',`<p>Убери руки с клавиш. Отдохни, затем переходи к следующей части.</p><h2 class="breaktime" id="breaktime"></h2>${btn('resume','Продолжить','cta full')}${btn('finish','Закончить на сегодня','link full')}`)
 const step=()=>{
  const seconds=Math.max(0,Math.ceil((until-Date.now())/1000))
  if($('#breaktime'))$('#breaktime').textContent=seconds?clock(seconds):'Можно продолжать'
  if(!seconds)clearInterval(breakTick)
 }
 step();breakTick=setInterval(step,500)
}
function modal(key,h,html){
 popup=key
 dialog.innerHTML=`<div class="row between"><h2 id="modalHeading">${h}</h2>${ib('close','close','Закрыть')}</div>${html}`
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}
function close(){clearInterval(breakTick);popup='';if(dialog.open)dialog.close();dialog.replaceChildren()}
function dismiss(){
 if(popup==='sound'){close();finish();return}
 close()
 if(s&&s.paused)resume()
}
dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss()})
dialog.addEventListener('click',e=>{if(e.target===dialog){const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dismiss()}})
function showSettings(){
 modal('settings','Настройки',`<label class="field">Сложность<select id="level"><option value="-1">Авто · ${levels[analysis(log.rows).auto]}</option>${levels.map((x,i)=>`<option value="${i}" ${prefs.level===i?'selected':''}>${x}</option>`).join('')}</select></label>
 <p class="tiny">В режиме «Авто» сложность растёт после успешного теста на чтение с листа. Начни с «Первых шагов», если давно не играл.</p>
 <label class="field">Ноты<select id="names">${[['both','до · C4'],['ru','до, ре, ми'],['latin','C4, D4, E4']].map(([v,n])=>`<option value="${v}" ${v===prefs.names?'selected':''}>${n}</option>`).join('')}</select></label>
 <label class="field">Подсказки на клавишах<input id="showhints" type="checkbox" ${prefs.hints?'checked':''}></label>
 <label>Темп упражнений · <b id="bpmValue">${prefs.bpm}</b> уд/мин<input id="bpm" type="range" min="40" max="140" step="2" value="${prefs.bpm}"></label>
 <label>Громкость приложения · <b id="volValue">${prefs.volume}</b>%<input id="vol" type="range" value="${prefs.volume}"></label>
 ${btn('save','Сохранить','cta full')}${btn('midi',icon('piano')+'Инструмент и проверка MIDI','secondary full')}
 ${accountBox()}<p class="tiny">Лад 3.0 · Звук инструмента идёт с самого пианино. Цифры у нот подсказывают пальцы. MIDI не проверяет аппликатуру и посадку.</p>
 <div class="tiny">Шрифты · <a target="_blank" href="/assets/manrope.txt">Manrope</a> и <a target="_blank" href="/assets/bravura.txt">Bravura</a> · SIL OFL</div>`)
}
function midiDetails(){
 const st=midi.getStatus()
 const message=st.error||({connected:'Вход открыт. Сыграй несколько нот.',waiting:'Ждём инструмент. Проверь кабель или Bluetooth MIDI.',connecting:'Запрашиваем доступ…',idle:'Разреши сайту принимать нажатия.'})[st.state]
 return `<p>${esc(message)}</p>
 ${st.ports.length?`<label class="field">Вход<select id="port"><option value="">Автоматически</option>${st.ports.map(p=>`<option value="${esc(p.id)}" ${selectedInput===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label>`:''}
 ${st.state==='connected'?`<strong>${esc(st.name)}</strong>`:''}
 <div class="notice monitor"><b>Проверка клавиш</b><div id="monitor">${esc(recent||'Пока нет нажатий')}</div><span id="sustain">${pedal?'Педаль нажата':''}</span></div>
 ${st.bluetooth?btn('bluetooth','Bluetooth MIDI','secondary full'):''}
 ${btn('connect',icon('cable')+(st.state==='connected'||st.state==='waiting'?'Обновить входы':'Подключить MIDI'),'cta full',st.state==='connecting'?'disabled':'')}
 <details class="instructions"><summary>Как подключить пианино</summary><p><b>На ПК</b> открой сайт в Chrome или Edge. Подключи пианино к компьютеру кабелем USB для передачи данных, включи инструмент и нажми «Подключить MIDI».</p>
 <p><b>На iPad и iPhone</b> ${location.protocol==='https:'?'можно играть на экране. Для подключения инструмента открой ссылку в браузере с поддержкой Web MIDI, подключи пианино и нажми «Подключить MIDI». Проверь нажатия выше.':'открой HTTPS-адрес своего сервера. Локальный адрес работает только на компьютере, где запущен Лад.'}</p>
 <p>Если ноты не появляются, закрой другие программы, использующие пианино, и обнови входы. Приложение не отправляет команды на инструмент.</p></details>
 <p class="tiny">Можно играть на экранных клавишах, а на ПК — буквами A S D F G H J K L в любом языке ввода.</p>`
}
function showMidi(){
 if(s)pause(false)
 recent=''
 modal('midi','Подключение MIDI',`<div id="midiBody">${midiDetails()}</div>`)
}
function statusChanged(st){
 if($('#connect'))$('#connect').innerHTML=connection(st)
 const prev=previousMidi
 previousMidi=st.state
 if(st.state==='connected'&&log.user){
  if(prev!=='connected')notice('Пианино подключено',{symbol:'piano',quiet:true})
  prefs.midi=true;persist()
 }else if(['waiting','error','unsupported','denied'].includes(st.state)&&log.user&&prev!==st.state){
  const disconnected=prev==='connected'
  const code=disconnected?'device_disconnected':st.state==='denied'?'permission_denied':'unavailable'
  const message=disconnected?'Связь с пианино прервалась. Проверь подключение.':st.error||'Пианино пока не подключено.'
  const entry=notice(message,{symbol:'piano',level:'warn',quiet:!!popup||!disconnected})
  diagnose('midi',code,'',entry)
  if(s&&!popup&&disconnected)pause()
 }
 if(popup==='midi')$('#midiBody').innerHTML=midiDetails()
}
async function requestWake(){
 if(wake||!s||s.paused||!navigator.wakeLock)return
 try{
  const w=await navigator.wakeLock.request('screen')
  if(!s||s.paused||wake)return w.release()
  wake=w;w.addEventListener('release',()=>{if(wake===w)wake=null})
 }catch{}
}
function releaseWake(){wake?.release().catch(()=>{});wake=null}
function stopSounds(){
 silenceDemo()
 nonce++;preview=null;held.clear();notes.clear();audio.stop()
 document.querySelectorAll('.pressed').forEach(e=>e.classList.remove('pressed'))
}
function run(plan,title,options={}){
 close();stopSounds()
 if(prefs.midi&&midi.getStatus().state!=='connected')midi.connect()
 audio.unlock()
 s=new Session(plan,options.level??currentLevel(),analysis(log.rows).weak,title,prefs.bpm)
 s.owner=log.scope
 if(options.loop)s.loop=true
 if(options.lesson!=null)s.record.lesson=options.lesson
 document.body.classList.add('playing')
 renderPlayer()
 requestWake()
 if(s.silent)listen()
}
function renderPlayer(){
 root.innerHTML=player(s,midi.getStatus())
 repaint()
 window.scrollTo(0,0)
}
function lightKeys(){
 if(!s||!$('#keys'))return
 const show=prefs.hints&&!s.graded&&!mask(s.key)
 const targets=s.events[preview??s.pos]?.notes||[]
 document.querySelectorAll('#keys .key').forEach(el=>{
  const n=+el.dataset.note
  el.classList.toggle('expected',show&&targets.includes(n))
  el.classList.toggle('pressed',notes.has(n))
 })
}
function repaint(){
 if(!s||s.ended)return
 refreshInfo(s)
 if(hasChoices(s.key)){$('#question').innerHTML=questionBox(s,preview!==null);return}
 $('#goal').textContent=goalText(s,preview!==null)
 $('#score').innerHTML=drawScore(s,preview)
 $('#feedback').textContent=feedback(s)
 $('#feedback').classList.toggle('badtext',s.bad)
 if($('#listen'))$('#listen').innerHTML=preview===null?icon('volume',18)+'Послушать':icon('pause',18)+'Остановить'
 lightKeys()
}
function checkpoint(){
 if(!s||s.summary.ok+s.summary.miss===0||!log.user||s.owner!==log.scope)return
 const row=s.checkpoint()
 log.put(row,s.owner)
 lastSync=Date.now()
}
function finish(){
 if(!s)return
 hideToast()
 stopSounds();releaseWake();close()
 const session=s
 checkpoint()
 s=null
 document.body.classList.remove('playing')
 onEnd(session.summary.ok+session.summary.miss?session:null)
}
function handle(change){
 if(!change||!s)return
 if(change==='finished'){finish();return}
 if(change==='block'){
  stopSounds();checkpoint();renderPlayer();toast('Дальше · '+s.item.name)
  if(s.inCourse&&s.block.slot===3&&s.index>0&&s.plan[s.index-1].slot<3){intermission();return}
  if(s.silent)listen()
 }else if(change==='idle'){pause();toast('Пауза без нажатий')}
 else if(change==='listen'){repaint();listen()}
 else if(change==='round'){if(s.inCourse&&s.item.type==='piece')renderPlayer();else repaint();if(s.inCourse&&s.round>0&&$('#stageHint'))$('#stageHint').textContent=roundHint(s)}
 else repaint()
}
async function listen(){
 if(!s)return
 if(preview!==null){stopSounds();s.halt();repaint();return}
 const id=++nonce,session=s
 const ok=await audio.unlock()
 if(s!==session||id!==nonce||s.paused)return
 if(!ok||prefs.volume===0){
   if(!ok)diagnose('audio','unavailable')
   if(s.silent){
     pause(false)
     modal('sound','Для игры нужен звук',`<p>${!ok?'Браузер не включил звук. Попробуй ещё раз или перейди к чтению нот.':'В приложении убрана громкость. Включи звук или перейди к чтению нот.'}</p>
     ${btn('soundRetry',!ok?'Попробовать ещё раз':'Включить звук','cta full')}${btn('substitute','Заменить на чтение нот','secondary full')}${btn('finish','Завершить занятие','link full')}`)
   }else toast(!ok?'Включи звук и нажми «Послушать»':'Увеличь громкость в настройках')
   return
 }
 if(!s.silent)s.halt()
 preview=0;repaint()
 audio.play(s.events,s.silent?Math.max(s.bpm,80):s.bpm,{
  onStep:i=>{if(id===nonce){preview=i;repaint()}},
  onEnd:()=>{if(id===nonce&&s){preview=null;s.listened=true;repaint()}}
 })
}
function pause(open=true){
 if(!s)return
 stopSounds()
 s.paused=true;s.halt();releaseWake();checkpoint()
 if(open)modal('pause','Пауза',`<p>${s.item.name} · ${clock(s.record.duration)}</p>${btn('resume',icon('play',18)+'Продолжить','cta full')}${btn('finish','Завершить занятие','secondary full')}`)
}
function resume(){
 close();if(!s)return
 s.paused=false;s.halt();audio.unlock();requestWake();renderPlayer()
 if(s.silent&&!s.listened)listen()
}
function quit(){
 pause(false)
 modal('exit','Завершить занятие?',`<p>Результаты сыгранных заданий останутся в истории.</p>${btn('finish','Завершить','cta full')}${btn('resume','Продолжить играть','secondary full')}`)
}
function input({type,note:n,velocity:v,time:t},virtual=false){
 if(type==='pedal'){
   pedal=v>=64
   if($('#pedal'))$('#pedal').textContent=pedal?'Педаль':''
   if($('#sustain'))$('#sustain').textContent=pedal?'Педаль нажата':'Педаль отпущена'
   return
 }
 const down=type==='down'
 if(!virtual&&down){
   recent=pitch(n)+' · скорость '+v
   if($('#monitor'))$('#monitor').textContent=recent
   if($('#incoming'))$('#incoming').textContent=recent
 }
 if(!down){notes.delete(n);if(virtual)audio.up(n);if(s&&!popup&&preview===null)handle(s.lift(n,t));lightKeys();return}
 if(!s||s.paused||popup||preview!==null||hasChoices(s.key))return
 notes.set(n,v)
 if(virtual)audio.down(n,v)
 if(s.isPulse&&s.beatAt===null)visualBeat=1
 const dx=s.down(n,t,v)
 handle(dx);lightKeys()
}
function press(id,n,v=85){
 if(held.has(id))return
 if(!audio.available())audio.unlock()
 held.set(id,n);input({type:'down',note:n,velocity:v,time:performance.now()},true)
}
function release(id){
 const n=held.get(id)
 if(n!==undefined){held.delete(id);input({type:'up',note:n,velocity:0,time:performance.now()},true)}
}
document.addEventListener('pointerdown',e=>{
 const k=e.target.closest('#keys [data-note]')
 if(!k||!s||e.button!==0)return
 const rect=k.getBoundingClientRect()
 const velocity=Math.round(Math.max(1,Math.min(127,127*(e.clientY-rect.top)/rect.height)))
 e.preventDefault();press(e.pointerId,+k.dataset.note,['dynamics','balance'].includes(s.key)?velocity:85)
})
document.addEventListener('pointermove',e=>{
 if(!held.has(e.pointerId))return
 const k=document.elementFromPoint(e.clientX,e.clientY)?.closest('#keys [data-note]')
 if(k&&held.get(e.pointerId)!==+k.dataset.note){release(e.pointerId);press(e.pointerId,+k.dataset.note)}
})
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,e=>release(e.pointerId))
const codes='KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote BracketLeft BracketRight Backslash Enter'.split(' ')
document.addEventListener('keydown',e=>{
 if(popup||!s||e.ctrlKey||e.altKey||e.metaKey||e.repeat)return
 if(e.code==='Escape'){e.preventDefault();pause();return}
 if(e.code==='Space'){e.preventDefault();pause();return}
 const i=codes.indexOf(e.code)
 const black=['KeyW','KeyE','KeyT','KeyY','KeyU','KeyO','KeyP'].indexOf(e.code)
 if((i<0&&black<0)||hasChoices(s.key))return
 const key=black>=0?document.querySelectorAll('#keys .black')[black]:document.querySelectorAll('#keys .white')[i]
 if(key){e.preventDefault();press(e.code,+key.dataset.note,['dynamics','balance'].includes(s.key)?(e.shiftKey?98:45):85)}
})
document.addEventListener('keyup',e=>release(e.code))
window.addEventListener('blur',()=>{for(const id of held.keys())release(id)})
window.addEventListener('resize',()=>{if(compact!==(innerWidth<=640)){compact=innerWidth<=640;if(s)repaint()}})
document.addEventListener('input',e=>{
 if(e.target.id==='bpm')$('#bpmValue').textContent=e.target.value
 if(e.target.id==='vol'){
  $('#volValue').textContent=e.target.value
  prefs.volume=+e.target.value;persist();audio.volume(prefs.volume/100)
 }
})
document.addEventListener('change',e=>{
 if(e.target.id==='port'){selectedInput=e.target.value;midi.select(selectedInput)}
})
function apply(){
 const from=+($('#from')?.value||1),to=+$('#to')?.value||null
 const select=$('#hand')
 const implicitRight=s.hand==='both'&&select?.value==='right'&&!select.querySelector('[value="both"]')
 const hand=implicitRight?s.hand:select?.value||s.hand
 if(to&&from>to){$('#from').focus();$('#from').setCustomValidity('Начало позже конца');$('#from').reportValidity();$('#from').setCustomValidity('');return}
 s.bpm=+$('#bpm').value
 if(!s.inCourse&&(hand!==s.hand||from!==s.from||to!==(s.to||s.item.pattern?.split(' ').length||null)))s.configure({hand,from,to})
 resume()
}
async function perform(act,v,el){
 switch(act){
  case 'close':dismiss();break
  case 'settings':showSettings();break
  case 'save':Object.assign(prefs,{level:+$('#level').value,names:$('#names').value,hints:$('#showhints').checked,bpm:+$('#bpm').value});persist();close();updateShell();break
  case 'midi':showMidi();break
  case 'soundRetry':
    if(!prefs.volume){prefs.volume=55;persist();audio.volume(.55)}
    resume();break
  case 'substitute':
    close()
    s.plan[s.index]={...s.plan[s.index],key:'read'}
    if(!s.inCourse&&s.plan.length===1)s.record.title=activity('read').name
    if(!s.block.ok&&!s.block.miss)s.record.blocks.pop()
    s.index--;handle(s.next());requestWake();break
  case 'connect':recent='';await midi.connect();if(popup==='midi')$('#midiBody').innerHTML=midiDetails();break
  case 'bluetooth':if(!midi.bluetooth())$('#monitor').textContent='Выбери инструмент через меню Bluetooth MIDI браузера.';break
  case 'pause':pause();break
  case 'resume':resume();break
  case 'exit':quit();break
  case 'finish':finish();break
  case 'tip':pause(false);modal('tip',s.item.name,`<p>${esc(s.item.help)}</p><p class="tiny">${mask(s.key)?'Подсказки отключены для этого задания.':'В режиме разбора тренажёр ждёт верного нажатия. При ошибке первая попытка остаётся в статистике.'}</p>${btn('resume','Продолжить','cta full')}`);break
  case 'playingSettings':pause(false);modal('setup','Упражнение',config(s));break
  case 'loop':s.loop=!s.loop;apply();toast(s.loop?'Повтор включён':'Повтор выключен');break
  case 'apply':apply();break
  case 'hint':prefs.hints=!prefs.hints;persist();renderPlayer();break
  case 'skip':stopSounds();handle(s.finishBlock(false));break
  case 'again':stopSounds();s.reset();s.halt();renderPlayer();if(s.silent)listen();break
  case 'listen':listen();break
  case 'metro':if(s.isPulse){pause(false);modal('setup','Темп и ритм',config(s));break}
   s.metro=!s.metro;s.nextClick=null;el.classList.toggle('on',s.metro);if(s.metro)audio.unlock();break
  case 'answer':handle(s.choose(+v,performance.now()));break
  case 'more':handle(s.more(performance.now()));break
 }
}
setInterval(()=>{
 if(!s||s.paused||preview!==null&&!s.silent)return
 const t=performance.now()
 if(s.key==='hold'&&s.pressAt!=null){
   const heldFor=Math.max(0,t-s.pressAt), expected=s.quarter*s.target.beats
   $('#feedback').textContent=(heldFor>=expected?'Отпусти':'Держи')+' · '+(heldFor/1000).toFixed(1)+' / '+(expected/1000).toFixed(1)+' с'
 }
 if(s.metro&&s.lastTime!=null){
  if(s.nextClick==null){s.nextClick=t;visualBeat=0}
  if(s.nextClick<t-100)s.nextClick=t
  if(s.nextClick<=t+65){
    const delay=Math.max(0,s.nextClick-t)
    audio.click(visualBeat++%(s.key==='triple'?3:4)===0,delay/1000)
    const el=$('#metro')
    if(el)setTimeout(()=>{el.classList.add('beat');setTimeout(()=>el.classList.remove('beat'),105)},delay)
    s.nextClick+=s.quarter
  }
 }
 handle(s.tick(t))
 if(!s)return
 refreshInfo(s)
 if(s.lastTime!=null&&Date.now()-lastSync>10000)checkpoint()
},25)


function leave(){
 if(s)checkpoint()
 s=null;stopSounds();close();releaseWake()
 document.body.classList.remove('playing')
}
function reset(){
 leave()
 midi.destroy()
 recent='';pedal=false;selectedInput='';previousMidi='idle'
 midi=createMidi({onInput:input,onStatus:statusChanged})
}
function activate(){
 audio.volume(prefs.volume/100)
 if(prefs.midi&&midi.getStatus().state==='idle')midi.connect()
}
return {
 run,leave,perform,reset,activate,checkpoint,modal,close,pause,
 status:()=>midi.getStatus(),get active(){return !!s},get popup(){return popup},
 hide(){stopSounds();if(s&&!s.paused)pause()},
}
}
