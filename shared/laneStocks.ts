/**
 * The Mapped board's lane colours: pale paper stocks, like coloured copier paper. Each lane is printed
 * on one. By default a lane takes the stock for its position (`DEFAULT_ORDER`: calm stocks first; buff
 * and pink, which read as warnings, only from the seventh lane), cycling after eight. A lane can be
 * given any of the twelve instead (`laneColours` in `board-layout.json`, picked from the lane's swatch);
 * the four extras are never assigned by default. The colours themselves are tokens in `src/styles.css`
 * (`--stock-<name>` the fill, `--stock-<name>-mark` the deeper swatch); this module holds the names.
 */

export interface Stock {
  name: string
  label: string
}

/** Every stock a lane can take, in the order the picker shows them: the defaults, then the extras. */
export const STOCKS: readonly Stock[] = [
  { name: 'sky', label: 'Sky' },
  { name: 'green', label: 'Green' },
  { name: 'lilac', label: 'Lilac' },
  { name: 'aqua', label: 'Aqua' },
  { name: 'stone', label: 'Stone' },
  { name: 'chalk', label: 'Chalk' },
  { name: 'buff', label: 'Buff' },
  { name: 'pink', label: 'Pink' },
  { name: 'mint', label: 'Mint' },
  { name: 'peach', label: 'Peach' },
  { name: 'periwinkle', label: 'Periwinkle' },
  { name: 'sand', label: 'Sand' },
]

/** The stocks lanes take by position, in turn. */
export const DEFAULT_ORDER: readonly string[] = ['sky', 'green', 'lilac', 'aqua', 'stone', 'chalk', 'buff', 'pink']

const BY_NAME = new Map(STOCKS.map((s) => [s.name, s]))

export const isStock = (name: unknown): name is string => typeof name === 'string' && BY_NAME.has(name)

export const stockLabel = (name: string) => BY_NAME.get(name)?.label ?? name

/** The stock a lane takes by its position alone (the first lane is 0). */
export const defaultStock = (position: number) => DEFAULT_ORDER[((position % DEFAULT_ORDER.length) + DEFAULT_ORDER.length) % DEFAULT_ORDER.length]!

/** A lane's stock: the one picked for it (`colours`, by lane name), else the one for its position. */
export function laneStock(name: string, position: number, colours?: Readonly<Record<string, string>>): string {
  const picked = colours && Object.hasOwn(colours, name) ? colours[name] : undefined
  return isStock(picked) ? picked : defaultStock(position)
}

/** The CSS variables a lane's paper and swatch read. */
export const stockFill = (name: string) => `var(--stock-${name})`
export const stockMark = (name: string) => `var(--stock-${name}-mark)`

/**
 * The colours worth keeping: those of lanes the board has (`laneNames`: the first lane's name, then the
 * named lanes) that are stocks. Undefined when none are left, so a layout without picks has no key.
 */
export function liveColours(colours: Readonly<Record<string, string>> | undefined, laneNames: readonly string[]): Record<string, string> | undefined {
  if (!colours) return undefined
  const live = new Set(laneNames)
  const kept = Object.entries(colours).filter(([lane, stock]) => live.has(lane) && isStock(stock))
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** Colours after a lane is renamed (`to`), merged into another lane or removed (`to` undefined): the colour follows a rename only. */
export function coloursAfterLaneChange(colours: Readonly<Record<string, string>> | undefined, from: string, to: string | undefined): Record<string, string> | undefined {
  if (!colours || !Object.hasOwn(colours, from)) return colours ? { ...colours } : undefined
  const next = { ...colours }
  const picked = next[from]!
  delete next[from]
  if (to !== undefined) next[to] = picked
  return Object.keys(next).length ? next : undefined
}
