import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { createLogger, requestIdPattern } from './logger.mjs'
import { startServer } from './server.mjs'
import { addUser } from './users.mjs'

async function scratch(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'lad-platform-test-'))
  const servers = []
  t.after(async () => {
    try {
      await Promise.all(servers.map((instance) => instance.close()))
    } finally {
      await rm(dataDir, { recursive: true, force: true, maxRetries: 3 })
    }
  })
  return {
    dataDir,
    async start(options) {
      const instance = await startServer({ port: 0, dataDir, ...options })
      servers.push(instance)
      return instance
    },
  }
}

async function call(instance, path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const response = await fetch(instance.origin + path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...(method === 'POST' ? { Origin: instance.origin, 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
  })
  const id = response.headers.get('x-request-id')
  assert.match(id ?? '', requestIdPattern)
  return { response, id }
}

function direct(instance, path, headers) {
  const url = new URL(instance.origin)
  return new Promise((resolve, reject) => {
    const req = request({ hostname: url.hostname, port: url.port, path, headers }, (res) => {
      res.resume()
      res.once('end', () => resolve(res))
    })
    req.once('error', reject)
    req.end()
  })
}

function invalidHttp(instance) {
  const { port, hostname } = new URL(instance.origin)
  return new Promise((resolve, reject) => {
    const socket = createConnection({ port: Number(port), host: hostname })
    const chunks = []
    socket.setEncoding('utf8')
    socket.setTimeout(3000, () => socket.destroy(new Error('Сервер не ответил на некорректный HTTP.')))
    socket.once('connect', () => socket.write(`GET / HTTP/1.1\r\nHost: ${hostname}:${port}\r\nX-Bad Header\r\n\r\n`))
    socket.on('data', (chunk) => chunks.push(chunk))
    socket.once('error', reject)
    socket.once('end', () => resolve(chunks.join('')))
  })
}

async function journal(dataDir) {
  const raw = await readFile(join(dataDir, 'logs', 'lad.jsonl'), 'utf8')
  return { raw, entries: raw.trimEnd().split('\n').map((line) => JSON.parse(line)) }
}

test('Прямые ссылки, HTML 404, статика и неизменная изоляция HTTP', async (t) => {
  const instance = await (await scratch(t)).start()
  const { response: home, id: homeId } = await call(instance, '/')
  const shell = await home.text()
  assert.equal(home.status, 200)
  assert.match(shell, /<!doctype html>/i)
  for (const path of ['/practice/games', '/courses/beginner/lessons/5', '/pieces/techenie', '/theory/intervals/', '/login?next=%2Fprogress']) {
    const { response, id } = await call(instance, path)
    assert.equal(response.status, 200, path)
    assert.equal(await response.text(), shell)
    assert.notEqual(id, homeId)
  }
  const headers = { Accept: 'text/html,application/xhtml+xml' }
  const missing = await call(instance, '/does-not-exist', { headers })
  assert.equal(missing.response.status, 404)
  assert.equal(await missing.response.text(), shell)
  const head = await call(instance, '/does-not-exist', { method: 'HEAD', headers })
  assert.equal(head.response.status, 404)
  assert.equal(Number(head.response.headers.get('content-length')), Buffer.byteLength(shell))
  assert.equal(await head.response.text(), '')

  for (const path of ['/api', '/api/unknown', '/API/unknown', '/data/logs/lad.jsonl', '/private', '/logs', '/assets/missing', '/missing.js', '/sw.js']) {
    const { response } = await call(instance, path, { headers })
    assert.equal(response.status, 404, path)
    assert.deepEqual(await response.json(), { error: 'not_found' }, path)
  }
  for (const value of ['*/*', 'application/json', 'text/html;q=0']) {
    const { response } = await call(instance, '/does-not-exist', { headers: { Accept: value } })
    assert.deepEqual(await response.json(), { error: 'not_found' })
  }
  const worker = await call(instance, '/practice/games', { headers: { ...headers, 'Service-Worker': 'script' } })
  assert.equal(worker.response.status, 404)
  const script = await call(instance, '/app.js', { headers })
  assert.match(script.response.headers.get('content-type'), /javascript/)
  assert.equal(script.response.status, 200)
  for (const path of ['/%2e%2e/private/lad.txt', '/practice/%2f..%2fprofile', '/%ZZ']) {
    const response = await direct(instance, path, headers)
    assert.equal(response.statusCode, 404)
    assert.match(response.headers['x-request-id'] ?? '', requestIdPattern)
    assert.match(response.headers['content-type'], /application\/json/)
  }
  const wrongHost = await direct(instance, '/', { Host: 'external.invalid' })
  assert.equal(wrongHost.statusCode, 403)
  assert.match(wrongHost.headers['x-request-id'] ?? '', requestIdPattern)
  const badExpectation = await direct(instance, '/', { Expect: 'lad-unsupported' })
  assert.equal(badExpectation.statusCode, 417)
  assert.match(badExpectation.headers['x-request-id'] ?? '', requestIdPattern)
  const malformed = await invalidHttp(instance)
  assert.match(malformed, /^HTTP\/1\.1 400 /)
  assert.match(malformed, /\r\nX-Request-Id: [a-f0-9]{12}\r\n/i)
})

test('Закрытая диагностика: сеансы, Origin, лимиты, связь запросов и отсутствие данных в журнале', async (t) => {
  const fixture = await scratch(t)
  const login = 'fixture-diagnostics-one'
  const password = 'fixture-password-emphatically-private'
  const firstUser = await addUser({ dataDir: fixture.dataDir, login, password })
  const secondLogin = 'fixture-diagnostics-two'
  const secondUser = await addUser({ dataDir: fixture.dataDir, login: secondLogin, password })
  const instance = await fixture.start()
  const post = (path, body, cookie, headers) => call(instance, path, { method: 'POST', body, cookie, headers })
  const report = { event: 'client_error', area: 'player', code: 'device_disconnected' }
  const untrustedId = '0066aa7788ff'
  const query = 'fixture-raw-query-must-not-leak'
  const path = 'fixture-raw-path-must-not-leak'
  const prefs = { title: 'fixture-prefs-must-not-leak' }
  const session = {
    id: 'fixture-session-id-must-not-leak', at: 100, updated: 101, duration: 1,
    blocks: [{ key: 'warm', complete: true, weak: [53, 54] }], title: 'fixture-notes-must-not-leak',
  }

  assert.equal((await post('/api/diagnostics', report)).response.status, 401)
  const denied = await post('/api/login', { login, password: 'fixture-wrong-password' })
  assert.equal(denied.response.status, 401)
  const first = await post('/api/login', { login, password })
  const second = await post('/api/login', { login: secondLogin, password })
  assert.equal(first.response.status, 200)
  assert.equal(second.response.status, 200)
  const firstCookie = first.response.headers.get('set-cookie').split(';')[0]
  const secondCookie = second.response.headers.get('set-cookie').split(';')[0]

  const saved = await post('/api/save?' + query, { userId: firstUser.id, prefs, session }, firstCookie)
  assert.equal(saved.response.status, 200)
  const firstState = await call(instance, '/api/state', { cookie: firstCookie })
  assert.deepEqual(await firstState.response.json(), { user: firstUser, prefs, sessions: [session] })
  const secondState = await call(instance, '/api/state', { cookie: secondCookie })
  assert.deepEqual(await secondState.response.json(), { user: secondUser, prefs: {}, sessions: [] })
  assert.equal((await call(instance, '/api/' + path)).response.status, 404)
  assert.equal((await post('/api/diagnostics', report, firstCookie, { Origin: 'https://other.invalid' })).response.status, 403)
  assert.equal((await post('/api/diagnostics', { ...report, detail: prefs }, firstCookie)).response.status, 400)
  assert.equal((await post('/api/diagnostics', { ...report, code: path }, firstCookie)).response.status, 400)
  assert.equal((await post('/api/diagnostics', { ...report, code: 'x'.repeat(512) }, firstCookie)).response.status, 413)
  assert.equal((await post('/api/diagnostics', { ...report, requestId: firstUser.id }, firstCookie)).response.status, 400)
  assert.equal((await post('/api/diagnostics', { ...report, source: path, line: 42 }, firstCookie)).response.status, 400)
  const related = await post('/api/diagnostics', { ...report, requestId: firstState.id, source: 'play', line: 42, errorType: 'TypeError' }, firstCookie)
  assert.equal(related.response.status, 204)
  assert.equal(await related.response.text(), '')
  const crossProfile = await post('/api/diagnostics', { ...report, requestId: firstState.id }, secondCookie)
  assert.equal(crossProfile.response.status, 204)
  const unknown = await post('/api/diagnostics', { ...report, requestId: untrustedId }, firstCookie)
  assert.equal(unknown.response.status, 204)
  for (let count = 0; count < 5; count++) {
    assert.equal((await post('/api/diagnostics', report, firstCookie)).response.status, 204)
  }
  const limited = await post('/api/diagnostics', report, firstCookie)
  assert.equal(limited.response.status, 429)
  assert.ok(Number(limited.response.headers.get('retry-after')) > 0)
  assert.equal((await post('/api/diagnostics', report, secondCookie)).response.status, 204)
  assert.equal((await post('/api/logout', {}, secondCookie)).response.status, 200)
  assert.equal((await post('/api/diagnostics', report, secondCookie)).response.status, 401)

  const corrupt = 'fixture-invalid-sqlite-text-should-be-private'
  const database = new DatabaseSync(join(fixture.dataDir, 'lad.sqlite'))
  try {
    database.prepare('UPDATE preferences SET value = ? WHERE user_id = ?').run(corrupt, firstUser.id)
  } finally {
    database.close()
  }
  const unavailable = await call(instance, '/api/state', { cookie: firstCookie })
  assert.equal(unavailable.response.status, 500)
  assert.deepEqual(await unavailable.response.json(), { error: 'server_error' })
  await instance.close()

  const { raw, entries } = await journal(fixture.dataDir)
  assert.deepEqual(entries.slice(0, 2).map((entry) => entry.event), ['server_start', 'server_ready'])
  assert.deepEqual(entries.slice(-2).map((entry) => entry.event), ['server_stop', 'server_stopped'])
  assert.ok(entries.every(({ at }) => new Date(at).toISOString() === at))
  assert.ok(entries.some(({ event, route, outcome, status }) => event === 'auth' && route === 'login' && outcome === 'denied' && status === 401))
  assert.ok(entries.some(({ event, route, outcome }) => event === 'auth' && route === 'logout' && outcome === 'success'))
  assert.ok(entries.some(({ event, requestId, status, durationMs }) => event === 'request' && requestId === saved.id && status === 200 && durationMs >= 0))
  assert.ok(entries.some(({ event, requestId, route, errorType }) => event === 'server_error' && requestId === unavailable.id && route === 'state' && errorType === 'SyntaxError'))
  assert.ok(entries.some(e=>e.event==='client_error' && e.source==='play' && e.line===42 && e.errorType==='TypeError'))
  const reports = new Map(entries.filter(({ event }) => event === 'client_error').map((entry) => [entry.requestId, entry]))
  assert.equal(reports.get(related.id).relatedRequestId, firstState.id)
  assert.equal(reports.get(related.id).code, report.code)
  assert.equal(reports.get(crossProfile.id).relatedRequestId, undefined)
  assert.equal(reports.get(unknown.id).relatedRequestId, undefined)
  assert.equal(reports.has(limited.id), false)
  for (const value of [login, secondLogin, firstUser.id, secondUser.id, password, firstCookie, secondCookie,
    firstCookie.slice('lad_studio='.length), secondCookie.slice('lad_studio='.length), query, path, prefs.title,
    session.id, session.title, '[53,54]', corrupt, untrustedId, 'https://other.invalid']) {
    assert.equal(raw.includes(value), false)
  }
})

test('Журнал ограничивает размер и число файлов, сохраняет последние события', async (t) => {
  const { dataDir } = await scratch(t)
  const maxBytes = 512
  const args = { dataDir, maxBytes, archives: 2 }
  let log = createLogger(args)
  for (let index = 1; index <= 40; index++) {
    if (index === 25) log = createLogger(args)
    log.record('request', { route: 'save', method: 'POST', status: 200, durationMs: index, raw: 'private unlisted field' })
  }
  const directory = join(dataDir, 'logs')
  const files = (await readdir(directory)).sort()
  assert.deepEqual(files, ['lad.jsonl', 'lad.jsonl.1', 'lad.jsonl.2'])
  const durations = []
  for (const file of files.reverse()) {
    const filename = join(directory, file)
    const stats = await stat(filename)
    assert.ok(stats.size <= maxBytes)
    if (process.platform !== 'win32') assert.equal(stats.mode & 0o777, 0o600)
    const raw = await readFile(filename, 'utf8')
    assert.equal(raw.includes('private unlisted field'), false)
    durations.push(...raw.trimEnd().split('\n').map((line) => JSON.parse(line).durationMs))
  }
  assert.equal(durations.at(-1), 40)
  assert.ok(durations[0] > 1)
  assert.ok(durations.every((value, index) => index === 0 || value === durations[index - 1] + 1))
})

test('Ошибка старта и отказ журнала при перенаправлении на другой файл', async (t) => {
  const fixture = await scratch(t)
  const running = await fixture.start()
  const secondDir = join(fixture.dataDir, 'second')
  const occupied = Number(new URL(running.origin).port)
  await assert.rejects(startServer({ port: occupied, dataDir: secondDir }), { code: 'EADDRINUSE' })
  const { entries } = await journal(secondDir)
  assert.deepEqual(entries.map(({ event }) => event), ['server_start', 'server_start_failed'])
  assert.equal(entries[1].operation, 'listen')
  assert.equal(entries[1].errorCode, 'EADDRINUSE')
  assert.equal((await call(running, '/')).response.status, 200)

  const guarded = join(fixture.dataDir, 'guarded')
  await mkdir(join(guarded, 'logs'), { recursive: true })
  const separate = join(fixture.dataDir, 'separate.txt')
  const contents = 'Отдельный файл, его содержимое нужно сохранить.'
  await writeFile(separate, contents)
  await link(separate, join(guarded, 'logs', 'lad.jsonl'))
  const consoleError = t.mock.method(console, 'error', () => {})
  const guardedServer = await fixture.start({ dataDir: guarded })
  assert.equal((await call(guardedServer, '/api/state')).response.status, 401)
  assert.equal(await readFile(separate, 'utf8'), contents)
  assert.equal(consoleError.mock.callCount(), 1)
  await guardedServer.close()
})
