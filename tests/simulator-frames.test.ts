import { describe, expect, test } from 'vitest'
import {
  checkQuery,
  firstMatchingRow,
  parseColor,
  REPORT_LIMIT_BYTES,
  summarizeRows,
  type Rgb,
} from './simulator/frames'

// The installed-app simulator check reports where a color band sits in every recorded frame.
// Catches a band found at the wrong row, a column too narrow for ffmpeg accepted, or a report
// that floods an agent's context on a long recording.

const cream: Rgb = [0xfb, 0xf6, 0xf2]
const bar: Rgb = [0xfd, 0xfd, 0xfd]

/** An RGB24 column `width` px wide whose rows from `bandStart` on are `band`. */
function column(height: number, width: number, bandStart: number | null, band = bar) {
  const pixels = new Uint8Array(height * width * 3)
  for (let row = 0; row < height; row++)
    for (let pixel = 0; pixel < width; pixel++)
      pixels.set(bandStart !== null && row >= bandStart ? band : cream, (row * width + pixel) * 3)
  return pixels
}

describe('firstMatchingRow', () => {
  test('finds the first row of the band within tolerance', () => {
    expect(firstMatchingRow(column(100, 2, 80), 2, 100, bar, 0)).toBe(80)
    expect(firstMatchingRow(column(100, 2, 80, [0xfa, 0xff, 0xfd]), 2, 100, bar, 3)).toBe(80)
  })

  test('needs every pixel across the column to match', () => {
    const pixels = column(100, 2, 80)
    pixels.set(cream, (80 * 2 + 1) * 3)
    expect(firstMatchingRow(pixels, 2, 100, bar, 0)).toBe(81)
  })

  test('reports no match when the band is absent or outside tolerance', () => {
    expect(firstMatchingRow(column(100, 2, null), 2, 100, bar, 3)).toBeNull()
    expect(firstMatchingRow(column(100, 2, 80, [0xf0, 0xf0, 0xf0]), 2, 100, bar, 3)).toBeNull()
  })
})

describe('summarizeRows', () => {
  test('groups consecutive frames at the same row with their time span', () => {
    const report = summarizeRows('header', [null, null, 2554, 2554, 2314], [0, 0.5, 1, 1.02, 1.04])
    expect(report.split('\n')).toEqual([
      'header',
      'frames 0-1 (0.00-0.50s): no match',
      'frames 2-3 (1.00-1.02s): row 2554',
      'frame 4 (1.04s): row 2314',
    ])
  })

  test(`stays under ${REPORT_LIMIT_BYTES} bytes and counts the runs it leaves out`, () => {
    const rows = Array.from({ length: 1000 }, (_, frame) => frame)
    const report = summarizeRows(
      'header',
      rows,
      rows.map((frame) => frame / 60),
    )
    expect(Buffer.byteLength(report)).toBeLessThan(REPORT_LIMIT_BYTES)
    const kept = report.split('\n').length - 2
    expect(report).toMatch(new RegExp(`\\.\\.\\. ${1000 - kept} more runs$`))
  })
})

describe('query checks', () => {
  test('parses #rrggbb colors', () => {
    expect(parseColor('#fdfdfd')).toEqual(bar)
    expect(parseColor('B54670')).toEqual([0xb5, 0x46, 0x70])
    expect(() => parseColor('#fff')).toThrow('#rrggbb')
  })

  test('rejects a column narrower than 2 px', () => {
    expect(() => checkQuery({ x: 400, width: 1, color: bar, tolerance: 3 })).toThrow('≥ 2 px')
    expect(() => checkQuery({ x: 400, width: 2, color: bar, tolerance: 3 })).not.toThrow()
    expect(() => checkQuery({ x: -1, width: 2, color: bar, tolerance: 3 })).toThrow('x must')
  })
})
