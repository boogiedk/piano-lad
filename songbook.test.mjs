import test from 'node:test'
import assert from 'node:assert/strict'
import {songbook} from './app/songbook.js'
import {activity,generate,pieces,study} from './app/material.js'

test('Библиотека мелодий доступна по отдельным стабильным идентификаторам',()=>{
  assert.ok(songbook.length>=5)
  assert.equal(new Set(pieces.map(piece=>piece.id)).size,pieces.length)
  assert.equal(activity('piece0').name,'Тёплый свет')
  assert.equal(activity('piece10').name,'У тихой пристани')
  for(const piece of songbook){
    assert.match(piece.id,/^piece-[a-z-]+$/)
    assert.equal(activity(piece.id),piece)
    assert.equal(piece.bars,piece.scoreBars.length)
    assert.ok(piece.source.length>0)
    assert.equal(typeof piece.song,'boolean')
    assert.equal(piece.meter.unit,4)
    assert.ok([2,3,4].includes(piece.meter.beats))
    for(const bar of piece.scoreBars){
      assert.equal(bar.reduce((total,note)=>total+note.beats,0),piece.meter.beats)
      for(const note of bar){
        assert.ok([.5,1,1.5,2,3,4].includes(note.beats))
        assert.ok(Number.isInteger(note.pitch)&&note.pitch>=59&&note.pitch<=79)
      }
    }
  }
})

test('Выбранные такты сохраняют длины, слоги и нумерацию при игре любой рукой',()=>{
  for(const piece of songbook){
    const right=study(piece,'right')
    const left=study(piece,'left')
    assert.deepEqual(study(piece,'both'),right)
    assert.deepEqual(left.map(event=>({...event,notes:[event.notes[0]+12]})),right)
    assert.deepEqual(generate(piece.id,{from:2,to:3}),right.filter(event=>event.bar>=2&&event.bar<=3))
    assert.deepEqual(generate(piece.id,{from:piece.bars,to:piece.bars,hand:'left'}),left.filter(event=>event.bar===piece.bars))
  }
})

test('Подписи соединяют слоги в слова и остаются на нотах своих строк',()=>{
  const lyrics=id=>study(activity(id)).filter(event=>event.lyric)
  const lineText=(events,line)=>events.filter(event=>event.line===line).map(event=>event.lyric).join(' ').replaceAll('- ','')
  for(const piece of songbook){
    const words=lyrics(piece.id)
    assert.equal(piece.hasLyrics,words.length>0)
    let previousLine=0
    for(const event of words){
      assert.ok(event.line===previousLine||event.line===previousLine+1)
      assert.equal(event.notes.length,1)
      previousLine=event.line
    }
  }
  assert.equal(lineText(lyrics('piece-bereza'),1),'Во поле берёза стояла,')
  assert.equal(lineText(lyrics('piece-dub'),1),'Ай на горе дуб, дуб,')
  assert.equal(study(activity('piece-dub')).find(event=>event.bar===2&&event.notes[0]===70).lyric,undefined)
  assert.equal(lineText(lyrics('piece-polly'),2),'Polly, put the kettle on,')
  const twinkle=study(activity('piece-twinkle'))
  assert.ok(twinkle.every(event=>event.lyric))
  assert.equal(lineText(twinkle,1),'Звёздочка, гори, гори,')
  assert.equal(lineText(twinkle,6),'Над рекою до зари.')
})
