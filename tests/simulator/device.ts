// Home Screen icon and cold-launch recording on the booted iPhone simulator. Each step
// avoids a trap that cost a debugging round before (#650):
// - The icon is a web clip written into the simulator's data directory, then SpringBoard
//   restarts to show it: no Safari share-sheet taps, whose labels follow the simulator's
//   language and whose rows report rects relative to a remote view.
// - The icon is named `Meddies sim <port>` and tapped by that label after paging from the
//   first Home Screen page, so other Meddies icons or another page cannot take the tap.
// - agent-device brings back to the front the app its session is attached to, so the
//   launch step attaches to SpringBoard. A Home Screen app (com.apple.webapp) also reports
//   itself as Safari; it is quit before each cold launch.
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)

type Node = { label?: string; type?: string; rect?: { width: number; height: number } }
type Snapshot = { nodes?: Node[] }

async function agentDevice(...args: string[]) {
  // A failing command exits non-zero with its JSON error on stdout.
  const stdout = await run('agent-device', [...args, '--json'], {
    maxBuffer: 64 * 1024 * 1024,
  }).then(
    (result) => result.stdout,
    (error: { stdout?: string; message: string }) =>
      error.stdout || JSON.stringify({ error: error.message }),
  )
  const result = JSON.parse(stdout) as { success?: boolean; data?: unknown; error?: unknown }
  if (!result.success)
    throw new Error(`agent-device ${args.join(' ')}: ${JSON.stringify(result.error)}`)
  return result.data
}

export const iconName = (origin: string) => `Meddies sim ${new URL(origin).port}`

const escapeXml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** The Info.plist Safari writes for a full-screen Home Screen web app. */
export function webClipPlist(title: string, url: string, id: string) {
  const strings = {
    Title: title,
    URL: url,
    PlaceholderBundleIdentifier: `com.apple.WebKit.PushBundle.${id}`,
    ContentMode: 'UIWebClipContentModeRecommended',
    WebClipStatusBarStyle: 'UIWebClipStatusBarStyleLegacyBlack',
  }
  const flags = { FullScreen: true, IconIsPrecomposed: true, IsAppClip: false }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    ...Object.entries(strings).map(
      ([key, value]) => `<key>${key}</key><string>${escapeXml(value)}</string>`,
    ),
    ...Object.entries(flags).map(([key, value]) => `<key>${key}</key><${value}/>`),
    '<key>TrustedClientBundleIdentifiers</key><array><string>com.apple.mobilesafari</string></array>',
    '</dict></plist>',
    '',
  ].join('\n')
}

async function webClipsDirectory() {
  const { stdout } = await run('xcrun', ['simctl', 'getenv', 'booted', 'HOME'])
  return join(stdout.trim(), 'Library/WebClips')
}

async function hasWebClip(directory: string, title: string) {
  const clips = await readdir(directory).catch(() => [])
  for (const clip of clips.filter((name) => name.endsWith('.webclip'))) {
    const plist = await readFile(join(directory, clip, 'Info.plist'), 'utf8').catch(() => '')
    if (plist.includes(`<string>${escapeXml(title)}</string>`)) return true
  }
  return false
}

/** Add the `Meddies sim <port>` Home Screen web app for `origin`, unless it is there. */
export async function addHomeScreenIcon(origin: string) {
  const name = iconName(origin)
  const directory = await webClipsDirectory()
  if (await hasWebClip(directory, name)) {
    console.log(`Home Screen icon ${name} already added`)
    return
  }
  const icon = await fetch(new URL('/icon-192.png', origin))
  if (!icon.ok) throw new Error(`Icon fetch failed: HTTP ${icon.status}`)
  const id = randomUUID().replaceAll('-', '').toUpperCase()
  const clip = join(directory, `${id}.webclip`)
  await mkdir(clip, { recursive: true })
  await writeFile(join(clip, 'icon.png'), Buffer.from(await icon.arrayBuffer()))
  await writeFile(join(clip, 'Info.plist'), webClipPlist(name, `${origin}/`, id))
  // SpringBoard reads web clips at startup; launchd starts it again.
  await run('xcrun', ['simctl', 'spawn', 'booted', 'launchctl', 'stop', 'com.apple.SpringBoard'])
  await delay(5000)
  console.log(`Added Home Screen icon ${name}`)
}

/**
 * Quit the Home Screen web app, then record the screen from before its icon is tapped until
 * `seconds` after, so the recording starts from a cold launch.
 */
export async function recordColdLaunch(origin: string, video: string, seconds: number) {
  const name = iconName(origin)
  // Every Home Screen web app runs in this one process; it is absent when none runs.
  await run('xcrun', ['simctl', 'terminate', 'booted', 'com.apple.webapp']).catch(() => {})
  await agentDevice('close').catch(() => {})
  await agentDevice('open', 'com.apple.springboard', '--platform', 'ios')
  try {
    if (!(await showIcon(name))) throw new Error(`No Home Screen icon ${name}; run install`)
    await record(name, video, seconds)
  } finally {
    await agentDevice('close').catch(() => {})
  }
  console.log(`Recorded a ${seconds}s cold launch of ${name} to ${video}`)
}

/**
 * From the first Home Screen page, swipe page by page until the icon can be tapped; false
 * when no page shows it. A snapshot lists only the visible page's icons.
 */
async function showIcon(name: string, pages = 6) {
  await agentDevice('home')
  for (let page = 0; page < pages; page++) {
    const { nodes = [] } = (await agentDevice('snapshot')) as Snapshot
    if (nodes.some((node) => node.label === name && (node as { hittable?: boolean }).hittable))
      return true
    const screen = nodes.find((node) => node.type === 'Application')?.rect
    if (!screen) throw new Error('SpringBoard reported no screen size')
    const y = String(Math.round(screen.height / 2))
    const [from, to] = [0.85, 0.15].map((share) => String(Math.round(screen.width * share)))
    await agentDevice('swipe', from, y, to, y)
    await delay(700)
  }
  return false
}

async function record(name: string, video: string, seconds: number) {
  const recorder = spawn(
    'xcrun',
    ['simctl', 'io', 'booted', 'recordVideo', '--codec=h264', '--force', video],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let output = ''
  recorder.stdout.on('data', (chunk) => (output += chunk))
  recorder.stderr.on('data', (chunk) => (output += chunk))
  try {
    const started = Date.now()
    while (!output.includes('Recording started')) {
      if (recorder.exitCode !== null) throw new Error(`recordVideo exited: ${output.trim()}`)
      if (Date.now() - started > 10_000) throw new Error('recordVideo did not start')
      await delay(100)
    }
    await delay(500)
    await agentDevice('press', `label="${name}"`)
    await delay(seconds * 1000)
  } finally {
    if (recorder.exitCode === null) {
      recorder.kill('SIGINT')
      await once(recorder, 'close')
    }
  }
}
