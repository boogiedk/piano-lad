// URL и их допустимые параметры одинаковы в Node и в браузере.
// Публичные идентификаторы тем и пьес не зависят от редакции заголовка.
import {activities,pieces,times} from './material.js'
import {weeks} from './pathData.js'
import {topics} from './theoryData.js'

const pages=new Map()
function register(path,view,title,params={}){
 if(pages.has(path))throw new Error('Duplicate route')
 pages.set(path,Object.freeze({path,view,title,...params}))
 return path
}
export const sections={
 home:register('/','home','Главная'),
 library:register('/practice','library','Практика',{filter:'all'}),
 course:register('/theory','course','Теория'),
 pieces:register('/pieces','pieces','Пьесы'),
 stats:register('/progress','stats','Прогресс'),
 profile:register('/profile','profile','Профиль'),
 syllabus:register('/courses/beginner','syllabus','Первые шаги за пианино'),
 login:register('/login','login','Вход'),
}
export const filters={
 all:sections.library,
 drill:register('/practice/exercises','library','Упражнения',{filter:'drill'}),
 game:register('/practice/games','library','Игры',{filter:'game'}),
 test:register('/practice/tests','library','Тесты',{filter:'test'}),
 courses:register('/practice/courses','library','Курсы',{filter:'courses'}),
}
export const playlistPath=register('/pieces/playlist','pieces','Мой плейлист',{favs:true})
const topicNames=['posture','middle-c','octaves','treble-clef','steps','pulse','note-values',
 'bass-clef','rests','three-four','grand-staff','bass','accidentals','c-major','intervals',
 'triads','articulation','dynamics','practice','sight-reading']
const pieceNames=['teplyi-svet','fonari','dva-berega','po-krysham','nochnaya-liniya',
 'severnyi-sad','techenie','chasy-na-ploshchadi','posle-dozhdya','pismo-iz-maya','u-tihoi-pristani']
export const topicPath=i=>'/theory/'+topicNames[i]
export const lessonPath=i=>sections.syllabus+'/lessons/'+(i+1)
export const resultPath=at=>'/progress/session/'+at
export const quickPath=minutes=>'/practice/quick/'+minutes
const paths=new Map()
export const exercisePath=(key,seconds=0)=>paths.get(key)+(seconds?'/'+seconds/60+'-min':'')
for(const [i,t] of topics.entries()){
 const path=register(topicPath(i),'topic',t.title,{topic:i})
 register(path+'/practice','play',t.title,{mode:'topic',topic:i,parent:path})
}
for(const [i,{name}] of weeks.flatMap(w=>w.days).entries()){
 const path=register(lessonPath(i),'path','Занятие '+(i+1)+' · '+name,{day:i})
 const play=(tail,slot,whole=false)=>register(path+tail,'play',name,{mode:'course',day:i,parent:path,slot,whole})
 play('/play');play('/repeat',undefined,true)
 for(let slot=0;slot<6;slot++)play('/steps/'+(slot+1),slot)
}
for(const a of [...activities,...pieces]){
 const parent=a.type==='piece'?sections.pieces:filters[a.type]
 const slug=a.type==='piece'?(pieceNames[Number(a.id.slice(5))]??a.id):a.id
 paths.set(a.id,register(parent+'/'+slug,'play',a.name,{mode:'single',key:a.id,parent}))
}
for(const minutes of times)register(quickPath(minutes),'play','Практика · '+minutes+' мин',{mode:'quick',minutes,parent:'/'})
for(const parent of [sections.pieces,playlistPath]){
 const favs=parent===playlistPath
 register(parent+'/play','play',favs?'Мой плейлист':'Все пьесы',{mode:'sequence',favs,parent})
}
export function resolveRoute(input){
 if(typeof input!=='string'||!/^\/[a-z0-9/-]*$/.test(input)||input.includes('//'))return null
 const path=input.length>1?input.replace(/\/$/,''):input
 if(pages.has(path))return pages.get(path)
 const result=path.match(/^\/progress\/session\/([1-9]\d{12})$/)
 if(result)return {path,view:'result',at:Number(result[1]),title:'Результаты занятия'}
 const timed=path.match(/^(.*)\/([1-9]|[12]\d|30)-min$/)
 const base=timed&&pages.get(timed[1])
 if(base?.mode==='single')return {...base,path,seconds:+timed[2]*60}
 return null
}
export const isAppPath=path=>!!resolveRoute(path)
export function safeNext(value){
 const dest=resolveRoute(value)
 return dest&&dest.view!=='login'?dest.path:'/'
}
export const loginPath=path=>safeNext(path)==='/'?'/login':'/login?next='+encodeURIComponent(safeNext(path))
