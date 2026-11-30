/** Lane colours: paper stocks by position, a pick per lane kept in board-layout.json, following renames. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HttpError, createCatalogueApi } from '../server/catalogueApi.ts'
import { layoutIssues, layoutPath, readLayout, serialiseLayout, writeItem, writeLayout } from '../server/catalogueFs.ts'
import { coloursAfterLaneChange, DEFAULT_ORDER, defaultStock, laneStock, liveColours, STOCKS } from '../shared/laneStocks.ts'
import type { Item, Layout, Rev } from '../shared/types.ts'
import { item } from './fixtures.ts'

describe('the stocks', () => {
  it('default by position, calm first, cycling after eight; the four extras are only ever picked', () => {
    expect(DEFAULT_ORDER).toEqual(['sky', 'green', 'lilac', 'aqua', 'stone', 'chalk', 'buff', 'pink'])
    expect([0, 1, 5, 6, 7, 8, 9].map(defaultStock)).toEqual(['sky', 'green', 'chalk', 'buff', 'pink', 'sky', 'green'])
    expect(STOCKS.map((s) => s.name).filter((n) => !DEFAULT_ORDER.includes(n))).toEqual(['mint', 'peach', 'periwinkle', 'sand'])
    expect(Array.from({ length: 64 }, (_, i) => defaultStock(i)).some((n) => ['mint', 'peach', 'periwinkle', 'sand'].includes(n))).toBe(false)
  })

  it('a pick wins by lane name; something that is not a stock is ignored', () => {
    expect(laneStock('Later', 2, { Later: 'periwinkle' })).toBe('periwinkle')
    expect(laneStock('Later', 2, { Later: 'tartan' })).toBe('lilac')
    expect(laneStock('Later', 2, { MVP: 'sand' })).toBe('lilac')
  })

  it('a colour follows a rename, goes with a merge or a removal, and only live lanes keep one', () => {
    expect(coloursAfterLaneChange({ MVP: 'mint', Later: 'sand' }, 'MVP', 'Now')).toEqual({ Now: 'mint', Later: 'sand' })
    expect(coloursAfterLaneChange({ MVP: 'mint' }, 'MVP', undefined)).toBeUndefined()
    expect(coloursAfterLaneChange({ Later: 'sand' }, 'MVP', 'Now')).toEqual({ Later: 'sand' })
    expect(liveColours({ MVP: 'mint', Gone: 'sand', Later: 'tartan' }, ['Unassigned', 'MVP', 'Later'])).toEqual({ MVP: 'mint' })
    expect(liveColours({ Gone: 'sand' }, ['MVP'])).toBeUndefined()
  })
})

const JSON_HEADERS = { 'content-type': 'application/json', host: 'localhost:5180' }
let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lane-colours-'))
  writeItem(item({ id: 'EP-01', type: 'epic' }), root)
  writeItem(item({ id: 'FT-01.1', type: 'feature', parent: 'EP-01' }), root)
  writeItem(item({ id: 'US-01.1.1', parent: 'FT-01.1', order: 1, swimlane: 'MVP' }), root)
  writeItem(item({ id: 'US-01.1.2', parent: 'FT-01.1', order: 2, swimlane: 'Later' }), root)
  writeLayout({ positions: {}, lanes: ['MVP', 'Later'] }, root)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

type Api = ReturnType<typeof createCatalogueApi>
const api = () => createCatalogueApi(root, () => {}, {})
const call = (a: Api, method: string, path: string, body?: unknown) => a.handle({ method, path, body, headers: JSON_HEADERS })
const onDisk = () => JSON.parse(readFileSync(layoutPath(root), 'utf8')) as Layout
const storyRevs = (a: Api, lane: string) => Object.fromEntries(Object.values(a.getState().items).filter((r) => r.data.swimlane === lane).map((r) => [r.data.id, r.rev]))
const lanes = (a: Api, body: Record<string, unknown>) => call(a, 'POST', '/api/lanes', { lanesRev: a.getState().layout.lanesRev, stories: storyRevs(a, body.from as string), ...body }) as { records: Rev<Item>[]; layout: Layout }
const put = (a: Api, body: Record<string, unknown>) => call(a, 'PUT', '/api/layout', body) as Layout
function refusal(fn: () => unknown): HttpError {
  try {
    fn()
  } catch (e) {
    if (e instanceof HttpError) return e
    throw e
  }
  throw new Error('expected a refusal')
}

describe('board-layout.json', () => {
  it('keeps no laneColours key until a lane has a pick, then one lane per line after the lanes', () => {
    expect(readFileSync(layoutPath(root), 'utf8')).not.toContain('laneColours')
    expect(serialiseLayout({ positions: {}, lanes: ['MVP'], laneColours: { MVP: 'mint', Unassigned: 'sand' } })).toBe(
      '{\n  "positions": {},\n  "lanes": [\n    "MVP"\n  ],\n  "laneColours": {\n    "MVP": "mint",\n    "Unassigned": "sand"\n  }\n}\n',
    )
  })

  it('drops colours for lanes the board no longer has, and reports colours that are not stocks', () => {
    expect(serialiseLayout({ positions: {}, lanes: ['MVP'], laneColours: { Gone: 'mint' } })).not.toContain('laneColours')
    writeFileSync(layoutPath(root), JSON.stringify({ positions: {}, lanes: ['MVP'], laneColours: { MVP: 'tartan', Unassigned: 'sand' } }))
    const r = readLayout(root)
    expect(r.layout.laneColours).toEqual({ Unassigned: 'sand' })
    expect(layoutIssues(r).map((i) => i.message)).toEqual(['board-layout.json: the colour of lane "MVP" is not a paper stock; ignored, and the next layout save drops it'])
    writeFileSync(layoutPath(root), JSON.stringify({ positions: {}, lanes: [], laneColours: ['mint'] }))
    expect(layoutIssues(readLayout(root)).map((i) => i.message)).toEqual(['board-layout.json: "laneColours" is not an object; ignored, and the next layout save drops it'])
  })
})

describe('PUT /api/layout laneColours', () => {
  it('sets and clears a pick with no lane-list rev, ignoring lanes the board has not got', () => {
    const a = api()
    expect(put(a, { laneColours: { Later: 'peach', Nowhere: 'mint' } }).laneColours).toEqual({ Later: 'peach' })
    expect(onDisk().laneColours).toEqual({ Later: 'peach' })
    expect(put(a, { laneColours: { Later: null } }).laneColours).toBeUndefined()
    expect(onDisk().laneColours).toBeUndefined()
  })

  it('refuses a colour that is not a stock', () => {
    const e = refusal(() => put(api(), { laneColours: { Later: '#ff0000' } }))
    expect(e.status).toBe(422)
    expect(e.message).toMatch(/^lane colour must be one of sky, green/)
  })

  it("the first lane's colour, kept by its name, follows its rename", () => {
    const a = api()
    put(a, { laneColours: { Unassigned: 'sand' } })
    put(a, { firstLane: 'Backlog', lanesRev: a.getState().layout.lanesRev })
    expect(onDisk().laneColours).toEqual({ Backlog: 'sand' })
  })
})

describe('POST /api/lanes and colours', () => {
  it('a rename takes the colour along; a merge keeps the target lane its own; a removal drops it', () => {
    const a = api()
    put(a, { laneColours: { MVP: 'mint', Later: 'peach' } })
    lanes(a, { op: 'rename', from: 'MVP', to: 'Now' })
    expect(onDisk().laneColours).toEqual({ Later: 'peach', Now: 'mint' })
    lanes(a, { op: 'rename', from: 'Now', to: 'later' })
    expect(onDisk().lanes).toEqual(['Later'])
    expect(onDisk().laneColours).toEqual({ Later: 'peach' })
    lanes(a, { op: 'remove', from: 'Later' })
    expect(onDisk().laneColours).toBeUndefined()
  })
})
