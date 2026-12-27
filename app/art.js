const icons={
 bell:'M5 10a7 7 0 0 1 14 0c0 3 1 5 2 7H3c1-2 2-4 2-7M10 21h4',
 user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0',
 home:'M3 10 12 3 21 10V20H14V14H10V20H3Z',
 grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 book:'M12 6Q8 3 2 5V19Q8 17 12 20Q16 17 22 19V5Q16 3 12 6V20',
 bars:'M4 20V12M12 20V4M20 20V9',
 music:'M9 17V5L21 3V15M9 17a3.5 2.8 0 1 1-7 0 3.5 2.8 0 1 1 7 0M21 15a3.5 2.8 0 1 1-7 0 3.5 2.8 0 1 1 7 0',
 sliders:'M3 7H9M13 7H21M3 17H13M17 17H21M9 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
 piano:'M2 5H22V19H2zM7 5V13M10 5V13M16 5V13M19 5V13M6 19V13M11 19V13M15 19V13M19 19V13',
 cable:'M8 3v5M16 3v5M5 8h14v2a7 7 0 0 1-14 0ZM12 17v4',
 arrow:'M5 12h14M14 6l6 6-6 6',
 back:'M19 12H5M10 6l-6 6 6 6',
 right:'m9 6 6 6-6 6', close:'M6 6l12 12M6 18 18 6',
 play:'M7 4L20 12 7 20Z',pause:'M8 5v14M16 5v14',skip:'M5 5l11 7-11 7zM20 5V19',
 repeat:'M20 8A9 9 0 1 0 20 16M20 3v6h-6',
 check:'m4 12 5 5L20 6',
 clock:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18M12 7v5l4 2',
 ear:'M5 10a7 7 0 1 1 13 4c-2 2-3 2-4 5-1 4-7 3-7-1M9 10a3 3 0 1 1 5 2l-2 2',
 bolt:'M14 2 4 14h7l-1 8 10-12h-7Z',
 waves:'M3 9v6M7.5 6v12M12 2v20M16.5 6v12M21 9v6',
 treble:'M9 18c-6-4-1-8 3-11 3-2 3-6 0-5-4 1 0 11 1 15s-1 6-4 4M10 15a4 4 0 1 1 5 3',
 bass:'M5 19q13-6 9-12C12 3 5 4 5 9h2m12-2v.1M19 13v.1',
 stack:'M3 8l9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
 stairs:'M2 19h5v-5h5V9h5V4h5',
 pulse:'M2 12h5l3-8 4 16 3-8h5',
 target:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18M12 8a4 4 0 1 1 0 8 4 4 0 1 1 0-8',
 hand:'M7 13V6a1.5 1.5 0 1 1 3 0v5-7a1.5 1.5 0 1 1 3 0v7-6a1.5 1.5 0 1 1 3 0v6-3a1.5 1.5 0 1 1 3 0v7a7 7 0 0 1-12 5l-4-6q-1-4 4-1Z',
 hands:'M3 9v6q0 5 4 5t4-5V8M6 6v6M9 6v6M13 8v7q0 5 4 5t4-5V9M15 6v6M18 6v6',
 heart:'M12 21 3 12C-2 5 7 0 12 7c5-7 14-2 9 5Z',
 volume:'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8M19 5q7 7 0 14',
 metro:'M4 21 9 3h6l5 18ZM12 16l8-12M6 16h12',
 eye:'M2 12Q12-2 22 12 12 26 2 12ZM9 12a3 3 0 1 1 6 0 3 3 0 1 1-6 0',
 help:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18M9 9a3 3 0 1 1 5 2l-2 2v1M12 17v.1',
 star:'m12 2 2.7 6.7L22 9.5l-5.5 4.8 1.6 7.2-6.1-3.8-6.1 3.8 1.6-7.2L2 9.5l7.3-.8Z',
 download:'M12 3V16M7 11l5 5 5-5M4 17v4h16v-4',
 playList:'M3 5h16M3 11h10M3 17h7M16 14l6 4-6 4z',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',
 external:'M14 4h6v6M20 4 10 14M10 5H4v15h15v-6'
}
export function icon(name,size=22){
 return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${name==='play'?'currentColor':'none'}" stroke-width="${name==='pause'?4:1.9}" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.music}"/></svg>`
}
export const logo=`<svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true"><rect width="40" height="40" rx="13" fill="#152e31"/><g transform="skewX(-11)" fill="#d2ff90"><rect x="12" y="13" width="6" height="19" rx="2"/><rect x="21" y="7" width="6" height="23" rx="2"/><rect x="30" y="11" width="6" height="16" rx="2"/></g></svg>`
const spark=(x,y,n=1,c='#fff')=>`<path fill="${c}" transform="translate(${x} ${y})scale(${n})" d="M0-15Q1 0 14 0Q1 1 0 15Q-1 1-14 0Q-1-1 0-15"/>`
export function hero(){
 const keys=Array.from({length:15},(_,i)=>`<g transform="translate(${i*31.8} 0)"><rect y="11" width="30.3" height="126" rx="4" fill="#9bb6b0"/><rect width="30.3" height="126" rx="4" fill="#fffdf3"/></g>`).join('')
 const black=[1,2,4,5,6,8,9,11,12,13].map(i=>`<g transform="translate(${i*31.8-10} -8)"><rect y="3" width="20" height="81" rx="3" fill="#092024"/><rect width="20" height="75" rx="3" fill="#2f494b"/><path d="M3 4v66h13" stroke="#69807d" fill="none" stroke-width="1.5"/></g>`).join('')
 return `<svg class="art" viewBox="0 0 500 350" aria-hidden="true"><defs><linearGradient id="sun" x2="0" y2="1"><stop stop-color="#f8c785"/><stop offset="1" stop-color="#fa8667"/></linearGradient></defs>
 <circle cx="349" cy="146" r="118" fill="url(#sun)"/>
 <g fill="none" stroke="#acddb7" opacity=".58" stroke-width="1.1">${Array.from({length:5},(_,i)=>`<path d="M-10 ${95+i*15}C155 ${260+i*10} 302 ${-60+i*15} 570 ${109+i*15}"/>`).join('')}</g>
 <path d="M242 370C82 272 154 131 293 164C391 187 489 191 533 121V380" fill="#acd2ff"/>
 <path d="M164 338C113 192 306 292 303 173S534 97 517 234V362" fill="#c6ef99"/>
 <g transform="translate(101 279)rotate(-23)skewX(8)"><rect x="-14" y="-26" rx="10" width="510" height="174" fill="#0c2022"/>${keys}${black}</g>
 ${spark(142,111,1.3,'#daffab')}${spark(219,59,.8)}${spark(390,113,.65)}${spark(73,235)}${spark(423,302,1.1,'#132f31')}
 <g transform="translate(267 108)rotate(10)" fill="#132f31"><ellipse rx="15" ry="10" transform="rotate(-24)"/><path d="M10 0v-59q16 12 30 16L39-25Q21-33 15-37V0Z"/></g></svg>`
}
export function cover(i){
  i=i%11
  const bg=['#ffc999','#b0d7fe','#d1ef97','#dabee9','#ffab93','#85cfba','#f7de8c','#9dc1f2','#e1b4ae','#b4dfcf','#ffdfa0'][i]
  const ink=['#d95d40','#2f6186','#46665c','#62437c','#a9452c','#215554','#ae732e','#3d5696','#753a50','#31544b','#995331'][i]
  return `<svg class="cover" viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" fill="${bg}"/><circle cx="${28+(i*19)%49}" cy="32" r="20" fill="#fffae5"/>${[0,1,2,3].map(j=>`<path d="M-10 ${48+j*16} Q${10+8*i} ${(j+i)%2?114:8} 115 ${30+j*16}V120H-10Z" fill="${ink}" opacity="${.38+ j*.2}"/>`).join('')}${spark(74,17,.6)}${spark(25,75,.8)}</svg>`
}
