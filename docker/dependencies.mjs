// Node built-ins: fingerprint dependency inputs and run the existing npm installs.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const projects = [
  { dir: '.', executable: 'typescript/bin/tsc' },
  { dir: 'frontend', executable: 'vite/bin/vite.js' },
]
const files = ['package.json', 'package-lock.json']
const recordName = '.forge-dependency-state.json'
const recovery = 'Run from the repository root:\ndocker compose run --rm dev npm run install:all\ndocker compose up'

function recordPath(cwd, dir) {
  return path.join(cwd, dir, 'node_modules', recordName)
}

async function fingerprint(cwd, dir) {
  const hashes = {}
  for (const file of files) {
    hashes[file] = createHash('sha256').update(await readFile(path.join(cwd, dir, file))).digest('hex')
  }
  return hashes
}

export async function checkDependencies(cwd) {
  for (const { dir, executable } of projects) {
    const label = dir === '.' ? 'root' : dir
    try {
      await access(path.join(cwd, dir, 'node_modules', executable))
      const current = await fingerprint(cwd, dir)
      const recorded = JSON.parse(await readFile(recordPath(cwd, dir), 'utf8'))
      if (recorded?.version !== 1) throw new Error('Missing or invalid installation record')
      const changed = files.filter(file => recorded.hashes?.[file] !== current[file])
      if (changed.length) throw new Error(`Changed: ${changed.map(file => path.join(dir, file)).join(', ')}`)
    } catch (error) {
      throw new Error(`Dependencies for ${label} are missing, outdated, or unverified. ${error.message}\n${recovery}`)
    }
  }
}

function runNpm(args, cwd) {
  // npm_execpath preserves the npm version used by npm run, including on hosts.
  const npm = process.env.npm_execpath
  return spawnSync(npm ? process.execPath : 'npm', npm ? [npm, ...args] : args, { cwd, stdio: 'inherit' })
}

export async function installDependencies(cwd, run = runNpm) {
  // Invalidate both volumes first: a failed second install must not look current.
  for (const { dir } of projects) await rm(recordPath(cwd, dir), { force: true })
  const before = await Promise.all(projects.map(({ dir }) => fingerprint(cwd, dir)))
  for (const args of [['ci'], ['ci', '--prefix', 'frontend']]) {
    const result = run(args, cwd)
    if (result.error || result.status !== 0) {
      const error = new Error(`npm ${args.join(' ')} failed; dependency state was not recorded.`)
      error.exitCode = result.status || 1
      throw error
    }
  }

  for (const [index, { dir, executable }] of projects.entries()) {
    await access(path.join(cwd, dir, 'node_modules', executable))
    const after = await fingerprint(cwd, dir)
    if (files.some(file => after[file] !== before[index][file])) {
      throw new Error(`Dependency files changed during installation. ${recovery}`)
    }
  }

  try {
    for (const [index, { dir }] of projects.entries()) {
      const destination = recordPath(cwd, dir)
      await writeFile(`${destination}.tmp`, `${JSON.stringify({ version: 1, hashes: before[index] })}\n`)
      await rename(`${destination}.tmp`, destination)
    }
  } catch (error) {
    for (const { dir } of projects) await rm(recordPath(cwd, dir), { force: true })
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    await installDependencies(process.cwd())
    console.log('Root and frontend dependency state recorded.')
  } catch (error) {
    console.error(error.message)
    process.exitCode = error.exitCode || 1
  }
}
