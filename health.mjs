import { get } from 'node:http'
const req = get({hostname:'127.0.0.1',port:8790,path:'/',headers:{Host:new URL(process.env.LAD_ORIGIN).host}}, res => {
  let html = ''
  res.on('data',data=>{html+=data})
  res.on('end',()=>{process.exitCode = res.statusCode===200 && html.includes('bootstrap.js') ? 0 : 1})
})
req.setTimeout(4000,()=>req.destroy())
req.on('error',()=>{process.exitCode=1})
