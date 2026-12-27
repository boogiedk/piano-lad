import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { Session } from './app/play.js'
import { MAX_BODY_BYTES, MAX_PREFS_BYTES, tokenDigest } from './security.mjs'
import { startServer } from './server.mjs'
import { addUser } from './users.mjs'

const exec = promisify(execFile)
const firstPassword = 'temporary-fixture-player-one'
const secondPassword = 'temporary-fixture-player-two'

function directRequest(origin, path, headers) {
  const url = new URL(origin)
  return new Promise((resolve, reject) => {
    const req = request({ hostname: url.hostname, port: url.port, path, headers }, (res) => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    })
    req.on('error', reject)
    req.end()
  })
}

async function scratch(t, cleanup) {
  const directory = await mkdtemp(join(tmpdir(), 'lad-studio-test-'))
  t.after(async () => {
    try {
      await cleanup()
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 3 })
    }
  })
  return directory
}

function client(instance) {
  return async (path, { cookie, method = 'GET', body, origin = instance.origin, headers = {} } = {}) => {
    const supplied = method === 'POST' && origin !== null ? { Origin: origin } : {}
    if (cookie) supplied.Cookie = cookie
    if (body !== undefined) supplied['Content-Type'] = 'application/json'
    return fetch(instance.origin + path, {
      method,
      headers: { ...supplied, ...headers },
      body: body === undefined || typeof body === 'string' ? body : JSON.stringify(body),
    })
  }
}

async function signIn(api, login, password, cookie) {
  const response = await api('/api/login', { method: 'POST', body: { login, password }, cookie })
  assert.equal(response.status, 200)
  const attributes = response.headers.get('set-cookie')
  assert.equal(/HttpOnly; SameSite=Strict/.test(attributes), true)
  assert.equal(attributes.includes('Path=/api'), true)
  assert.equal(attributes.includes('Domain='), false)
  const state = await response.json()
  const sessionCookie = attributes.split(';')[0]
  return { state, cookie: sessionCookie }
}

async function save(api, cookie, body, origin) {
  return api('/api/save', { method: 'POST', cookie, body, origin })
}

test('Локальный сервер, учётные записи, SQLite и защита запросов', async (t) => {
  let instance
  const dataDir = await scratch(t, () => instance?.close())
  const firstUser = await addUser({ dataDir, login: 'player-one', password: firstPassword })
  const secondUser = await addUser({ dataDir, login: 'player-two', password: secondPassword })
  instance = await startServer({ dataDir, port: 0 })
  let api = client(instance)
  let first
  let second
  let snapshot

  await t.test('Статика из app, проверка Host, выдача данных только после входа', async () => {
    assert.equal(new URL(instance.origin).hostname, '127.0.0.1')
    const home = await api('/')
    assert.equal(home.status, 200)
    assert.match(await home.text(), /<!doctype html>/i)
    assert.equal(home.headers.get('cache-control'), 'no-store')
    assert.match(home.headers.get('content-security-policy'), /worker-src 'none'/)
    assert.equal((await api('/app.js')).status, 200)
    assert.equal((await api('/sw.js')).status, 404)
    assert.equal((await api('/server.mjs')).status, 404)
    assert.equal((await api('/api/register', { method: 'POST', body: {} })).status, 404)
    assert.equal(await directRequest(instance.origin, '/%2e%2e/%2e%2e/private/lad-player-one.txt'), 404)
    assert.equal(await directRequest(instance.origin, '/', { Host: 'foreign.example' }), 403)
    assert.equal((await api('/api/state')).status, 401)
    assert.equal((await api('/api/state', { cookie: 'lad_studio=' + 'A'.repeat(43) })).status, 401)
    assert.equal((await save(api, undefined, { userId: firstUser.id, prefs: {} })).status, 401)
  })

  await t.test('Ошибки логина одинаковы, повторные попытки ограничены', async () => {
    const attempt = (login) => api('/api/login', { method: 'POST', body: { login, password: 'wrong-password-fixture' } })
    const incorrect = await attempt('player-one')
    const unknown = await attempt('does-not-exist')
    assert.equal(incorrect.status, 401)
    assert.equal(unknown.status, 401)
    assert.deepEqual(await incorrect.json(), await unknown.json())
    for (let count = 0; count < 5; count++) {
      assert.equal((await attempt('does-not-exist')).status, 401)
    }
    const limited = await attempt('does-not-exist')
    assert.equal(limited.status, 429)
    assert.equal(Number(limited.headers.get('retry-after')) > 0, true)
    first = await signIn(api, 'Player-One', firstPassword)
    second = await signIn(api, 'player-two', secondPassword)
    assert.deepEqual(first.state, { user: firstUser, sessions: [], prefs: {} })
    assert.deepEqual(second.state, { user: secondUser, sessions: [], prefs: {} })
  })

  await t.test('Раздельные профили, Origin, отсутствие CORS и максимальный updated', async () => {
    const training = new Session([{ key: 'warm' }], 0, [], 'Пробный урок')
    snapshot = training.checkpoint()
    const prefs = { duration: 10, bigger: { mode: 'old', show: true } }
    const payload = { userId: firstUser.id, session: snapshot, prefs }
    assert.equal((await save(api, second.cookie, payload)).status, 403)
    assert.equal((await save(api, first.cookie, payload, 'http://127.0.0.1:8081')).status, 403)
    assert.equal((await save(api, first.cookie, payload, null)).status, 403)
    assert.equal((await save(api, first.cookie, payload, 'null')).status, 403)
    assert.equal((await api('/api/state', {
      cookie: first.cookie, headers: { 'Sec-Fetch-Site': 'same-site' },
    })).status, 403)
    const preflight = await api('/api/save', {
      method: 'OPTIONS',
      headers: { Origin: 'https://other.example', 'Access-Control-Request-Method': 'POST' },
    })
    assert.equal(preflight.status, 403)
    assert.equal(preflight.headers.has('access-control-allow-origin'), false)

    assert.equal((await save(api, first.cookie, payload)).status, 200)
    const alternate = { ...snapshot, duration: 60, updated: snapshot.updated + 1, newField: true }
    const last = { ...alternate, duration: 70, updated: snapshot.updated + 2 }
    const results = await Promise.all([last, alternate, last].map((session) =>
      save(api, first.cookie, { userId: firstUser.id, session })))
    assert.deepEqual(results.map((result) => result.status), [200, 200, 200])
    assert.equal((await save(api, first.cookie, {
      userId: firstUser.id, prefs: { hints: false, bigger: { color: 'green' } },
    })).status, 200)
    assert.equal((await save(api, second.cookie, {
      userId: secondUser.id, session: { ...snapshot, title: 'Второй ученик' },
    })).status, 200)

    const firstSaved = await api('/api/state', { cookie: first.cookie })
    assert.equal(firstSaved.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await firstSaved.json(), {
      user: firstUser,
      sessions: [last],
      prefs: { duration: 10, hints: false, bigger: { color: 'green' } },
    })
    const secondSaved = await api('/api/state', { cookie: second.cookie })
    assert.deepEqual(await secondSaved.json(), {
      user: secondUser, sessions: [{ ...snapshot, title: 'Второй ученик' }], prefs: {},
    })
  })

  await t.test('Ограничения JSON и атомарность сохранения', async () => {
    const payload = { userId: firstUser.id, session: { ...snapshot, updated: -1 } }
    assert.equal((await save(api, first.cookie, payload)).status, 400)
    const poison = `{"userId":"${firstUser.id}","prefs":{"nested":{"__proto__":{"bad":true}}}}`
    assert.equal((await save(api, first.cookie, poison)).status, 400)
    assert.equal((await save(api, first.cookie, '{')).status, 400)
    assert.equal((await save(api, first.cookie, 'a'.repeat(MAX_BODY_BYTES + 1))).status, 413)
    assert.equal((await api('/api/save', {
      method: 'POST', cookie: first.cookie, body: {}, headers: { 'Content-Type': 'text/plain' },
    })).status, 415)
    const part = 'x'.repeat(Math.floor(MAX_PREFS_BYTES / 2))
    assert.equal((await save(api, first.cookie, { userId: firstUser.id, prefs: { part } })).status, 200)
    assert.equal((await save(api, first.cookie, {
      userId: firstUser.id,
      session: { ...snapshot, updated: snapshot.updated + 100, duration: 100 },
      prefs: { overflow: part },
    })).status, 413)
    const state = await (await api('/api/state', { cookie: first.cookie })).json()
    assert.equal(state.sessions[0].duration, 70)
    assert.equal(Object.hasOwn(state.prefs, 'overflow'), false)
  })

  await t.test('Отзыв, смена профиля, срок сессии и сохранение после перезапуска', async () => {
    const switched = await signIn(api, 'player-two', secondPassword, first.cookie)
    assert.equal(switched.state.user.id, secondUser.id)
    assert.equal((await api('/api/state', { cookie: first.cookie })).status, 401)
    assert.equal((await save(api, switched.cookie, { userId: firstUser.id, prefs: {} })).status, 403)
    const loggedOut = await api('/api/logout', { method: 'POST', cookie: switched.cookie })
    assert.deepEqual(await loggedOut.json(), { ok: true })
    assert.equal(loggedOut.headers.get('set-cookie').includes('Max-Age=0'), true)
    assert.equal((await api('/api/state', { cookie: switched.cookie })).status, 401)

    const database = new DatabaseSync(join(dataDir, 'lad.sqlite'))
    try {
      const digest = tokenDigest(second.cookie.slice(second.cookie.indexOf('=') + 1))
      const stored = database.prepare('SELECT token_digest FROM auth_sessions WHERE user_id = ?').get(secondUser.id)
      assert.equal(stored.token_digest === digest, true)
      database.prepare('UPDATE auth_sessions SET expires_at = 0 WHERE user_id = ?').run(secondUser.id)
    } finally {
      database.close()
    }
    assert.equal((await api('/api/state', { cookie: second.cookie })).status, 401)
    await instance.close()
    instance = await startServer({ dataDir, port: 0 })
    api = client(instance)
    const afterRestart = await signIn(api, 'player-one', firstPassword)
    assert.equal(afterRestart.state.user.id, firstUser.id)
    assert.equal(afterRestart.state.sessions[0].duration, 70)
    assert.equal(afterRestart.state.prefs.hints, false)
  })
})

test('CLI пишет пароль в закрытый файл только при создании учётной записи', async (t) => {
  let instance
  const sandbox = await scratch(t, () => instance?.close())
  const studio = join(sandbox, 'studio')
  const dataDir = join(sandbox, 'db')
  await mkdir(studio)
  await Promise.all(['users.mjs', 'db.mjs', 'security.mjs'].map((name) =>
    copyFile(new URL(name, import.meta.url), join(studio, name))))
  const cli = (login) => exec(process.execPath, [join(studio, 'users.mjs'), 'add', login, '--generate'], {
    cwd: sandbox,
    env: { ...process.env, LAD_DATA_DIR: dataDir },
    windowsHide: true,
  })

  const result = await cli('cli-fixture')
  const filename = join(dataDir, 'private', 'lad-cli-fixture.txt')
  const password = (await readFile(filename, 'utf8')).trim()
  assert.equal(/^[A-Za-z0-9_-]{32}$/.test(password), true)
  assert.equal(result.stdout.includes(filename), true)
  assert.equal(result.stdout.includes(password) || result.stderr.includes(password), false)
  if (process.platform !== 'win32') assert.equal((await stat(filename)).mode & 0o777, 0o600)
  await assert.rejects(cli('cli-fixture'), { code: 1 })
  assert.equal((await readFile(filename, 'utf8')).trim() === password, true)
  const occupied = join(dataDir, 'private', 'lad-occupied-fixture.txt')
  await writeFile(occupied, 'Контроль существующего файла')
  await assert.rejects(cli('occupied-fixture'), { code: 1 })
  assert.equal(await readFile(occupied, 'utf8'), 'Контроль существующего файла')

  const database = new DatabaseSync(join(dataDir, 'lad.sqlite'), { readOnly: true })
  try {
    const account = database.prepare('SELECT login, password_hash FROM users').all()
    assert.deepEqual(account.map((row) => row.login), ['cli-fixture'])
    assert.equal(account[0].password_hash.includes(password), false)
    assert.equal(/^scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(account[0].password_hash), true)
  } finally {
    database.close()
  }
  instance = await startServer({ dataDir, port: 0 })
  assert.equal((await signIn(client(instance), 'cli-fixture', password)).state.user.login, 'cli-fixture')
})

test('CLI читает пароль из канала и сохраняет только хеш', async (t) => {
  let instance
  const dataDir = await scratch(t, () => instance?.close())
  const password = ' ' + randomBytes(24).toString('base64url') + ' ё '
  const cli = (login, flags, input) => new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [fileURLToPath(new URL('./users.mjs', import.meta.url)), 'add', login, ...flags], {
      env: { ...process.env, LAD_DATA_DIR: dataDir },
      windowsHide: true,
    }, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') reject(error)
      else resolve({ code: error?.code ?? 0, stdout, stderr })
    })
    child.stdin.on('error', reject)
    child.stdin.end(input)
  })

  const missingTerminal = await cli('missing-terminal', [], '')
  assert.equal(missingTerminal.code, 1)
  assert.match(missingTerminal.stderr, /нужен терминал/)
  const multipleLines = await cli('multiple-lines', ['--password-stdin'], password + '\n' + password + '\n')
  assert.equal(multipleLines.code, 1)
  assert.match(multipleLines.stderr, /одной строкой/)
  assert.equal(multipleLines.stderr.includes(password) || multipleLines.stdout.includes(password), false)
  assert.deepEqual(await readdir(dataDir), [])

  const created = await cli('stdin-fixture', ['--password-stdin'], password + '\r\n')
  assert.equal(created.code, 0)
  assert.match(created.stdout, /Учётная запись создана/)
  assert.equal(created.stderr.includes(password) || created.stdout.includes(password), false)
  const duplicate = await cli('stdin-fixture', ['--password-stdin'], password)
  assert.equal(duplicate.code, 1)
  assert.match(duplicate.stderr, /Такой логин уже есть/)
  assert.deepEqual(await readdir(dataDir), ['lad.sqlite'])
  assert.equal((await readFile(join(dataDir, 'lad.sqlite'))).includes(Buffer.from(password)), false)
  instance = await startServer({ dataDir, port: 0 })
  assert.equal((await signIn(client(instance), 'stdin-fixture', password)).state.user.login, 'stdin-fixture')
})
