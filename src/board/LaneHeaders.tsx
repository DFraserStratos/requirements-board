/**
 * The Mapped board's lane headers ("MVP | 67"). They are drawn inside the
 * canvas (a ViewportPortal, in the same coordinates as the cards), so they zoom
 * with the map like every other label, with the same semantic zoom bumps
 * (styles.css). Horizontally each is pinned to the visible left edge of the
 * board (right of the item panel, when one is open over it): its x is the map's left edge or that edge, whichever is
 * further right, so a lane stays named however far the map is panned sideways. Vertically it is sticky: once its
 * lane's top scrolls above the board, it rides just under the toolbar on a white tag until the lane's foot pushes
 * it off, so the lane you are in is always named. It carries a swatch of the lane's paper stock: pressing it (or
 * Colour in the lane's menu) opens the stocks to pick another, or Default for the one its position gives. Clicking any
 * lane's name (the first lane's too) turns it into a text box to rename it.
 * Each named lane also has a small menu (rename, move, delete); "+ Add lane"
 * sits under the last.
 */
import { useStore, useViewport, ViewportPortal } from '@xyflow/react'
import { ChevronDown, ChevronRight, MoreHorizontal, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { defaultStock, isStock, STOCKS, stockFill, stockLabel, stockMark } from '../../shared/laneStocks.ts'
import { laneMergeTarget } from '../../shared/move.ts'
import { firstLaneName } from '../../shared/types.ts'
import { followCollapsedLane, useCatalogue } from '../store.ts'
import { useDismiss } from '../useDismiss.ts'
import { LANE_MARGIN, laneKey, STICKY_TOP, stickyHeaderTop, type LaneBand } from './mappedLayout.ts'
import { SNAPSHOT } from '../snapshot.ts'

/** The gap between a header and the board's left edge, in screen pixels. */
const GUTTER = 16

/** Render inside <ReactFlow>. Positions are in flow coordinates; the viewport's transform does the rest. */
export function LaneHeaders({ bands, collapsed, onToggle, inset = 0 }: { bands: LaneBand[]; collapsed: ReadonlySet<string>; onToggle: (key: string) => void; /** Screen pixels covered on the left (the item panel). */ inset?: number }) {
  const { x, y, zoom } = useViewport()
  const paneH = useStore((s) => s.height)
  // The flow x at the board's visible left edge, plus the gutter; never left of the map itself.
  const left = Math.max(-LANE_MARGIN + GUTTER / zoom, (inset + GUTTER - x) / zoom)
  // The flow y just under the toolbar: a header whose lane top is above it sticks there.
  const flowTop = (STICKY_TOP - y) / zoom
  const last = bands.at(-1)
  // Which lanes show each stock, for the picker's tooltips.
  const usedBy = new Map<string, string[]>()
  for (const b of bands) if (b.stock !== null && b.head > 0) usedBy.set(b.stock, [...(usedBy.get(b.stock) ?? []), b.name])
  return (
    <ViewportPortal>
      {/* Popovers stay at screen size, so they are scaled back by 1/zoom. */}
      <div className="lane-headers" style={{ '--inv-zoom': 1 / zoom } as React.CSSProperties}>
        {bands
          .filter((b) => b.head > 0)
          .map((b) => {
            const top = stickyHeaderTop(b, flowTop)
            return (
            <LaneHeader
              key={laneKey(b.key)}
              band={b}
              usedBy={usedBy}
              left={left}
              top={top}
              stuck={top > b.y + 0.5}
              // In the lower half of the board a header opens its menu upward, so it never falls off screen.
              up={(top + b.head / 2) * zoom + y > paneH / 2}
              open={!collapsed.has(laneKey(b.key))}
              onToggle={() => onToggle(laneKey(b.key))}
            />
            )
          })}
        {last && !SNAPSHOT && <AddLane top={last.y + last.h} left={left} />}
      </div>
    </ViewportPortal>
  )
}

function LaneHeader({ band, usedBy, left, top, stuck, up, open, onToggle }: { band: LaneBand; usedBy: ReadonlyMap<string, string[]>; left: number; top: number; stuck: boolean; up: boolean; open: boolean; onToggle: () => void }) {
  const lanes = useCatalogue((s) => s.layout.lanes)
  const firstLane = useCatalogue((s) => firstLaneName(s.layout))
  const setLanes = useCatalogue((s) => s.setLanes)
  const renameLane = useCatalogue((s) => s.renameLane)
  const [menu, setMenu] = useState(false)
  const [colours, setColours] = useState(false)
  const swatchBtn = useRef<HTMLButtonElement>(null)
  const [renaming, setRenaming] = useState(false)
  const [askDelete, setAskDelete] = useState(false)
  const [askMerge, setAskMerge] = useState<{ to: string; into: string } | null>(null)
  const menuBtn = useRef<HTMLButtonElement>(null)
  const named = band.key !== null && !band.unknown
  // A "not a lane" band that differs from a lane only in case, or names the first lane, joins that lane
  // rather than being added as a duplicate (FINDINGS R-119; it stays its own flagged band until then, B11-Q2).
  const into = band.unknown && band.key !== null ? laneMergeTarget({ firstLane, lanes }, band.key, band.key) : undefined
  const at = band.key === null ? -1 : lanes.indexOf(band.key)
  const move = (d: -1 | 1) => {
    const next = [...lanes]
    next.splice(at, 1)
    next.splice(at + d, 0, band.key!)
    void setLanes(next)
  }

  return (
    // The header strip, in flow units: the header sits centred in it.
    <div
      className={`lane-strip${up ? ' up' : ''}${stuck ? ' stuck' : ''}`}
      style={{ top, left, height: band.head, ...(band.stock === null ? {} : { '--lane-paper': stockFill(band.stock), '--lane-mark': stockMark(band.stock) }) } as React.CSSProperties}
    >
    <div className={`lane-head nopan nodrag${band.unknown ? ' unknown' : ''}`}>
      <button className="lane-toggle" onClick={onToggle} aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${band.name}`} title={open ? 'Collapse lane' : 'Expand lane'}>
        {open ? <ChevronDown size="1em" /> : <ChevronRight size="1em" />}
      </button>
      {band.stock !== null &&
        (SNAPSHOT ? (
          <span className="lane-swatch" aria-hidden="true" />
        ) : (
          <button
            ref={swatchBtn}
            className="lane-swatch-btn"
            aria-haspopup="menu"
            aria-expanded={colours}
            aria-label={`${band.name} colour: ${stockLabel(band.stock)}. Change colour`}
            title="Change the lane's colour"
            onClick={() => setColours((v) => !v)}
          >
            <span className="lane-swatch" />
          </button>
        ))}
      {SNAPSHOT ? (
        // A snapshot reads only: the lane's name, no rename.
        <span className="lane-name">{band.name}</span>
      ) : renaming ? (
        <LaneNameInput
          initial={band.name}
          label={`Rename ${band.name}`}
          onDone={(name) => {
            setRenaming(false)
            if (!name || name === band.name) return
            // Onto another lane's name the lane merges, which no undo takes back: ask first, as Delete does.
            const target = band.key === null ? undefined : laneMergeTarget({ firstLane, lanes }, band.key, name)
            if (target !== undefined) setAskMerge({ to: name, into: target ?? firstLane })
            else void renameLane(band.key, name)
          }}
        />
      ) : (
        <button
          className="lane-name"
          onClick={() => setRenaming(true)}
          aria-label={`Rename ${band.name}`}
          title={
            into !== undefined
              ? `A story names this lane, but the board's lane is called ${into ?? firstLane}. Click to rename it; a lane's name moves its stories into that lane`
              : band.unknown
                ? 'A story names this lane, but the board has no lane called that. Click to rename it, which makes it a lane'
                : "Click to rename; another lane's name merges this lane into it"
          }
        >
          {band.name}
        </button>
      )}
      <span className="lane-count" aria-label={`${band.count} stories`}>
        {band.count}
      </span>
      {band.unknown && <span className="lane-flag">not a lane</span>}
      {band.key !== null && !renaming && !SNAPSHOT && (
        <button ref={menuBtn} className="lane-menu-btn" aria-label={`${band.name} lane actions`} aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
          <MoreHorizontal size="1.1em" />
        </button>
      )}
      {menu && (
        <LaneMenu anchor={menuBtn} onClose={() => setMenu(false)}>
          {named ? (
            <>
              <button role="menuitem" onClick={() => (setMenu(false), setRenaming(true))}>
                Rename
              </button>
              <button role="menuitem" onClick={() => (setMenu(false), setColours(true))}>
                Colour
              </button>
              <button role="menuitem" disabled={at <= 0} onClick={() => (setMenu(false), move(-1))}>
                Move up
              </button>
              <button role="menuitem" disabled={at < 0 || at >= lanes.length - 1} onClick={() => (setMenu(false), move(1))}>
                Move down
              </button>
              <button role="menuitem" className="danger" onClick={() => (setMenu(false), setAskDelete(true))}>
                Delete lane
              </button>
            </>
          ) : into !== undefined ? (
            <button role="menuitem" onClick={() => (setMenu(false), void renameLane(band.key, into ?? firstLane))}>
              Move into {into ?? firstLane}
            </button>
          ) : (
            <button role="menuitem" onClick={() => (setMenu(false), void setLanes([...lanes, band.key!]))}>
              Add as a lane
            </button>
          )}
        </LaneMenu>
      )}
      {colours && band.stock !== null && (
        <LaneColourMenu
          band={band}
          position={band.key === null ? 0 : at + 1}
          usedBy={usedBy}
          anchor={swatchBtn}
          onClose={(refocus) => {
            setColours(false)
            if (refocus) swatchBtn.current?.focus({ preventScroll: true })
          }}
        />
      )}
      {askDelete && <DeleteAsk band={band} onClose={() => setAskDelete(false)} />}
      {askMerge && <MergeAsk band={band} into={askMerge.into} onMerge={() => void renameLane(band.key, askMerge.to)} onClose={() => setAskMerge(null)} />}
    </div>
    </div>
  )
}

function LaneMenu({ anchor, onClose, children }: { anchor: React.RefObject<HTMLButtonElement | null>; onClose: () => void; children: React.ReactNode }) {
  const ref = useDismiss<HTMLDivElement>(onClose, anchor)
  return (
    <div ref={ref} className="lane-menu" role="menu">
      {children}
    </div>
  )
}

/**
 * The lane's colour: Default (the stock its position gives) and the twelve paper stocks, each a chip of
 * its fill with its mark inside. The current one is checked and takes focus; the arrow keys move, and a
 * pick saves at once and closes, like the status menu. A stock another lane shows names it in its tooltip.
 */
function LaneColourMenu({ band, position, usedBy, anchor, onClose }: { band: LaneBand; position: number; usedBy: ReadonlyMap<string, string[]>; anchor: React.RefObject<HTMLButtonElement | null>; onClose: (refocus: boolean) => void }) {
  const picked = useCatalogue((s) => s.layout.laneColours?.[band.name])
  const setLaneColour = useCatalogue((s) => s.setLaneColour)
  const ref = useDismiss<HTMLDivElement>(() => onClose(true), anchor)
  const def = defaultStock(position)
  const current = isStock(picked) ? picked : null
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
  }, [ref])
  const pick = (stock: string | null) => {
    onClose(true)
    if (stock !== current) void setLaneColour(band.name, stock)
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const opts = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])]
    const at = opts.indexOf(document.activeElement as HTMLElement)
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? (at === 0 ? 1 : 6) : e.key === 'ArrowUp' ? (at <= 6 ? -at : -6) : null
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? opts.length - 1 : step === null ? null : Math.min(opts.length - 1, Math.max(0, at + step))
    if (to !== null) {
      e.preventDefault()
      opts[to]?.focus()
    } else if (e.key === 'Tab') onClose(false)
  }
  const others = (stock: string) => (usedBy.get(stock) ?? []).filter((n) => n !== band.name)
  const tip = (label: string, stock: string) => {
    const o = others(stock)
    return o.length ? `${label} · also ${o.join(', ')}` : label
  }
  return (
    <div ref={ref} className="lane-menu lane-colours" role="menu" aria-label={`${band.name} colour`} onKeyDown={onKey}>
      <button role="menuitemradio" aria-checked={current === null} className="lane-colour-default" title={tip(`Default for this lane's place: ${stockLabel(def)}`, def)} onClick={() => pick(null)}>
        <span className="lane-colour-chip" style={{ '--chip': stockFill(def), '--chip-mark': stockMark(def) } as React.CSSProperties} aria-hidden="true" />
        Default · {stockLabel(def)}
      </button>
      <div className="lane-colour-grid">
        {STOCKS.map((s) => (
          <button
            key={s.name}
            role="menuitemradio"
            aria-checked={current === s.name}
            aria-label={s.label}
            title={tip(s.label, s.name)}
            className="lane-colour-chip"
            style={{ '--chip': stockFill(s.name), '--chip-mark': stockMark(s.name) } as React.CSSProperties}
            onClick={() => pick(s.name)}
          />
        ))}
      </div>
    </div>
  )
}

/** Asks in the board's own frame, like Tidy all: the safe answer is the filled button that holds focus. */
function DeleteAsk({ band, onClose }: { band: LaneBand; onClose: () => void }) {
  const deleteLane = useCatalogue((s) => s.deleteLane)
  const firstLane = useCatalogue((s) => firstLaneName(s.layout))
  const ref = useDismiss<HTMLDivElement>(onClose)
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => keep.current?.focus(), [])
  return (
    <div ref={ref} className="popover ask lane-ask" role="dialog" aria-label={`Delete ${band.name}`}>
      <p>
        Delete the {band.name} lane?{' '}
        {band.count ? `Its ${band.count === 1 ? 'story moves' : `${band.count} stories move`} to ${firstLane}; nothing else changes.` : 'It has no stories.'}
      </p>
      <div className="ask-actions">
        <button ref={keep} className="btn primary" onClick={onClose}>
          Keep lane
        </button>
        <button
          className="btn ghost danger"
          onClick={() => {
            onClose()
            void deleteLane(band.name)
          }}
        >
          Delete lane
        </button>
      </div>
    </div>
  )
}

/** A rename onto another lane's name merges the two: asked in the board's own frame, Keep lane the safe, focused answer. */
function MergeAsk({ band, into, onMerge, onClose }: { band: LaneBand; into: string; onMerge: () => void; onClose: () => void }) {
  const ref = useDismiss<HTMLDivElement>(onClose)
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => keep.current?.focus(), [])
  return (
    <div ref={ref} className="popover ask lane-ask" role="dialog" aria-label={`Merge ${band.name} into ${into}`}>
      <p>
        {into} is already a lane. Merge {band.name} into it?{' '}
        {band.count ? `Its ${band.count === 1 ? 'story moves' : `${band.count} stories move`} to ${into}, and ${band.name} goes.` : `${band.name} goes; it has no stories.`}
      </p>
      <div className="ask-actions">
        <button ref={keep} className="btn primary" onClick={onClose}>
          Keep lane
        </button>
        <button
          className="btn ghost"
          onClick={() => {
            onClose()
            onMerge()
          }}
        >
          Merge
        </button>
      </div>
    </div>
  )
}

function AddLane({ top, left }: { top: number; left: number }) {
  const lanes = useCatalogue((s) => s.layout.lanes)
  const setLanes = useCatalogue((s) => s.setLanes)
  const [adding, setAdding] = useState(false)
  return (
    <div className="lane-add nopan nodrag" style={{ top, left }}>
      {adding ? (
        <LaneNameInput
          initial=""
          label="New lane name"
          onDone={(name) => {
            setAdding(false)
            // A new lane starts open, whatever a lane of that name was before (FINDINGS R-120).
            if (name) void setLanes([...lanes, name]).then((ok) => ok && followCollapsedLane(name))
          }}
        />
      ) : (
        <button className="lane-add-btn" onClick={() => setAdding(true)}>
          <Plus size="1.1em" /> Add lane
        </button>
      )}
    </div>
  )
}

/** Enter keeps the name, Esc or a click away drops it. */
function LaneNameInput({ initial, label, onDone }: { initial: string; label: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(initial)
  const done = useRef(false)
  const finish = (name: string | null) => {
    if (done.current) return
    done.current = true
    onDone(name)
  }
  return (
    <input
      className="input lane-input"
      autoFocus
      aria-label={label}
      placeholder="Lane name, e.g. MVP"
      maxLength={40}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          finish(value.trim() || null)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          finish(null)
        }
      }}
    />
  )
}
