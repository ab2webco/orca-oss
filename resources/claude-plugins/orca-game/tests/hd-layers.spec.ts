import { describe, expect, it } from 'vitest'

import { daylightAt } from '../hooks/hd-daylight'
import { apartFromSky } from '../hooks/hd-layer-contrast'
import { lightnessOf } from '../hooks/hd-lightness'
import { mix } from '../hooks/pixel-canvas'
import {
  hdFarPixel,
  hdFrameOf,
  hdGroundPixel,
  hdPlantPixel,
  hdSkyBaseOf,
  hdSkyPixel
} from '../hooks/scene-hd-land'
import { skyRowOf } from '../hooks/scene-hd-sky'
import { sceneOf } from '../hooks/scenes/index'

// The Team panel's Pixel scene paints its backdrop from these layers (hd-backdrop, team-scene-pixel-painter).

const LOOK = sceneOf('quest').looks.working

const distance = (a: number, b: number): number =>
  Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)) +
  Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) +
  Math.abs((a & 255) - (b & 255))

describe('hd layers', () => {
  const frame = hdFrameOf({ look: LOOK, width: 130, rows: 9, tick: 0, scroll: 0 })

  it('grades the sky from its top colour to its bottom one', () => {
    const top = hdSkyBaseOf(frame, 4, 0)
    const low = hdSkyBaseOf(frame, 4, frame.ground - 1)
    expect(distance(top, LOOK.skyTop)).toBeLessThan(distance(low, LOOK.skyTop))
    expect(distance(low, LOOK.skyBottom)).toBeLessThan(distance(top, LOOK.skyBottom))
  })

  it('puts a sun disc with no glow around it, so its edge is hard', () => {
    const sunY = Math.round(frame.sunY)
    expect(hdSkyBaseOf(frame, frame.sunX, sunY)).toBe(LOOK.sun)
    const beside = hdSkyBaseOf(frame, frame.sunX + Math.ceil(frame.sunR * 1.6), sunY)
    expect(beside).toBe(hdSkyBaseOf(frame, 2, sunY))
  })

  it('moves the sun east to west through the day, highest at noon', () => {
    const sunAt = (hour: number) => {
      const one = hdFrameOf({
        look: LOOK,
        width: 130,
        rows: 9,
        tick: 0,
        scroll: 0,
        light: daylightAt(hour)
      })
      return { x: one.sunX, y: one.sunY }
    }
    expect(sunAt(9).x).toBeLessThan(sunAt(12).x)
    expect(sunAt(12).x).toBeLessThan(sunAt(15).x)
    expect(sunAt(12).y).toBeLessThan(sunAt(9).y)
    expect(sunAt(7).y).toBeGreaterThan(sunAt(9).y)
  })

  it('lays no light shafts over the sky: a clear pixel is the bare gradient', () => {
    for (let y = 0; y < frame.ground; y += 1) {
      for (let x = 0; x < frame.width; x += 1) {
        const base = hdSkyBaseOf(frame, x, y)
        const clouded = [mix(base, frame.cloud, 0.92), mix(base, frame.cloud, 0.6)]
        const pixel = hdSkyPixel(frame, x, y)
        expect(pixel === base || clouded.includes(pixel), `${x},${y}`).toBe(true)
      }
    }
  })

  it('paints far scenery in its own textured tones, never hazed toward the sky', () => {
    // Why a mean against the flat layer: haze pulls every pixel toward the sky, texture only spreads them.
    const flat: number[] = []
    const drawn: number[] = []
    const tones = new Set<number>()
    for (let y = 0; y < frame.ground; y += 1) {
      const sky = lightnessOf(skyRowOf(frame, y))
      for (let x = 0; x < frame.width; x += 1) {
        const far = hdFarPixel(frame, x, y)
        if (far !== undefined) {
          drawn.push(Math.abs(lightnessOf(far) - sky))
          flat.push(Math.abs(lightnessOf(apartFromSky(LOOK.far, frame.far, y)) - sky))
          tones.add(far)
        }
      }
    }
    const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length
    expect(drawn.length).toBeGreaterThan(20)
    expect(tones.size).toBeGreaterThanOrEqual(6)
    expect(mean(drawn)).toBeGreaterThan(mean(flat) - 3)
  })

  it('drifts two cloud layers at different heights', () => {
    const wide = hdFrameOf({ look: LOOK, width: 400, rows: 9, tick: 0, scroll: 0 })
    const ys = new Set<number>()
    for (let x = 0; x < 380; x += 1) {
      for (let y = 0; y < wide.ground; y += 1) {
        const color = hdSkyPixel(wide, x, y)
        if (color !== hdSkyBaseOf(wide, x, y) && distance(color, LOOK.cloud) < 60) {
          ys.add(y)
        }
      }
    }
    const split = wide.pixels * 0.22
    expect([...ys].some((y) => y < split)).toBe(true)
    expect([...ys].some((y) => y >= split)).toBe(true)
  })

  it('grows near props to the characters’ size', () => {
    const tall = new Set<number>()
    for (let x = 0; x < 400; x += 1) {
      for (let y = 0; y < frame.ground; y += 1) {
        if (hdPlantPixel(frame, x, y) !== undefined) {
          tall.add(y)
        }
      }
    }
    expect(frame.ground - Math.min(...tall)).toBeGreaterThanOrEqual(8)
  })

  it('textures the ground', () => {
    const colors = new Set<number>()
    for (let x = 0; x < 130; x += 1) {
      for (let y = frame.ground; y < frame.pixels; y += 1) {
        colors.add(hdGroundPixel(frame, x, y))
      }
    }
    expect(colors.size).toBeGreaterThan(3)
  })
})
