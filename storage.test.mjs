import assert from 'node:assert/strict'
import test from 'node:test'
import { requestApi } from './app/api.js'

const alice = { id: 'alice-id', login: 'alice' }
const boris = { id: 'boris-id', login: 'boris' }
const stage = 1_800_000_000_000
let variant = 0

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
})
const state = (user, prefs = {}, sessions = []) => json({ user, prefs, sessions })
const ok = () => json({ ok: true })
const expired = () => json({ error: 'sign_in_required' }, 401)
const session = (id, updated = 10) => ({
  id, at: 1, updated, title: 'Упражнение', duration: updated,
  blocks: [{ key: 'warm', complete: true, ok: 1, miss: 0, seconds: updated }],
})

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

function network(t, handler) {
  const calls = []
  t.mock.method(globalThis, 'fetch', (path, options) => {
    const operation = path.slice('/api/'.length)
    const data = options.body === undefined ? undefined : JSON.parse(options.body)
    calls.push({ operation, data, options })
    return handler(operation, data, options)
  })
  return calls
}

async function storage(t) {
  const previousWindow = globalThis.window
  const target = new EventTarget()
  globalThis.window = target
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  })
  const events = []
  for (const name of ['apiError', 'beforeLock', 'history', 'locked', 'saveConflict', 'saveError', 'saveState']) {
    target.addEventListener('lad:' + name, event => events.push({ name, detail: event.detail }))
  }
  const module = await import('./app/storage.js?case=' + ++variant)
  return { ...module, events, target }
}

test('API проверяет тип и структуру ответа, сохраняет статус и идентификатор запроса', async t => {
  const replies = [
    state(alice),
    json({ error: 'invalid_credentials' }, 401, { 'X-Request-Id': 'origin-401' }),
    json({ error: 'wrong_user' }, 403),
    json({ error: 'login_limited' }, 429, { 'Retry-After': '12' }),
    new Response('upstream unavailable', {
      status: 503, headers: { 'Retry-After': new Date(stage + 20_000).toUTCString() },
    }),
    new Response('<h1>Прокси</h1>', { status: 200 }),
    new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    json({ user: alice, prefs: {}, sessions: [{ id: 'bad', blocks: [null] }] }),
    state(boris),
    json({ ok: false }),
  ]
  t.mock.method(Date, 'now', () => stage)
  const calls = network(t, () => replies.shift())

  assert.deepEqual(await requestApi('state'), { user: alice, prefs: {}, sessions: [] })
  await assert.rejects(requestApi('login', { login: 'alice', password: 'fixture' }),
    { kind: 'credentials', status: 401, code: 'invalid_credentials', requestId: 'origin-401', retryable: false })
  await assert.rejects(requestApi('save', { userId: 'other' }),
    { kind: 'forbidden', status: 403, code: 'wrong_user', retryable: false })
  await assert.rejects(requestApi('login', { login: 'alice', password: 'fixture' }),
    { kind: 'rate-limited', status: 429, retryAfterMs: 12_000, retryable: true })
  await assert.rejects(requestApi('state'), {
    kind: 'server', status: 503, retryAfterMs: 20_000, requestId: calls.at(-1).options.headers['X-Request-Id'],
  })
  for (let index = 0; index < 3; index++) {
    await assert.rejects(requestApi('state'), { kind: 'invalid-response', status: 200 })
  }
  await assert.rejects(requestApi('login', { login: 'alice' }), { kind: 'invalid-response', status: 200 })
  await assert.rejects(requestApi('logout', {}), { kind: 'invalid-response', status: 200 })

  assert.equal(new Set(calls.map(call => call.options.headers['X-Request-Id'])).size, calls.length)
  assert.equal(calls[0].options.cache, 'no-store')
  assert.equal(calls[0].options.credentials, 'same-origin')
  assert.equal(calls[0].options.redirect, 'error')
  assert.equal(calls[0].options.method, 'GET')
  assert.equal(calls[1].options.keepalive, false)
  assert.equal(calls[2].options.keepalive, true)
})

test('API отличает сбой сети от таймаута и отменяет запрос', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = network(t, (operation, data, { signal }) => {
    if (operation === 'state') throw new TypeError('fetch failed')
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  })
  await assert.rejects(requestApi('state'), { kind: 'network', status: 0, retryable: true })
  const result = requestApi('save', {}, { timeoutMs: 25 })
  const checked = assert.rejects(result, { kind: 'timeout', status: 0, retryable: true })
  t.mock.timers.tick(25)
  await checked
  assert.equal(calls.at(-1).options.signal.aborted, true)
})

test('очередь сохраняет настройки и актуальную версию занятия поверх записи в полёте', async t => {
  const firstSave = deferred()
  const started = deferred()
  let count = 0
  const calls = network(t, operation => {
    if (operation === 'login') return state(alice)
    assert.equal(operation, 'save')
    if (++count === 1) {
      started.resolve()
      return firstSave.promise
    }
    return ok()
  })
  const { log, prefs, persist, events } = await storage(t)
  await log.login(' ALICE ', 'fixture')
  prefs.volume = 30
  persist()
  log.put(session('practice', 10), log.scope)
  const saving = log.flush()
  await started.promise
  prefs.volume = 40
  persist()
  log.put(session('practice', 11), log.scope)
  log.put(session('practice', 9), log.scope)
  firstSave.resolve(ok())

  assert.equal(await saving, true)
  assert.equal(log.pending, false)
  assert.equal(log.rows[0].updated, 11)
  assert.deepEqual(calls.filter(call => call.operation === 'save').map(call => call.data), [
    { userId: alice.id, prefs: { volume: 30 }, session: session('practice', 10) },
    { userId: alice.id, prefs: { volume: 40 }, session: session('practice', 11) },
  ])
  assert.equal(events.at(-1).detail.status, 'saved')
})

test('новые изменения и синхронизация соблюдают паузу после сбоя, ручной повтор сохраняет последнее значение', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: stage })
  let tries = 0
  const calls = network(t, operation => {
    if (operation === 'login') return state(alice)
    assert.equal(operation, 'save')
    if (++tries === 1) throw new TypeError('offline')
    return ok()
  })
  const { log, prefs, persist, events } = await storage(t)
  await log.login('alice', 'fixture')
  prefs.volume = 30
  persist()
  assert.equal(await log.flush(), false)
  const event = events.find(item => item.name === 'saveError')
  assert.equal(event.detail.error.kind, 'network')
  assert.equal(event.detail.retryAt, stage + 3000)
  assert.equal(log.pending, true)

  prefs.volume = 35
  persist()
  await log.sync()
  assert.equal(calls.length, 2)
  assert.equal(await log.retrySave(), true)
  assert.deepEqual(calls.at(-1).data, { userId: alice.id, prefs: { volume: 35 } })
  assert.equal(log.pending, false)
  t.mock.timers.tick(3000)
  assert.equal(calls.length, 3)
})

test('429 соблюдает Retry-After, автоматический повтор затем сохраняет очередь', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: stage })
  let tries = 0
  const calls = network(t, operation => {
    if (operation === 'login') return state(alice)
    assert.equal(operation, 'save')
    return ++tries === 1 ? json({ error: 'login_limited' }, 429, { 'Retry-After': '7' }) : ok()
  })
  const { log } = await storage(t)
  await log.login('alice', 'fixture')
  log.put(session('practice'), log.scope)
  assert.equal(await log.flush(), false)
  assert.equal(log.saveStatus.retryAt, stage + 7000)
  assert.equal(log.saveStatus.canRetry, false)
  assert.equal(await log.retrySave(), false)
  t.mock.timers.tick(6999)
  assert.equal(calls.length, 2)
  t.mock.timers.tick(1)
  assert.equal(await log.flush(), true)
  assert.equal(calls.length, 3)
  assert.equal(log.pending, false)
})

test('повтор после 5xx ограничен, постоянная ошибка оставляет ручное сохранение', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: stage })
  let mode = 'server'
  const calls = network(t, operation => {
    if (operation === 'login') return state(alice)
    assert.equal(operation, 'save')
    if (mode === 'server') return json({ error: 'server_error' }, 502)
    if (mode === 'client') return json({ error: 'invalid_save' }, 400)
    return ok()
  })
  const { log } = await storage(t)
  await log.login('alice', 'fixture')
  log.put(session('practice'), log.scope)
  assert.equal(await log.flush(), false)
  for (const delay of [3000, 6000, 12_000, 24_000, 48_000]) {
    assert.equal(log.saveStatus.retryAt, Date.now() + delay)
    t.mock.timers.tick(delay)
    assert.equal(await log.flush(), false)
  }
  assert.equal(log.saveStatus.status, 'error')
  assert.equal(log.saveStatus.canRetry, true)
  t.mock.timers.tick(100_000)
  assert.equal(calls.length, 7)
  mode = 'client'
  assert.equal(await log.retrySave(), false)
  assert.equal(log.saveStatus.retryAt, null)
  t.mock.timers.tick(100_000)
  assert.equal(calls.length, 8)
  mode = 'ok'
  assert.equal(await log.retrySave(), true)
  assert.equal(log.pending, false)
})

test('401 собирает последнюю запись перед блокировкой, черновик доступен строго исходному профилю', async t => {
  let loggedAlice = 0
  let writeAlice = 0
  const calls = network(t, (operation, data) => {
    if (operation === 'login') {
      if (data.login === 'boris') return state(boris, { bpm: 53 })
      if (++loggedAlice === 1) return state(alice, { courseMarks: [0], notes: { 0: 'Исходная заметка' } })
      return state(alice, { bpm: 88, courseMarks: [0, 2], notes: { 0: 'Другая заметка', 2: 'Сервер' } },
        [session('practice', 11)])
    }
    if (operation === 'save' && data.userId === alice.id && ++writeAlice === 1) return expired()
    return ok()
  })
  const { log, prefs, persist, events, target } = await storage(t)
  await log.login('alice', 'fixture')
  const originalScope = log.scope
  target.addEventListener('lad:beforeLock', event => {
    if (event.detail.reason !== 'session-expired') return
    assert.equal(log.user.id, alice.id)
    prefs.notes[3] = 'Введено перед блокировкой'
    persist()
    log.put(session('last-checkpoint'), originalScope)
  })
  log.put(session('practice'), originalScope)
  prefs.bpm = 75
  prefs.courseMarks = [0, 1]
  prefs.notes = { 0: 'Коллизия', 1: 'Локальная заметка' }
  persist()
  assert.equal(await log.flush(), false)
  assert.equal(log.user, null)
  assert.deepEqual(log.rows, [])
  assert.deepEqual(prefs.notes, {})
  assert.equal(log.pending, true)
  const locked = events.find(event => event.name === 'locked')
  assert.equal(locked.detail.reason, 'session-expired')
  assert.equal(locked.detail.recoveryPending, true)

  await log.login('boris', 'fixture')
  assert.equal(prefs.bpm, 53)
  assert.deepEqual(prefs.notes, {})
  assert.equal(log.pending, false)
  log.put(session('wrong-profile'), originalScope)
  assert.deepEqual(log.rows, [])
  assert.equal(await log.signout(), true)

  await log.login('alice', 'fixture')
  assert.notEqual(log.scope, originalScope)
  assert.equal(await log.flush(), true)
  log.put(session('old-owner'), originalScope)
  assert.deepEqual(log.rows.map(row => [row.id, row.updated]), [['practice', 11], ['last-checkpoint', 10]])
  assert.equal(prefs.bpm, 88)
  assert.deepEqual(prefs.courseMarks, [0, 2, 1])
  assert.deepEqual(prefs.notes, { 0: 'Другая заметка', 1: 'Локальная заметка', 2: 'Сервер', 3: 'Введено перед блокировкой' })
  assert.deepEqual(events.find(event => event.name === 'saveConflict').detail.fields, ['bpm', 'notes'])
  const writes = calls.filter(call => call.operation === 'save')
  assert.equal(writes.length, 2)
  assert.deepEqual(writes.at(-1).data, {
    userId: alice.id, session: session('last-checkpoint'), prefs: { courseMarks: [0, 2, 1], notes: {1:'Локальная заметка',3:'Введено перед блокировкой'} },
  })
})

test('просроченный черновик исчезает из памяти и не возобновляет отправку', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: stage })
  const calls = network(t, operation => operation === 'login' ? state(alice) : expired())
  const { log } = await storage(t)
  await log.login('alice', 'fixture')
  log.put(session('practice'), log.scope)
  assert.equal(await log.flush(), false)
  assert.equal(log.pending, true)
  t.mock.timers.tick(30 * 60 * 1000)
  assert.equal(log.pending, false)
  await log.login('alice', 'fixture')
  assert.equal(await log.flush(), true)
  assert.deepEqual(log.rows, [])
  assert.equal(calls.filter(call => call.operation === 'save').length, 1)
})

test('поздняя синхронизация и старое упражнение не заменяют результат повторного входа', async t => {
  const stateReply = deferred()
  const stateStarted = deferred()
  let logins = 0
  const calls = network(t, operation => {
    if (operation === 'login') return state(alice, { bpm: ++logins === 1 ? 64 : 85 })
    assert.equal(operation, 'state')
    stateStarted.resolve()
    return stateReply.promise
  })
  const { log, prefs } = await storage(t)
  await log.login('alice', 'fixture')
  const oldScope = log.scope
  const reading = log.sync()
  await stateStarted.promise
  await log.login('alice', 'fixture')
  log.put(session('old-practice'), oldScope)
  stateReply.resolve(state(alice, { bpm: 56 }, [session('old-state')]))
  await reading
  assert.equal(log.checking, false)
  assert.equal(prefs.bpm, 85)
  assert.deepEqual(log.rows, [])
  assert.deepEqual(calls.map(call => call.operation), ['login', 'state', 'login'])
})

test('поздний GET не стирает настройку, изменённую до вызова persist', async t => {
  const stateReply = deferred()
  const stateStarted = deferred()
  const calls = network(t, operation => {
    if (operation === 'login') return state(alice)
    if (operation === 'save') return ok()
    assert.equal(operation, 'state')
    stateStarted.resolve()
    return stateReply.promise
  })
  const { log, prefs } = await storage(t)
  await log.login('alice', 'fixture')
  const reading = log.sync()
  await stateStarted.promise
  prefs.volume = 12
  stateReply.resolve(state(alice, { volume: 95 }))
  await reading
  assert.equal(await log.flush(), true)
  assert.equal(prefs.volume, 12)
  assert.deepEqual(calls.at(-1).data, { userId: alice.id, prefs: { volume: 12 } })
})

test('прямой переход к другому аккаунту ждёт запись и защищает действия прежнего профиля', async t => {
  const saving = deferred()
  const started = deferred()
  const calls = network(t, (operation, data) => {
    if (operation === 'login') return state(data.login === 'alice' ? alice : boris)
    assert.equal(operation, 'save')
    started.resolve()
    return saving.promise
  })
  const { log } = await storage(t)
  await log.login('alice', 'fixture')
  const oldScope = log.scope
  log.put(session('practice'), oldScope)
  await started.promise
  const joining = log.login('boris', 'fixture')
  await assert.rejects(log.login('alice', 'fixture'), { code: 'operation_in_progress' })
  assert.deepEqual(calls.map(call => call.operation), ['login', 'save'])
  saving.resolve(ok())
  await joining
  log.put(session('old-practice'), oldScope)
  assert.equal(log.user.id, boris.id)
  assert.deepEqual(log.rows, [])
  assert.deepEqual(calls.map(call => call.operation), ['login', 'save', 'login'])
})

test('403 создаёт безопасный выход, а восстановление связи с пустого экрана повторяет чтение профиля', async t => {
  let offline = true
  const calls = network(t, operation => {
    if (operation === 'state') {
      if (offline) throw new TypeError('offline')
      return state(alice)
    }
    assert.equal(operation, 'save')
    return json({ error: 'wrong_user' }, 403, { 'X-Request-Id': 'save-403' })
  })
  const { log, events } = await storage(t)
  await log.sync()
  assert.equal(events.find(event => event.name === 'locked').detail.reason, 'startup-error')
  assert.equal(log.checking, false)
  offline = false
  await log.sync()
  assert.equal(log.user.id, alice.id)
  assert.equal(events.some(event => event.name === 'history'), true)
  log.put(session('practice'), log.scope)
  assert.equal(await log.flush(), false)
  assert.equal(log.user, null)
  assert.equal(log.pending, true)
  assert.equal(events.findLast(event => event.name === 'locked').detail.reason, 'account-changed')
  const issue = events.findLast(event => event.name === 'saveError').detail
  assert.equal(issue.error.requestId, 'save-403')
  assert.equal(issue.retryAt, null)
  assert.equal(calls.length, 3)
})

test('повреждённое подтверждение оставляет прогресс в очереди до подтверждённой записи и выхода', async t => {
  let broken = true
  const calls = network(t, operation => {
    if (operation === 'login') return state(alice)
    if (operation === 'logout') return ok()
    assert.equal(operation, 'save')
    return broken ? json({ ok: 'yes' }) : ok()
  })
  const { log, events } = await storage(t)
  await log.login('alice', 'fixture')
  log.put(session('practice'), log.scope)
  assert.equal(await log.flush(), false)
  assert.equal(events.find(event => event.name === 'saveError').detail.error.kind, 'invalid-response')
  assert.equal(await log.signout(), false)
  assert.equal(log.pending, true)
  assert.equal(log.user.id, alice.id)
  assert.equal(calls.some(call => call.operation === 'logout'), false)

  broken = false
  assert.equal(await log.retrySave(), true)
  assert.equal(await log.signout(), true)
  assert.equal(log.user, null)
  assert.equal(log.pending, false)
  assert.equal(events.at(-1).detail.reason, 'signed-out')
  assert.deepEqual(calls.map(call => call.operation), ['login', 'save', 'save', 'logout'])
})
