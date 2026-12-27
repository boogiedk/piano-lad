const operations = new Set(['state', 'login', 'logout', 'save'])
const serverCodes = new Set([
  'body_too_large', 'invalid_credentials', 'invalid_json', 'invalid_prefs',
  'invalid_save', 'invalid_session', 'json_required', 'login_limited', 'method_not_allowed',
  'not_found', 'prefs_too_large', 'server_error', 'session_too_large', 'sign_in_required',
  'wrong_host', 'wrong_origin', 'wrong_user',
])
const transient = new Set(['rate-limited', 'server', 'network', 'timeout', 'invalid-response'])
let requestSequence = 0

export class ApiError extends Error {
  constructor(kind, { status = 0, code = null, requestId = '', retryAfterMs = null } = {}) {
    super(kind)
    this.name = 'ApiError'
    Object.assign(this, { kind, status, code, requestId, retryAfterMs, retryable: transient.has(kind) })
  }
}

function requestIdentifier() {
  return globalThis.crypto?.randomUUID?.() ?? `lad-${Date.now().toString(36)}-${++requestSequence}`
}

function retryDelay(value) {
  if (!value) return null
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return Number.isSafeInteger(ms) ? Math.min(Math.max(0, ms), Number.MAX_SAFE_INTEGER - Date.now()) : null
}

function httpErrorKind(operation, status) {
  if (status === 401) return operation === 'login' ? 'credentials' : 'auth'
  if (status === 403) return 'forbidden'
  if (status === 429) return 'rate-limited'
  if (status === 408) return 'timeout'
  if (status >= 500) return 'server'
  return 'request'
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isTime = value => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15
const isJson = response => /^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') ?? '')

function validSession(row) {
  return isObject(row) && typeof row.id === 'string' && row.id.trim().length > 0 &&
    isTime(row.at) && isTime(row.updated) && Number.isFinite(row.duration) && row.duration >= 0 &&
    (row.title === undefined || typeof row.title === 'string') &&
    Array.isArray(row.blocks) && row.blocks.every(block => isObject(block) &&
      typeof block.key === 'string' && typeof block.complete === 'boolean' &&
      (block.weak === undefined || Array.isArray(block.weak) && block.weak.every(Number.isInteger)))
}

function validResult(operation, data, body) {
  if (!isObject(data)) return false
  if (operation === 'logout' || operation === 'save') return data.ok === true
  const user = data.user
  return isObject(user) && typeof user.id === 'string' && user.id.trim().length > 0 &&
    typeof user.login === 'string' && user.login.trim().length > 0 &&
    (operation !== 'login' || user.login.toLowerCase() === String(body?.login ?? '').trim().toLowerCase()) &&
    isObject(data.prefs) && Array.isArray(data.sessions) && data.sessions.every(validSession)
}

export async function requestApi(operation, data, { timeoutMs = 10_000 } = {}) {
  const requestId = requestIdentifier()
  if (!operations.has(operation)) throw new ApiError('request', { requestId })
  const isPost = operation !== 'state'
  const headers = { Accept: 'application/json', 'X-Request-Id': requestId }
  let body
  if (isPost) {
    headers['Content-Type'] = 'application/json'
    try {
      body = JSON.stringify(data ?? {})
    } catch {
      throw new ApiError('request', { requestId })
    }
  }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  let details = { requestId }
  try {
    const response = await fetch('/api/' + operation, {
      method: isPost ? 'POST' : 'GET',
      headers,
      body,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
      keepalive: operation === 'save' && new TextEncoder().encode(body).length <= 64 * 1024,
    })
    const echoedId = response.headers.get('X-Request-Id')
    details = {
      status: response.status,
      requestId: echoedId && /^[a-z0-9._:-]{1,128}$/i.test(echoedId) ? echoedId : requestId,
      retryAfterMs: retryDelay(response.headers.get('Retry-After')),
    }
    if (!response.ok) {
      let errorBody
      if (isJson(response)) {
        try {
          errorBody = await response.json()
        } catch {
          // A proxy or a truncated body does not change the HTTP status.
        }
      }
      if (serverCodes.has(errorBody?.error)) details.code = errorBody.error
      throw new ApiError(httpErrorKind(operation, response.status), details)
    }
    if (!isJson(response)) throw new ApiError('invalid-response', details)
    const result = await response.json()
    if (!validResult(operation, result, data)) throw new ApiError('invalid-response', details)
    return result
  } catch (error) {
    if (error instanceof ApiError) throw error
    const kind = controller.signal.aborted ? 'timeout' : error instanceof SyntaxError ? 'invalid-response' : 'network'
    throw new ApiError(kind, details)
  } finally {
    clearTimeout(timeout)
  }
}
