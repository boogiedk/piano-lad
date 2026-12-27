import {pieces} from './material.js'
import { ApiError, requestApi } from './api.js'
export { week, dayKey } from './dates.js'

const initial = {
  duration: 10, bpm: 64, level: -1, names: 'both', hints: true, volume: 55, queue: [],
  lessons: [], courseMarks: [], courseTempo: 0, game: '', budget: 45, midi: false,
  answers: {}, notes: {}, lessonHints: {}, idleSeconds: 30, support: -1,
}
const allowed = {
  idleSeconds: [30, 1800],
  game: ['', 'read', 'bass', 'ear', 'echo', 'theory'], names: ['both', 'ru', 'latin'],
  budget: [30, 40, 45, 60], duration: [5, 10, 15, 20, 30], level: [-1, 0, 1, 2],
  courseTempo: [0, 40, 44, 48, 52, 56, 60, 64, 72, 80],
}
const messages = {
  idle: '', saving: 'Сохраняем…', saved: 'Прогресс сохранён',
  retrying: 'Прогресс ждёт сохранения. Повторим автоматически.',
  error: 'Прогресс пока в этой вкладке. Можно повторить сохранение.',
}
const retryDelays = [3000, 6000, 12_000, 24_000, 48_000]
const draftLifetime = 30 * 60 * 1000
const maxDrafts = 4
const maxTimerDelay = 2 ** 31 - 1
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)

export const prefs = structuredClone(initial)

let desired = structuredClone(initial)
let confirmed = structuredClone(initial)
let version = 0
let revision = 0
let write = null
let read = null
let authentication = null
let departing = false
let retryTimer
let failure = null
let failures = 0
let dormantOwner = null
let saveState
const pending = new Map()
const drafts = new Map()

function notify(name, detail) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('lad:' + name, { detail }))
}

function publish(status) {
  const message = messages[status]
  const next = Object.freeze({
    status, message, pending: pending.size > 0, retryAt: failure?.retryAt ?? null,
    canRetry: !!failure && pending.size > 0 && Date.now() >= failure.notBefore,
  })
  if (same(next, saveState)) return
  saveState = next
  log.state = message
  if (typeof document !== 'undefined') {
    for (const element of document.querySelectorAll('[data-save]')) element.textContent = message
  }
  notify('saveState', next)
}

function parse(raw) {
  const output = structuredClone(initial)
  for (const [key, fallback] of Object.entries(initial)) {
    const value = raw[key]
    if (typeof fallback === 'number' && Number.isFinite(value)) output[key] = value
    if (typeof fallback === 'boolean' && typeof value === 'boolean') output[key] = value
  }
  for (const [key, options] of Object.entries(allowed)) {
    output[key] = options.includes(raw[key]) ? raw[key] : initial[key]
  }
  for (const key of ['lessons', 'courseMarks', 'queue']) {
    if (!Array.isArray(raw[key])) continue
    const values = raw[key].filter(value => key === 'queue'
      ? pieces.some(piece => piece.id === value)
      : Number.isInteger(value) && value >= 0 && value < (key === 'lessons' ? 20 : 40))
    output[key] = [...new Set(values)]
  }
  for (const key of ['answers', 'notes']) {
    if (!raw[key] || typeof raw[key] !== 'object') continue
    output[key] = Object.fromEntries(Object.entries(raw[key]).filter(([index, value]) =>
      /^\d{1,2}$/.test(index) && (key === 'notes' ? typeof value === 'string' : Number.isInteger(value))))
  }
  const validMask = value => Number.isInteger(value) && value >= 0 && value <= 127
  output.support = validMask(raw.support) ? raw.support : -1
  if (raw.lessonHints && typeof raw.lessonHints === 'object') {
    output.lessonHints = Object.fromEntries(Object.entries(raw.lessonHints).filter(([id, value]) =>
      /^(?:[0-9]|[1-3][0-9])$/.test(id) && validMask(value)))
  }
  return output
}

export function merge(...groups) {
  const list = new Map()
  for (const row of groups.flat()) {
    if (!row || !row.id || !Array.isArray(row.blocks)) continue
    if (!list.has(row.id) || list.get(row.id).updated < row.updated) list.set(row.id, row)
  }
  return [...list.values()].sort((a, b) => b.at - a.at)
}

function queuePref(field, value) {
  pending.set('pref:' + field, { field, value })
  revision++
}

function queueRow(row) {
  pending.set('row:' + row.id, { row })
  revision++
}

function capturePreferences() {
  for (const field of Object.keys(initial)) {
    if (same(prefs[field], desired[field])) continue
    desired[field] = structuredClone(prefs[field])
    queuePref(field, desired[field])
  }
}

function clearRetry() {
  clearTimeout(retryTimer)
  retryTimer = undefined
  failure = null
  failures = 0
}

function clearRead() {
  read = null
  log.checking = false
}

function takeDraft(userId) {
  const draft = drafts.get(userId)
  if (!draft) return null
  clearTimeout(draft.timer)
  drafts.delete(userId)
  return Date.now() < draft.expiresAt ? draft : null
}

function hasDraft(userId) {
  const draft = drafts.get(userId)
  if (!draft) return false
  if (Date.now() < draft.expiresAt) return true
  takeDraft(userId)
  return false
}

function stashDraft(userId) {
  if (!pending.size) return
  takeDraft(userId)
  if (drafts.size >= maxDrafts) takeDraft(drafts.keys().next().value)
  const draft = {
    entries: [...pending.values()], baseline: confirmed, expiresAt: Date.now() + draftLifetime,
  }
  draft.timer = setTimeout(() => {
    if (drafts.get(userId) === draft) drafts.delete(userId)
  }, draftLifetime)
  draft.timer.unref?.()
  drafts.set(userId, draft)
}

function mergeRecoveredPref(field, baseline, local, remote) {
  if (same(remote, baseline) || same(local, remote)) return { value: local, conflict: false }
  if (field === 'lessons' || field === 'courseMarks') {
    return { value: [...new Set([...remote, ...local])], conflict: false }
  }
  if (field === 'answers' || field === 'notes' || field === 'lessonHints') {
    const value = { ...remote }
    let conflict = false
    for (const key of new Set([...Object.keys(baseline), ...Object.keys(local)])) {
      if (same(local[key], baseline[key]) || same(local[key], remote[key])) continue
      if (same(baseline[key], remote[key])) {
        if (Object.hasOwn(local, key)) value[key] = local[key]
        else delete value[key]
      } else if (field === 'answers' && Number.isInteger(local[key]) && Number.isInteger(remote[key])) {
        value[key] = Math.max(local[key], remote[key])
      } else conflict = true
    }
    return { value, conflict }
  }
  return { value: remote, conflict: true }
}

function depart(reason, announce = true) {
  const userId = log.user?.id
  if (userId) {
    departing = true
    if (announce) notify('beforeLock', { reason })
    capturePreferences()
    stashDraft(userId)
  }
  version++
  revision++
  write = null
  clearRead()
  clearRetry()
  pending.clear()
  desired = structuredClone(initial)
  confirmed = structuredClone(initial)
  Object.assign(prefs, structuredClone(initial))
  Object.assign(log, { user: null, scope: '', rows: [] })
  departing = false
  return userId
}

function lock(reason, error, announce = true) {
  const userId = depart(reason, announce)
  if (userId) dormantOwner = userId
  publish('idle')
  notify('locked', { reason, error, recoveryPending: hasDraft(dormantOwner) })
}

function hydrate(data) {
  const sameProfile = log.user?.id === data.user.id
  log.user = data.user
  if (!sameProfile) log.scope = String(++version)
  log.rows = merge(data.sessions)
  confirmed = parse(data.prefs)
  desired = structuredClone(confirmed)
  Object.assign(prefs, structuredClone(confirmed))

  const draft = takeDraft(data.user.id)
  dormantOwner = null
  const conflicts = []
  for (const entry of draft?.entries ?? []) {
    if (entry.row) {
      const current = log.rows.find(row => row.id === entry.row.id)
      if (current && current.updated >= entry.row.updated) continue
      log.rows = merge(log.rows, entry.row)
      queueRow(entry.row)
    } else {
      const { field } = entry
      const { value, conflict } = mergeRecoveredPref(field, draft.baseline[field], entry.value, confirmed[field])
      if (conflict) conflicts.push(field)
      if (same(value, confirmed[field])) continue
      prefs[field] = value
      desired[field] = structuredClone(value)
      queuePref(field, desired[field])
    }
  }
  publish(pending.size ? 'saving' : 'saved')
  if (conflicts.length) notify('saveConflict', { fields: conflicts })
}

function reportError(operation, error, retryAt = null) {
  notify(operation === 'save' ? 'saveError' : 'apiError', { operation, error, retryAt })
}

function lockReason(error) {
  if (error.kind === 'auth') return log.user ? 'session-expired' : 'sign-in-required'
  if (error.code === 'wrong_user') return 'account-changed'
  return 'forbidden'
}

function scheduleRetry() {
  clearTimeout(retryTimer)
  if (!failure || !log.user) return
  const wakeAt = failure.retryAt ?? failure.notBefore
  if (failure.retryAt === null && wakeAt <= Date.now()) return
  retryTimer = setTimeout(() => {
    if (!failure) return
    if (Date.now() < wakeAt) scheduleRetry()
    else if (failure.retryAt !== null) flush()
    else publish('error')
  }, Math.max(0, Math.min(wakeAt - Date.now(), maxTimerDelay)))
  retryTimer.unref?.()
}

function handleWriteError(error) {
  if (error.kind === 'auth' || error.kind === 'forbidden') {
    lock(lockReason(error), error)
    reportError('save', error)
    return
  }
  const backoff = retryDelays[failures++]
  const now = Date.now()
  const notBefore = now + (error.retryAfterMs ?? (error.kind === 'rate-limited' ? retryDelays[1] : 0))
  const retryAt = error.retryable && backoff !== undefined ? Math.max(now + backoff, notBefore) : null
  failure = { retryAt, notBefore }
  scheduleRetry()
  publish(retryAt === null ? 'error' : 'retrying')
  reportError('save', error, retryAt)
}

async function writePending(token, userId) {
  try {
    if (token !== version) return false
    publish('saving')
    while (pending.size && token === version) {
      const entries = [...pending.entries()]
      const fields = entries.filter(([, entry]) => entry.field)
      const item = entries.find(([, entry]) => entry.row)
      const payload = { userId }
      if (item) payload.session = item[1].row
      if (fields.length) {
        payload.prefs = {}
        for (const [, { field, value }] of fields) {
          // Две вкладки могут работать с разными уроками одновременно.
          const perLesson = field === 'notes' || field === 'answers' || field === 'lessonHints'
          payload.prefs[field] = perLesson
            ? Object.fromEntries(Object.entries(value).filter(([id, item]) => !same(confirmed[field][id], item)))
            : value
          if (field === 'queue') payload.previousQueue = confirmed.queue
        }
      }
      await requestApi('save', payload)
      if (token !== version) return false
      clearRetry()
      for (const [key, entry] of item ? [...fields, item] : fields) {
        if (entry.field) confirmed[entry.field] = entry.value
        if (pending.get(key) === entry) pending.delete(key)
      }
    }
    if (token !== version) return false
    publish('saved')
    return true
  } catch (error) {
    if (token === version) handleWriteError(error)
    return false
  } finally {
    if (token === version) {
      write = null
      if (pending.size && !failure && !authentication && !departing) flush()
    }
  }
}

function flush({ manual = false, duringAuthentication = false } = {}) {
  if (write) return write
  if (!pending.size || !log.user) return Promise.resolve(true)
  if (departing || authentication && !duringAuthentication) return Promise.resolve(false)
  if (failure) {
    const now = Date.now()
    if (now < failure.notBefore ||
        !manual && (failure.retryAt === null || now < failure.retryAt)) return Promise.resolve(false)
    clearTimeout(retryTimer)
    if (manual) failures = 0
    failure = null
  }
  const token = version
  const userId = log.user.id
  write = Promise.resolve().then(() => writePending(token, userId))
  return write
}

function startAuth(operation) {
  if (authentication) return false
  authentication = operation
  clearRead()
  return true
}

function endAuth() {
  authentication = null
  if (pending.size) flush()
}

export function persist() {
  if (!log.user) return
  capturePreferences()
  if (pending.size) flush()
}

export const log = {
  user: null, scope: '', rows: [], state: '', checking: false,

  async login(login, password) {
    if (!startAuth('login')) throw new ApiError('request', { code: 'operation_in_progress' })
    try {
      if (write) await write
      const data = await requestApi('login', { login, password })
      if (this.user) depart('account-changed')
      hydrate(data)
    } catch (error) {
      if (this.user && error.retryable && error.kind !== 'rate-limited') lock('startup-error', error)
      reportError('login', error)
      throw error
    } finally {
      endAuth()
    }
  },

  async signout() {
    if (!startAuth('logout')) return false
    try {
      if (this.user) {
        notify('beforeLock', { reason: 'signed-out' })
        capturePreferences()
      }
      if (!await flush({ duringAuthentication: true })) return false
      await requestApi('logout', {})
      lock('signed-out', undefined, false)
      return true
    } catch (error) {
      if (error.kind === 'auth') {
        lock('signed-out', undefined, false)
        return true
      }
      if (this.user && error.retryable && error.kind !== 'rate-limited') lock('startup-error', error)
      reportError('logout', error)
      return false
    } finally {
      endAuth()
    }
  },

  put(row, owner) {
    if (!this.user || owner !== this.scope || !row?.id || !Array.isArray(row.blocks)) return
    const current = this.rows.find(entry => entry.id === row.id)
    if (current && current.updated >= row.updated) return
    const snapshot = structuredClone(row)
    this.rows = merge(this.rows, snapshot)
    queueRow(snapshot)
    flush()
  },

  flush,
  retrySave() { return this.user ? flush({ manual: true }) : Promise.resolve(false) },

  async sync() {
    if (read || authentication) return
    const token = {}
    read = token
    this.checking = true
    try {
      if (this.user) capturePreferences()
      if (!await flush() || read !== token) return
      const before = revision
      const rows = this.rows
      const data = await requestApi('state')
      if (read !== token) return
      if (this.user && this.user.id !== data.user.id) {
        lock('account-changed')
        return
      }
      if (this.user) capturePreferences()
      if (before !== revision || rows !== this.rows || pending.size) {
        if (pending.size) flush()
        return
      }
      hydrate(data)
      notify('history')
      if (pending.size) flush()
    } catch (error) {
      if (read !== token) return
      if (error.kind === 'auth' || error.kind === 'forbidden') lock(lockReason(error), error)
      else if (!this.user) lock('startup-error', error)
      reportError('state', error)
    } finally {
      if (read === token) clearRead()
    }
  },

  invalidateSession() {
    if (this.user && !authentication) lock('account-changed')
  },
  get pending() { return pending.size > 0 || !this.user && hasDraft(dormantOwner) },
  get saveStatus() { return saveState },
}
