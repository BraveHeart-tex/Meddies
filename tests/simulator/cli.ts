// `pnpm sim:check <step>`: check a change in the installed Home Screen app on the iPhone
// simulator, one command per step. Usage and conditions: docs/verification.md#installed-app-simulator-check.
import { parseArgs } from 'node:util'
import { addHomeScreenIcon, recordColdLaunch } from './device'
import { checkQuery, frameReport, parseColor } from './frames'
import { DEFAULT_PORT, startSimulatorServer, type SimulatorServer } from './server'

const usage = `Usage: pnpm sim:check <step> [options]
  serve                 serve the signed-in app until Ctrl-C
  install               serve, then add the Home Screen icon (once per simulator and port)
  launch [video.mp4]    serve, then record a cold launch of the Home Screen app
  run [video.mp4]       serve, add the icon, then record a cold launch
  frames <video.mp4> --x <px> --color <#rrggbb> [--width 2] [--tolerance 24]
Options: --port <n> (default ${DEFAULT_PORT}), --seconds <n> launch recording length (default 15)`

async function withServer(port: number, task: (server: SimulatorServer) => Promise<void>) {
  const server = await startSimulatorServer(port)
  console.log(`Serving ${server.origin}`)
  try {
    await task(server)
  } finally {
    await server.stop()
  }
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string', default: String(DEFAULT_PORT) },
      seconds: { type: 'string', default: '15' },
      x: { type: 'string' },
      width: { type: 'string', default: '2' },
      color: { type: 'string' },
      tolerance: { type: 'string', default: '24' },
    },
  })
  const [step, file] = positionals
  const port = Number(values.port)
  const seconds = Number(values.seconds)
  const video = file ?? `simulator-launch-${new Date().toISOString().replace(/[:.]/g, '-')}.mp4`
  switch (step) {
    case 'serve': {
      const server = await startSimulatorServer(port)
      console.log(`Serving ${server.origin}; Ctrl-C stops`)
      await new Promise<void>((done) => process.once('SIGINT', () => done()))
      await server.stop()
      return
    }
    case 'install':
      return withServer(port, (server) => addHomeScreenIcon(server.origin))
    case 'launch':
      return withServer(port, (server) => recordColdLaunch(server.origin, video, seconds))
    case 'run':
      return withServer(port, async (server) => {
        await addHomeScreenIcon(server.origin)
        await recordColdLaunch(server.origin, video, seconds)
      })
    case 'frames': {
      if (!file || values.x === undefined || values.color === undefined)
        throw new Error(`frames needs a video, --x and --color\n${usage}`)
      const query = {
        x: Number(values.x),
        width: Number(values.width),
        color: parseColor(values.color),
        tolerance: Number(values.tolerance),
      }
      checkQuery(query)
      console.log(await frameReport(file, query))
      return
    }
    default:
      throw new Error(usage)
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  },
)
