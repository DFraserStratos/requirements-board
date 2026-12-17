/** The artifact canvas's camera maths (`src/artifacts/camera.ts`): framing a followed step. */
import { describe, expect, it } from 'vitest'
import { STEP_READABLE_SHARE, STEP_WHOLE_MIN_ZOOM, frameStep, type Camera } from '../src/artifacts/camera.ts'

const pane = { w: 1000, h: 600 }
const insets = { top: 50, right: 50, bottom: 50, left: 50 }
/** The inset area: 900 by 500, its middle at (500, 300). */
const at = (cam: Camera, r: { x: number; y: number; w: number; h: number }) => ({ x: r.x * cam.zoom + cam.x, y: r.y * cam.zoom + cam.y, w: r.w * cam.zoom, h: r.h * cam.zoom })
const centre = (s: { x: number; y: number; w: number; h: number }) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 })

describe('frameStep', () => {
  const box = { x: 2000, y: 100, w: 300, h: 200 }

  it('leaves the view where it is when the step is already in view', () => {
    // At 1:1 the box sits at screen 100..400 by 100..300: inside the inset area.
    expect(frameStep(box, { zoom: 1, x: -1900, y: 0 }, pane, { insets })).toBeNull()
    // Zoomed in or out by hand, still in view: still left alone.
    expect(frameStep(box, { zoom: 0.5, x: -900, y: 0 }, pane, { insets })).toBeNull()
    expect(frameStep(box, { zoom: 2, x: -3900, y: -100 }, pane, { insets })).toBeNull()
  })

  it('centres a step that is off screen in the inset area, at the drawing\'s own size', () => {
    const cam = frameStep(box, { zoom: 1, x: 0, y: 0 }, pane, { insets })!
    expect(cam.zoom).toBe(1)
    expect(centre(at(cam, box))).toEqual({ x: 500, y: 300 })
  })

  it('keeps a closer zoom the reader chose while the step still fits at it', () => {
    const cam = frameStep(box, { zoom: 1.5, x: 0, y: 0 }, pane, { insets })!
    expect(cam.zoom).toBe(1.5)
    expect(centre(at(cam, box))).toEqual({ x: 500, y: 300 })
  })

  it('zooms out only as far as fitting the step needs', () => {
    const wide = { x: 5000, y: 0, w: 1800, h: 100 }
    const cam = frameStep(wide, { zoom: 1, x: 0, y: 0 }, pane, { insets })!
    expect(cam.zoom).toBeCloseTo(0.5)
    const s = at(cam, wide)
    expect(s.x).toBeCloseTo(50)
    expect(s.x + s.w).toBeCloseTo(950)
  })

  it('comes in from far out to the framing, but never past the drawing\'s own size', () => {
    expect(frameStep(box, { zoom: 0.1, x: 0, y: 1000 }, pane, { insets })!.zoom).toBe(1)
    expect(frameStep(box, { zoom: 0.1, x: 0, y: 1000 }, pane, { insets, maxZoom: 0.8 })!.zoom).toBe(0.8)
  })

  it('from the whole drawing, frames a step in view but too small to read, and leaves one near readable', () => {
    // The whole strip fitted: the box is on screen at a tenth of its size.
    const whole = { zoom: 0.1, x: 0, y: 250 }
    expect(frameStep(box, whole, pane, { insets })).toBeNull()
    const cam = frameStep(box, whole, pane, { insets, enter: true })!
    expect(cam.zoom).toBe(1)
    expect(centre(at(cam, box))).toEqual({ x: 500, y: 300 })
    // Near enough its framing already (a drawing that fits one screen): no move.
    const near = { zoom: STEP_READABLE_SHARE, x: -2000 * STEP_READABLE_SHARE + 200, y: 0 }
    expect(frameStep(box, near, pane, { insets, enter: true })).toBeNull()
  })

  describe('with the whole drawing known', () => {
    // A square drawing 1000 by 600 and a long strip 7000 by 450; the step box sits in each.
    const square = { x: 0, y: 0, w: 1000, h: 600 }
    const strip = { x: 0, y: 0, w: 7000, h: 450 }
    const step = { x: 3000, y: 50, w: 600, h: 350 }

    it('keeps still while the whole drawing is on screen at a workable size', () => {
      // The square fitted at 0.8: all on screen, big enough to work from.
      expect(frameStep({ x: 100, y: 100, w: 300, h: 200 }, { zoom: 0.8, x: 100, y: 60 }, pane, { insets, whole: square })).toBeNull()
      // Exactly at the threshold still counts.
      expect(frameStep({ x: 100, y: 100, w: 300, h: 200 }, { zoom: STEP_WHOLE_MIN_ZOOM, x: 0, y: 0 }, pane, { insets, whole: square })).toBeNull()
    })

    it('frames a step when the whole drawing is on screen but too small to work from', () => {
      // The strip fitted whole at about 0.14.
      const cam = frameStep(step, { zoom: 0.14, x: 10, y: 260 }, pane, { insets, whole: strip })!
      expect(cam).not.toBeNull()
      expect(centre(at(cam, step))).toEqual({ x: 500, y: 300 })
    })

    it('recentres on every step once zoomed in, even when the step is already in view', () => {
      // Zoomed in on the strip: the step is on screen, but off centre.
      const cam0 = { zoom: 1, x: -2700, y: 0 }
      expect(at(cam0, step).x).toBeGreaterThanOrEqual(50)
      const cam = frameStep(step, cam0, pane, { insets, whole: strip })!
      expect(cam.zoom).toBe(1)
      expect(centre(at(cam, step))).toEqual({ x: 500, y: 300 })
      // Already centred: no move.
      expect(frameStep(step, cam, pane, { insets, whole: strip })).toBeNull()
    })
  })

  it('never zooms out past the canvas\'s lowest zoom', () => {
    const huge = { x: 0, y: 0, w: 90_000, h: 100 }
    expect(frameStep(huge, { zoom: 1, x: 5000, y: 0 }, pane, { insets, minZoom: 0.05 })!.zoom).toBe(0.05)
  })
})
