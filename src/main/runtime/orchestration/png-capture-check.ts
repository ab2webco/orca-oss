import { inflateSync } from 'node:zlib'

/** Whether a reported capture is a real, non-blank PNG rather than a renamed file or an empty frame (ORCA-1601). */

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
// Adam7 passes as [x start, y start, x step, y step].
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2]
] as const

type Header = { width: number; height: number; bits: number; interlaced: boolean }

// Why: IDAT comes from a member's file; uncapped, a few KB can inflate to gigabytes in the main process.
const DECODED_MAX_BYTES = 64 * 1024 * 1024
export const PNG_TOO_LARGE = 'not a PNG (too large to check)'

function passesOf(header: Header): [number, number][] {
  return header.interlaced
    ? ADAM7.map(([x0, y0, dx, dy]): [number, number] => [
        Math.ceil((header.width - x0) / dx),
        Math.ceil((header.height - y0) / dy)
      ])
    : [[header.width, header.height]]
}

/** Bytes the scanlines inflate to: per pass, a filter byte plus the packed row, for each row. */
function decodedSize(header: Header): number {
  return passesOf(header).reduce(
    (sum, [width, height]) =>
      width > 0 && height > 0 ? sum + height * (1 + Math.ceil((width * header.bits) / 8)) : sum,
    0
  )
}

function headerAndData(bytes: Buffer): { header: Header; data: Buffer } | string {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return 'not a PNG (no PNG header)'
  }
  let header: Header | null = null
  const idat: Buffer[] = []
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at)
    const type = bytes.toString('ascii', at + 4, at + 8)
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (body.length < length) {
      return 'not a PNG (truncated)'
    }
    if (type === 'IHDR') {
      const channels = CHANNELS[body[9]!]
      if (!channels || length < 13) {
        return 'not a PNG (unknown colour type)'
      }
      header = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        bits: channels * body[8]!,
        interlaced: body[12] === 1
      }
    } else if (type === 'IDAT') {
      idat.push(body)
    } else if (type === 'IEND') {
      break
    }
    at += 12 + length
  }
  if (!header || header.width === 0 || header.height === 0 || idat.length === 0) {
    return 'not a PNG (no image data)'
  }
  const size = decodedSize(header)
  if (size > DECODED_MAX_BYTES) {
    return PNG_TOO_LARGE
  }
  try {
    return { header, data: inflateSync(Buffer.concat(idat), { maxOutputLength: size }) }
  } catch {
    return 'not a PNG (image data does not decode)'
  }
}

function paeth(left: number, up: number, upLeft: number): number {
  const p = left + up - upLeft
  const pa = Math.abs(p - left)
  const pb = Math.abs(p - up)
  const pc = Math.abs(p - upLeft)
  return pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
}

/** Unfilters one (sub)image in place and reports whether every pixel equals `first`, which it sets on the first pixel. */
function scanImage(
  data: Buffer,
  offset: number,
  width: number,
  height: number,
  bits: number,
  state: { first: string | null }
): { end: number; uniform: boolean } | null {
  const rowBytes = Math.ceil((width * bits) / 8)
  const step = Math.max(1, bits >> 3)
  let previous: Buffer = Buffer.alloc(rowBytes)
  for (let y = 0; y < height; y += 1) {
    const filter = data[offset]
    const row = data.subarray(offset + 1, offset + 1 + rowBytes)
    if (filter === undefined || filter > 4 || row.length < rowBytes) {
      return null
    }
    for (let x = 0; x < rowBytes; x += 1) {
      const left = x >= step ? row[x - step]! : 0
      const upLeft = x >= step ? previous[x - step]! : 0
      const predictor = [0, left, previous[x]!, (left + previous[x]!) >> 1][filter]
      row[x] = (row[x]! + (predictor ?? paeth(left, previous[x]!, upLeft))) & 0xff
    }
    for (let px = 0; px < width; px += 1) {
      const pixel =
        bits >= 8
          ? row.toString('hex', px * step, px * step + step)
          : String((row[(px * bits) >> 3]! >> (8 - bits - ((px * bits) & 7))) & ((1 << bits) - 1))
      state.first ??= pixel
      if (pixel !== state.first) {
        return { end: offset, uniform: false }
      }
    }
    previous = row
    offset += 1 + rowBytes
  }
  return { end: offset, uniform: true }
}

/** Null for a real PNG with more than one distinct pixel value; otherwise what is wrong with it. */
export function pngCaptureProblem(bytes: Buffer): string | null {
  const read = headerAndData(bytes)
  if (typeof read === 'string') {
    return read
  }
  const { header, data } = read
  const passes = passesOf(header)
  const state = { first: null as string | null }
  let offset = 0
  for (const [width, height] of passes) {
    if (width <= 0 || height <= 0) {
      continue
    }
    const scanned = scanImage(data, offset, width, height, header.bits, state)
    if (!scanned) {
      return 'not a PNG (image data is cut short)'
    }
    if (!scanned.uniform) {
      return null
    }
    offset = scanned.end
  }
  return 'blank (every pixel is one colour)'
}
