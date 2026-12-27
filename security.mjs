import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const scryptOptions = { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 ** 2 }
const passwordFormat = 'scrypt-v1'
const dummySalt = randomBytes(16)
const dummyHash = randomBytes(32)
export const MAX_PASSWORD_BYTES = 1024
export const MAX_PREFS_BYTES = 64 * 1024
export const MAX_SESSION_BYTES = 128 * 1024
export const MAX_BODY_BYTES = MAX_SESSION_BYTES + MAX_PREFS_BYTES + 1024
export const SESSION_MAX_AGE = 12 * 60 * 60

export class RequestError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

export function normalizeLogin(value) {
  const login = typeof value === 'string' ? value.trim() : ''
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,47}$/.test(login) ? login.toLowerCase() : ''
}

export function validPassword(password) {
  return typeof password === 'string' && password.length > 0 &&
    Buffer.byteLength(password) <= MAX_PASSWORD_BYTES
}

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = await derive(password, salt, 32, scryptOptions)
  return [passwordFormat, salt.toString('hex'), hash.toString('hex')].join('$')
}

export async function verifyPassword(password, storedHash) {
  const match = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(storedHash ?? '')
  const salt = match ? Buffer.from(match[1], 'hex') : dummySalt
  const hash = match ? Buffer.from(match[2], 'hex') : dummyHash
  const candidate = await derive(password, salt, 32, scryptOptions)
  return timingSafeEqual(candidate, hash) && match !== null
}

export function tokenDigest(value) {
  return createHash('sha256').update(value, 'ascii').digest('hex')
}

export function rateLimiter() {
  const windowMs = 5 * 60 * 1000
  const logins = new Map()
  let windowEnds = 0
  let attempts = 0
  let busy = false

  return {
    begin(login, now) {
      if (now >= windowEnds) {
        windowEnds = now + windowMs
        attempts = 0
        logins.clear()
      }
      if (attempts >= 36 || (logins.get(login) ?? 0) >= 6) {
        return Math.max(1, Math.ceil((windowEnds - now) / 1000))
      }
      if (busy) return 1
      attempts++
      logins.set(login, (logins.get(login) ?? 0) + 1)
      busy = true
      return 0
    },
    finish(login, success) {
      if (success) logins.delete(login)
      busy = false
    },
  }
}

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validateJson(value, depth = 0) {
  if (depth > 24 || (typeof value === 'number' && !Number.isFinite(value))) {
    throw new RequestError(400, 'invalid_json')
  }
  if (value === null || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw new RequestError(400, 'invalid_json')
    }
    validateJson(child, depth + 1)
  }
}

export function decodeJson(json) {
  let value
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  } catch {
    throw new RequestError(400, 'invalid_json')
  }
  if (!isObject(value)) throw new RequestError(400, 'invalid_json')
  validateJson(value)
  return value
}

export function validateSave({ userId, session, prefs, previousQueue }, catalogue) {
  const validQueue = value => Array.isArray(value) && value.length <= (catalogue?.size ?? 64) &&
    value.every(key => typeof key === 'string' && (catalogue ? catalogue.has(key) : /^piece(?:[0-9]|10|-[a-z0-9-]{1,48})$/.test(key)))
  if ((previousQueue !== undefined && (!validQueue(previousQueue) || !validQueue(prefs?.queue))) ||
      (prefs?.queue !== undefined && !validQueue(prefs.queue))) {
    throw new RequestError(400, 'invalid_prefs')
  }
  if (typeof userId !== 'string' || (session === undefined && prefs === undefined)) {
    throw new RequestError(400, 'invalid_save')
  }
  if (session !== undefined) {
    const timestamp = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15
    if (!isObject(session) || typeof session.id !== 'string' ||
        session.id.length > 128 || !session.id.trim() ||
        !Array.isArray(session.blocks) || session.blocks.length > 500 ||
        !session.blocks.every(block => isObject(block) &&
          typeof block.key==='string' && typeof block.complete==='boolean' &&
          ['ok','miss','seconds','points','rounds','retryBar','first','courseDay','slot','tempo','longGaps','bassHeld','bassShort'].every(k => !(k in block) || (Number.isSafeInteger(block[k]) && block[k]>=0)) &&
          (!('weak' in block) || Array.isArray(block.weak) && block.weak.length<=100 && block.weak.every(n=>Number.isInteger(n) && n>=0 && n<=127))) ||
        !timestamp(session.at) || !timestamp(session.updated) ||
        !Number.isFinite(session.duration) || session.duration < 0 ||
        session.duration > 7 * 24 * 60 * 60) {
      throw new RequestError(400, 'invalid_session')
    }
    if (Buffer.byteLength(JSON.stringify(session)) > MAX_SESSION_BYTES) {
      throw new RequestError(413, 'session_too_large')
    }
  }
  if (prefs !== undefined) {
    if (!isObject(prefs)) throw new RequestError(400, 'invalid_prefs')
    if (Buffer.byteLength(JSON.stringify(prefs)) > MAX_PREFS_BYTES) {
      throw new RequestError(413, 'prefs_too_large')
    }
  }
}
