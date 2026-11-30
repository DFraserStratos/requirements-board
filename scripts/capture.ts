/**
 * Take screenshots of the project's own app from recipes and link them to the catalogue.
 *
 *   npm run capture                              every recipe, then the report
 *   node scripts/capture.ts --only US-03.2.4,EP-03   those items (an epic or feature takes its descendants),
 *                                                   then the report: their rows from this run, every other row
 *                                                   from the files, failures outside the run carried over
 *   node scripts/capture.ts --only US-03.2.4 --dry   run every step and selector, write nothing
 *
 * Set up in the `capture` section of `board.config.json`: each screenshot app's dev-server URL,
 * the CSS that hides demo-only chrome, the locale and timezone, and where the recipes and report
 * live (relative to the requirements folder). One recipe per item: `<recipes>/<ID>.json`. Every
 * state gets a fresh browser context, so a seeded app looks identical each time. An app with a
 * mobile viewport is shot at phone size with touch. Files are written to
 * `assets/<ID>/<app>-<name>[-<state>].png` and listed in the item's `images`; images the runner
 * did not generate are kept. A step or highlight selector that matches nothing fails the recipe:
 * it never writes a silently wrong shot.
 * A highlight that would run past the screen, or whose target is cut off by its scrolling panel or
 * sits under sticky chrome, fails too, after one try at bringing it into the frame. A highlight may
 * list groups, one box each; boxes that probably point at nothing in particular (targets far apart,
 * a mostly empty union, many matches, most of the screen) are warned about with "!".
 *
 * Built-in steps are plain browser actions (click, fill, press, wait, goto ...). A project adds its
 * own (jumping to a demo scenario, running a demo action) in the module `capture.steps` names:
 * its default export maps a step key to `run(page, step, ctx)`, with an optional `check(step)`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { REQUIREMENTS_DIR, itemPath, loadCatalogue, readConfig, readItemFile, writeItem } from '../server/catalogueFs.ts'
import { CONFIG_FILE, type CaptureApp, type CaptureConfig, type ScreenshotApp } from '../shared/config.ts'
import { HIGHLIGHT } from '../shared/highlight.ts'
import { compareIds } from '../shared/ids.ts'
import type { ImageRef, Item } from '../shared/types.ts'
import { fileFor, isGenerated, parseOnly, pruneShots } from './captureFiles.ts'
import { INVALID_RECIPE, mergeFailures, priorFailures } from './captureReport.ts'
import { loadLaneEnv } from '../server/laneEnv.ts'
import { shown } from './userPath.ts'

const { config, problems: configProblems } = readConfig()
if (configProblems.length) {
  console.error(`${CONFIG_FILE} has problems:\n    ${configProblems.join('\n    ')}`)
  process.exit(1)
}
if (!config.capture) {
  console.error(`No capture section in ${join(REQUIREMENTS_DIR, CONFIG_FILE)}: nothing to capture. See the board README, "Capturing screenshots".`)
  process.exit(1)
}
const CAPTURE: CaptureConfig = config.capture
const RECIPES_DIR = resolve(REQUIREMENTS_DIR, CAPTURE.recipes)
const REPORT_PATH = resolve(REQUIREMENTS_DIR, CAPTURE.report)
/** The apps the runner can open: a screenshot app with a URL in `capture.apps`. */
/** A worktree's git-ignored `.lane.env` (KEY=value lines) at the repo root fills unset variables (the ports). */
loadLaneEnv()
/** An app's url with its `portEnv` variable, when set, in place of the port. */
const withPortEnv = (app: CaptureApp): CaptureApp => {
  const port = app.portEnv && process.env[app.portEnv]
  if (!port) return app
  const u = new URL(app.url)
  u.port = port
  return { ...app, url: u.href.replace(/\/$/, '') }
}
const APPS = new Map<string, ScreenshotApp & CaptureApp>(config.screenshotApps.filter((a) => CAPTURE.apps[a.key]).map((a) => [a.key, { ...a, ...withPortEnv(CAPTURE.apps[a.key]!) }]))
const APP_KEYS = config.screenshotApps.map((a) => a.key)

/** The id of the injected hide style, so a plugin step can lift it for a moment (`ctx.setHidden(false)`). */
const HIDE_STYLE_ID = 'capture-hide'
const DESKTOP = { width: 1440, height: 900, dpr: 2 }
const MOBILE = { width: 390, height: 844, dpr: 3 }
const ACTION_TIMEOUT = 6000
const SETTLE_MS = 500
const WORKERS = 4


// ── Recipe types ─────────────────────────────────────────────────────────────

type BuiltInStep =
  | { click: string; force?: boolean; timeout?: number }
  | { dblclick: string }
  | { fill: string; value: string }
  | { press: string; on?: string }
  | { hover: string }
  | { select: string; value: string }
  | { wait: number | string }
  | { scroll: string; by?: number; x?: number }
  | { goto: string }

/** A built-in step, or one from the project's step module (keyed by its own step name). */
type Step = BuiltInStep | Record<string, unknown>

/** What a project step gets besides the page and its own step object. */
export interface StepContext {
  /** The screenshot app this shot is from, with its capture settings. */
  app: ScreenshotApp & CaptureApp
  /** Names the step in error messages. */
  what: string
  /** Show (false) or hide (true) the app's demo chrome again; see `hideCss`. */
  setHidden: (hidden: boolean) => Promise<void>
  /** The first visible match for a selector, or a loud failure naming `what`. */
  mustFind: (selector: string) => Promise<Locator>
  /** Wait for the network, fonts and `ms` more. */
  settle: (ms?: number) => Promise<void>
  timeout: number
}

export interface StepHandler {
  run: (page: Page, step: Record<string, unknown>, ctx: StepContext) => Promise<void>
  /** A problem with the step's fields, found before anything runs. */
  check?: (step: Record<string, unknown>) => string | null
}

/**
 * A state's highlight. A list of selectors is one red box round every visible match of them all;
 * once any entry is itself a list, every entry is a group with a box of its own
 * (`[["a"], ["b", "c"]]`, or `["a", ["b", "c"]]`).
 */
type Highlight = (string | string[])[]

interface State {
  state?: string
  /** Caption for this state's image; defaults to the shot caption plus the state name. */
  caption?: string
  steps?: Step[]
  highlight?: Highlight
  /** Why this state boxes nothing (a whole-screen overview); without it, an empty highlight is warned about. */
  noHighlightReason?: string
}

/** A state's highlight as groups of selectors, one box each. */
function highlightGroups(h: Highlight = []): string[][] {
  if (!h.some(Array.isArray)) return h.length ? [h as string[]] : []
  return h.map((e) => (Array.isArray(e) ? e : [e]))
}

interface Shot {
  name: string
  app: string
  caption: string
  start: string
  setup?: Step[]
  states: State[]
}

interface Recipe {
  id: string
  status: 'captured' | 'partial' | 'absent'
  absentReason?: string
  /** Why the recipe's states box nothing (see State.noHighlightReason). */
  noHighlightReason?: string
  shots?: Shot[]
}

interface Job {
  recipe: Recipe
  shot: Shot
  state: State
  file: string // catalogue-relative, e.g. assets/US-01.1.1/web-dashboard.png
}

// ── Args ─────────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2)
const flag = (name: string) => argv.includes(name)
const DRY = flag('--dry')
const onlyArg = parseOnly(argv)
if (onlyArg.error) {
  console.error(onlyArg.error)
  process.exit(1)
}
const only = onlyArg.ids
const fullRun = !only

// ── Recipes ──────────────────────────────────────────────────────────────────

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const DASHES = /[–—]/

const BUILT_IN_STEPS = ['click', 'dblclick', 'fill', 'press', 'hover', 'select', 'wait', 'scroll', 'goto'] as const

/** The project's own steps, from the module `capture.steps` names. */
async function loadPluginSteps(): Promise<Map<string, StepHandler>> {
  const out = new Map<string, StepHandler>()
  if (!CAPTURE.steps) return out
  const file = resolve(REQUIREMENTS_DIR, CAPTURE.steps)
  if (!existsSync(file)) throw new Error(`capture.steps names ${CAPTURE.steps}, which does not exist`)
  const mod = (await import(pathToFileURL(file).href)) as { default?: Record<string, StepHandler | StepHandler['run']> }
  for (const [key, h] of Object.entries(mod.default ?? {})) {
    if ((BUILT_IN_STEPS as readonly string[]).includes(key)) throw new Error(`${CAPTURE.steps}: step "${key}" would replace a built-in step`)
    out.set(key, typeof h === 'function' ? { run: h } : h)
  }
  return out
}
const PLUGIN_STEPS = await loadPluginSteps()
const stepKey = (step: Step) => [...BUILT_IN_STEPS, ...PLUGIN_STEPS.keys()].find((k) => k in step)

function validate(r: Recipe, fileId: string): string[] {
  const out: string[] = []
  if (r.id !== fileId) out.push(`recipe file ${fileId}.json holds id ${r.id}`)
  if (!['captured', 'partial', 'absent'].includes(r.status)) out.push(`status "${r.status}" is not captured, partial or absent`)
  if ((r.status === 'absent' || r.status === 'partial') && !r.absentReason?.trim()) out.push(`status ${r.status} needs an absentReason`)
  if (r.status === 'absent' && r.shots?.length) out.push('an absent recipe has no shots')
  if (r.status !== 'absent' && !r.shots?.length) out.push(`status ${r.status} needs at least one shot`)
  const files = new Set<string>()
  for (const s of r.shots ?? []) {
    const where = `shot "${s.name}"`
    if (!SLUG.test(s.name ?? '')) out.push(`${where}: name must be a kebab-case slug`)
    if (!APP_KEYS.includes(s.app)) out.push(`${where}: app "${s.app}" is not one of ${APP_KEYS.join(', ')}`)
    else if (!APPS.has(s.app)) out.push(`${where}: app "${s.app}" has no url under capture.apps`)
    if (!s.caption?.trim()) out.push(`${where}: caption is empty`)
    if (DASHES.test(s.caption ?? '')) out.push(`${where}: caption has an en or em dash`)
    if (!s.start?.startsWith('/')) out.push(`${where}: start must be a path starting with /`)
    if (!s.states?.length) out.push(`${where}: needs at least one state`)
    for (const st of s.states ?? []) {
      if (st.state !== undefined && !SLUG.test(st.state)) out.push(`${where}: state "${st.state}" must be a kebab-case slug`)
      if (DASHES.test(st.caption ?? '')) out.push(`${where}: state caption has an en or em dash`)
      const h = st.highlight ?? []
      if (!Array.isArray(h) || h.some((e) => (Array.isArray(e) ? !e.length || e.some((x) => typeof x !== 'string' || !x) : typeof e !== 'string' || !e)))
        out.push(`${where}: highlight must be a list of selectors, or of groups (non-empty lists of selectors)`)
      if (s.states.length > 1 && !st.state) out.push(`${where}: every state needs a name when there are several`)
      const f = fileFor(r.id, s, st)
      if (files.has(f)) out.push(`${where}: two states write ${f}`)
      files.add(f)
    }
  }
  for (const s of r.shots ?? []) {
    const steps = [...(s.setup ?? []), ...(s.states ?? []).flatMap((st) => st.steps ?? [])]
    for (const step of steps) {
      const key = stepKey(step)
      if (!key) out.push(`shot "${s.name}": unknown step ${JSON.stringify(step)}`)
      const problem = key && PLUGIN_STEPS.get(key)?.check?.(step as Record<string, unknown>)
      if (problem) out.push(`shot "${s.name}": ${problem}`)
    }
  }
  return out
}


function readRecipes(): { recipes: Map<string, Recipe>; broken: Map<string, string[]> } {
  const recipes = new Map<string, Recipe>()
  const broken = new Map<string, string[]>()
  if (!existsSync(RECIPES_DIR)) return { recipes, broken }
  for (const f of readdirSync(RECIPES_DIR).filter((f) => f.endsWith('.json'))) {
    const id = f.replace(/\.json$/, '')
    try {
      const r = JSON.parse(readFileSync(join(RECIPES_DIR, f), 'utf8')) as Recipe
      const problems = validate(r, id)
      if (problems.length) broken.set(id, problems)
      else recipes.set(id, r)
    } catch (e) {
      broken.set(id, [`not valid JSON: ${(e as Error).message}`])
    }
  }
  return { recipes, broken }
}

// ── Browser ──────────────────────────────────────────────────────────────────

async function serverUp(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) })
    return res.ok
  } catch {
    return false
  }
}

async function newContext(browser: Browser, app: ScreenshotApp & CaptureApp): Promise<BrowserContext> {
  const mobile = app.viewport === 'mobile'
  const v = mobile ? MOBILE : DESKTOP
  const ctx = await browser.newContext({
    baseURL: app.url,
    viewport: { width: v.width, height: v.height },
    deviceScaleFactor: v.dpr,
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
    ...(CAPTURE.locale ? { locale: CAPTURE.locale } : {}),
    ...(CAPTURE.timezone ? { timezoneId: CAPTURE.timezone } : {}),
    serviceWorkers: 'block',
  })
  ctx.setDefaultTimeout(ACTION_TIMEOUT)
  if (app.localStorage && Object.keys(app.localStorage).length > 0) {
    await ctx.addInitScript((entries) => {
      try {
        const ls = (globalThis as any).localStorage
        for (const [k, v] of Object.entries(entries)) if (ls.getItem(k) === null) ls.setItem(k, v)
      } catch {
        /* storage blocked: nothing to preset */
      }
    }, app.localStorage)
  }
  if (app.hideCss) {
    await ctx.addInitScript(({ css, id }) => {
      const d = (globalThis as any).document
      const add = () => {
        const el = d.createElement('style')
        el.id = id
        el.textContent = css
        d.head.appendChild(el)
      }
      if (d.head) add()
      else d.addEventListener('DOMContentLoaded', add)
    }, { css: app.hideCss, id: HIDE_STYLE_ID })
  }
  return ctx
}

/** Navigate inside the running app (no reload), so state a setup step created is kept. */
async function softGoto(page: Page, path: string) {
  await page.evaluate((p) => {
    const w = globalThis as any
    w.history.pushState({}, '', p)
    w.dispatchEvent(new w.PopStateEvent('popstate'))
  }, path)
}

async function settle(page: Page, ms = SETTLE_MS) {
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.evaluate(() => (globalThis as any).document.fonts.ready)
  await page.waitForTimeout(ms)
}

/** Fails loudly when a selector matches nothing visible. */
async function mustFind(page: Page, selector: string, what: string) {
  const loc = page.locator(selector).first()
  try {
    await loc.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT })
  } catch {
    const n = await page.locator(selector).count()
    throw new Error(`${what}: selector ${selector} ${n ? `matched ${n} element(s) but none became visible` : 'matched nothing'} (at ${page.url()})`)
  }
  return loc
}

async function runStep(page: Page, step: Step, i: number, app: ScreenshotApp & CaptureApp) {
  const what = `step ${i + 1} ${JSON.stringify(step)}`
  const plugin = PLUGIN_STEPS.get(stepKey(step) ?? '')
  if (plugin) {
    await plugin.run(page, step as Record<string, unknown>, {
      app,
      what,
      setHidden: (hidden) =>
        page.evaluate(({ id, hidden: h }) => {
          const el = (globalThis as any).document.getElementById(id)
          if (el) el.disabled = !h
        }, { id: HIDE_STYLE_ID, hidden }),
      mustFind: (selector) => mustFind(page, selector, what),
      settle: (ms) => settle(page, ms),
      timeout: ACTION_TIMEOUT,
    })
    return
  }
  const s = step as BuiltInStep
  if ('goto' in s) {
    await page.goto(s.goto)
    await settle(page, 200)
  } else if ('click' in s) {
    await (await mustFind(page, s.click, what)).click({ force: s.force, timeout: s.timeout })
  } else if ('dblclick' in s) {
    await (await mustFind(page, s.dblclick, what)).dblclick()
  } else if ('fill' in s) {
    await (await mustFind(page, s.fill, what)).fill(s.value)
  } else if ('press' in s) {
    if (s.on) await (await mustFind(page, s.on, what)).press(s.press)
    else await page.keyboard.press(s.press)
  } else if ('hover' in s) {
    await (await mustFind(page, s.hover, what)).hover()
  } else if ('select' in s) {
    await (await mustFind(page, s.select, what)).selectOption(s.value)
  } else if ('wait' in s) {
    if (typeof s.wait === 'number') await page.waitForTimeout(s.wait)
    else await mustFind(page, s.wait, what)
  } else if ('scroll' in s) {
    const loc = await mustFind(page, s.scroll, what)
    if (s.by || s.x) await loc.evaluate((el, [x, y]) => (el as any).scrollBy(x, y), [s.x ?? 0, s.by ?? 0])
    else await reveal(page, loc)
  } else {
    throw new Error(`${what}: unknown step`)
  }
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Is the element's top or bottom edge hidden: cut off by a scrolling panel that holds it (when it
 * would fit in that panel), or under a sticky or fixed element, or an absolute one outside its
 * scrolling panel (a sticky header, a pinned footer), that does not hold it? Checked at the middle
 * of each edge.
 */
async function edgeHidden(loc: Locator): Promise<string | null> {
  return loc
    .evaluate((el) => {
      const w = globalThis as any
      const name = (n: any) => `${n.tagName.toLowerCase()}${n.getAttribute('data-shot') ? `[data-shot=${n.getAttribute('data-shot')}]` : n.getAttribute('role') ? `[role=${n.getAttribute('role')}]` : ''}`
      const r = el.getBoundingClientRect()
      let scroller: any = null
      for (let a = el.parentElement; a; a = a.parentElement) {
        if (!/auto|scroll/.test(w.getComputedStyle(a).overflowY)) continue
        scroller ??= a
        const p = a.getBoundingClientRect()
        if (r.height <= a.clientHeight && (r.top < p.top - 2 || r.bottom > p.bottom + 2)) return `cut off by its scrolling panel ${name(a)}`
      }
      const x = Math.min(Math.max(r.left + r.width / 2, 0), w.innerWidth - 1)
      const inset = Math.min(4, r.height / 2)
      for (const y of [r.top + inset, r.bottom - inset]) {
        if (y < 0 || y >= w.innerHeight) continue
        for (let n = w.document.elementFromPoint(x, y); n && !n.contains(el); n = n.parentElement) {
          if (el.contains(n)) continue // the target's own sticky header (a table's thead) covers nothing of it
          const pos = w.getComputedStyle(n).position
          // A full-screen scrim behind an open drawer or dialog dims the page but hides nothing of it.
          const nr = n.getBoundingClientRect()
          if (pos === 'fixed' && nr.width >= w.innerWidth * 0.9 && nr.height >= w.innerHeight * 0.9) continue
          if (pos === 'sticky' || pos === 'fixed') return `under ${pos} ${name(n)}`
          // An absolute layer pinned over the scrolling panel (a footer laid over a phone screen).
          if (pos === 'absolute' && scroller && !scroller.contains(n)) return `under ${name(n)}, pinned over its panel`
        }
      }
      return null
    })
    .catch(() => null)
}

/** Scroll an element into view; when an edge is still cut off or under sticky chrome, centre it instead. */
async function reveal(page: Page, loc: Locator) {
  await loc.scrollIntoViewIfNeeded().catch(() => undefined)
  if (!(await edgeHidden(loc))) return
  await loc.evaluate((el) => (el as any).scrollIntoView({ block: 'center', inline: 'nearest' }))
  await page.waitForTimeout(150)
}

/** One matched element: its box in viewport pixels, clipped to the panels that clip it. */
interface Match extends Box {
  /** A table or grid row: boxed with almost no vertical pad, so the stroke stays between rows. */
  row: boolean
  /** Part of it is cut off by a scrolling or clipping panel that holds it. */
  cut: boolean
  loc: Locator
}

/**
 * Measure one element in the page. A `display: contents` element (no box of its own) takes the union
 * of its children. The box is clipped to every ancestor that clips it (overflow not visible, on its
 * containing-block chain, so a fixed dialog or an absolute menu is not clipped by a panel it escapes);
 * `cut` says a vertical edge was clipped. Null when nothing of it is left to see.
 */
async function measure(loc: Locator): Promise<Omit<Match, 'loc'> | null> {
  return loc
    .evaluate((el) => {
      const w = globalThis as any
      const css = (n: any) => w.getComputedStyle(n)
      let r = el.getBoundingClientRect()
      let { left, top, right, bottom } = r
      if (css(el).display === 'contents' || r.width === 0 || r.height === 0) {
        const kids = [...el.querySelectorAll('*')].map((c: any) => c.getBoundingClientRect()).filter((b: any) => b.width > 0 && b.height > 0)
        if (!kids.length) return null
        left = Math.min(...kids.map((b: any) => b.left))
        top = Math.min(...kids.map((b: any) => b.top))
        right = Math.max(...kids.map((b: any) => b.right))
        bottom = Math.max(...kids.map((b: any) => b.bottom))
      }
      let cut = false
      let mode = css(el).position
      for (let a = el.parentElement; a && a !== w.document.body && a !== w.document.documentElement; a = a.parentElement) {
        const s = css(a)
        const contains = s.transform !== 'none' || s.filter !== 'none' || /paint|layout|strict|content/.test(s.contain)
        if (mode === 'fixed' && !contains) continue
        if (mode === 'absolute' && s.position === 'static' && !contains) continue
        if (s.display !== 'contents') {
          const p = a.getBoundingClientRect()
          if (s.overflowX !== 'visible') {
            left = Math.max(left, p.left)
            right = Math.min(right, p.right)
          }
          if (s.overflowY !== 'visible') {
            if (top < p.top - 2 || bottom > p.bottom + 2) cut = true
            top = Math.max(top, p.top)
            bottom = Math.min(bottom, p.bottom)
          }
        }
        mode = s.position === 'absolute' || s.position === 'fixed' ? s.position : 'static'
      }
      if (right - left < 1 || bottom - top < 1) return null
      const row = el.tagName === 'TR' || el.getAttribute('role') === 'row' || el.hasAttribute('data-day-grid-row')
      return { x: left, y: top, width: right - left, height: bottom - top, row, cut }
    })
    .catch(() => null)
}

/** Every visible match of every selector; `hidden` counts matches clipped wholly out of sight by their panel. */
async function matchedBoxes(page: Page, selectors: string[]): Promise<{ boxes: Match[]; hidden: number; counts: Map<string, number> }> {
  const boxes: Match[] = []
  const counts = new Map<string, number>()
  let hidden = 0
  for (const sel of selectors) {
    let n = 0
    for (const loc of await page.locator(sel).all()) {
      if (!(await loc.isVisible())) continue
      const m = await measure(loc)
      if (!m) {
        hidden++
        continue
      }
      boxes.push({ ...m, loc })
      n++
    }
    counts.set(sel, n)
  }
  return { boxes, hidden, counts }
}

/** The boxes that run past the viewport's edges, less `margin` (2px slack for sub-pixel layout by default). */
function offScreen(page: Page, boxes: Box[], margin = -2): Box[] {
  const vp = page.viewportSize()!
  return boxes.filter((b) => b.x < margin || b.y < margin || b.x + b.width > vp.width - margin || b.y + b.height > vp.height - margin)
}

const union = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y }
}

/** Room the drawn box needs round its targets: the pad, the stroke and a pixel. */
const FRAME_MARGIN = HIGHLIGHT.pad + HIGHLIGHT.width + 1

/** Which matches are cut off by their panel, or have an edge under sticky chrome, and why. */
async function obstructed(boxes: Match[]): Promise<(Match & { why: string })[]> {
  const out: (Match & { why: string })[] = []
  for (const b of boxes) {
    const why = b.cut ? 'taller than, or cut off by, a panel that clips it' : await edgeHidden(b.loc)
    if (why) out.push({ ...b, why })
  }
  return out
}

/**
 * Bring a group's targets into the frame: centre the first target, then, when the union still does
 * not sit inside the screen with room for the box, scroll the first target's scrolling panel so the
 * union's centre is the screen's centre.
 */
async function recentre(page: Page, first: Locator, selectors: string[]) {
  await first.evaluate((el) => (el as any).scrollIntoView({ block: 'center', inline: 'nearest' })).catch(() => undefined)
  await page.waitForTimeout(150)
  const { boxes } = await matchedBoxes(page, selectors)
  if (boxes.length < 2) return
  const u = union(boxes)
  const vp = page.viewportSize()!
  if (!offScreen(page, [u], FRAME_MARGIN).length || u.height > vp.height - 2 * FRAME_MARGIN) return
  const dy = Math.round(u.y + u.height / 2 - vp.height / 2)
  await first
    .evaluate((el, by) => {
      const w = globalThis as any
      let a = el.parentElement
      for (; a && a !== w.document.body; a = a.parentElement) {
        if (/auto|scroll/.test(w.getComputedStyle(a).overflowY) && a.scrollHeight > a.clientHeight) break
      }
      ;(a && a !== w.document.body ? a : w.document.scrollingElement).scrollBy(0, by)
    }, dy)
    .catch(() => undefined)
  await page.waitForTimeout(150)
}

interface Drawn {
  box: Box
  padX: number
  padY: number
}

/**
 * Measure one highlight group: every visible match of its selectors, one box round them all. Where
 * the box would be wrong (part of it off screen or without room for its pad, or a target cut off by
 * its scrolling panel or under a sticky header or footer), bring the group into the frame and
 * measure again; a target still off screen, cut off or covered fails the recipe. `warn` collects
 * what a fixer should look at but that does not stop the shot. With `scroll` false it only measures
 * (the final pass over several groups, once each has been brought into the frame).
 */
async function highlightBox(page: Page, selectors: string[], warn: (m: string) => void, scroll = true): Promise<Drawn | null> {
  if (!selectors.length) return null
  for (const sel of selectors) {
    const first = await mustFind(page, sel, `highlight ${sel}`)
    if (scroll) await first.scrollIntoViewIfNeeded().catch(() => undefined)
  }
  if (scroll) await page.waitForTimeout(150)
  let m = await matchedBoxes(page, selectors)
  if (scroll && (offScreen(page, m.boxes, FRAME_MARGIN).length || (await obstructed(m.boxes)).length)) {
    await recentre(page, page.locator(selectors[0]!).first(), selectors)
    m = await matchedBoxes(page, selectors)
  }
  const { boxes } = m
  if (!boxes.length) throw new Error(`highlight ${selectors.join(', ')}: nothing visible with a size`)
  for (const [sel, n] of m.counts) if (!n) throw new Error(`highlight ${sel}: every match is hidden by its panel or has no size`)
  const off = offScreen(page, boxes)
  if (off.length) {
    const vp = page.viewportSize()!
    const b = off[0]!
    throw new Error(
      `highlight: the union is larger than or outside the screen; scroll, split the state or narrow the selectors ` +
        `(${off.length} of ${boxes.length} match(es) run past the ${vp.width}x${vp.height} screen, e.g. one at ` +
        `x ${Math.round(b.x)}, y ${Math.round(b.y)}, ${Math.round(b.width)}x${Math.round(b.height)})`,
    )
  }
  const covered = await obstructed(boxes)
  if (covered.length) {
    const b = covered[0]!
    throw new Error(
      `highlight: a target is cut off by its scrolling panel or sits under sticky chrome; split the state or narrow the selectors ` +
        `(${covered.length} of ${boxes.length} match(es), e.g. one at x ${Math.round(b.x)}, y ${Math.round(b.y)}, ${Math.round(b.width)}x${Math.round(b.height)}, ${b.why})`,
    )
  }
  // Warnings: what usually means the box points at nothing in particular.
  if (m.hidden) warn(`${m.hidden} match(es) of ${selectors.join(', ')} are scrolled out of their panel and left out of the box`)
  for (const [sel, n] of m.counts) if (n > 6) warn(`selector ${sel} matched ${n} elements; scope it to one row or card`)
  const u = union(boxes)
  if (boxes.length > 1) {
    const sorted = [...boxes].sort((a, b) => a.y - b.y)
    let bottom = sorted[0]!.y + sorted[0]!.height
    let gap = 0
    for (const b of sorted.slice(1)) {
      gap = Math.max(gap, b.y - bottom)
      bottom = Math.max(bottom, b.y + b.height)
    }
    const area = boxes.reduce((s, b) => s + b.width * b.height, 0)
    if (gap > 48) warn(`targets of ${selectors.join(', ')} sit ${Math.round(gap)}px apart; give each its own group ([[a], [b]]) or its own state`)
    else if (u.width * u.height > 3 * area) warn(`the box round ${selectors.join(', ')} is mostly empty; give each target its own group or narrow the selectors`)
  }
  const vp = page.viewportSize()!
  const share = (u.width * u.height) / (vp.width * vp.height)
  if (share > 0.6) warn(`the box round ${selectors.join(', ')} covers ${Math.round(share * 100)}% of the screen; box the subject, not its container`)
  // A row gets almost no vertical pad, so the stroke sits between rows; small inline text a smaller pad,
  // so the stroke does not run through the lines above and below.
  const small = u.height < 32 ? Math.max(2, Math.min(HIGHLIGHT.pad, Math.round(u.height / 6))) : HIGHLIGHT.pad
  return { box: u, padX: small, padY: boxes.every((b) => b.row) ? 2 : small }
}

/** Draw a red box into the page itself, so the shot needs no editing afterwards. */
async function drawHighlight(page: Page, { box, padX, padY }: Drawn) {
  const vp = page.viewportSize()!
  const { colour, width, radius, glow } = HIGHLIGHT
  const inset = width + 1
  const x1 = Math.max(inset, box.x - padX)
  const y1 = Math.max(inset, box.y - padY)
  const x2 = Math.min(vp.width - inset, box.x + box.width + padX)
  const y2 = Math.min(vp.height - inset, box.y + box.height + padY)
  if (x2 - x1 < 8 || y2 - y1 < 8) throw new Error('highlight: the element is outside the visible screen')
  await page.evaluate(
    ({ x1, y1, x2, y2, colour, width, radius, glow }) => {
      const d = (globalThis as any).document
      const el = d.createElement('div')
      el.setAttribute('data-capture-highlight', '')
      Object.assign(el.style, {
        position: 'fixed',
        left: `${x1 - width}px`,
        top: `${y1 - width}px`,
        width: `${x2 - x1 + 2 * width}px`,
        height: `${y2 - y1 + 2 * width}px`,
        boxSizing: 'border-box',
        border: `${width}px solid ${colour}`,
        borderRadius: `${radius}px`,
        boxShadow: glow,
        pointerEvents: 'none',
        zIndex: '2147483647',
      })
      d.body.appendChild(el)
    },
    { x1, y1, x2, y2, colour, width, radius, glow },
  )
}

async function capture(browser: Browser, job: Job, warn: (message: string) => void): Promise<Buffer> {
  const { shot, state } = job
  const app = APPS.get(shot.app)!
  const ctx = await newContext(browser, app)
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    if (shot.setup?.length) {
      await page.goto(app.setupRoute)
      await settle(page, 200)
      for (const [i, s] of shot.setup.entries()) await runStep(page, s, i, app)
      await softGoto(page, shot.start)
    } else {
      await page.goto(shot.start)
    }
    await settle(page)
    for (const [i, s] of (state.steps ?? []).entries()) await runStep(page, s, i, app)
    await settle(page)
    // Park the pointer away from the last control clicked, so it is not drawn in its hover style;
    // unless the state's last pointer step was a hover, which is the point of the shot.
    const pointer = [...(shot.setup ?? []), ...(state.steps ?? [])].filter((s) => 'hover' in s || 'click' in s || 'dblclick' in s).pop()
    if (app.viewport !== 'mobile' && pointer && !('hover' in pointer)) {
      await page.mouse.move(0, 0)
      await page.waitForTimeout(100)
    }
    const groups = highlightGroups(state.highlight)
    if (!groups.length && !state.noHighlightReason && !job.recipe.noHighlightReason)
      warn('no highlight: box the element the caption is about, or give the state a noHighlightReason')
    // Several groups: bring each into the frame, then measure them all again without scrolling, so a
    // later group's scroll cannot leave an earlier box in the wrong place.
    if (groups.length > 1) for (const g of groups) await highlightBox(page, g, () => undefined)
    const drawn = []
    for (const g of groups) drawn.push(await highlightBox(page, g, warn, groups.length === 1))
    for (const d of drawn) if (d) await drawHighlight(page, d)
    if (errors.length) throw new Error(`page error: ${errors[0]}`)
    // Wait for a stable frame: two identical screenshots in a row (a late scroll or tween settles).
    let prev = await page.screenshot({ animations: 'disabled', caret: 'hide' })
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(250)
      const next = await page.screenshot({ animations: 'disabled', caret: 'hide' })
      if (next.equals(prev)) return next
      prev = next
    }
    return prev
  } finally {
    await ctx.close()
  }
}

// ── Catalogue linking ────────────────────────────────────────────────────────


function imagesFor(recipe: Recipe): ImageRef[] {
  return (recipe.shots ?? []).flatMap((s) =>
    s.states.map((st) => {
      const img: ImageRef = { src: fileFor(recipe.id, s, st), viewport: APPS.get(s.app)?.viewport ?? 'desktop', app: s.app }
      img.caption = st.caption ?? (st.state && s.states.length > 1 ? `${s.caption} · ${st.state.replace(/-/g, ' ')}` : s.caption)
      return img
    }),
  )
}

/** Replace only this item's generated images, keep hand-added ones, and write only if the text changed. */
function linkItem(recipe: Recipe): boolean {
  const loaded = readItemFile(itemPath(recipe.id))
  if (!loaded.record) throw new Error(`catalogue item ${recipe.id} could not be read: ${loaded.error}`)
  const item: Item = loaded.record.data
  const kept = item.images.filter((i) => !isGenerated(recipe.id, i.src, APP_KEYS))
  const next: Item = { ...item, images: [...kept, ...imagesFor(recipe)] }
  // writeItem edits the file in place and writes nothing when nothing changed: the rev says which.
  return writeItem(next).rev !== loaded.record.rev
}

/**
 * Delete generated files for this item that the recipe no longer produces, unless another item's
 * `images` still lists one (`users` maps an image path to the items that list it): that file is kept.
 */
function pruneAssets(recipe: Recipe, users: Map<string, string[]>) {
  const wanted = new Set(imagesFor(recipe).map((i) => i.src.split('/').pop()!))
  const usedBy = (name: string) => (users.get(`assets/${recipe.id}/${name}`) ?? []).filter((id) => id !== recipe.id)
  return pruneShots(join(REQUIREMENTS_DIR, 'assets', recipe.id), wanted, APP_KEYS, usedBy)
}

// ── Report ───────────────────────────────────────────────────────────────────

function writeReport(items: Item[], recipes: Map<string, Recipe>, broken: Map<string, string[]>, failed: Map<string, string>) {
  const inScope = items.filter((i) => i.type === 'story' || (i.type === 'feature' && !items.some((c) => c.parent === i.id)))
  const title = (id: string) => items.find((i) => i.id === id)?.title ?? ''
  const line = (id: string, extra = '') => `- **${id}** ${title(id)}${extra ? ` · ${extra}` : ''}`
  const by = (st: Recipe['status']) => [...recipes.values()].filter((r) => r.status === st && !failed.has(r.id)).sort((a, b) => compareIds(a.id, b.id))
  const captured = by('captured')
  const partial = by('partial')
  const absent = by('absent')
  const missing = inScope.filter((i) => !recipes.has(i.id) && !broken.has(i.id)).map((i) => i.id)
  const appCount = new Map<string, number>()
  for (const r of recipes.values()) {
    if (failed.has(r.id)) continue
    for (const app of new Set((r.shots ?? []).map((s) => s.app))) appCount.set(app, (appCount.get(app) ?? 0) + 1)
  }
  const shots = [...recipes.values()].filter((r) => !failed.has(r.id)).reduce((n, r) => n + imagesFor(r).length, 0)
  const stories = items.filter((i) => i.type === 'story')
  const storyIds = new Set(stories.map((s) => s.id))
  const storyCount = (list: { id: string }[]) => list.filter((r) => storyIds.has(r.id)).length

  const out = [
    '# Screenshot report',
    '',
    'Written by `npm run capture` (the board\'s scripts/capture.ts); a run limited to some IDs updates their rows and keeps other failures. Do not edit by hand.',
    '',
    `Scope: every story plus every feature with no stories (${inScope.length} items, ${stories.length} stories). Features with stories are captured only when they have an overview screen.`,
    '',
    '| | Items | Stories |',
    '|---|---:|---:|',
    `| Captured | ${captured.length} | ${storyCount(captured)} |`,
    `| Partial | ${partial.length} | ${storyCount(partial)} |`,
    `| Absent from the app | ${absent.length} | ${storyCount(absent)} |`,
    `| Failed recipe | ${failed.size + broken.size} | ${storyCount([...failed.keys(), ...broken.keys()].map((id) => ({ id })))} |`,
    `| No recipe | ${missing.length} | ${storyCount(missing.map((id) => ({ id })))} |`,
    '',
    `${shots} screenshots. Items per app: ${APP_KEYS.map((a) => `${a} ${appCount.get(a) ?? 0}`).join(', ')}.`,
    '',
  ]
  const section = (heading: string, lines: string[]) => {
    out.push(`## ${heading} (${lines.length})`, '')
    out.push(...(lines.length ? lines : ['None.']), '')
  }
  section('Failed recipes', [
    ...[...broken].sort(([a], [b]) => compareIds(a, b)).map(([id, p]) => line(id, `${INVALID_RECIPE}${p.join('; ')}`)),
    ...[...failed].sort(([a], [b]) => compareIds(a, b)).map(([id, e]) => line(id, e)),
  ])
  section('Absent from the app', absent.map((r) => line(r.id, r.absentReason)))
  section('Partial', partial.map((r) => line(r.id, r.absentReason)))
  section('No recipe', missing.sort(compareIds).map((id) => line(id)))
  section(
    'Captured',
    captured.map((r) => line(r.id, [...new Set((r.shots ?? []).map((s) => s.app))].join(', '))),
  )
  mkdirSync(dirname(REPORT_PATH), { recursive: true })
  writeFileSync(REPORT_PATH, out.join('\n'))
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const catalogue = loadCatalogue()
  const items = Object.values(catalogue.items).map((r) => r.data)
  const byId = new Map(items.map((i) => [i.id, i]))
  const { recipes, broken } = readRecipes()

  let scope: Set<string>
  if (only) {
    scope = new Set<string>()
    const add = (id: string) => {
      scope.add(id)
      for (const c of items) if (c.parent === id) add(c.id)
    }
    for (const id of only) {
      if (!byId.has(id)) throw new Error(`--only ${id}: no such catalogue item`)
      add(id)
    }
  } else {
    scope = new Set(items.map((i) => i.id))
  }

  for (const [id, problems] of broken) if (scope.has(id)) console.error(`✗ ${id} recipe is invalid:\n    ${problems.join('\n    ')}`)
  for (const id of recipes.keys()) if (!byId.has(id)) console.error(`✗ ${id}.json: no catalogue item with that ID`)
  const selected = [...recipes.values()].filter((r) => scope.has(r.id) && byId.has(r.id)).sort((a, b) => compareIds(a.id, b.id))
  if (only && !selected.length && ![...broken.keys()].some((id) => scope.has(id))) {
    console.error(`No recipes for ${only.join(', ')} in ${shown(RECIPES_DIR)}/.`)
    process.exit(1)
  }

  const jobs: Job[] = selected.flatMap((recipe) => (recipe.shots ?? []).flatMap((shot) => shot.states.map((state) => ({ recipe, shot, state, file: fileFor(recipe.id, shot, state) }))))
  const needs = new Set(jobs.map((j) => APPS.get(j.shot.app)!.url))
  const down: string[] = []
  for (const url of needs) if (!(await serverUp(url))) down.push(url)
  if (down.length) {
    console.error(`Dev server not running: ${down.join(', ')}.`)
    console.error(CAPTURE.startHint ?? 'Start the app\'s dev server, then run again.')
    process.exit(2)
  }

  const browser = await chromium.launch()
  const shots = new Map<string, Buffer>()
  const failed = new Map<string, string>()
  let warned = 0
  let next = 0
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]!
      if (failed.has(job.recipe.id)) continue
      try {
        const warnings: string[] = []
        shots.set(job.file, await capture(browser, job, (m) => warnings.push(m)))
        console.log(`  ✓ ${job.file}`)
        for (const w of warnings) console.log(`    ! ${w}`)
        warned += warnings.length
      } catch (e) {
        const msg = `${job.shot.app}-${job.shot.name}${job.state.state ? `-${job.state.state}` : ''}: ${(e as Error).message.split('\n')[0]}`
        failed.set(job.recipe.id, msg)
        console.error(`  ✗ ${job.recipe.id} ${msg}`)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(WORKERS, jobs.length) }, worker))
  await browser.close()

  let written = 0
  let linked = 0
  const pruned: string[] = []
  const keptShared: string[] = []
  // Which items list each image, as the run starts: a shot another item uses is never pruned.
  const users = new Map<string, string[]>()
  for (const it of items) for (const img of it.images) users.set(img.src, [...(users.get(img.src) ?? []), it.id])
  for (const recipe of selected) {
    if (failed.has(recipe.id)) continue
    if (!DRY) {
      for (const img of imagesFor(recipe)) {
        const abs = join(REQUIREMENTS_DIR, img.src)
        const buf = shots.get(img.src)!
        mkdirSync(dirname(abs), { recursive: true })
        if (!existsSync(abs) || !readFileSync(abs).equals(buf)) {
          writeFileSync(abs, buf)
          written++
        }
      }
      const { removed, kept } = pruneAssets(recipe, users)
      pruned.push(...removed.map((f) => `${recipe.id}/${f}`))
      keptShared.push(...kept.map((k) => `${recipe.id}/${k.file} (still listed by ${k.users.join(', ')})`))
      if (linkItem(recipe)) linked++
    }
  }

  const ok = selected.length - failed.size
  console.log(`\n${DRY ? '[dry run] ' : ''}${ok}/${selected.length} recipe(s) OK, ${jobs.length} shot(s); ${written} PNG(s) changed, ${linked} item file(s) updated${pruned.length ? `, removed ${pruned.join(', ')}` : ''}.`)
  if (warned) console.log(`${warned} highlight warning(s) (lines starting "!"): the shots were taken, but check those boxes.`)
  if (keptShared.length) console.log(`Kept ${keptShared.length} shot(s) the recipe no longer makes, because other items list them: ${keptShared.join('; ')}.`)

  if (!DRY) {
    const after = loadCatalogue()
    const errors = after.issues.filter((i) => i.severity === 'error')
    const mine = errors.filter((i) => scope.has(i.id))
    for (const i of mine) console.error(`catalogue ERROR ${i.id}: ${i.message}`)
    if (errors.length > mine.length) console.error(`(${errors.length - mine.length} other catalogue error(s) outside this run; see npm run check)`)
    const afterItems = Object.values(after.items).map((r) => r.data)
    if (fullRun) {
      writeReport(afterItems, recipes, broken, failed)
      console.log(`Report: ${shown(REPORT_PATH)}`)
    } else {
      // A run limited to some IDs rewrites the report too: its IDs take this run's result, every other
      // row follows from the files as on a full run, and failures outside the run are carried over.
      const titles = new Map(afterItems.map((i) => [i.id, i.title]))
      const prior = priorFailures(existsSync(REPORT_PATH) ? readFileSync(REPORT_PATH, 'utf8') : null, (id) => titles.get(id) ?? '')
      if (!prior) console.log(`Report not updated (${shown(REPORT_PATH)} is missing or not written by this runner): run the full capture to write it.`)
      else {
        writeReport(afterItems, recipes, broken, mergeFailures(prior, scope, failed, broken, (id) => recipes.has(id)))
        console.log(`Report: ${shown(REPORT_PATH)} (the rows of ${scope.size} id(s) from this run; failures outside it carried over)`)
      }
    }
  }
  const brokenInScope = [...broken.keys()].filter((id) => scope.has(id)).length
  process.exit(failed.size || brokenInScope ? 1 : 0)
}

await main()
