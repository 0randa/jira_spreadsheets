import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { build } from 'vite'

test('Vite browser bundles export renderable worksheet icons, not CommonJS module objects', async () => {
  // Vitest's Node imports unwrap CJS differently from the browser build.
  const result = await build({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('../src/features/workbook/icons.ts', import.meta.url)),
        formats: ['es'],
        fileName: 'worksheet-icons',
      },
    },
  })
  const outputs = Array.isArray(result) ? result : [result]
  const entry = outputs.flatMap(output => 'output' in output ? output.output : [])
    .find(output => output.type === 'chunk' && output.isEntry)
  if (!entry || entry.type !== 'chunk') throw new Error('Missing browser icon bundle')
  const url = `data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`
  const icons = await import(/* @vite-ignore */ url)
  expect(typeof icons.AddIcon).toBe('function')
  expect(typeof icons.ArrowLeftIcon).toBe('function')
  expect(typeof icons.DownloadIcon).toBe('function')
  expect(typeof icons.RefreshIcon).toBe('function')
  // the header's sheet-type pill
  for (const name of ['GridIcon', 'WorkItemIcon', 'SprintIcon', 'UploadIcon']) {
    expect(typeof icons[name]).toBe('function')
  }
  expect(typeof icons.ChevronLeftIcon).toBe('function')
  expect(typeof icons.ChevronRightIcon).toBe('function')
  expect(typeof icons.CrossIcon).toBe('function')
})
