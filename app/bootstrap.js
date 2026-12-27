// Оболочка остаётся рабочей даже при недоступности модулей приложения.
function startupFailure(){
 const root=document.querySelector('#root')
 root.innerHTML='<section class="paper recovery"><h1>Не удалось открыть Лад</h1><p>Проверь подключение к серверу и попробуй снова.</p><button class="cta" type="button">Загрузить ещё раз</button></section>'
 root.querySelector('button').onclick=()=>location.reload()
 fetch('/api/diagnostics',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({event:'client_error',area:'bootstrap',code:'asset_failed'})}).catch(()=>{})
}
import('./app.js').catch(startupFailure)
