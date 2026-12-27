export function dayKey(date){
 const d=new Date(date)
 return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate()
}
export function week(rows,now=new Date()){
  return Array.from({length:7},(_,i)=>{
    const date=new Date(now)
    date.setDate(now.getDate()-6+i)
    const entries=rows.filter(r=>dayKey(r.at)===dayKey(date))
    return {name:['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][date.getDay()],date,seconds:entries.reduce((s,r)=>s+r.duration,0),count:entries.length}
  })
}
