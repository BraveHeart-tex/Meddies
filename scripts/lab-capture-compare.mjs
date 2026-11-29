import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PNG } from 'pngjs'

const standardSuffix = '-402x874.png'
const highlight = Buffer.from([255, 0, 255, 255])

async function readPng(path) {
  try {
    return PNG.sync.read(await readFile(path))
  } catch (error) {
    throw new Error(`Cannot read PNG ${path}: ${error.message}`, { cause: error })
  }
}

function diffPixels(before, after) {
  const { width, height } = after
  const diff = Buffer.alloc(after.data.length)
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let offset = 0; offset < diff.length; offset += 4) {
    if (before.data.readUInt32BE(offset) === after.data.readUInt32BE(offset)) continue
    highlight.copy(diff, offset)
    const pixel = offset / 4
    const x = pixel % width
    const y = Math.floor(pixel / width)
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }

  return {
    png: PNG.sync.write({ width, height, data: diff }),
    bounds: maxX === -1 ? null : { minX, minY, maxX, maxY },
  }
}

export async function compareCaptures(prefix, beforeDir, out) {
  const beforeNames = new Set(await readdir(beforeDir))
  const names = (await readdir(out))
    .filter(
      (name) => name.startsWith(prefix) && name.endsWith(standardSuffix) && beforeNames.has(name),
    )
    .sort()

  const boundsBySlug = {}
  for (const name of names) {
    const beforePath = join(beforeDir, name)
    const afterPath = join(out, name)
    const before = await readPng(beforePath)
    const after = await readPng(afterPath)
    if (before.width !== after.width || before.height !== after.height) {
      throw new Error(
        `Cannot compare ${beforePath} (${before.width}x${before.height}) with ` +
          `${afterPath} (${after.width}x${after.height}): different dimensions.`,
      )
    }
    const slug = name.slice(0, -standardSuffix.length)
    const { png, bounds } = diffPixels(before, after)
    await writeFile(join(out, `${slug}-diff.png`), png)
    boundsBySlug[slug] = bounds
  }

  const report = join(out, `${prefix}comparison.json`)
  await writeFile(report, `${JSON.stringify(boundsBySlug, null, 2)}\n`)
  return report
}
