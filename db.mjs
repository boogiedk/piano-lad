import { randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { MAX_PREFS_BYTES, RequestError } from './security.mjs'

const defaultDataDir = fileURLToPath(new URL('./data/', import.meta.url))
export const recentSessionLimit = 1000

// Слияние выполняется в той же транзакции, что и запись занятия.
// Оценки накапливаются, заметки изменяются по одной, остальные настройки заменяются.
export function mergePreferences(previous, patch, previousQueue) {
  const output = { ...previous, ...patch }
  for (const field of ['courseMarks', 'lessons']) {
    if (!Array.isArray(patch[field])) continue
    const saved = Array.isArray(previous[field]) ? previous[field] : []
    output[field] = [...new Set([...saved, ...patch[field]])]
  }
  for (const field of ['notes', 'answers', 'lessonHints']) {
    if (!patch[field]) continue
    const items = { ...previous[field] }
    for (const [id, value] of Object.entries(patch[field])) {
      if (!/^\d{1,2}$/.test(id)) continue
      if (field === 'lessonHints' && Number(id) < 40 && Number.isInteger(value) && value >= 0 && value < 128) items[id] = value
      if (field === 'notes' && typeof value === 'string') items[id] = value
      if (field === 'answers' && Number.isSafeInteger(value)) items[id] = Math.max(value, Number(items[id]) || 0)
    }
    output[field] = items
  }
  if (Array.isArray(previousQueue) && Array.isArray(patch.queue)) {
    const saved = Array.isArray(previous.queue) ? previous.queue : []
    const retained = saved.filter(key => !previousQueue.includes(key) || patch.queue.includes(key))
    const added = patch.queue.filter(key => !previousQueue.includes(key))
    output.queue = [...new Set([...retained, ...added])]
  }
  return output
}

export function openStore(dataDir = process.env.LAD_DATA_DIR || defaultDataDir) {
  const directory = resolve(dataDir)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const filename = join(directory, 'lad.sqlite')
  closeSync(openSync(filename, 'a', 0o600))
  const connection = new DatabaseSync(filename, { timeout: 5000 })

  function transaction(operation, mode = 'IMMEDIATE') {
    connection.exec('BEGIN ' + mode)
    try {
      const result = operation()
      connection.exec('COMMIT')
      return result
    } catch (error) {
      if (connection.isTransaction) connection.exec('ROLLBACK')
      throw error
    }
  }

  try {
    connection.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY NOT NULL,
        login TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_digest TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS auth_sessions_expires_at ON auth_sessions(expires_at);
      CREATE TABLE IF NOT EXISTS practice_sessions (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        session_id TEXT NOT NULL,
        at INTEGER NOT NULL,
        updated INTEGER NOT NULL,
        record TEXT NOT NULL,
        PRIMARY KEY (user_id, session_id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS practice_sessions_recent ON practice_sessions(user_id, at DESC, session_id);
      CREATE TABLE IF NOT EXISTS preferences (
        user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        value TEXT NOT NULL
      ) STRICT;
    `)

    const insertUser = connection.prepare(`
      INSERT INTO users (id, login, password_hash) VALUES (?, ?, ?)
      ON CONFLICT(login) DO NOTHING
    `)
    const findLogin = connection.prepare('SELECT id, login, password_hash AS passwordHash FROM users WHERE login = ?')
    const authUser = connection.prepare(`
      SELECT users.id, users.login FROM auth_sessions
      JOIN users ON users.id = auth_sessions.user_id
      WHERE auth_sessions.token_digest = ? AND auth_sessions.expires_at > ?
    `)
    const insertAuth = connection.prepare('INSERT INTO auth_sessions VALUES (?, ?, ?)')
    const revokeAuth = connection.prepare('DELETE FROM auth_sessions WHERE token_digest = ?')
    const expireAuth = connection.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?')
    const getSessions = connection.prepare(`
      SELECT record FROM practice_sessions WHERE user_id = ? ORDER BY at DESC, session_id LIMIT ?
    `)
    const getPrefs = connection.prepare('SELECT value FROM preferences WHERE user_id = ?')
    const saveSession = connection.prepare(`
      INSERT INTO practice_sessions (user_id, session_id, at, updated, record)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, session_id) DO UPDATE SET
        at = excluded.at, updated = excluded.updated, record = excluded.record
      WHERE excluded.updated > practice_sessions.updated
    `)
    const savePrefs = connection.prepare(`
      INSERT INTO preferences (user_id, value) VALUES (?, ?)
      ON CONFLICT(user_id) DO UPDATE SET value = excluded.value
    `)

    const readPrefs = (id) => JSON.parse(getPrefs.get(id)?.value ?? '{}')
    const readState = (user) => ({
      user,
      sessions: getSessions.all(user.id, recentSessionLimit).map(({ record }) => JSON.parse(record)),
      prefs: readPrefs(user.id),
    })
    const readUser = (digest, now) => digest ? authUser.get(digest, now) : undefined

    return {
      addUser(login, passwordHash, afterInsert) {
        return transaction(() => {
          const user = { id: randomUUID(), login }
          if (!insertUser.run(user.id, login, passwordHash).changes) return null
          afterInsert?.()
          return user
        })
      },
      userForLogin: (login) => findLogin.get(login),
      userForSession: readUser,
      readState(digest, now) {
        return transaction(() => {
          const user = readUser(digest, now)
          return user && readState(user)
        }, 'DEFERRED')
      },
      issueSession(account, previousDigest, digest, now, expiresAt) {
        return transaction(() => {
          const matched = findLogin.get(account.login)
          if (matched?.id !== account.id || matched.passwordHash !== account.passwordHash) return
          expireAuth.run(now)
          if (previousDigest) revokeAuth.run(previousDigest)
          insertAuth.run(digest, account.id, expiresAt)
          return readState({ id: account.id, login: account.login })
        })
      },
      revokeSession(digest) {
        if (digest) revokeAuth.run(digest)
      },
      save(digest, now, { userId, session, prefs, previousQueue }) {
        transaction(() => {
          const user = readUser(digest, now)
          if (!user) throw new RequestError(401, 'sign_in_required')
          if (userId !== user.id) throw new RequestError(403, 'wrong_user')
          if (session !== undefined) {
            saveSession.run(user.id, session.id, session.at, session.updated, JSON.stringify(session))
          }
          if (prefs !== undefined) {
            const value = JSON.stringify(mergePreferences(readPrefs(user.id), prefs, previousQueue))
            if (Buffer.byteLength(value) > MAX_PREFS_BYTES) throw new RequestError(413, 'prefs_too_large')
            savePrefs.run(user.id, value)
          }
        })
      },
      close: () => connection.close(),
    }
  } catch (error) {
    connection.close()
    throw error
  }
}
