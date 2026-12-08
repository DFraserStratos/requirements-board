import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { parseSize, quickPicks, shortAmount, sizeHours, typedSize, type SizeUnit, type SizingConfig } from '../../shared/sizing.ts'
import { typeLabel, type Item, type Rev } from '../../shared/types.ts'
import { ApiError } from '../api.ts'
import { useCatalogue } from '../store.ts'

/** Typing in these, or anything open over the page, leaves the number keys alone. */
export const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable="true"]'
export const OVER_PAGE = '.scrim, .lightbox, [role=dialog], [aria-modal=true], .sheet-veil, .status-menu, .new-card-pop'

/**
 * The Sizing tab's pad, pinned above the docked sheet's footer: the item's size as entered, a button
 * per size in the unit (numbered for the keys 1 to 9), a box for any other, and Back and Next across
 * the items being sized. A pick saves at once, like the status menu, and never moves on by itself.
 */
export function SizePad({ item, unit, sizing, at, of, onStep }: { item: Item; unit: SizeUnit; sizing: SizingConfig; at: number; of: number; onStep: (dir: 1 | -1) => void }) {
  const rec = useCatalogue((s) => s.items[item.id])
  const saveItem = useCatalogue((s) => s.saveItem)
  const adoptItem = useCatalogue((s) => s.adoptItem)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const picks = quickPicks(unit, sizing)
  const size = item.size

  useEffect(() => {
    setError(null)
    setTyped('')
  }, [item.id])

  const write = async (next: string | null) => {
    if (!rec || busy || next === rec.data.size) return
    setBusy(true)
    setError(null)
    try {
      await saveItem(item.id, { patch: { size: next }, baseRev: rec.rev, base: { size: rec.data.size } })
      setTyped('')
    } catch (e) {
      if (e instanceof ApiError && e.current) adoptItem(e.current as Rev<Item>)
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const writeRef = useRef(write)
  writeRef.current = write

  // 1 to 9 pick that size for the open item: not while typing, or with anything open over the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || !/^[1-9]$/.test(e.key)) return
      if ((e.target as HTMLElement).closest?.(TYPING) || document.querySelector(OVER_PAGE)) return
      const pick = picks[Number(e.key) - 1]
      if (!pick) return
      e.preventDefault()
      void writeRef.current(pick.value)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [picks.map((p) => p.value).join()])

  const parsed = parseSize(size, sizing)
  const hours = sizeHours(size, sizing)
  // A size in another unit also shows what it is in this one.
  const converted = parsed && hours !== null && !(unit === 'hours' && parsed.kind === 'hours') && !(unit === 'days' && parsed.kind === 'days') ? shortAmount(hours, unit, sizing) : null
  const same = (v: string) => !!size && v.toLowerCase() === size.toLowerCase()

  return (
    <div className="size-pad" aria-busy={busy}>
      <div className="size-pad-head">
        <h3 className="section-head">Size this {typeLabel(item.type).toLowerCase()}</h3>
        <span className={`size-pad-now${size && !parsed ? ' unreadable' : ''}`} title={size && !parsed ? "This size can't be read, so it is left out of the total" : undefined}>
          {size ? (
            <>
              <b>{size}</b>
              {converted && <span> · {converted}</span>}
            </>
          ) : (
            'Not sized'
          )}
        </span>
        <span className="spacer" />
        {at > 0 && <span className="size-pad-pos">{`${at} of ${of}`}</span>}
        <button type="button" className="btn sm" disabled={at === 1} onClick={() => onStep(-1)} title="Key K">
          <ChevronLeft size={15} /> Back
        </button>
        <button type="button" className="btn sm" disabled={at > 0 && at >= of} onClick={() => onStep(1)} title="Key J">
          Next <ChevronRight size={15} />
        </button>
      </div>
      <div className="size-picks" role="group" aria-label={`Sizes in ${unit === 'tshirt' ? 'T-shirt sizes' : unit}`} style={{ '--picks': picks.length } as CSSProperties}>
        {picks.map((p, i) => (
          <button key={p.value} type="button" className="size-pick" aria-pressed={same(p.value)} disabled={busy} onClick={() => void write(p.value)} title={i < 9 ? `Key ${i + 1}` : undefined}>
            {i < 9 && <span className="size-key">{i + 1}</span>}
            <span className="size-pick-label">{p.label}</span>
            {p.hint && <small>{p.hint}</small>}
          </button>
        ))}
      </div>
      <div className="size-pad-more">
        <form
          className="size-other"
          onSubmit={(e) => {
            e.preventDefault()
            if (typed.trim()) void write(typedSize(typed, unit))
          }}
        >
          <input className="input" value={typed} placeholder={unit === 'hours' ? 'Other hours, e.g. 12' : unit === 'days' ? 'Other days, e.g. 4' : 'Other size, e.g. 4d'} aria-label="Another size" disabled={busy} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (e.currentTarget.blur(), setTyped(''))} />
        </form>
        {size && (
          <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void write(null)}>
            Clear
          </button>
        )}
      </div>
      {error && (
        <div className="banner error" role="alert">
          {error}
        </div>
      )}
    </div>
  )
}
