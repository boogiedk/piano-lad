import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { addUser } from './users.mjs'

test('Сервер отклоняет неполную конфигурацию и принимает только свой защищённый источник', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'lad-origin-'))
  t.after(() => rm(dataDir, { recursive: true, force: true, maxRetries: 3 }))
  process.env.LAD_CONTAINER = '1'
  process.env.LAD_ORIGIN = ''
  await assert.rejects(import('./server.mjs?empty'), /HTTPS/)
  for (const [i, value] of [
    'http://lad.example.org', 'http://localhost.example.org', 'http://0.0.0.0:8790',
    'https://lad.example.org/', 'https://user@lad.example.org', 'https://lad.example.org/test',
    'https://lad.example.org?query', 'https://lad.example.org#part', 'invalid', 'http://127.0.0.1:0',
  ].entries()) {
    process.env.LAD_ORIGIN = value
    await assert.rejects(import('./server.mjs?bad=' + i), /HTTPS/)
  }
  process.env.LAD_ORIGIN = 'http://127.0.0.1:8790'
  await import('./server.mjs?container')
  delete process.env.LAD_CONTAINER
  const origin = process.env.LAD_ORIGIN = 'https://lad.example.org'
  const { startServer } = await import('./server.mjs?deployed')
  const password = randomBytes(21).toString('hex')
  await addUser({ dataDir, login: 'control', password })
  const instance = await startServer({ port: 0, dataDir })
  try {
    assert.equal(instance.origin, origin)
    const send = (Origin, Host = 'lad.example.org') => new Promise((resolve,reject) => {
      const req = request({hostname:'127.0.0.1', port:instance.port, method:'POST', path:'/api/login',
        headers:{Host, Origin, 'Content-Type':'application/json','X-Forwarded-Host':'lad.example.org'}}, res => {
        res.resume()
        res.on('end',()=>resolve({code:res.statusCode, secure: /; Secure/.test(res.headers['set-cookie']?.[0] ?? '')}))
      })
      req.on('error', reject)
      req.end(JSON.stringify({login:'control', password}))
    })
    assert.equal((await send('https://other.invalid')).code,403)
    assert.equal((await send(origin, 'foreign.invalid')).code,403)
    assert.deepEqual(await send(origin), {code:200, secure:true})
  } finally { await instance.close() }
})
