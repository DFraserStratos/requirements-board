/**
 * The artifact viewer's camera, as React Flow keeps the board's: screen = content x zoom + (x, y).
 * The drawing's `viewBox` follows from it, so the vector stays sharp at every zoom. Pure, and
 * bounded by the same rule as the board (`panLimits.ts`): an edge comes no further in than the
 * middle of the view.
 */
import type { Rect } from '../../shared/types.ts'
import { clampViewport } from '../board/panLimits.ts'

export interface Camera {
  x: number
  y: number
  zoom: number
}

export interface Pane {
  w: number
  h: number
}

export const MAX_ZOOM = 8
/** Fitting to a region never zooms in further than this: a small spot still shows what is round it. */
export const REGION_MAX_ZOOM = 2

/** As far out as the whole drawing at half its fitted size, and never less than a tenth. */
export const minZoom = (bounds: Rect, pane: Pane) => Math.min(0.1, fitZoom(bounds, pane, 0) / 2)

function fitZoom(r: Rect, pane: Pane, margin: number) {
  return Math.min((pane.w * (1 - 2 * margin)) / r.w, (pane.h * (1 - 2 * margin)) / r.h)
}

/** The camera that centres `r` in the pane with `margin` (a share of the pane) all round. */
export function fitRect(r: Rect, pane: Pane, opts: { margin?: number; maxZoom?: number; minZoom?: number } = {}): Camera {
  const zoom = Math.max(opts.minZoom ?? 0, Math.min(opts.maxZoom ?? MAX_ZOOM, fitZoom(r, pane, opts.margin ?? 0.06)))
  return { zoom, x: pane.w / 2 - (r.x + r.w / 2) * zoom, y: pane.h / 2 - (r.y + r.h / 2) * zoom }
}

/** Clear space kept round what a step frames, in pane pixels: the find bar sits top right, the step bar and view bar along the bottom. */
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}
export const STEP_INSETS: Insets = { top: 64, right: 40, bottom: 80, left: 40 }
/** A followed step is never framed closer in than the drawing's own size: past that it is only bigger, not more readable. */
export const STEP_MAX_ZOOM = 1
/** Arriving from the whole drawing, a step already in view is still framed when the view is this much further out than its framing would be. */
export const STEP_READABLE_SHARE = 0.75
/**
 * The whole drawing on screen at least this big (a share of its own size) is a view the reader can
 * work from, so a followed step leaves it alone: a drawing that fits one screen keeps still. Fitted
 * smaller than this (a long strip shown whole), the steps are framed.
 */
export const STEP_WHOLE_MIN_ZOOM = 0.3

/**
 * Where the view goes on arriving at a step whose view follows the steps, or null to leave it
 * where it is. `box` is the step's focus and `whole` the whole drawing (drawing units).
 *
 * - The whole drawing on screen at `STEP_WHOLE_MIN_ZOOM` or closer: null, the view stays put.
 * - Otherwise the box is centred in the inset pane on every step, so the view keeps the step in
 *   focus as it moves along: at the current zoom if the box fits there and it is no further out
 *   than the framing zoom, else at the zoom that fits it, never past `maxZoom` (the drawing's own
 *   size) and never under `minZoom`. Null when the view is already there.
 *
 * Without `whole` (a caller that does not know the drawing), the older rule holds: null when the
 * box is already on screen, and arriving from the whole drawing (`enter`) it must also be near
 * readable size there (`STEP_READABLE_SHARE` of its framing).
 */
export function frameStep(box: Rect, cam: Camera, pane: Pane, opts: { enter?: boolean; whole?: Rect; insets?: Insets; maxZoom?: number; minZoom?: number } = {}): Camera | null {
  const ins = opts.insets ?? STEP_INSETS
  const area = { x: ins.left, y: ins.top, w: Math.max(1, pane.w - ins.left - ins.right), h: Math.max(1, pane.h - ins.top - ins.bottom) }
  const slack = 1
  const onScreen = (r: Rect, a: Rect) => {
    const s = { x: r.x * cam.zoom + cam.x, y: r.y * cam.zoom + cam.y, w: r.w * cam.zoom, h: r.h * cam.zoom }
    return s.x >= a.x - slack && s.y >= a.y - slack && s.x + s.w <= a.x + a.w + slack && s.y + s.h <= a.y + a.h + slack
  }
  const fits = Math.min(area.w / Math.max(box.w, 1e-6), area.h / Math.max(box.h, 1e-6))
  const framing = Math.max(opts.minZoom ?? 0, Math.min(fits, opts.maxZoom ?? STEP_MAX_ZOOM))
  if (opts.whole) {
    if (cam.zoom >= STEP_WHOLE_MIN_ZOOM && onScreen(opts.whole, { x: 0, y: 0, w: pane.w, h: pane.h })) return null
  } else if (onScreen(box, area) && (!opts.enter || cam.zoom >= framing * STEP_READABLE_SHARE)) return null
  // Closer in than the framing is kept while the box still fits; further out comes in to the framing.
  const zoom = Math.max(opts.minZoom ?? 0, Math.min(fits, Math.max(cam.zoom, framing)))
  const next = { zoom, x: area.x + area.w / 2 - (box.x + box.w / 2) * zoom, y: area.y + area.h / 2 - (box.y + box.h / 2) * zoom }
  // Already there (to within a pixel): no move, so stepping back and forth does not jitter.
  if (Math.abs(next.zoom - cam.zoom) < 1e-6 && Math.abs(next.x - cam.x) < 1 && Math.abs(next.y - cam.y) < 1) return null
  return next
}

/** Zoom by `factor` about a point on screen (pane pixels), keeping what is under it still. */
export function zoomAbout(cam: Camera, factor: number, px: number, py: number, lo: number, hi = MAX_ZOOM): Camera {
  const zoom = Math.min(hi, Math.max(lo, cam.zoom * factor))
  const k = zoom / cam.zoom
  return { zoom, x: px - (px - cam.x) * k, y: py - (py - cam.y) * k }
}

/** What part of the drawing is on screen, in its own units. */
export const viewOf = (cam: Camera, pane: Pane): Rect => ({ x: -cam.x / cam.zoom, y: -cam.y / cam.zoom, w: pane.w / cam.zoom, h: pane.h / cam.zoom })

export const viewBoxOf = (cam: Camera, pane: Pane) => {
  const v = viewOf(cam, pane)
  return `${v.x} ${v.y} ${v.w} ${v.h}`
}

/** A camera pulled back inside the drawing's limits. */
export const limit = (cam: Camera, bounds: Rect | null, pane: Pane): Camera => clampViewport(cam, bounds, { ...pane, dock: 0 })

/** The drawing point at the middle of the screen, and a camera centred on a point. */
export const centreOf = (cam: Camera, pane: Pane) => ({ x: (pane.w / 2 - cam.x) / cam.zoom, y: (pane.h / 2 - cam.y) / cam.zoom })
export const centredAt = (p: { x: number; y: number }, zoom: number, pane: Pane): Camera => ({ zoom, x: pane.w / 2 - p.x * zoom, y: pane.h / 2 - p.y * zoom })

/** In-between camera for an ease: interpolate the zoom geometrically, so a zoom feels even. */
export function lerpCamera(a: Camera, b: Camera, t: number, pane: Pane): Camera {
  const ca = centreOf(a, pane)
  const cb = centreOf(b, pane)
  const zoom = a.zoom * (b.zoom / a.zoom) ** t
  return centredAt({ x: ca.x + (cb.x - ca.x) * t, y: ca.y + (cb.y - ca.y) * t }, zoom, pane)
}
