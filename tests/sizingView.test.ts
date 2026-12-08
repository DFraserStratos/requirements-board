// @vitest-environment jsdom
/**
 * The Sizing tab: size cells on the picked level only, a total of that level's sizes for the rows
 * shown, parents' subtotals, a lane that only hides rows, J and K to move, and a pick that saves the
 * open card without moving on.
 */
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Item, Rev } from '../shared/types.ts'
import { useCatalogue, useView } from '../src/store.ts'
import { SizingView } from '../src/views/SizingView.tsx'
import { item } from './fixtures.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as { __BOARD_VERSION__?: string }).__BOARD_VERSION__ = 'test'
Element.prototype.scrollIntoView ??= () => {}

const recs = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((r): [string, Rev<T>] => [r.id, { data: r, rev: 'r' }]))
const items: Item[] = [
  item({ id: 'EP-01', type: 'epic', title: 'Billing', size: '20d' }),
  item({ id: 'FT-01.1', type: 'feature', parent: 'EP-01', title: 'Invoices', size: '3d' }),
  item({ id: 'US-01.1.1', parent: 'FT-01.1', title: 'Send an invoice', size: '4h' }),
  item({ id: 'FT-01.2', type: 'feature', parent: 'EP-01', title: 'Payments', size: 'M' }),
  item({ id: 'US-01.2.1', parent: 'FT-01.2', title: 'Take a payment', swimlane: 'Do next' }),
  item({ id: 'FT-01.3', type: 'feature', parent: 'EP-01', title: 'Refunds' }),
]

let host: HTMLElement
let root: Root
beforeEach(() => {
  localStorage.clear()
  useView.getState().set({ search: '' })
  useCatalogue.setState({ status: 'ready', items: recs(items), questions: {}, artifacts: {}, issues: [], layout: { positions: {}, lanes: ['Do next'] } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const render = (at = '/sizing') => act(() => root.render(h(MemoryRouter, { initialEntries: [at] }, h(SizingView))))
const rowIds = () => [...host.querySelectorAll('.sizing-row')].map((r) => r.getAttribute('data-id'))
const cell = (id: string) => host.querySelector(`.sizing-row[data-id="${id}"] .size-cell`)!.textContent
const total = () => host.querySelector('.sizing-total-num')!.textContent
const radio = (group: string, name: string) => [...host.querySelectorAll(`[role=radiogroup][aria-label="${group}"] button`)].find((b) => b.textContent === name) as HTMLElement

describe('the Sizing tab', () => {
  it('sizes features by default: their cells, their total, the epic as a subtotal, the stories quiet', () => {
    render()
    expect(cell('FT-01.1')).toBe('3d')
    expect(cell('FT-01.2')).toBe('M')
    expect(cell('FT-01.3')).toBe('Size')
    expect(cell('EP-01')).toBe('6 d') // what its features add to, not its own 20d
    expect(cell('US-01.1.1')).toBe('4h')
    expect(total()).toBe('6')
    expect(host.querySelector('.sizing-progress')!.textContent).toContain('2 of 3 features sized')
  })

  it('a level and a unit change only what is counted and how it reads', () => {
    render()
    act(() => radio('Size', 'Stories').click())
    expect(total()).toBe('0.5')
    act(() => radio('In', 'Hours').click())
    expect(total()).toBe('4')
    act(() => radio('Size', 'Epics').click())
    expect(total()).toBe('160')
    act(() => radio('In', 'T-shirt').click())
    expect(host.querySelector('.sizing-counts')!.textContent).toContain('1 in hours or days')
  })

  it('a lane only hides rows: a feature sized in full stays as sized', () => {
    render()
    const lane = host.querySelector<HTMLSelectElement>('select[aria-label="Lane"]')!
    act(() => {
      lane.value = 'Do next'
      lane.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(rowIds()).toEqual(['EP-01', 'FT-01.2', 'US-01.2.1'])
    expect(cell('FT-01.2')).toBe('M')
    expect(total()).toBe('3')
  })

  it('J and K move the open card through the level; a pick saves it and stays on it', async () => {
    const saveItem = vi.fn(async (id: string, change: { patch: Partial<Item> }) => {
      const rec = useCatalogue.getState().items[id]!
      const next = { data: { ...rec.data, ...change.patch }, rev: 'r2' }
      useCatalogue.setState((s) => ({ items: { ...s.items, [id]: next } }))
      return next
    })
    useCatalogue.setState({ saveItem: saveItem as never })
    render('/sizing?item=FT-01.1')
    const chosen = () => host.querySelector('.sizing-row.chosen')?.getAttribute('data-id')
    expect(chosen()).toBe('FT-01.1')
    expect(host.querySelector('.size-pad-pos')!.textContent).toBe('1 of 3')
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' })))
    expect(chosen()).toBe('FT-01.2')
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' })))
    expect(chosen()).toBe('FT-01.1')
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' })))
    expect(saveItem).toHaveBeenCalledWith('FT-01.1', { patch: { size: '0.5d' }, baseRev: 'r', base: { size: '3d' } })
    expect(chosen()).toBe('FT-01.1')
    expect(total()).toBe('3.5')
  })
})
