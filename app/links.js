import {exercisePath,filters,sections,playlistPath,topicPath,lessonPath} from './routes.js'
// У ссылок есть обычный href для закладок, новой вкладки и системного меню.
export const esc=s=>String(s??'').replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
export function routeLink(path,act,body,cls='',attrs=''){
 return `<a href="${esc(path)}" data-route data-act="${esc(act)}" class="${cls}" ${attrs}>${body}</a>`
}

export function nav(act,body,cls='',attrs=''){
 const [action,value,limit]=act.split(':')
 let path
 switch(action){
  case 'page':path=sections[value];break
  case 'home':path='/';break
  case 'filter':path=filters[value];break
  case 'courseCatalog':path=filters.courses;break
  case 'lesson':path=topicPath(+value);break
  case 'pathDay':path=lessonPath(+value);break
  case 'single':case 'part':path=exercisePath(value,+limit||0);break
  case 'tab':path=value==='fav'?playlistPath:sections.pieces;break
  default:throw Error('Unknown link')
 }
 return routeLink(path,act,body,cls,attrs)
}
