import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, fsyncSync, mkdirSync, openSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { openStore } from './db.mjs'
import { hashPassword, MAX_PASSWORD_BYTES, normalizeLogin, validPassword } from './security.mjs'

const defaultDataDir = fileURLToPath(new URL('./data/', import.meta.url))
class AccountError extends Error {}

async function addAccount({ dataDir, login, password }, afterInsert) {
  const normalized = normalizeLogin(login)
  if (!normalized || !validPassword(password)) throw new AccountError('Недопустимый логин или пароль.')
  const hash = await hashPassword(password)
  const store = openStore(dataDir)
  try {
    const user = store.addUser(normalized, hash, afterInsert)
    if (!user) throw new AccountError('Такой логин уже есть.')
    return user
  } finally {
    store.close()
  }
}

export async function addUser(options) {
  return addAccount(options)
}

function readHiddenPassword() {
  if (!process.stdin.isTTY) {
    throw new AccountError('Для скрытого ввода нужен терминал. Для канала используйте --password-stdin.')
  }
  // Readline переводит терминал в режим без эха, а его собственный вывод отбрасывается.
  const muted = new Writable({ write(_chunk, _encoding, done) { done() } })
  const terminal = createInterface({ input: process.stdin, output: muted, terminal: true, historySize: 0 })
  return new Promise((resolvePassword, reject) => {
    let password
    let confirmation
    terminal.once('close', () => {
      process.stderr.write('\n')
      if (confirmation === undefined) reject(new AccountError('Ввод пароля прерван.'))
      else if (password !== confirmation) reject(new AccountError('Пароли различаются.'))
      else resolvePassword(password)
    })
    terminal.once('error', () => terminal.close())
    terminal.once('SIGINT', () => terminal.close())
    terminal.on('line', (line) => {
      if (password === undefined) {
        password = line
        process.stderr.write('\nПовторите пароль: ')
      } else {
        confirmation = line
        terminal.close()
      }
    })
    process.stderr.write('Пароль: ')
  })
}

async function readStdinPassword() {
  if (process.stdin.isTTY) {
    throw new AccountError('Для скрытого ввода в терминале запустите команду без --password-stdin.')
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of process.stdin) {
    bytes += chunk.length
    if (bytes > MAX_PASSWORD_BYTES + 2) throw new AccountError('Недопустимый пароль.')
    chunks.push(chunk)
  }
  let password
  try {
    password = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
      .decode(Buffer.concat(chunks, bytes)).replace(/\r?\n$/, '')
  } catch {
    throw new AccountError('Пароль из стандартного ввода должен быть строкой UTF-8.')
  }
  if (/[\r\n]/.test(password)) throw new AccountError('Передайте пароль одной строкой.')
  return password
}

function restrictWindowsFile(filename) {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    '$file = $env:LAD_PASSWORD_FILE',
    '$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User',
    '$acl = [System.IO.File]::GetAccessControl($file)',
    '$acl.SetAccessRuleProtection($true, $false)',
    'foreach ($rule in @($acl.Access)) { $acl.RemoveAccessRuleAll($rule) }',
    '$rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, "FullControl", "Allow")',
    '$acl.SetAccessRule($rule)',
    '[System.IO.File]::SetAccessControl($file, $acl)',
    '$effective = [System.IO.File]::GetAccessControl($file)',
    '$rules = @($effective.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]))',
    'if (!$effective.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $sid.Value -or $rules[0].AccessControlType -ne "Allow" -or $rules[0].FileSystemRights -ne "FullControl") { exit 1 }',
  ].join('; ')
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, LAD_PASSWORD_FILE: filename },
    stdio: 'ignore',
    windowsHide: true,
    timeout: 10000,
  })
}

async function createGeneratedUser(dataDir, login) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const base = realpathSync(dataDir)
  const directory = join(base, 'private')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  if (relative(directory, realpathSync(directory))) throw new AccountError('Папка private перенаправлена. Выберите обычную папку.')

  const filename = join(directory, 'lad-' + login + '.txt')
  const password = randomBytes(24).toString('base64url')
  let createdFile = false
  try {
    await addAccount({ dataDir: base, login, password }, () => {
      const file = openSync(filename, 'wx', 0o600)
      createdFile = true
      try {
        if (process.platform === 'win32') restrictWindowsFile(filename)
        writeFileSync(file, password + '\n', 'utf8')
        fsyncSync(file)
      } finally {
        closeSync(file)
      }
    })
  } catch (error) {
    if (createdFile) unlinkSync(filename)
    throw error
  }
  return filename
}

if (import.meta.main) {
  const [action, rawLogin, flag, ...rest] = process.argv.slice(2)
  if (action !== 'add' || !rawLogin || ![undefined, '--password-stdin', '--generate'].includes(flag) || rest.length) {
    console.error('Команда создания учётной записи — node users.mjs add <логин> [--password-stdin | --generate]')
    process.exitCode = 1
  } else {
    try {
      const login = normalizeLogin(rawLogin)
      if (!login) {
        throw new AccountError('Введите 3–48 латинских букв, цифр, точек, дефисов или подчёркиваний. Первый знак — буква или цифра.')
      }
      const dataDir = resolve(process.env.LAD_DATA_DIR || defaultDataDir)
      if (flag === '--generate') {
        const filename = await createGeneratedUser(dataDir, login)
        console.log('Учётная запись создана. Пароль записан в ' + filename)
      } else {
        const password = flag === '--password-stdin' ? await readStdinPassword() : await readHiddenPassword()
        await addUser({ dataDir, login, password })
        console.log('Учётная запись создана.')
      }
    } catch (error) {
      const message = error instanceof AccountError ? error.message :
        error.code === 'EEXIST' ? 'Файл пароля уже существует.' : 'Проверьте доступ к базе и права папки private.'
      console.error('Создание учётной записи прервано. ' + message)
      process.exitCode = 1
    }
  }
}
