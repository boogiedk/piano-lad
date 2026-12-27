import {hero,logo,icon} from './art.js'
export function signInView(offline=false){
 return `<section class="entrance">
  <div class="welcome"><div class="brand">${logo}Лад</div><div class="pitchline">Фортепиано</div>
   <h1>Время играть</h1>${hero()}</div>
  <div class="loginSide"><form id="loginForm" autocomplete="on">
  <div class="micro">Твой профиль</div>
  <h2>Вход в Лад</h2>
  <p>Войди, чтобы продолжить занятие и сохранить результаты.</p>
  <label for="login">Логин</label><input id="login" name="login" autocapitalize="off" spellcheck="false" autocomplete="username" maxlength="64" required>
  <label for="password">Пароль</label><div class="pass"><input id="password" name="password" type="password" autocomplete="current-password" maxlength="256" required>
  <button type="button" class="iconbtn" data-act="reveal" aria-label="Показать пароль" aria-pressed="false">${icon('eye',20)}</button></div>
  <p id="loginError" role="alert">${offline?'Нет связи с приложением. Проверь, запущен ли Лад.':''}</p>
  <button class="cta full" type="submit">Войти ${icon('arrow',19)}</button>
  <details><summary>Как получить доступ?</summary><p>Профили создаёт владелец приложения. Для входа нужны выданные им логин и пароль.</p></details>
 </form></div></section>`
}
