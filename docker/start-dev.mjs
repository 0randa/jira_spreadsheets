// Node built-ins: dependency checks, readiness checks, and process supervision.
import { spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

export async function checkStartup(cwd, env) {
  for (const file of ['node_modules/typescript/bin/tsc', 'frontend/node_modules/vite/bin/vite.js']) {
    try {
      await access(path.join(cwd, file))
    } catch {
      throw new Error('Dependencies are missing. Run: docker compose run --rm dev npm run install:all')
    }
  }

  const missing = ['FORGE_EMAIL', 'FORGE_API_TOKEN', 'FORGE_ENVIRONMENT']
    .filter(name => !env[name]?.trim())
  if (missing.length) throw new Error(`Set ${missing.join(', ')} in your private .env before starting development.`)

  const environment = env.FORGE_ENVIRONMENT.trim()
  if (['production', 'staging'].includes(environment.toLowerCase())) {
    throw new Error('Use a personal development environment for the Forge tunnel, not production or staging.')
  }
  return environment
}

function probeVite(signal) {
  return new Promise(resolve => {
    const request = http.get('http://127.0.0.1:5173/', { signal, timeout: 1000 }, response => {
      response.resume()
      resolve(response.statusCode === 200)
    })
    request.on('timeout', () => request.destroy())
    request.on('error', () => resolve(false))
  })
}

export async function waitForVite(signal, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (!signal.aborted && Date.now() < deadline) {
    if (await probeVite(signal)) return
    await delay(200, undefined, { signal })
  }
  signal.throwIfAborted()
  throw new Error('Vite did not become ready on port 5173 within 30 seconds.')
}

// Detached process groups let shutdown reach npm/Forge grandchildren too.
function signalGroup(child, signal) {
  if (!child.pid) return
  try {
    process.kill(-child.pid, signal)
  } catch (error) {
    if (error.code !== 'ESRCH') throw error
  }
}

export async function runDevelopment({
  cwd = process.cwd(),
  env = process.env,
  spawnProcess = spawn,
  ready = waitForVite,
  killGroup = signalGroup,
  signals = process,
  log = console.error,
  shutdownTimeoutMs = 5000,
} = {}) {
  const environment = await checkStartup(cwd, env)
  const controller = new AbortController()
  const children = []
  let stopping = false
  let complete
  const completed = new Promise(resolve => { complete = resolve })

  async function stop(code) {
    if (stopping) return
    stopping = true
    controller.abort()
    signals.off('SIGINT', interrupt)
    signals.off('SIGTERM', terminate)
    for (const { child } of children) killGroup(child, 'SIGTERM')
    let timer
    await Promise.race([
      Promise.all(children.map(entry => entry.exited)),
      new Promise(resolve => { timer = setTimeout(resolve, shutdownTimeoutMs) }),
    ])
    clearTimeout(timer)
    // Also reap descendants that ignored SIGTERM after their parent exited.
    for (const { child } of children) killGroup(child, 'SIGKILL')
    complete(code)
  }

  const interrupt = () => { void stop(130) }
  const terminate = () => { void stop(143) }
  signals.on('SIGINT', interrupt)
  signals.on('SIGTERM', terminate)

  function launch(command, args, childEnv = env) {
    const child = spawnProcess(command, args, { cwd, env: childEnv, stdio: 'inherit', detached: true })
    let exited
    const entry = { child, exited: new Promise(resolve => { exited = resolve }) }
    children.push(entry)
    child.once('error', error => {
      exited()
      log(`Could not start ${command}: ${error.message}`)
      void stop(1)
    })
    child.once('exit', (code, signal) => {
      exited()
      if (!stopping) {
        log(`${command} stopped unexpectedly${signal ? ` (${signal})` : ` (exit ${code})`}. Stopping development.`)
        void stop(code || 1)
      }
    })
  }

  try {
    // Vite does not need the developer's Forge authentication variables.
    const viteEnv = { ...env }
    delete viteEnv.FORGE_EMAIL
    delete viteEnv.FORGE_API_TOKEN
    launch('npm', ['run', 'dev', '--prefix', 'frontend', '--', '--host', '0.0.0.0', '--port', '5173', '--strictPort'], viteEnv)
    await ready(controller.signal)
    if (!stopping) launch('forge', ['tunnel', '-e', environment])
  } catch (error) {
    if (!stopping) {
      log(error.message)
      void stop(1)
    }
  }
  return completed
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.exitCode = await runDevelopment()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
