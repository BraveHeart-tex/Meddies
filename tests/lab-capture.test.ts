import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, expect, test, vi } from 'vitest'
import { labCaptureSelection } from '../scripts/lab-capture-selection.mjs'

const { launch, spawnSync } = vi.hoisted(() => ({ launch: vi.fn(), spawnSync: vi.fn() }))
vi.mock('@playwright/test', () => ({ chromium: { launch } }))
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawnSync,
}))

const argv = process.argv
const exit = new Error('command exited')
let comparisonRoot: string | undefined
afterEach(async () => {
  process.argv = argv
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.resetModules()
  if (comparisonRoot) await rm(comparisonRoot, { recursive: true, force: true })
  comparisonRoot = undefined
})

async function capture(...args: string[]) {
  process.argv = ['node', 'scripts/lab-capture.mjs', '109-', ...args]
  const status = vi.spyOn(process, 'exit').mockImplementation(() => {
    throw exit
  })
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  spawnSync.mockReturnValue({ status: 0 })
  // Execute the command entry point while replacing only browser/process boundaries.
  const script = '../scripts/lab-capture.mjs'
  await expect(import(script)).rejects.toBe(exit)
  return { status, error }
}

test.each([
  "Executable doesn't exist at /cache/chromium/headless_shell",
  'error while loading shared libraries: libnspr4.so: cannot open shared object file',
])('browser setup failure stops builds and services: %s', async (details) => {
  launch.mockRejectedValue(new Error(details))
  const { status, error } = await capture()
  expect(status).toHaveBeenCalledWith(1)
  expect(spawnSync).not.toHaveBeenCalled()
  const diagnostic = error.mock.calls.flat().join('\n')
  expect(diagnostic).toContain('pnpm exec playwright install --with-deps chromium')
  expect(diagnostic).toContain(details)
})

test('successful preflight closes Chromium before continuing the existing capture flow', async () => {
  const close = vi.fn().mockResolvedValue(undefined)
  launch.mockResolvedValue({ newPage: vi.fn().mockResolvedValue({}), close })
  const { status } = await capture()
  expect(close).toHaveBeenCalledOnce()
  expect(launch).toHaveBeenCalledWith({ headless: true })
  expect(spawnSync.mock.calls.map(([command, args]) => [command, args])).toEqual([
    ['pnpm', ['worker:build']],
    ['pnpm', ['exec', 'playwright', 'test', ...labCaptureSelection('109-')]],
  ])
  expect(close.mock.invocationCallOrder[0]).toBeLessThan(spawnSync.mock.invocationCallOrder[0])
  expect(spawnSync.mock.calls[1][2].env).toMatchObject({
    MEDDIES_BROWSER_DEV: '1',
    MEDDIES_LAB_PREFIX: '109-',
    MEDDIES_LAB_SCALE: '',
  })
  expect(status).toHaveBeenCalledWith(0)
})

test.each(['238-a4', '238-', '193-b-drawer', '193-', '1'])(
  'routes %s to only frame cases',
  (prefix) => {
    const [spec, project, grep] = labCaptureSelection(prefix)
    expect(new RegExp(spec).test('browser/lab-capture.spec.ts')).toBe(true)
    expect(new RegExp(spec).test('browser/lab-capture-scanner.spec.ts')).toBe(false)
    expect(project).toBe('--project=phone')
    const selection = new RegExp(grep.slice('--grep='.length))
    expect(selection.test('@visual @lab-frame')).toBe(true)
    expect(selection.test('@visual @lab-scanner')).toBe(false)
    expect(selection.test('@visual @lab-review')).toBe(false)
  },
)

test.each(['515-', '515-a1', '5'])('keeps all existing review interactions for %s', (prefix) => {
  const selection = new RegExp(labCaptureSelection(prefix)[2].slice('--grep='.length))
  expect(selection.test('@visual @lab-review')).toBe(true)
  expect(selection.test('@visual @lab-frame')).toBe(true)
  expect(selection.test('@visual @lab-scanner')).toBe(false)
})

test('scanner captures select their spec and frame without unrelated review fixtures', () => {
  const [spec, , grep] = labCaptureSelection('193-b-scanner')
  expect(new RegExp(spec).test('browser/lab-capture-scanner.spec.ts')).toBe(true)
  expect(new RegExp(spec).test('browser/lab-capture.spec.ts')).toBe(true)
  const selection = new RegExp(grep.slice('--grep='.length))
  expect(selection.test('@visual @lab-scanner')).toBe(true)
  expect(selection.test('@visual @lab-frame')).toBe(true)
  expect(selection.test('@visual @lab-review')).toBe(false)
})

test('a probe failure after launch closes Chromium and stops builds and services', async () => {
  const close = vi.fn().mockResolvedValue(undefined)
  launch.mockResolvedValue({
    newPage: vi.fn().mockRejectedValue(new Error('browser disconnected')),
    close,
  })
  const { status, error } = await capture()
  expect(close).toHaveBeenCalledOnce()
  expect(status).toHaveBeenCalledWith(1)
  expect(spawnSync).not.toHaveBeenCalled()
  expect(error.mock.calls.flat().join('\n')).toContain('browser disconnected')
})

test.each([
  ['--scale', '3', '--out', 'captures'],
  ['--out', 'captures', '--scale', '3'],
])('accepts capture flags in either order: %s %s %s %s', async (...args) => {
  launch.mockResolvedValue({ newPage: vi.fn(), close: vi.fn() })
  const { status } = await capture(...args)
  expect(status).toHaveBeenCalledWith(0)
  expect(spawnSync.mock.calls[1][2].env).toMatchObject({
    MEDDIES_LAB_SCALE: '3',
    MEDDIES_VISUAL_OUT: resolve('captures'),
  })
})

test.each(
  [[], ['--out', 'captures'], ['1'], ['0'], ['-3'], ['2.5'], ['3x'], ['Infinity']].map((args) => ({
    args,
  })),
)('rejects missing or invalid scale before preflight: $args', async ({ args }) => {
  const { status, error } = await capture('--scale', ...args)
  expect(status).toHaveBeenCalledWith(2)
  expect(error.mock.calls[0][0]).toContain('--scale')
  expect(launch).not.toHaveBeenCalled()
  expect(spawnSync).not.toHaveBeenCalled()
})

async function comparisonFolders() {
  comparisonRoot = await mkdtemp(join(tmpdir(), 'meddies-lab-compare-'))
  const before = join(comparisonRoot, 'before')
  const out = join(comparisonRoot, 'after')
  await Promise.all([mkdir(before), mkdir(out)])
  launch.mockResolvedValue({ newPage: vi.fn(), close: vi.fn() })
  return { before, out }
}

function syntheticPng(width: number, height: number, changedPixels: number[] = []) {
  const png = new PNG({ width, height, fill: true })
  for (const pixel of changedPixels) png.data[pixel * 4 + 3] = 255
  return PNG.sync.write(png)
}

test('writes a diff and inclusive image-pixel bounds for a changed shared frame', async () => {
  const { before, out } = await comparisonFolders()
  const name = '109-changed-402x874.png'
  await writeFile(join(before, name), syntheticPng(3, 4))
  await writeFile(join(out, name), syntheticPng(3, 4, [4, 11]))

  const { status } = await capture('--compare', before, '--out', out)

  expect(status).toHaveBeenCalledWith(0)
  const diff = PNG.sync.read(await readFile(join(out, '109-changed-diff.png')))
  expect([diff.width, diff.height]).toEqual([3, 4])
  expect([...diff.data.filter((_, index) => index % 4 === 3)]).toEqual([
    0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 255,
  ])
  expect(JSON.parse(await readFile(join(out, '109-comparison.json'), 'utf8'))).toEqual({
    '109-changed': { minX: 1, minY: 1, maxX: 2, maxY: 3 },
  })
})

test('reports identical frames and skips unmatched or nonstandard captures', async () => {
  const { before, out } = await comparisonFolders()
  const png = syntheticPng(2, 2)
  await Promise.all([
    writeFile(join(before, '109-same-402x874.png'), png),
    writeFile(join(out, '109-same-402x874.png'), png),
    writeFile(join(before, '109-removed-402x874.png'), png),
    writeFile(join(out, '109-added-402x874.png'), png),
    writeFile(join(before, '109-same-402x874@3x.png'), 'ignored'),
    writeFile(join(out, '109-same-402x874@3x.png'), 'ignored'),
    writeFile(join(before, '110-other-402x874.png'), 'ignored'),
    writeFile(join(out, '110-other-402x874.png'), 'ignored'),
  ])

  const { status } = await capture('--out', out, '--compare', before)

  expect(status).toHaveBeenCalledWith(0)
  expect((await readdir(out)).filter((name) => name.endsWith('-diff.png'))).toEqual([
    '109-same-diff.png',
  ])
  const diff = PNG.sync.read(await readFile(join(out, '109-same-diff.png')))
  expect(diff.data.every((value) => value === 0)).toBe(true)
  expect(JSON.parse(await readFile(join(out, '109-comparison.json'), 'utf8'))).toEqual({
    '109-same': null,
  })
})

test.each([
  { input: Buffer.from('invalid PNG'), diagnostic: 'Cannot read PNG' },
  { input: syntheticPng(2, 3), diagnostic: 'different dimensions' },
])('fails on matching inputs with $diagnostic', async ({ input, diagnostic }) => {
  const { before, out } = await comparisonFolders()
  const name = '109-invalid-402x874.png'
  await writeFile(join(before, name), syntheticPng(3, 2))
  await writeFile(join(out, name), input)

  const { status, error } = await capture('--compare', before, '--out', out)

  expect(status).toHaveBeenCalledWith(1)
  expect(error.mock.calls.flat().join('\n')).toContain(diagnostic)
  expect(error.mock.calls.flat().join('\n')).toContain(join(out, name))
  expect(await readdir(out)).toEqual([name])
})
