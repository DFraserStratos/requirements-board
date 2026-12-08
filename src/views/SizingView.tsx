import { ALargeSmall, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Search } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { laneStock, stockMark } from '../../shared/laneStocks.ts'
import { statusClasses } from '../../shared/statuses.ts'
import { SIZE_UNITS, amount, inUnit, lanesOf, parseSize, shortAmount, sizeHours, sizingTotals, unitWord, type SizeUnit } from '../../shared/sizing.ts'
import { firstLaneName, type Item, type ItemType } from '../../shared/types.ts'
import { Highlight, StatusLabel, TypeIcon } from '../components/bits.tsx'
import { ItemModal } from '../components/ItemModal.tsx'
import { PanelResizer, readPanel, writePanel } from '../components/PanelResizer.tsx'
import { RegionBoundary } from '../components/RegionBoundary.tsx'
import { OVER_PAGE, SizePad, TYPING } from '../components/SizePad.tsx'
import { guarded, useOpen } from '../nav.ts'
import { SNAPSHOT } from '../snapshot.ts'
import { writeJson } from '../storage.ts'
import { useCatalogue, useConfig, useShownIndex, useView, type Index } from '../store.ts'
import { usePersistentState } from '../usePersistentState.ts'
import { typeClass } from '../vocab.ts'
import { readFolds, searchMatches, treeRows } from './outlineRows.ts'

const FOLD_KEY = 'requirements-board:sizing-collapsed'
const PANEL_KEY = 'requirements-board:sizing-panel-width'
const LEVELS: readonly ItemType[] = ['epic', 'feature', 'story']
const LEVEL_LABEL: Record<ItemType, string> = { epic: 'Epics', feature: 'Features', story: 'Stories' }
const UNIT_LABEL: Record<SizeUnit, string> = { hours: 'Hours', days: 'Days', tshirt: 'T-shirt' }
const RANK: Record<ItemType, number> = { epic: 0, feature: 1, story: 2 }

/**
 * Sizing: the catalogue as the Outline lists it, with a size column, for a team sizing together on a
 * shared screen. Pick the level being sized, the unit and a lane (which only hides rows); click a row
 * and its card docks on the right with the size pad; its stories are links that open there in turn. Moving on is always the
 * room's choice (a click, J and K, Back and Next). The foot adds the sizes at the picked level, for
 * the rows shown; parent rows show what their sized children at that level add to.
 */
export function SizingView() {
  const index = useShownIndex()
  const view = useView()
  const open = useOpen()
  const config = useConfig()
  const sizing = config.sizing
  const layout = useCatalogue((s) => s.layout)
  const firstLane = firstLaneName(layout)
  const allLanes = useMemo(() => [firstLane, ...layout.lanes], [firstLane, layout.lanes])
  const [level, setLevel] = usePersistentState<ItemType>('requirements-board:sizing-level', 'feature', LEVELS)
  const [unit, setUnit] = usePersistentState<SizeUnit>('requirements-board:sizing-unit', 'days', SIZE_UNITS)
  const [laneChoice, setLane] = useState(() => localStorage.getItem('requirements-board:sizing-lane') ?? 'all')
  const lane = laneChoice === 'all' || allLanes.includes(laneChoice) ? laneChoice : 'all'
  const pickLane = (l: string) => {
    setLane(l)
    try {
      localStorage.setItem('requirements-board:sizing-lane', l)
    } catch {
      /* not kept */
    }
  }
  const [large, setLarge] = usePersistentState<'on' | 'off'>('requirements-board:sizing-large', 'off', ['on', 'off'])
  const [collapsed, setCollapsedState] = useState(() => readFolds(FOLD_KEY, "Sizing's folded rows"))
  const setCollapsed = (next: Set<string>) => {
    setCollapsedState(next)
    writeJson(FOLD_KEY, [...next])
  }
  const [panelW, setPanelW] = useState(() => readPanel(PANEL_KEY))
  useEffect(() => writePanel(PANEL_KEY, panelW), [panelW])
  const selected = open.params.get('item')

  // Which lanes each card has stories in, worked out once per catalogue.
  const laneSets = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const it of index.items) m.set(it.id, lanesOf(it, (id) => index.children.get(id) ?? [], firstLane))
    return m
  }, [index, firstLane])
  const inLane = (it: Item, l: string) => laneSets.get(it.id)?.has(l) ?? false

  const query = view.search.trim()
  const visible = useMemo(() => searchMatches(index, view, query), [query, index, view])
  const keep = (it: Item) => (lane === 'all' || inLane(it, lane)) && (!visible || visible.has(it.id))
  // Every row on screen, folds aside: what the total counts and J and K walk.
  const all = treeRows(index, { keep, collapsed: new Set(), unfold: true }).rows
  const { rows, groupStart } = treeRows(index, { keep, collapsed, unfold: !!visible })
  const atLevel = all.filter((r) => r.item.type === level).map((r) => r.item)
  const totals = sizingTotals(atLevel, sizing)

  // What each parent's sized children at the level add to.
  const subtotals = new Map<string, number>()
  for (const it of atLevel) {
    const h = sizeHours(it.size, sizing)
    if (!h) continue
    let p = it.parent ? index.byId.get(it.parent) : undefined
    const seen = new Set<string>()
    while (p && !seen.has(p.id)) {
      seen.add(p.id)
      subtotals.set(p.id, (subtotals.get(p.id) ?? 0) + h)
      p = p.parent ? index.byId.get(p.parent) : undefined
    }
  }
  const laneTotals = lane === 'all' && layout.lanes.length > 0 ? allLanes.map((l, i) => ({ lane: l, mark: stockMark(laneStock(l, i, layout.laneColours)), hours: sizingTotals(atLevel.filter((it) => inLane(it, l)), sizing).hours })) : []

  /** Open a card in the panel, unfolding the rows above it so it shows. */
  const openItem = (id: string) => {
    const it = index.byId.get(id)
    let p = it?.parent ? index.byId.get(it.parent) : undefined
    const unfold = new Set(collapsed)
    let changed = false
    while (p) {
      if (unfold.delete(p.id)) changed = true
      p = p.parent ? index.byId.get(p.parent) : undefined
    }
    guarded(() => {
      if (changed) setCollapsed(unfold)
      open.item(id)
    })
  }
  const at = selected ? atLevel.findIndex((it) => it.id === selected) + 1 : 0
  /** The next or previous item at the level, from the open card's place in the list. */
  const step = (dir: 1 | -1) => {
    const i = selected ? all.findIndex((r) => r.item.id === selected) : -1
    const order = dir === 1 ? all.slice(i + 1) : all.slice(0, i < 0 ? all.length : i).reverse()
    const next = order.find((r) => r.item.type === level)
    if (next) openItem(next.item.id)
  }
  const stepRef = useRef(step)
  stepRef.current = step
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || (e.key !== 'j' && e.key !== 'k')) return
      if ((e.target as HTMLElement).closest?.(TYPING) || document.querySelector(OVER_PAGE)) return
      e.preventDefault()
      stepRef.current(e.key === 'j' ? 1 : -1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // The open card's row stays in view as the room moves through the list.
  useEffect(() => {
    if (selected) rowEl(selected)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const toggle = (id: string) => {
    const next = new Set(collapsed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setCollapsed(next)
  }
  // Roving tabindex, as on the Outline: the list is one Tab stop; arrows move within it.
  const [focusId, setFocusId] = useState<string | null>(null)
  const tabStop = rows.some((r) => r.item.id === focusId) ? focusId : (selected && rows.some((r) => r.item.id === selected) ? selected : (rows[0]?.item.id ?? null))
  const focusRow = (n: number) => {
    const row = rows[Math.max(0, Math.min(n, rows.length - 1))]
    if (!row) return
    setFocusId(row.item.id)
    rowEl(row.item.id)?.focus()
  }
  const onRowKey = (e: KeyboardEvent<HTMLDivElement>, it: Item, i: number) => {
    const foldable = !visible && index.children.has(it.id)
    if (e.key === 'ArrowDown') (e.preventDefault(), focusRow(i + 1))
    else if (e.key === 'ArrowUp') (e.preventDefault(), focusRow(i - 1))
    else if (e.key === 'ArrowRight' && foldable && collapsed.has(it.id)) (e.preventDefault(), toggle(it.id))
    else if (e.key === 'ArrowLeft' && foldable && !collapsed.has(it.id)) (e.preventDefault(), toggle(it.id))
    else if (e.key === 'Enter') openItem(it.id)
  }

  const selectedItem = selected ? index.byId.get(selected) : undefined
  const noun = LEVEL_LABEL[level].toLowerCase()
  return (
    <div className={`sizing${selected ? ' has-panel' : ''}${large === 'on' ? ' large' : ''}`} style={{ '--panel-w': `${panelW}%` } as CSSProperties}>
      <div className="sizing-main">
        <div className="sizing-scroll">
          <div className="page-inner">
            <div className="page-head">
              <div>
                <h1>Sizing</h1>
                <p>Pick what you are sizing, then click a row: its card opens beside the list with the size pad. J and K move between {noun}; 1 to 9 pick a size.</p>
              </div>
            </div>
            <div className="sizing-toolbar">
              <Switch label="Size" value={level} options={LEVELS.map((l) => [l, LEVEL_LABEL[l]])} onPick={setLevel} />
              <Switch label="In" value={unit} options={SIZE_UNITS.map((u) => [u, UNIT_LABEL[u]])} onPick={setUnit} />
              {layout.lanes.length > 0 && (
                <label className="sizing-switch lane">
                  <span className="sizing-switch-label">Lane</span>
                  <select className="select sizing-lane" value={lane} onChange={(e) => pickLane(e.target.value)} aria-label="Lane">
                    <option value="all">All lanes</option>
                    {allLanes.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <span className="sizing-find">
              <label className="search sizing-search">
                <Search size={15} />
                <span className="sr-only">Search the catalogue</span>
                <input className="input" placeholder="Search" value={view.search} onChange={(e) => view.set({ search: e.target.value })} />
              </label>
              <button className="btn icon" disabled={!!visible} onClick={() => setCollapsed(new Set())} aria-label="Expand all" title="Expand all">
                <ChevronsUpDown size={16} />
              </button>
              <button className="btn icon" disabled={!!visible} onClick={() => setCollapsed(new Set(index.items.filter((i) => i.type !== 'story').map((i) => i.id)))} aria-label="Collapse to epics" title="Collapse to epics">
                <ChevronsDownUp size={16} />
              </button>
              <button className="btn icon" aria-pressed={large === 'on'} onClick={() => setLarge(large === 'on' ? 'off' : 'on')} aria-label="Large text" title="Large text, for the projector">
                <ALargeSmall size={17} />
              </button>
              </span>
            </div>
            <div className="tree sizing-tree" role="tree" aria-label="Catalogue for sizing">
              {rows.map(({ item, depth, reason }, i) => (
                <Fragment key={item.id}>
                  {i === groupStart && (
                    <div role="presentation" className="tree-group-head">
                      Not under an epic
                    </div>
                  )}
                  <SizingRow
                    item={item}
                    depth={depth}
                    reason={reason}
                    index={index}
                    query={query}
                    level={level}
                    unit={unit}
                    subtotal={subtotals.get(item.id) ?? 0}
                    chosen={item.id === selected}
                    collapsed={!visible && collapsed.has(item.id)}
                    searching={!!visible}
                    tabbable={item.id === tabStop}
                    onFocus={() => setFocusId(item.id)}
                    onToggle={() => toggle(item.id)}
                    onOpen={() => openItem(item.id)}
                    onKey={(e) => onRowKey(e, item, i)}
                  />
                </Fragment>
              ))}
            </div>
            {rows.length === 0 && <p className="empty">{lane === 'all' ? 'Nothing matches.' : `Nothing in ${lane} matches.`}</p>}
          </div>
        </div>
        <footer className="sizing-foot" aria-live="polite">
          <div className="sizing-total">
            <span className="sizing-total-num">{amount(inUnit(totals.hours, unit, sizing))}</span>
            <span className="sizing-total-unit">{unitWord(unit)}</span>
          </div>
          <div className="sizing-progress">
            <span>
              {totals.sized} of {atLevel.length} {noun} sized
            </span>
            <span className="sizing-bar">
              <i style={{ width: `${atLevel.length ? (totals.sized / atLevel.length) * 100 : 0}%` }} />
            </span>
          </div>
          {unit === 'tshirt' && (
            <div className="sizing-counts">
              {totals.tshirt.map((t) => (
                <span key={t.label} className={t.count ? undefined : 'none'}>
                  <b>{t.label}</b> {t.count}
                </span>
              ))}
              {totals.other > 0 && <span className="other">{totals.other} in hours or days</span>}
            </div>
          )}
          {totals.unreadable.length > 0 && (
            <span className="sizing-unreadable" title={totals.unreadable.map((it) => `${it.title}: ${it.size}`).join('\n')}>
              {totals.unreadable.length} can't be read
            </span>
          )}
          {laneTotals.length > 0 && (
            <div className="sizing-lanes" title="A card counts in every lane it has stories in, so these can add to more than the total">
              {laneTotals.map((l) => (
                <span key={l.lane} title={l.lane}>
                  <i style={{ background: l.mark }} />
                  <span className="lane-name">{l.lane}</span> <b>{shortAmount(l.hours, unit, sizing)}</b>
                </span>
              ))}
            </div>
          )}
        </footer>
      </div>
      {selected && <PanelResizer width={panelW} onChange={setPanelW} side="right" />}
      {selected && (
        <aside className="dock right" aria-label="Item details">
          <RegionBoundary key={selected} region="dock:item" label="This card" frame="docked" closes="item">
            <ItemModal
              id={selected}
              docked
              pad={!SNAPSHOT && selectedItem && <SizePad item={selectedItem} unit={unit} sizing={sizing} at={selectedItem.type === level ? at : 0} of={atLevel.length} onStep={step} />}
            />
          </RegionBoundary>
        </aside>
      )}
    </div>
  )
}

/** A row of the list, by its card's ID. */
const rowEl = (id: string) => [...document.querySelectorAll<HTMLElement>('.sizing-row')].find((el) => el.dataset.id === id)

function Switch<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <span className="sizing-switch">
      <span className="sizing-switch-label">{label}</span>
      <span className="mode-switch" role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => value !== v && onPick(v)}>
            {text}
          </button>
        ))}
      </span>
    </span>
  )
}

function SizingRow({
  item,
  depth,
  reason,
  index,
  query,
  level,
  unit,
  subtotal,
  chosen,
  collapsed,
  searching,
  tabbable,
  onFocus,
  onToggle,
  onOpen,
  onKey,
}: {
  item: Item
  depth: number
  reason?: string
  index: Index
  query: string
  level: ItemType
  unit: SizeUnit
  subtotal: number
  chosen: boolean
  collapsed: boolean
  searching: boolean
  tabbable: boolean
  onFocus: () => void
  onToggle: () => void
  onOpen: () => void
  onKey: (e: KeyboardEvent<HTMLDivElement>) => void
}) {
  const sizing = useConfig().sizing
  const hasKids = (index.children.get(item.id) ?? []).length > 0
  const readable = !item.size || !!parseSize(item.size, sizing)
  const rank = RANK[item.type] - RANK[level]
  let cell = null
  if (rank === 0) {
    cell = item.size ? (
      <span className={`size-chip${readable ? '' : ' unreadable'}`} title={readable ? undefined : "This size can't be read, so it is left out of the total"}>
        {item.size}
      </span>
    ) : (
      <span className="size-chip empty">Size</span>
    )
  } else if (rank < 0) {
    if (subtotal > 0) cell = <span className="size-sub" title={`What its ${LEVEL_LABEL[level].toLowerCase()} add to`}>{shortAmount(subtotal, unit, sizing)}</span>
  } else if (item.size) {
    cell = <span className="size-chip quiet">{item.size}</span>
  }
  return (
    <div
      role="treeitem"
      data-id={item.id}
      aria-level={depth + 1}
      aria-expanded={hasKids ? !collapsed : undefined}
      aria-selected={chosen}
      tabIndex={tabbable ? 0 : -1}
      onFocus={onFocus}
      className={`tree-row sizing-row ${item.type} ${statusClasses(index.config, 'item', item.status)}${chosen ? ' chosen' : ''}${rank > 0 ? ' below' : ''}`}
      style={{ ['--depth' as string]: depth }}
      onClick={onOpen}
      onKeyDown={onKey}
    >
      <span
        className={`twisty${searching ? ' inert' : ''}`}
        onClick={(e) => {
          e.stopPropagation()
          if (hasKids && !searching) onToggle()
        }}
        aria-hidden
      >
        {hasKids ? collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} /> : null}
      </span>
      <span className={`t-title ${typeClass(item.type)}`} title={item.id}>
        <TypeIcon type={item.type} size={item.type === 'epic' ? 16 : 14} />
        <Highlight text={item.title} query={query} />
        {reason && <span className="tree-reason">{reason}</span>}
      </span>
      <StatusLabel kind="item" status={item.status} />
      <span className="size-cell">{cell}</span>
    </div>
  )
}
