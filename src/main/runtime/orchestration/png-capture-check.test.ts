import { deflateSync } from 'node:zlib'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { PNG_TOO_LARGE, pngCaptureProblem } from './png-capture-check'

function chunk(type: string, body: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length)
  // Why a zero CRC: the check reads pixels, not checksums.
  return Buffer.concat([length, Buffer.from(type, 'ascii'), body, Buffer.alloc(4)])
}

/** A PNG from raw filter-0 scanlines, so bit depths and interlacing pngjs cannot write are covered. */
function rawPng(
  header: { width: number; height: number; depth: number; colour: number; interlace?: number },
  scanlines: Buffer
): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(header.width, 0)
  ihdr.writeUInt32BE(header.height, 4)
  ihdr.writeUInt8(header.depth, 8)
  ihdr.writeUInt8(header.colour, 9)
  ihdr.writeUInt8(header.interlace ?? 0, 12)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    ...(header.colour === 3 ? [chunk('PLTE', Buffer.from([0, 0, 0, 255, 255, 255]))] : []),
    chunk('IDAT', deflateSync(scanlines)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function rgbaPng(pixel: (x: number, y: number) => number[], filterType: number): Buffer {
  const png = new PNG({ width: 9, height: 7 })
  for (let y = 0; y < 7; y += 1) {
    for (let x = 0; x < 9; x += 1) {
      png.data.set(pixel(x, y), (y * 9 + x) * 4)
    }
  }
  return PNG.sync.write(png, { filterType })
}

describe('pngCaptureProblem', () => {
  it.each([0, 1, 2, 3, 4])('passes a two-colour capture written with filter %i', (filterType) => {
    const capture = rgbaPng(
      (x, y) => (x === 8 && y === 6 ? [255, 0, 0, 255] : [20, 30, 40, 255]),
      filterType
    )
    expect(pngCaptureProblem(capture)).toBeNull()
  })

  it.each([0, 1, 2, 3, 4])('flags a one-colour capture written with filter %i', (filterType) => {
    expect(pngCaptureProblem(rgbaPng(() => [20, 30, 40, 255], filterType))).toBe(
      'blank (every pixel is one colour)'
    )
  })

  it('flags a text file renamed to .png and a cut-off file', () => {
    expect(pngCaptureProblem(Buffer.from('screenshot pending\n'))).toBe('not a PNG (no PNG header)')
    const capture = rgbaPng((x) => [x * 20, 0, 0, 255], 0)
    expect(pngCaptureProblem(capture.subarray(0, -30))).toMatch(/^not a PNG/)
  })

  it('reads 1-bit palette pixels one by one, past the byte padding', () => {
    // Width 3: one byte per row, the low five bits padding that must not read as a second colour.
    const blank = Buffer.from([0, 0b0001_1111, 0, 0b0001_1111])
    const dotted = Buffer.from([0, 0b0101_1111, 0, 0b0001_1111])
    const header = { width: 3, height: 2, depth: 1, colour: 3 }
    expect(pngCaptureProblem(rawPng(header, blank))).toBe('blank (every pixel is one colour)')
    expect(pngCaptureProblem(rawPng(header, dotted))).toBeNull()
  })

  it('walks every Adam7 pass of an interlaced capture', () => {
    // 2x2 grey: pass 1 holds (0,0), pass 6 holds (1,0), pass 7 holds (0,1) and (1,1).
    const header = { width: 2, height: 2, depth: 8, colour: 0, interlace: 1 }
    const lastPixelDiffers = Buffer.from([0, 9, 0, 9, 0, 9, 200])
    const allSame = Buffer.from([0, 9, 0, 9, 0, 9, 9])
    expect(pngCaptureProblem(rawPng(header, lastPixelDiffers))).toBeNull()
    expect(pngCaptureProblem(rawPng(header, allSame))).toBe('blank (every pixel is one colour)')
  })

  it('refuses a tiny PNG whose header declares more than 64 MB of pixels, before inflating it', () => {
    // 20000 x 20000 RGBA declares 1.6 GB; the IDAT is a few hundred bytes of compressed zeros.
    const bomb = rawPng({ width: 20000, height: 20000, depth: 8, colour: 6 }, Buffer.alloc(1 << 20))
    expect(bomb.length).toBeLessThan(4096)
    expect(pngCaptureProblem(bomb)).toBe(PNG_TOO_LARGE)
  })

  it('stops inflating at the size the header declares when the data holds far more', () => {
    const bomb = rawPng({ width: 2, height: 2, depth: 8, colour: 0 }, Buffer.alloc(32 << 20))
    expect(bomb.length).toBeLessThan(65_536)
    expect(pngCaptureProblem(bomb)).toBe('not a PNG (image data does not decode)')
  })
})
