// В журнал могут попасть только известное имя модуля, номер строки и класс ошибки.
const modules=new Set([
 'app','api','art','audio','bootstrap','course','dates','diagnostics','illustrations',
 'links','material','midi','navigation','notifications','pathData','pathUI','play',
 'playerController','playerView','routes','score','screens','signin','storage',
 'theory','theoryData','views'
])
const types=new Set(['Error','RangeError','TypeError','ReferenceError','SyntaxError','SecurityError',
 'AbortError','NotAllowedError','NotSupportedError','InvalidStateError','NetworkError','TimeoutError'])
export function validLocation(source,line){
 return modules.has(source)&&Number.isInteger(line)&&line>0&&line<=100000
}
export const validType=name=>types.has(name)
export function faultDetails(error){
 const fields={}
 if(validType(error?.name))fields.errorType=error.name
 if(typeof error?.stack==='string'){
  for(const frame of error.stack.slice(0,2000).split('\n')){
   const place=frame.match(/(?:^|[@ (\t])https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/([a-zA-Z]+)\.js:(\d+):\d+\)?$/)
   if(!place||!validLocation(place[1],+place[2]))continue
   fields.source=place[1];fields.line=+place[2]
   break
  }
 }
 return fields
}
