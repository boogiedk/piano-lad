import {cards,progress} from './app/pathUI.js'
import {weeks} from './app/pathData.js'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

export function lessonGuide(){
  const out=['<!-- STATUS: DONE -->','# Задания за пианино','',
    'Открой «Практика» → «Курсы» → «Первые шаги за пианино». Можно начать с любого занятия и отдельно открыть нужный шаг. Начальный темп можно изменить в настройках. Если приходится суетиться, замедлись.','',
    '[Общий план и цель каждого занятия](course.md) · [Почему программа устроена так](research.md)','']
  for(const card of cards){
    const w=weeks[card.week]
    if(card.day===0)out.push(`## Раздел ${card.week+1}. ${w.name}`,'',w.goal+' Начальный темп — '+w.tempo+' уд/мин.','')
    out.push(`### ${card.id+1}. ${card.name}`,'',card.intro,'',
      '| Шаг | Что открыть | Что сделать |','| --- | --- | --- |')
    for(const step of progress(card.id,[]).steps){
      const quiet=step.independent?' · без подсветки':''
      out.push(`| ${step.slot+1}. ${step.stage} | **${step.tech}** · ${step.label}${quiet} | ${step.cue} |`)
    }
    out.push('',`**Проверь себя.** ${card.question}`,'')
  }
  return out.join('\n')
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  writeFileSync(new URL('./docs/lessons.md',import.meta.url),lessonGuide())
