/**
 * Sizing: the room's estimate on an item, as entered (`6h`, `3d`, `M`), and the plain sums the
 * Sizing view shows. Deliberately simple: an item's size is its own, nothing rolls up into it, and
 * a total adds the sizes at one level. T-shirt labels and the length of a day come from the
 * `sizing` block of `board.config.json`.
 */
import type { Item } from './types.ts'

export interface TshirtSize {
  label: string
  /** What the size counts as in a total, in days. */
  days: number
}
export interface SizingConfig {
  /** Hours in a working day: converts hours to days and back. */
  hoursPerDay: number
  /** T-shirt sizes, smallest first. */
  tshirt: TshirtSize[]
}

export const DEFAULT_SIZING: SizingConfig = {
  hoursPerDay: 8,
  tshirt: [
    { label: 'XS', days: 0.5 },
    { label: 'S', days: 1 },
    { label: 'M', days: 3 },
    { label: 'L', days: 5 },
    { label: 'XL', days: 10 },
    { label: 'XXL', days: 20 },
  ],
}

/** The unit the room is sizing in. T-shirt totals read in days. */
export type SizeUnit = 'hours' | 'days' | 'tshirt'
export const SIZE_UNITS: readonly SizeUnit[] = ['hours', 'days', 'tshirt']

export const MAX_TSHIRT_LABEL = 6

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** Read the config's `sizing` block. Anything malformed is reported and that part left at its default. */
export function parseSizing(raw: unknown, problems: string[]): SizingConfig {
  if (raw === undefined) return DEFAULT_SIZING
  if (!isObj(raw)) {
    problems.push('sizing must be an object of { hoursPerDay, tshirt }')
    return DEFAULT_SIZING
  }
  const out: SizingConfig = { hoursPerDay: DEFAULT_SIZING.hoursPerDay, tshirt: DEFAULT_SIZING.tshirt }
  if (raw.hoursPerDay !== undefined) {
    if (positive(raw.hoursPerDay) && raw.hoursPerDay <= 24) out.hoursPerDay = raw.hoursPerDay
    else problems.push(`sizing.hoursPerDay must be a number of hours from 1 to 24, not ${JSON.stringify(raw.hoursPerDay)}`)
  }
  if (raw.tshirt !== undefined) {
    if (!Array.isArray(raw.tshirt)) problems.push('sizing.tshirt must be a list of { label, days }')
    else {
      const list: TshirtSize[] = []
      for (const t of raw.tshirt) {
        const p = tshirtProblem(t, list)
        if (p) problems.push(`sizing.tshirt: ${p}`)
        else list.push({ label: ((t as Record<string, unknown>).label as string).trim(), days: (t as Record<string, unknown>).days as number })
      }
      if (list.length) out.tshirt = list
    }
  }
  return out
}

/** Why a T-shirt entry can't be used, or null. */
export function tshirtProblem(t: unknown, before: readonly TshirtSize[]): string | null {
  if (!isObj(t)) return `${JSON.stringify(t)} must be { label, days }`
  const label = typeof t.label === 'string' ? t.label.trim() : ''
  if (!label) return `${JSON.stringify(t)} has no label`
  if (label.length > MAX_TSHIRT_LABEL || /\s|\d/.test(label)) return `"${label}" must be up to ${MAX_TSHIRT_LABEL} letters, with no spaces or digits`
  if (before.some((b) => b.label.toLowerCase() === label.toLowerCase())) return `"${label}" is listed twice`
  if (!positive(t.days)) return `"${label}" needs a number of days above 0`
  return null
}

export type ParsedSize = { kind: 'hours'; hours: number } | { kind: 'days'; days: number } | { kind: 'tshirt'; label: string; days: number }

const AMOUNT = /^(\d+(?:\.\d+)?|\.\d+)\s*(h|hr|hrs|hours?|d|days?)$/i

/** A size as entered, read. Null when it is neither hours, days nor one of the T-shirt labels. */
export function parseSize(raw: string | null | undefined, sizing: SizingConfig): ParsedSize | null {
  const s = (raw ?? '').trim()
  if (!s) return null
  const m = AMOUNT.exec(s)
  if (m) {
    const n = Number(m[1])
    if (!(n > 0)) return null
    return m[2]!.toLowerCase().startsWith('h') ? { kind: 'hours', hours: n } : { kind: 'days', days: n }
  }
  const t = sizing.tshirt.find((x) => x.label.toLowerCase() === s.toLowerCase())
  return t ? { kind: 'tshirt', label: t.label, days: t.days } : null
}

/** A size in hours, or null when it can't be read. */
export function sizeHours(raw: string | null | undefined, sizing: SizingConfig): number | null {
  const p = parseSize(raw, sizing)
  if (!p) return null
  return p.kind === 'hours' ? p.hours : p.days * sizing.hoursPerDay
}

/** What the check says about a size that can't be read. */
export function sizeProblem(raw: string, sizing: SizingConfig): string | null {
  return parseSize(raw, sizing) ? null : `size "${raw}" can't be read: use hours (6h), days (3d) or a T-shirt size (${sizing.tshirt.map((t) => t.label).join(', ')})`
}

/** A number as the board shows it: at most one decimal, no trailing zero. */
export const amount = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-NZ', { maximumFractionDigits: 1 })

/** Hours shown in the unit: hours for Hours, days for Days and T-shirt. */
export function inUnit(hours: number, unit: SizeUnit, sizing: SizingConfig): number {
  return unit === 'hours' ? hours : hours / sizing.hoursPerDay
}
export const unitWord = (unit: SizeUnit) => (unit === 'hours' ? 'hours' : 'days')
/** A short amount with its unit letter: `12 h`, `3.5 d`. */
export const shortAmount = (hours: number, unit: SizeUnit, sizing: SizingConfig) => `${amount(inUnit(hours, unit, sizing))} ${unit === 'hours' ? 'h' : 'd'}`

export interface QuickPick {
  /** Written to the file as entered. */
  value: string
  label: string
  /** A quiet second line: what a T-shirt size counts as. */
  hint?: string
}

const HOUR_PICKS = [1, 2, 4, 8, 16, 24, 40]
const DAY_PICKS = [0.5, 1, 2, 3, 5, 8, 10, 15, 20]

/** The size pad's buttons for the unit. */
export function quickPicks(unit: SizeUnit, sizing: SizingConfig): QuickPick[] {
  if (unit === 'hours') return HOUR_PICKS.map((h) => ({ value: `${h}h`, label: String(h) }))
  if (unit === 'days') return DAY_PICKS.map((d) => ({ value: `${d}d`, label: d === 0.5 ? '½' : String(d) }))
  return sizing.tshirt.map((t) => ({ value: t.label, label: t.label, hint: `${amount(t.days)} d` }))
}

/** Typed into the pad's box: a bare number takes the unit (`3` in Days is `3d`); anything else is kept as typed. */
export function typedSize(text: string, unit: SizeUnit): string {
  const t = text.trim()
  if (/^(\d+(?:\.\d+)?|\.\d+)$/.test(t)) return `${t}${unit === 'hours' ? 'h' : 'd'}`
  return t
}

/** The lanes an item has stories in. A story is in its own lane (none is the first lane); a card with no stories counts as in the first lane. */
export function lanesOf(item: Item, childrenOf: (id: string) => readonly Item[], firstLane: string): Set<string> {
  const out = new Set<string>()
  const walk = (it: Item) => {
    if (it.type === 'story') out.add(it.swimlane ?? firstLane)
    else for (const k of childrenOf(it.id)) walk(k)
  }
  walk(item)
  if (!out.size) out.add(firstLane)
  return out
}

export interface SizingTotals {
  hours: number
  sized: number
  unsized: number
  /** Items whose size can't be read: left out of the total. */
  unreadable: Item[]
  /** How many items carry each T-shirt label, in the config's order. */
  tshirt: { label: string; count: number }[]
  /** Items sized in hours or days. */
  other: number
}

/** The plain sum of the items' own sizes. The caller passes only the items at the picked level that are on screen. */
export function sizingTotals(items: readonly Item[], sizing: SizingConfig): SizingTotals {
  const counts = new Map(sizing.tshirt.map((t) => [t.label, 0]))
  const out: SizingTotals = { hours: 0, sized: 0, unsized: 0, unreadable: [], tshirt: [], other: 0 }
  for (const it of items) {
    if (!it.size) {
      out.unsized++
      continue
    }
    const p = parseSize(it.size, sizing)
    if (!p) {
      out.unreadable.push(it)
      out.unsized++
      continue
    }
    out.sized++
    out.hours += p.kind === 'hours' ? p.hours : p.days * sizing.hoursPerDay
    if (p.kind === 'tshirt') counts.set(p.label, (counts.get(p.label) ?? 0) + 1)
    else out.other++
  }
  out.tshirt = sizing.tshirt.map((t) => ({ label: t.label, count: counts.get(t.label) ?? 0 }))
  return out
}

