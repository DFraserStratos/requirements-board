/** Sizing: reading a size as entered, converting it, and the plain sums the Sizing view shows. */
import { describe, expect, it } from 'vitest'
import { parseConfig } from '../shared/config.ts'
import { DEFAULT_SIZING, lanesOf, parseSize, parseSizing, quickPicks, sizeHours, sizingTotals, shortAmount, typedSize } from '../shared/sizing.ts'
import type { Item } from '../shared/types.ts'
import { item } from './fixtures.ts'

const S = DEFAULT_SIZING

describe('parseSize', () => {
  it('reads hours, days and T-shirt labels, whatever their case', () => {
    expect(parseSize('6h', S)).toEqual({ kind: 'hours', hours: 6 })
    expect(parseSize('1.5 hours', S)).toEqual({ kind: 'hours', hours: 1.5 })
    expect(parseSize('3d', S)).toEqual({ kind: 'days', days: 3 })
    expect(parseSize('.5d', S)).toEqual({ kind: 'days', days: 0.5 })
    expect(parseSize('2 days', S)).toEqual({ kind: 'days', days: 2 })
    expect(parseSize('m', S)).toEqual({ kind: 'tshirt', label: 'M', days: 3 })
  })

  it('reads nothing it cannot be sure of', () => {
    for (const s of ['', '3', 'six', '0d', '3w', 'XXXL', '-2d']) expect(parseSize(s, S)).toBeNull()
    expect(parseSize(null, S)).toBeNull()
  })

  it('converts to hours with the working day', () => {
    expect(sizeHours('3d', S)).toBe(24)
    expect(sizeHours('L', S)).toBe(40)
    expect(sizeHours('3d', { ...S, hoursPerDay: 7.5 })).toBe(22.5)
    expect(sizeHours('nope', S)).toBeNull()
  })
})

describe('the size pad', () => {
  it('offers picks in the unit, written as they are saved', () => {
    expect(quickPicks('hours', S).map((p) => p.value)).toEqual(['1h', '2h', '4h', '8h', '16h', '24h', '40h'])
    expect(quickPicks('days', S)[0]).toEqual({ value: '0.5d', label: '½' })
    expect(quickPicks('tshirt', S).map((p) => p.value)).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL'])
    expect(quickPicks('tshirt', S)[2]!.hint).toBe('3 d')
  })

  it('gives a typed bare number the unit, and keeps anything else as typed', () => {
    expect(typedSize('3', 'days')).toBe('3d')
    expect(typedSize(' 2.5 ', 'hours')).toBe('2.5h')
    expect(typedSize('3', 'tshirt')).toBe('3d')
    expect(typedSize('L', 'days')).toBe('L')
  })

  it('shows amounts in the unit', () => {
    expect(shortAmount(12, 'hours', S)).toBe('12 h')
    expect(shortAmount(12, 'days', S)).toBe('1.5 d')
    expect(shortAmount(1000, 'tshirt', S)).toBe('125 d')
  })
})

describe('sizingTotals', () => {
  it('adds the items given, and counts sized, unsized, T-shirt and unreadable ones', () => {
    const items = [item({ id: 'a', size: '3d' }), item({ id: 'b', size: 'M' }), item({ id: 'c', size: 'M' }), item({ id: 'd', size: '4h' }), item({ id: 'e' }), item({ id: 'f', size: 'huge' })]
    const t = sizingTotals(items, S)
    expect(t.hours).toBe(24 + 24 + 24 + 4)
    expect(t.sized).toBe(4)
    expect(t.unsized).toBe(2)
    expect(t.unreadable.map((i) => i.id)).toEqual(['f'])
    expect(t.tshirt.find((x) => x.label === 'M')!.count).toBe(2)
    expect(t.tshirt.map((x) => x.label)).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL'])
    expect(t.other).toBe(2)
  })
})

describe('lanesOf', () => {
  const ep = item({ id: 'EP-01', type: 'epic' })
  const ft = item({ id: 'FT-01.1', type: 'feature', parent: 'EP-01' })
  const empty = item({ id: 'FT-01.2', type: 'feature', parent: 'EP-01' })
  const s1 = item({ id: 'US-01.1.1', parent: 'FT-01.1' })
  const s2 = item({ id: 'US-01.1.2', parent: 'FT-01.1', swimlane: 'Do next' })
  const kids = new Map<string, Item[]>([
    ['EP-01', [ft, empty]],
    ['FT-01.1', [s1, s2]],
  ])
  const of = (it: Item) => [...lanesOf(it, (id) => kids.get(id) ?? [], 'MVP')].sort()
  it('puts a story in its own lane, a card in every lane its stories are in, and a card with none in the first', () => {
    expect(of(s1)).toEqual(['MVP'])
    expect(of(s2)).toEqual(['Do next'])
    expect(of(ft)).toEqual(['Do next', 'MVP'])
    expect(of(ep)).toEqual(['Do next', 'MVP'])
    expect(of(empty)).toEqual(['MVP'])
  })
})

describe('the sizing config', () => {
  it('defaults, reads and reports field by field', () => {
    expect(parseConfig('{}').config.sizing).toEqual(DEFAULT_SIZING)
    const ok = parseConfig(JSON.stringify({ sizing: { hoursPerDay: 7.5, tshirt: [{ label: 'S', days: 1 }, { label: 'L', days: 4 }] } }))
    expect(ok.config.sizing).toEqual({ hoursPerDay: 7.5, tshirt: [{ label: 'S', days: 1 }, { label: 'L', days: 4 }] })
    expect(ok.config.sectionState.sizing.state).toBe('healthy')
    const problems: string[] = []
    const bad = parseSizing({ hoursPerDay: 30, tshirt: [{ label: 'S', days: 1 }, { label: 's', days: 2 }, { label: 'M', days: 0 }, { label: 'Big one', days: 3 }] }, problems)
    expect(bad).toEqual({ hoursPerDay: 8, tshirt: [{ label: 'S', days: 1 }] })
    expect(problems).toHaveLength(4)
    expect(parseConfig(JSON.stringify({ sizing: 'M' })).config.sectionState.sizing.state).toBe('damaged')
  })
})
