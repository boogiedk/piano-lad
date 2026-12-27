import {validLocation,validType} from './app/diagnostics.js'
import { randomBytes } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { pieces } from './app/material.js'
import { isAppPath } from './app/routes.js'
import { openStore } from './db.mjs'
import { clientAreas, clientCodes, createLogger, errorDetails, requestIdPattern } from './logger.mjs'
import {
  decodeJson, MAX_BODY_BYTES, normalizeLogin, rateLimiter, RequestError,
  SESSION_MAX_AGE, tokenDigest, validateSave, validPassword, verifyPassword,
} from './security.mjs'

// Only the isolated Docker network needs a non-loopback listener. The public
// origin is fixed by the operator and never inferred from forwarding headers.
const serviceOrigin = process.env.LAD_ORIGIN || ''
const container = process.env.LAD_CONTAINER === '1'
function validOrigin(value) {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  if (value !== url.origin || !url.hostname || url.port === '0') return false
  return url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))
}
if ((serviceOrigin || container) && !validOrigin(serviceOrigin)) {
  throw new Error('Укажите LAD_ORIGIN без пути и завершающего слеша. Нужен HTTPS или локальный HTTP на 127.0.0.1 или localhost.')
}
const HOST = container ? '0.0.0.0' : '127.0.0.1'
const PORT = 8790
const defaultDataDir = fileURLToPath(new URL('./data/', import.meta.url))
const cookieName = 'lad_studio'
const diagnosticFields = new Set(['event', 'area', 'code', 'requestId', 'errorType', 'source', 'line'])
const apiRoutes = new Map([
  ['GET /api/state', 'state'],
  ['POST /api/login', 'login'],
  ['POST /api/logout', 'logout'],
  ['POST /api/save', 'save'],
  ['POST /api/diagnostics', 'diagnostics'],
])
const contentSecurityPolicy = [
  "default-src 'self'", "base-uri 'none'", "frame-ancestors 'none'",
  "form-action 'self'", "object-src 'none'", "worker-src 'none'",
  "img-src 'self' data:", "style-src 'self' 'unsafe-inline'",
].join('; ')
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

function responseHeaders(response, requestId) {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Security-Policy', contentSecurityPolicy)
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  response.setHeader('Referrer-Policy', 'same-origin')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('X-Frame-Options', 'DENY')
  response.setHeader('X-Request-Id', requestId)
}

function json(response, status, value, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers })
  response.end(JSON.stringify(value))
}

function readCookie(request) {
  const matches = (request.headers.cookie ?? '').split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(cookieName + '='))
  if (matches.length !== 1) return
  const token = matches[0].slice(cookieName.length + 1)
  if (/^[A-Za-z0-9_-]{43}$/.test(token)) return tokenDigest(token)
}

function sessionCookie(value, maxAge) {
  return `${cookieName}=${value}; Path=/api; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${serviceOrigin.startsWith('https://') ? '; Secure' : ''}`
}

async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  const type = request.headers['content-type'] ?? ''
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(type) ||
      (request.headers['content-encoding'] ?? 'identity') !== 'identity') {
    throw new RequestError(415, 'json_required')
  }
  if (Number(request.headers['content-length']) > maxBytes) {
    throw new RequestError(413, 'body_too_large')
  }
  let bytes = 0
  const chunks = []
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > maxBytes) throw new RequestError(413, 'body_too_large')
    chunks.push(chunk)
  }
  return decodeJson(Buffer.concat(chunks, bytes))
}

function requestPath(url) {
  try {
    const path = decodeURIComponent(url.split('?')[0])
    if (!/^\/[A-Za-z0-9._/-]*$/.test(path) || path.includes('//') ||
        path.split('/').some((name) => name.startsWith('.'))) {
      throw new RequestError(404, 'not_found')
    }
    return path
  } catch {
    throw new RequestError(404, 'not_found')
  }
}

function within(directory, file) {
  const path = relative(directory, file)
  return path !== '' && !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

async function sendAsset(request, response, name, appDir, status = 200) {
  const type = mimeTypes[extname(name)]
  if (!type || /(?:^|\/)sw\.js$/i.test(name)) {
    throw new RequestError(404, 'not_found')
  }
  try {
    const file = await realpath(resolve(appDir, '.' + name))
    if (!within(appDir, file) || !(await stat(file)).isFile()) throw new RequestError(404, 'not_found')
    const body = await readFile(file)
    response.writeHead(status, { 'Content-Type': type, 'Content-Length': body.length })
    response.end(request.method === 'HEAD' ? undefined : body)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') throw new RequestError(404, 'not_found')
    throw error
  }
}

function acceptsHtml(request) {
  return (request.headers.accept ?? '').split(',').some((value) => {
    const [format, ...parameters] = value.toLowerCase().split(';').map((part) => part.trim())
    const quality = parameters.find((part) => /^q\s*=/.test(part))
    return format === 'text/html' && (quality === undefined || Number(quality.split('=')[1]) > 0)
  })
}

async function servePage(request, response, path, appDir, context) {
  if (request.method !== 'GET' && request.method !== 'HEAD') throw new RequestError(405, 'method_not_allowed')
  if (request.headers['service-worker'] !== undefined || /^\/(?:data|logs|private)(?:\/|$)/i.test(path)) {
    throw new RequestError(404, 'not_found')
  }
  if (path.includes('.') || /^\/assets(?:\/|$)/i.test(path)) {
    context.route = 'asset'
    return sendAsset(request, response, path, appDir)
  }
  if (isAppPath(path)) {
    context.route = 'application'
    return sendAsset(request, response, '/index.html', appDir)
  }
  if (acceptsHtml(request)) {
    context.route = 'missing_page'
    context.errorCode = 'not_found'
    return sendAsset(request, response, '/index.html', appDir, 404)
  }
  throw new RequestError(404, 'not_found')
}

function verifySource(request, origin) {
  const origins = request.headersDistinct.origin ?? []
  const fetchSite = request.headers['sec-fetch-site']
  if (origins.length > 1 || (origins.length === 1 && origins[0] !== origin) ||
      (request.method === 'POST' && origins[0] !== origin) ||
      (fetchSite !== undefined && fetchSite !== 'same-origin' && fetchSite !== 'none')) {
    throw new RequestError(403, 'wrong_origin')
  }
}

async function login(request, response, store, limiter, previousDigest, context) {
  const body = await readJson(request)
  const name = normalizeLogin(body.login)
  if (!name || !validPassword(body.password)) throw new RequestError(401, 'invalid_credentials')
  const wait = limiter.begin(name, Date.now())
  if (wait !== 0) {
    context.errorCode = 'login_limited'
    return json(response, 429, { error: 'login_limited' }, { 'Retry-After': wait })
  }
  let success = false
  try {
    const account = store.userForLogin(name)
    if (!(await verifyPassword(body.password, account?.passwordHash))) {
      throw new RequestError(401, 'invalid_credentials')
    }
    const token = randomBytes(32).toString('base64url')
    const digest = tokenDigest(token)
    const now = Date.now()
    const state = store.issueSession(account, previousDigest, digest, now, now + 1000 * SESSION_MAX_AGE)
    if (!state) throw new RequestError(401, 'invalid_credentials')
    context.sessionDigest = digest
    success = true
    json(response, 200, state, { 'Set-Cookie': sessionCookie(token, SESSION_MAX_AGE) })
  } finally {
    limiter.finish(name, success)
  }
}

function createDiagnostics(log) {
  const recent = new Map()
  const reports = new Map()
  let windowEnd = 0
  let submitted = 0
  return {
    remember(requestId, digest) {
      recent.set(requestId, { digest, expiresAt: performance.now() + 120000 })
      if (recent.size > 512) recent.delete(recent.keys().next().value)
    },
    async submit(request, response, context, digest) {
      const now = performance.now()
      if (now >= windowEnd) {
        reports.clear()
        windowEnd = now + 60000
        submitted = 0
      }
      const count = reports.get(digest) ?? 0
      if (count >= 12 || submitted >= 120) {
        context.errorCode = 'diagnostics_limited'
        return json(response, 429, { error: 'diagnostics_limited' }, { 'Retry-After': Math.ceil((windowEnd - now) / 1000) })
      }
      reports.set(digest, count + 1)
      submitted++
      const body = await readJson(request, 512)
      if (Object.keys(body).some((key) => !diagnosticFields.has(key)) ||
          body.event !== 'client_error' || !clientAreas.has(body.area) || !clientCodes.has(body.code) ||
          (('source' in body || 'line' in body) && !validLocation(body.source, body.line)) ||
          ('errorType' in body && !validType(body.errorType)) ||
          ('requestId' in body && (typeof body.requestId !== 'string' || !requestIdPattern.test(body.requestId)))) {
        throw new RequestError(400, 'invalid_diagnostics')
      }
      const known = recent.get(body.requestId)
      const relatedRequestId = known?.digest === digest && known.expiresAt > performance.now() ? body.requestId : undefined
      log.record(body.event, { requestId: context.requestId, relatedRequestId, area: body.area, code: body.code,
        errorType: body.errorType, source: body.source, line: body.line })
      response.writeHead(204)
      response.end()
    },
  }
}

async function serveApi(request, response, context, store, limiter, diagnostics, origin) {
  verifySource(request, origin)
  const digest = readCookie(request)
  switch (context.route) {
    case 'state': {
      const state = store.readState(digest, Date.now())
      if (!state) throw new RequestError(401, 'sign_in_required')
      context.sessionDigest = digest
      return json(response, 200, state)
    }
    case 'login':
      return login(request, response, store, limiter, digest, context)
    case 'logout':
      if (request.headers['transfer-encoding'] || Number(request.headers['content-length']) > 0) {
        await readJson(request)
      }
      store.revokeSession(digest)
      return json(response, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) })
    case 'save': {
      if (!store.userForSession(digest, Date.now())) throw new RequestError(401, 'sign_in_required')
      context.sessionDigest = digest
      const body = await readJson(request)
      validateSave(body, new Set(pieces.map(piece => piece.id)))
      store.save(digest, Date.now(), body)
      return json(response, 200, { ok: true })
    }
    case 'diagnostics':
      if (!store.userForSession(digest, Date.now())) throw new RequestError(401, 'sign_in_required')
      return diagnostics.submit(request, response, context, digest)
    default:
      throw new RequestError(404, 'not_found')
  }
}

export async function startServer({ port = PORT, dataDir = process.env.LAD_DATA_DIR || defaultDataDir } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('Недопустимый номер порта.')
  const log = createLogger({ dataDir })
  const diagnostics = createDiagnostics(log)
  log.record('server_start')
  let appDir
  let store
  let operation = 'app_directory'
  try {
    const studioDir = await realpath(fileURLToPath(new URL('./', import.meta.url)))
    appDir = resolve(studioDir, 'app')
    if (relative(appDir, await realpath(appDir))) throw new Error('Папка приложения перенаправлена.')
    operation = 'open_database'
    store = openStore(dataDir)
  } catch (error) {
    log.record('server_start_failed', { operation, ...errorDetails(error) })
    throw error
  }
  const limiter = rateLimiter()
  const sockets = new WeakMap()
  let origin
  let hostHeader
  async function handle(request, response, expectationFailed = false) {
    const started = performance.now()
    const requestId = randomBytes(6).toString('hex')
    const method = ['GET', 'HEAD', 'POST', 'OPTIONS'].includes(request.method) ? request.method : 'OTHER'
    const context = { requestId, method, route: 'rejected' }
    let api = false
    let socket = sockets.get(request.socket)
    if (!socket) {
      socket = { active: 0, requests: 0 }
      sockets.set(request.socket, socket)
    }
    socket.active++
    socket.requests++
    responseHeaders(response, requestId)
    if (socket.requests >= 100) response.setHeader('Connection', 'close')

    function summary() {
      const { route, errorCode } = context
      return { requestId, method, route, errorCode, durationMs: Math.round(performance.now() - started) }
    }

    response.once('finish', () => {
      const status = response.statusCode
      const fields = { ...summary(), status }
      if (api || status >= 400) log.record('request', fields)
      if (context.route === 'login' || context.route === 'logout') {
        const outcome = status < 400 ? 'success' : status === 429 ? 'limited' : status < 500 ? 'denied' : 'failed'
        log.record('auth', { ...fields, outcome })
      }
    })
    response.once('close', () => {
      socket.active--
      if (!response.writableFinished) {
        if (socket.timedOut) context.errorCode = 'ETIMEDOUT'
        log.record('request_aborted', summary())
      }
    })

    try {
      if (request.headersDistinct.host?.length !== 1 || request.headers.host !== hostHeader) {
        throw new RequestError(403, 'wrong_host')
      }
      if (socket.requests > 100) throw new RequestError(503, 'too_many_requests')
      if (expectationFailed) throw new RequestError(417, 'expectation_failed')
      const path = requestPath(request.url)
      api = /^\/api(?:\/|$)/i.test(path)
      if (api) {
        context.route = apiRoutes.get(method + ' ' + path) ?? 'unknown_api'
        await serveApi(request, response, context, store, limiter, diagnostics, origin)
      } else {
        await servePage(request, response, path, appDir, context)
      }
    } catch (error) {
      const known = error instanceof RequestError
      context.errorCode = known ? error.code : 'server_error'
      if (!known) log.record('server_error', { ...summary(), operation: 'request', ...errorDetails(error) })
      if (!response.destroyed && !response.headersSent) {
        const headers = request.readableEnded ? {} : { Connection: 'close' }
        json(response, known ? error.status : 500, { error: context.errorCode }, headers)
      }
    } finally {
      if (context.sessionDigest) diagnostics.remember(requestId, context.sessionDigest)
    }
  }

  const server = createServer({
    headersTimeout: 5000,
    requestTimeout: 15000,
    keepAliveTimeout: 3000,
    connectionsCheckingInterval: 1000,
    maxHeaderSize: 8192,
  }, handle)
  server.on('checkExpectation', (request, response) => handle(request, response, true))
  server.on('clientError', (error, socket) => {
    const requestId = randomBytes(6).toString('hex')
    const overflow = error.code === 'HPE_HEADER_OVERFLOW'
    const timeout = error.code === 'ERR_HTTP_REQUEST_TIMEOUT'
    const status = overflow ? 431 : timeout ? 408 : 400
    log.record('request_aborted', { requestId, route: 'http', status, ...errorDetails(error) })
    if (!socket.writable || sockets.get(socket)?.active || error.code === 'ECONNRESET') {
      socket.destroy()
      return
    }
    const reason = overflow ? 'Request Header Fields Too Large' : timeout ? 'Request Timeout' : 'Bad Request'
    socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Request-Id: ${requestId}\r\nContent-Length: 0\r\n\r\n`)
  })
  server.setTimeout(15000, (socket) => {
    const state = sockets.get(socket)
    if (state) state.timedOut = true
    socket.destroy()
  })
  server.maxConnections = 32

  try {
    await new Promise((ready, fail) => {
      server.once('error', fail)
      server.listen(port, HOST, () => {
        server.off('error', fail)
        const address = server.address()
        hostHeader = serviceOrigin ? new URL(serviceOrigin).host : HOST + ':' + address.port
        origin = serviceOrigin || 'http://' + hostHeader
        ready()
      })
    })
  } catch (error) {
    log.record('server_start_failed', { operation: 'listen', ...errorDetails(error) })
    store.close()
    throw error
  }
  log.record('server_ready')
  server.on('error', (error) => log.record('server_error', { operation: 'listen', ...errorDetails(error) }))

  let closing
  return {
    origin,
    port: server.address().port,
    close() {
      closing ??= new Promise((done, fail) => {
        log.record('server_stop')
        server.close((error) => {
          try {
            store.close()
            if (error) throw error
            log.record('server_stopped')
            done()
          } catch (closeError) {
            log.record('server_stop_failed', { operation: 'close', ...errorDetails(closeError) })
            fail(closeError)
          }
        })
      })
      return closing
    },
  }
}

if (import.meta.main) {
  try {
    const instance = await startServer()
    console.log('Лад запущен. ' + instance.origin)
    const stop = () => instance.close().catch(() => {
      console.error('Лад завершился с ошибкой. Проверьте локальный журнал.')
      process.exitCode = 1
    })
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? 'Порт 8790 уже занят.' : 'Лад не запустился. Проверьте папку приложения и доступ к базе.')
    process.exitCode = 1
  }
}
