import {validLocation,validType} from './app/diagnostics.js'
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, realpathSync,
  renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

export const requestIdPattern = /^[a-f0-9]{12}$/
export const clientAreas = new Set([
  'app', 'bootstrap', 'router', 'api', 'midi', 'audio', 'storage', 'player', 'theory', 'course',
])
export const clientCodes = new Set([
  'unhandled_error', 'unhandled_rejection', 'route_failed', 'network_error', 'http_error',
  'invalid_response', 'unavailable', 'permission_denied', 'operation_failed', 'timeout',
  'device_disconnected', 'render_failed', 'save_failed', 'asset_failed',
])

const events = new Set([
  'server_start', 'server_ready', 'server_start_failed', 'server_stop', 'server_stopped',
  'server_stop_failed', 'server_error', 'request', 'request_aborted', 'auth', 'client_error',
])
const methods = new Set(['GET', 'HEAD', 'POST', 'OPTIONS', 'OTHER'])
const routes = new Set([
  'login', 'logout', 'state', 'save', 'diagnostics', 'unknown_api',
  'application', 'missing_page', 'asset', 'rejected', 'http',
])
const operations = new Set(['app_directory', 'open_database', 'listen', 'request', 'http', 'close'])
const outcomes = new Set(['success', 'denied', 'limited', 'failed'])
const errorCodes = new Set([
  'wrong_host', 'wrong_origin', 'not_found', 'method_not_allowed', 'expectation_failed', 'too_many_requests',
  'json_required', 'body_too_large', 'invalid_json', 'invalid_credentials', 'login_limited',
  'sign_in_required', 'wrong_user', 'invalid_save', 'invalid_session', 'session_too_large',
  'invalid_prefs', 'prefs_too_large', 'diagnostics_limited', 'invalid_diagnostics', 'server_error',
  'EACCES', 'EADDRINUSE', 'EADDRNOTAVAIL', 'EBUSY', 'ECONNABORTED', 'ECONNRESET',
  'EEXIST', 'EIO', 'EISDIR', 'ELOOP', 'EMFILE', 'ENFILE', 'ENOENT', 'ENOMEM', 'ENOSPC',
  'ENOTDIR', 'EPERM', 'EPIPE', 'EROFS', 'ETIMEDOUT', 'ERR_HTTP_REQUEST_TIMEOUT',
  'ERR_SQLITE_ERROR', 'ERR_INVALID_STATE', 'ERR_SERVER_NOT_RUNNING', 'ERR_STREAM_PREMATURE_CLOSE',
  'HPE_HEADER_OVERFLOW', 'HPE_INVALID_EOF_STATE', 'HPE_INVALID_HEADER_TOKEN',
  'HPE_INVALID_METHOD', 'HPE_INVALID_VERSION', 'HPE_INVALID_URL', 'HPE_UNEXPECTED_CONTENT_LENGTH',
])
const systemCalls = new Set(['accept', 'bind', 'close', 'connect', 'listen', 'lstat', 'mkdir', 'open', 'read', 'realpath', 'rename', 'stat', 'unlink', 'write'])

function safeFields(fields) {
  const {
    requestId, relatedRequestId, method, route, status, durationMs, operation, outcome,
    errorCode, errorType, systemCall, sqliteCode, area, code, source, line,
  } = fields
  const validId = (value) => typeof value === 'string' && requestIdPattern.test(value)
  return {
    requestId: validId(requestId) ? requestId : undefined,
    relatedRequestId: validId(relatedRequestId) ? relatedRequestId : undefined,
    method: methods.has(method) ? method : undefined,
    route: routes.has(route) ? route : undefined,
    status: Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined,
    durationMs: Number.isSafeInteger(durationMs) && durationMs >= 0 ? durationMs : undefined,
    operation: operations.has(operation) ? operation : undefined,
    outcome: outcomes.has(outcome) ? outcome : undefined,
    errorCode: errorCodes.has(errorCode) ? errorCode : undefined,
    errorType: validType(errorType) || errorType === 'AggregateError' ? errorType : undefined,
    source: validLocation(source, line) ? source : undefined,
    line: validLocation(source, line) ? line : undefined,
    systemCall: systemCalls.has(systemCall) ? systemCall : undefined,
    sqliteCode: Number.isInteger(sqliteCode) && sqliteCode >= 0 && sqliteCode <= 65535 ? sqliteCode : undefined,
    area: clientAreas.has(area) ? area : undefined,
    code: clientCodes.has(code) ? code : undefined,
  }
}

export function errorDetails(error) {
  return {
    errorCode: error?.code,
    errorType: error?.name,
    systemCall: error?.syscall,
    sqliteCode: error?.errcode,
  }
}

function logFile(path) {
  const stats = lstatSync(path, { throwIfNoEntry: false })
  if (stats && (!stats.isFile() || stats.nlink !== 1)) throw new Error('Недопустимый файл журнала.')
  return stats
}

export function createLogger({ dataDir, maxBytes = 1024 * 1024, archives = 3 }) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 512 ||
      !Number.isInteger(archives) || archives < 1 || archives > 9) {
    throw new RangeError('Недопустимые параметры журнала.')
  }
  let reportedFailure = false

  function rotate(filename) {
    const files = Array.from({ length: archives + 1 }, (_, index) => index ? `${filename}.${index}` : filename)
    const present = files.map(logFile)
    if (present[archives]) unlinkSync(files[archives])
    for (let index = archives - 1; index >= 0; index--) {
      if (present[index]) renameSync(files[index], files[index + 1])
    }
  }

  return {
    record(event, fields = {}) {
      if (!events.has(event)) return
      const line = JSON.stringify({ at: new Date().toISOString(), event, ...safeFields(fields) }) + '\n'
      const lineBytes = Buffer.byteLength(line)
      if (lineBytes > maxBytes) return
      try {
        mkdirSync(dataDir, { recursive: true, mode: 0o700 })
        const directory = join(realpathSync(dataDir), 'logs')
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        if (!lstatSync(directory).isDirectory()) throw new Error('Недопустимая папка журнала.')
        const filename = join(directory, 'lad.jsonl')
        const stats = logFile(filename)
        if ((stats?.size ?? 0) + lineBytes > maxBytes) rotate(filename)
        const flags = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0)
        const file = openSync(filename, flags, 0o600)
        try {
          const current = fstatSync(file)
          if (!current.isFile() || current.nlink !== 1) throw new Error('Недопустимый файл журнала.')
          if (current.size + lineBytes <= maxBytes) writeFileSync(file, line)
        } finally {
          closeSync(file)
        }
        reportedFailure = false
      } catch (error) {
        if (!reportedFailure) {
          const code = errorCodes.has(error?.code) ? ` (${error.code})` : ''
          console.error(`Журнал Лада недоступен${code}.`)
          reportedFailure = true
        }
      }
    },
  }
}
