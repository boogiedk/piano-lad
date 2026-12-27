import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { Session } from '../app/play.js'

// Запускается только для одноразового проекта Compose в GitHub Actions.
assert.equal(process.env.GITHUB_ACTIONS, 'true')
const compose = (args, input) => execFileSync('docker', ['compose', ...args], { input, encoding: 'utf8' }).trim()
const origin = 'http://127.0.0.1:8790'
const login = 'test-player'
const password = randomBytes(32).toString('hex')
const post = (path, body, cookie) => fetch(origin + path, {
  method: 'POST',
  headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify(body),
})

assert.equal(compose(['exec', '-T', 'lad', 'id', '-u']), '10001')
assert.equal((await fetch(origin + '/api/state')).status, 401)
assert.equal((await fetch(origin + '/data/lad.sqlite')).status, 404)
assert.equal((await fetch(origin + '/server.mjs')).status, 404)
assert.match(await (await fetch(origin + '/practice/exercises/warm')).text(), /bootstrap\.js/)
compose(['exec', '-T', 'lad', 'node', 'users.mjs', 'add', login, '--password-stdin'], password + '\n')
const response = await post('/api/login', { login, password })
assert.equal(response.status, 200)
const setCookie = response.headers.get('set-cookie')
assert.match(setCookie, /HttpOnly; SameSite=Strict/)
assert.doesNotMatch(setCookie, /; Secure/)
const cookie = setCookie.split(';')[0]
const { user, sessions } = await response.json()
assert.equal(user.login, login)
assert.equal(sessions.length, 0)
const session = new Session([{ key: 'warm' }], 0, [], 'Разминка').checkpoint()
assert.equal((await post('/api/save', { userId: user.id, session, prefs: { duration: 10 } }, cookie)).status, 200)
const original = compose(['ps', '-q', 'lad'])
compose(['up', '-d', '--force-recreate', '--wait', '--wait-timeout', '90'])
assert.notEqual(compose(['ps', '-q', 'lad']), original)
const saved = await fetch(origin + '/api/state', { headers: { Cookie: cookie } })
assert.equal(saved.status, 200)
const state = await saved.json()
assert.equal(state.prefs.duration, 10)
assert.equal(state.sessions[0].id, session.id)
console.log('Профиль, настройки и занятие сохранились в новом контейнере.')
