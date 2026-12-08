/**
 * The Outline's tree as rows: every card once, epics first, then the cards no epic reaches. Shared by
 * the Outline and the Sizing tab, so both list the catalogue the same way.
 */
import { compareIds } from '../../shared/ids.ts'
import type { Item } from '../../shared/types.ts'
import { isString, readJson } from '../storage.ts'
import { matchesFilters, type Index, type ViewPrefs } from '../store.ts'

export interface TreeRow {
  item: Item
  depth: number
  /** Why a card in the final group is not under an epic. */
  reason?: string
}

/** Folded rows by card ID, saved under `key`; a saved value that is not a list of IDs keeps only its IDs (`storage.ts`). */
export function readFolds(key: string, label: string): Set<string> {
  return readJson(key, label, new Set<string>(), (raw, bad) => {
    if (!Array.isArray(raw)) {
      bad()
      return new Set<string>()
    }
    if (!raw.every(isString)) bad()
    return new Set(raw.filter(isString))
  })
}

/** While searching: the matches and their ancestors (the status, type and component filters are not applied). Null with no search. */
export function searchMatches(index: Index, view: ViewPrefs, query: string): Set<string> | null {
  if (!query) return null
  const keep = new Set<string>()
  for (const it of index.items) {
    if (!matchesFilters(it, { ...view, statuses: [], components: [], types: [], onlyWithQuestions: false }, index)) continue
    let cur: Item | undefined = it
    while (cur && !keep.has(cur.id)) {
      keep.add(cur.id)
      cur = cur.parent ? index.byId.get(cur.parent) : undefined
    }
  }
  return keep
}

/**
 * The rows to show. `keep` leaves a card (and what is under it) out when false; `collapsed` folds a
 * card's children away unless `unfold` is set (a search shows every match open).
 */
export function treeRows(index: Index, opts: { keep?: (it: Item) => boolean; collapsed: Set<string>; unfold?: boolean }): { rows: TreeRow[]; groupStart: number } {
  const unplaced = unplacedRoots(index)
  const rows: TreeRow[] = []
  // Each card once, whatever parent cycles the data holds.
  const listed = new Set<string>()
  const walk = (list: Item[], depth: number) => {
    for (const it of list) {
      if (listed.has(it.id) || (opts.keep && !opts.keep(it))) continue
      listed.add(it.id)
      rows.push({ item: it, depth, reason: depth === 0 ? unplaced.reasons.get(it.id) : undefined })
      if (opts.unfold || !opts.collapsed.has(it.id)) walk(index.children.get(it.id) ?? [], depth + 1)
    }
  }
  walk(index.epics, 0)
  // Cards no epic reaches (FINDINGS R-122): a final group, each root with its reason and the cards
  // under it beneath it as usual, so the header's counts and search cover every card.
  const groupStart = rows.length
  walk(unplaced.roots, 0)
  return { rows, groupStart }
}

/**
 * The cards the epic tree does not reach, as the roots of the Outline's final group, each with why:
 * a non-epic with no parent, a parent that does not exist, then members of a parent cycle (lowest
 * ID first, one per cycle; the rest of the cycle hangs under it). Cards under these follow them.
 */
export function unplacedRoots(index: Index): { roots: Item[]; reasons: Map<string, string> } {
  const reached = new Set<string>()
  const reach = (list: Item[]) => {
    for (const it of list) {
      if (reached.has(it.id)) continue
      reached.add(it.id)
      reach(index.children.get(it.id) ?? [])
    }
  }
  reach(index.epics)
  const roots: Item[] = []
  const reasons = new Map<string, string>()
  const left = index.items.filter((i) => !reached.has(i.id)).sort((a, b) => compareIds(a.id, b.id))
  for (const it of left) {
    if (it.parent && index.byId.has(it.parent)) continue
    roots.push(it)
    reasons.set(it.id, it.parent ? `parent ${it.parent} does not exist` : it.type === 'epic' ? 'not under an epic' : 'no parent')
    reach([it])
  }
  // What is left hangs, at some remove, from a parent cycle: root each cycle at its lowest ID; the
  // cards under it (a tail off the cycle included) follow it.
  for (const it of left) {
    if (reached.has(it.id)) continue
    const path: string[] = []
    let cur: Item | undefined = it
    while (cur && !path.includes(cur.id)) {
      path.push(cur.id)
      cur = cur.parent ? index.byId.get(cur.parent) : undefined
    }
    if (!cur) continue // cannot happen: everything left has a parent that exists
    const members = path.slice(path.indexOf(cur.id)).sort(compareIds)
    const root = index.byId.get(members[0]!)!
    roots.push(root)
    reasons.set(root.id, 'in a parent cycle')
    reach([root])
  }
  return { roots, reasons }
}
