// Run explicitly with node --test; keep these Node tests out of Vitest discovery.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'

// Docker startup logic under test; application tests remain unchanged.
import { checkStartup, runDevelopment } from './start-dev.mjs'

async function fixture(t) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'forge-dev-test-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  for (const file of ['node_modules/typescript/bin/tsc', 'frontend/node_modules/vite/bin/vite.js']) {
    await mkdir(path.dirname(path.join(cwd, file)), { recursive: true })
    await writeFile(path.join(cwd, file), '')
  }
  return {
    cwd,
    env: { FORGE_EMAIL: 'example@example.com', FORGE_API_TOKEN: 'test-only-token', FORGE_ENVIRONMENT: 'example-dev' },
  }
}

async function harness(t, overrides = {}) {
  const config = await fixture(t)
  const children = []
  const signals = new EventEmitter()
  const kills = []
  const logs = []
  const result = runDevelopment({
    ...config,
    signals,
    log: message => logs.push(message),
    ready: async () => {},
    spawnProcess(command, args, options) {
      const child = new EventEmitter()
      children.push({ child, command, args, options })
      return child
    },
    killGroup(child, signal) {
      kills.push(signal)
      queueMicrotask(() => child.emit('exit', null, signal))
    },
    ...overrides,
  })
  t.after(async () => {
    signals.emit('SIGTERM')
    await result
  })
  return { ...config, children, signals, kills, logs, result }
}

async function until(condition) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    if (condition()) return
    await setImmediate()
  }
  assert.fail('Expected startup event did not occur')
}

test('missing dependencies explain the explicit install command', async t => {
  const { cwd, env } = await fixture(t)
  await rm(path.join(cwd, 'frontend/node_modules'), { recursive: true })
  await assert.rejects(checkStartup(cwd, env), /docker compose run --rm dev npm run install:all/)
})

test('missing settings report names without exposing supplied credentials', async t => {
  const { cwd, env } = await fixture(t)
  await assert.rejects(checkStartup(cwd, { ...env, FORGE_EMAIL: '', FORGE_ENVIRONMENT: ' ' }), error => {
    assert.match(error.message, /FORGE_EMAIL, FORGE_ENVIRONMENT/)
    assert.ok(!error.message.includes(env.FORGE_API_TOKEN))
    return true
  })
})

test('only personal environments may be used for development startup', async t => {
  const { cwd, env } = await fixture(t)
  for (const environment of ['production', 'staging', ' Production ']) {
    await assert.rejects(checkStartup(cwd, { ...env, FORGE_ENVIRONMENT: environment }), /personal development environment/)
  }
  assert.equal(await checkStartup(cwd, { ...env, FORGE_ENVIRONMENT: ' example-dev ' }), 'example-dev')
})

test('Vite must be ready before Forge starts; credentials stay out of the Vite process', async t => {
  let releaseReady
  const ready = new Promise(resolve => { releaseReady = resolve })
  const h = await harness(t, { ready: () => ready })
  await until(() => h.children.length === 1)
  const vite = h.children[0]
  assert.equal(vite.command, 'npm')
  assert.deepEqual(vite.args, ['run', 'dev', '--prefix', 'frontend', '--', '--host', '0.0.0.0', '--port', '5173', '--strictPort'])
  assert.equal(vite.options.env.FORGE_API_TOKEN, undefined)
  assert.equal(vite.options.env.FORGE_EMAIL, undefined)
  assert.equal(vite.options.detached, true)
  releaseReady()
  await until(() => h.children.length === 2)
  assert.deepEqual(h.children[1].args, ['tunnel', '-e', 'example-dev'])
  assert.equal(h.children[1].options.env.FORGE_API_TOKEN, h.env.FORGE_API_TOKEN)
  h.signals.emit('SIGTERM')
  assert.equal(await h.result, 143)
  assert.deepEqual(h.kills, ['SIGTERM', 'SIGTERM', 'SIGKILL', 'SIGKILL'])
  assert.equal(h.signals.listenerCount('SIGINT'), 0)
  assert.equal(h.signals.listenerCount('SIGTERM'), 0)
})

test('a failed Forge child stops Vite and preserves the failure status', async t => {
  const h = await harness(t)
  await until(() => h.children.length === 2)
  h.children[1].child.emit('exit', 7, null)
  assert.equal(await h.result, 7)
  assert.ok(h.logs.some(message => message.includes('forge stopped unexpectedly')))
  assert.ok(h.kills.includes('SIGTERM'))
})

test('unexpected successful child exit still fails development startup', async t => {
  const h = await harness(t)
  await until(() => h.children.length === 2)
  h.children[0].child.emit('exit', 0, null)
  assert.equal(await h.result, 1)
})

test('readiness timeout stops Vite without starting Forge', async t => {
  const h = await harness(t, { ready: async () => { throw new Error('Readiness timed out') } })
  assert.equal(await h.result, 1)
  assert.equal(h.children.length, 1)
  assert.deepEqual(h.logs, ['Readiness timed out'])
})

test('spawn errors stop the other process', async t => {
  const h = await harness(t)
  await until(() => h.children.length === 2)
  h.children[1].child.emit('error', new Error('ENOENT'))
  assert.equal(await h.result, 1)
  assert.ok(h.logs.some(message => message.includes('Could not start forge')))
})

test('Ctrl+C during readiness cancels startup and never launches Forge', async t => {
  const h = await harness(t, {
    ready: signal => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }),
  })
  await until(() => h.children.length === 1)
  h.signals.emit('SIGINT')
  assert.equal(await h.result, 130)
  assert.equal(h.children.length, 1)
})

test('shutdown escalates when a child ignores SIGTERM', async t => {
  const kills = []
  const h = await harness(t, {
    shutdownTimeoutMs: 10,
    killGroup(child, signal) { kills.push(signal) },
  })
  await until(() => h.children.length === 2)
  h.signals.emit('SIGTERM')
  assert.equal(await h.result, 143)
  assert.deepEqual(kills, ['SIGTERM', 'SIGTERM', 'SIGKILL', 'SIGKILL'])
})
