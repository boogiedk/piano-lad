import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {mergePreferences} from './db.mjs'
import {validateSave} from './security.mjs'
import {lessonGuide} from './lessonGuide.mjs'
import {hints,hintMask,lessonScope,saveHints,lyrics} from './app/coaching.js'
import {keyboard,sections} from './app/score.js'
import {pieces,study,generate} from './app/material.js'
import {prefs} from './app/storage.js'

test('Пошаговое описание соответствует заданиям в приложении',()=>{
  const text=readFileSync(new URL('./docs/lessons.md',import.meta.url),'utf8').replaceAll('\r','')
  assert.equal(lessonGuide(),text)
  assert.equal(text.match(/^\| [1-6]\. /gm).length,240)
  assert.doesNotMatch(text,/undefined|NaN/)
})

test('У каждого занятия свои подсказки, самостоятельный шаг не выдаёт цель',t=>{
  const saved=structuredClone(prefs)
  t.after(()=>Object.assign(prefs,saved))
  const day=lessonScope(2)
  assert.equal(hintMask(day),127)
  const inputs=[1,2,4,8,16,32,64].map(bit=>({dataset:{hint:bit},checked:[2,4,32].includes(bit)}))
  saveHints(day,inputs)
  assert.equal(hints(day).names,'latin')
  assert.equal(hints(day).target,true)
  assert.equal(hints(day).fingers,false)
  assert.equal(hints(lessonScope(1)).names,'both')
  assert.equal(hints(lessonScope(1)).fingers,true)
  const exam=hints({...day,index:0,plan:[{independent:true}]})
  assert.equal(exam.target,false)
  assert.equal(exam.names,null)
  assert.equal(exam.pressed,true)
  assert.doesNotMatch(keyboard(60,72,'both',false,false),/<span>|shortcut/)
  assert.match(keyboard(60,72,'latin',true,true),/C4/)
  assert.deepEqual(mergePreferences({lessonHints:{0:7}},{lessonHints:{1:32,2:0,3:500,40:1}}).lessonHints,{0:7,1:32,2:0})
})

test('Плейлист принимает новые песни и отклоняет посторонние ссылки',()=>{
  const keys=new Set(pieces.map(p=>p.id))
  const validate=queue=>validateSave({userId:'profile',prefs:{queue},previousQueue:[]},keys)
  assert.doesNotThrow(()=>validate([...keys]))
  assert.throws(()=>validate(['piece-removed']))
  assert.throws(()=>validate(['piece1',{}]))
})

test('Выбранные такты новой песни и выделенный слог совпадают с партитурой',()=>{
  const songs=pieces.filter(p=>p.hasLyrics)
  assert.ok(songs.length)
  for(const p of songs){
    const events=study(p)
    assert.equal(sections(events,p.meter.beats).length,p.bars)
    for(let i=1;i<=p.bars;i++)assert.deepEqual(generate(p.id,{from:i,to:i}),events.filter(e=>e.bar===i))
    const index=events.findIndex(e=>e.lyric)
    assert.ok(lyrics(events,index).includes('<mark>'+events[index].lyric+'</mark>'))
    assert.doesNotMatch(lyrics(events,-1,true),/<mark>/)
  }
  assert.equal(lyrics([{line:1,lyric:'<i>'}],0),'<div><mark>&lt;i&gt;</mark></div>')
})
