// Frame-position report for a simulator recording: where a color band (such as the tab bar's
// top edge) sits in every frame. ffmpeg crops one x column, at least 2 px wide because odd
// widths are rejected for this pixel format, and `-v quiet` because `-v error` still prints a
// timestamp warning for every frame of a simulator recording. Rows are video pixels.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** Reports stay small enough to read in an agent's context. */
export const REPORT_LIMIT_BYTES = 2000

export type Rgb = [number, number, number]

export type FrameQuery = { x: number; width: number; color: Rgb; tolerance: number }

export function parseColor(value: string): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(value)
  if (!match) throw new Error(`Color must be #rrggbb, got ${value}`)
  const hex = Number.parseInt(match[1], 16)
  return [hex >> 16, (hex >> 8) & 0xff, hex & 0xff]
}

export function checkQuery({ x, width, tolerance }: FrameQuery) {
  if (!Number.isInteger(x) || x < 0) throw new Error(`x must be a whole number ≥ 0, got ${x}`)
  if (!Number.isInteger(width) || width < 2)
    throw new Error(`Width must be a whole number ≥ 2 px, got ${width}`)
  if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 255)
    throw new Error(`Tolerance must be 0-255, got ${tolerance}`)
}

/**
 * The first row, from the top, whose every pixel in an RGB24 column `width` px wide is within
 * `tolerance` of `color` on each channel; null when no row matches.
 */
export function firstMatchingRow(
  column: Uint8Array,
  width: number,
  height: number,
  color: Rgb,
  tolerance: number,
) {
  for (let row = 0; row < height; row++) {
    let matches = true
    for (let pixel = 0; pixel < width && matches; pixel++) {
      const offset = (row * width + pixel) * 3
      for (let channel = 0; channel < 3; channel++)
        if (Math.abs(column[offset + channel] - color[channel]) > tolerance) matches = false
    }
    if (matches) return row
  }
  return null
}

/**
 * One line per run of consecutive frames with the same row, with the frame range and its time
 * span, cut short before `REPORT_LIMIT_BYTES` with a count of the runs left out.
 */
export function summarizeRows(header: string, rows: (number | null)[], times: number[]) {
  const runs: string[] = []
  for (let start = 0; start < rows.length;) {
    let end = start
    while (end + 1 < rows.length && rows[end + 1] === rows[start]) end++
    const frames = start === end ? `frame ${start}` : `frames ${start}-${end}`
    const span =
      start === end
        ? `${(times[start] ?? 0).toFixed(2)}s`
        : `${(times[start] ?? 0).toFixed(2)}-${(times[end] ?? 0).toFixed(2)}s`
    runs.push(`${frames} (${span}): ${rows[start] === null ? 'no match' : `row ${rows[start]}`}`)
    start = end + 1
  }
  const lines = [header]
  const bytes = (line: string) => Buffer.byteLength(line) + 1
  let size = bytes(header)
  for (const [index, line] of runs.entries()) {
    const omitted = `... ${runs.length - index} more runs`
    const reserve = index === runs.length - 1 ? 0 : bytes(omitted)
    if (size + bytes(line) + reserve > REPORT_LIMIT_BYTES) {
      lines.push(omitted)
      break
    }
    lines.push(line)
    size += bytes(line)
  }
  return lines.join('\n')
}

async function probe(video: string) {
  const { stdout: size } = await run('ffprobe', [
    ...['-v', 'quiet', '-select_streams', 'v:0'],
    ...['-show_entries', 'stream=width,height', '-of', 'csv=p=0', video],
  ])
  const [videoWidth, videoHeight] = size.trim().split(',').map(Number)
  const { stdout: frames } = await run(
    'ffprobe',
    [
      ...['-v', 'quiet', '-select_streams', 'v:0'],
      ...['-show_entries', 'frame=best_effort_timestamp_time', '-of', 'csv=p=0', video],
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  )
  const times = frames.trim().split('\n').filter(Boolean).map(Number)
  return { videoWidth, videoHeight, times: times.map((time) => time - (times[0] ?? 0)) }
}

/** Report the first row matching `query.color` in every frame of `video`. */
export async function frameReport(video: string, query: FrameQuery) {
  checkQuery(query)
  const { videoWidth, videoHeight, times } = await probe(video)
  if (query.x + query.width > videoWidth)
    throw new Error(`Column ${query.x}+${query.width} is outside the ${videoWidth} px video`)
  const { stdout } = await run(
    'ffmpeg',
    [
      ...['-v', 'quiet', '-i', video, '-vf', `crop=${query.width}:ih:${query.x}:0`],
      ...['-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    ],
    { encoding: 'buffer', maxBuffer: 1024 * 1024 * 1024 },
  )
  const frameBytes = query.width * videoHeight * 3
  const rows: (number | null)[] = []
  for (let offset = 0; offset + frameBytes <= stdout.length; offset += frameBytes)
    rows.push(
      firstMatchingRow(
        stdout.subarray(offset, offset + frameBytes),
        query.width,
        videoHeight,
        query.color,
        query.tolerance,
      ),
    )
  const hex = query.color.map((channel) => channel.toString(16).padStart(2, '0')).join('')
  const header =
    `${rows.length} frames, ${videoWidth}x${videoHeight} px; first row matching #${hex} ` +
    `±${query.tolerance} across x ${query.x}-${query.x + query.width - 1}:`
  return summarizeRows(header, rows, times)
}
