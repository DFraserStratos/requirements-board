"""svgkit: shared building blocks for explainer diagrams (SVG).

Import it from a generator script:

    import sys; sys.path.insert(0, "<repo>/requirements-board/agent/skills/svg-diagram")
    from svgkit import *

    d = Diagram(1600, 900)
    d.panel(20, 20, 500, 860, BLUE, BLUE_S)
    d.heading(38, 58, "Product Master List")
    ...
    d.save("out.svg")

Icons: `ICONS` holds generic line icons (spreadsheet, app, paper, board ...); `icon` draws one,
`end_cell` and `tool_row` put one with its product name in a coloured cell at a row's left end,
and `icon_key` draws the key for them.

Every helper appends raw SVG to the diagram. Coordinates are absolute pixels. Nothing is measured
for you: SVG cannot measure text, so render the PNG (render.mjs) and look at it.

To name a part made of several primitives (a card and its texts, one step's marks), draw it inside
a group, so a region or a step can point at the whole part as `#id` or `.class`:

    with d.group(id="stage-3"):
        d.card(...)
        d.lines(...)
"""
from contextlib import contextmanager

FONT = "'Schibsted Grotesk', 'Helvetica Neue', Helvetica, Arial, sans-serif"

# ---- palette: fill, stroke (and text where it has one) ----
PAGE = "#F3F6FA"                       # page background
INK, MUTED, LIGHT = "#1B1B1F", "#55555E", "#D7D7DE"   # body text, secondary text, text on charcoal
CHAR, CHAR_S = "#2E2E31", "#55555C"   # dark "hero" panel and its inner strokes
BLUE, BLUE_S = "#E1F0FB", "#A9C3DA"   # list / master-data panel
SUB, SUB_S = "#F3F7FB", "#A9BCD0"     # nested sub-box inside a panel
GRN, GRN_S, GRN_T = "#E9F5EC", "#9FD0AE", "#1D6B3B"   # group box; also "standard" / defaults
PEACH, PEACH_S = "#FFE9C2", "#E9AE45" # the leaf item (an order line)
LAV, LAV_S = "#EEE9FC", "#C7BAF0"     # price lists / a side column
YEL, YEL_S = "#FFF5C4", "#EFD46A"     # notes, callouts, the bottom summary bar
CARD_S = "#D3DCE6"                    # white card outline
CHIP, CHIP_T = "#E6E5EC", "#3C3C46"   # neutral chip (a value's kind, e.g. "Fixed price")
GOOD_F, GOOD_T = "#CDE8FA", "#1B5C8A" # positive state pill ("Yes, with reason")
LOCK_F, LOCK_T = "#D9D9E0", "#3C3C46" # negative / locked state pill
UNITS_F, UNITS_S, UNITS_T = "#C4EDD2", "#8FCBA2", "#1D6B3B"  # pricing pill: units × rate
PERSON_F, PERSON_S, PERSON_T = "#FFE1C4", "#F0A868", "#9A4A0B"  # payer pill: a person pays (the customer)
INSURER_F, INSURER_S, INSURER_T = "#DDE3F4", "#9AA9D6", "#2E3F7A"  # payer pill: a third party pays (e.g. an insurer)
HOSPITAL_F, HOSPITAL_S, HOSPITAL_T = "#D3EFEC", "#7CC6BE", "#0D5F57"  # payer pill: an organisation pays
WIN = "#2E9E5B"                       # highlight: the winning cell, the rule that applied
ACCENT = "#3B8FD6"                    # numbered step circles, flow chevrons
TREE = "#2E2E31"                      # tree connector lines

# Category colours for things that come in kinds (fill, stroke, shadow, tag fill, tag text).
# Use one per kind, never two kinds in one colour family.
KIND = {
    "green":    ("#E9F5EC", "#8FCBA2", "#D2EBDA", "#C4EDD2", "#1D6B3B"),
    "lavender": ("#EEE9FC", "#B9AAEE", "#DCD3F7", "#DDD4FA", "#4B3A8C"),
    "rose":     ("#FCEAF2", "#E2A3C4", "#F3D3E3", "#F8D4E6", "#93305F"),
}

PAD = 14   # minimum gap between a box's edge and anything inside it

# ---- icons ----
# Generic line icons, 24 units square, one per kind of thing a diagram shows (no product logos, so
# a diagram stays client-safe; the product's name goes in the label beside the icon). Drawn with
# `Diagram.icon` in a colour of your choice; `fill="currentColor"` marks the few filled dots.
ICONS = {
    "core": ['<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/>',
             '<path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13"/>',
             '<path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/>'],                  # core system, database
    "app": ['<rect x="3" y="4" width="18" height="16" rx="2.5"/>', '<path d="M3 8.5h18"/>',
            '<circle cx="6" cy="6.3" r=".6" fill="currentColor"/>', '<circle cx="8.2" cy="6.3" r=".6" fill="currentColor"/>',
            '<path d="M7 12.5h6M7 16h10"/>'],                                                   # app or web tool
    "sheet": ['<rect x="3.5" y="3.5" width="17" height="17" rx="2"/>',
              '<path d="M3.5 9h17M3.5 14.5h17M9.5 3.5v17M15 3.5v17"/>'],                         # spreadsheet
    "cad": ['<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/>', '<path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'],  # design software
    "paper": ['<rect x="5" y="3" width="14" height="18" rx="2"/>', '<path d="M8.5 8h7M8.5 11.5h7M8.5 15h4"/>',
              '<path d="M14.5 17.5l1.2 1.2 2.3-2.6"/>'],                                         # paper form
    "pdf": ['<path d="M6 3h8l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>', '<path d="M14 3v5h5"/>',
            '<path d="M8 13h8M8 16.5h6"/>'],                                                    # document or PDF
    "board": ['<rect x="3" y="3.5" width="18" height="12.5" rx="1.5"/>', '<path d="M8 16l-2.5 5M16 16l2.5 5M12 16v2"/>',
              '<path d="M6.5 7.5h5M6.5 10.5h8M6.5 13h3.5"/>'],                                   # wall or whiteboard
    "photo": ['<path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>',
              '<circle cx="12" cy="12.5" r="3.5"/>'],                                           # photos
    "drawing": ['<path d="M4 20h16"/>', '<path d="M12 4l-5 14M12 4l5 14"/>', '<circle cx="12" cy="5" r="1.6"/>',
                '<path d="M8.3 14h7.4"/>'],                                                     # drawings
    "folder": ['<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'],  # folder, shared files
    "tablet": ['<rect x="5" y="3" width="14" height="18" rx="2.5"/>', '<path d="M10.5 18h3"/>',
               '<path d="M8.5 7.5h7M8.5 10.5h5"/>'],                                            # tablet on the floor
    "phone": ['<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2z"/>'],  # phone or email
    "schedule": ['<rect x="3.5" y="5" width="17" height="15.5" rx="2"/>', '<path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
                 '<path d="M7 13h4M9 16.5h6"/>'],                                               # schedule, calendar
}


class Diagram:
    def __init__(self, width, height, title="Diagram", top_crop=0):
        """top_crop: pixels to cut from the top (the viewBox starts there), e.g. to drop a title band."""
        self.W, self.H, self.top_crop = width, height, top_crop
        self.out = []
        self.title = title
        self.rect(0, 0, width, height, PAGE, r=0)

    # ---------- primitives ----------
    def raw(self, s):
        self.out.append(s)

    @contextmanager
    def group(self, id=None, cls=None):
        """Wrap everything drawn inside the `with` block in one `<g>`, so the part has one name:
        `#id` for an artifact region's anchor or a step's `show` and `highlight`, `.cls` for a set
        of parts (several classes: space-separated). Groups nest. A group draws nothing itself."""
        i = f' id="{id}"' if id else ""
        c = f' class="{esc(cls)}"' if cls else ""
        self.raw(f"<g{i}{c}>")
        try:
            yield self
        finally:
            self.raw("</g>")

    def rect(self, x, y, w, h, fill, stroke=None, r=10, sw=1.2, dash=None, id=None):
        st = f' stroke="{stroke}" stroke-width="{sw}"' if stroke else ""
        d = f' stroke-dasharray="{dash}"' if dash else ""
        i = f' id="{id}"' if id else ""
        self.raw(f'<rect{i} x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"{st}{d}/>')

    def text(self, x, y, s, size=14, weight=400, fill=INK, anchor="start", style=""):
        fs = f' font-style="{style}"' if style else ""
        self.raw(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" fill="{fill}" '
                 f'text-anchor="{anchor}"{fs}>{esc(s)}</text>')

    def lines(self, x, y, rows, size=12.5, lh=16, **kw):
        """Several lines of text. Wrap by hand: keep lines short enough for the box."""
        for i, s in enumerate(rows):
            self.text(x, y + i * lh, s, size=size, **kw)

    def path(self, d, color=TREE, w=2.5, dash=None):
        da = f' stroke-dasharray="{dash}"' if dash else ""
        self.raw(f'<path d="{d}" stroke="{color}" stroke-width="{w}" fill="none" '
                 f'stroke-linecap="round" stroke-linejoin="round"{da}/>')

    def pill(self, cx, y, w, label, fill, color, size=12, h=24, stroke=None, dash=None, weight=600):
        """Rounded tag centred on cx."""
        self.rect(cx - w / 2, y, w, h, fill, stroke, r=h / 2, dash=dash)
        self.text(cx, y + h / 2 + size * 0.36, label, size=size, weight=weight, fill=color, anchor="middle")

    def badge_number(self, cx, cy, n, fill=ACCENT, r=12):
        self.raw(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}"/>')
        self.text(cx, cy + r * 0.42, str(n), size=r * 1.1, weight=800, fill="#FFFFFF", anchor="middle")

    def down_arrow(self, x, y0, y1, color=MUTED):
        """Short vertical arrow drawn as line + triangle (markers render unreliably)."""
        self.raw(f'<path d="M{x} {y0} V{y1 - 7}" stroke="{color}" stroke-width="1.8"/>'
                 f'<path d="M{x - 6} {y1 - 8} L{x + 6} {y1 - 8} L{x} {y1} z" fill="{color}"/>')

    def chevron(self, cx, cy, fill=ACCENT):
        """Flow marker between two cards in a left-to-right sequence."""
        self.raw(f'<circle cx="{cx}" cy="{cy}" r="15" fill="{fill}"/>')
        self.path(f"M{cx - 4} {cy - 7} L{cx + 4} {cy} L{cx - 4} {cy + 7}", color="#FFFFFF", w=2.5)

    # ---------- components ----------
    def panel(self, x, y, w, h, fill, stroke=None, r=12, id=None):
        """A full-height column panel (blue list, charcoal hero, lavender side column). `id` names it
        for an artifact region's anchor (`#id`)."""
        self.rect(x, y, w, h, fill, stroke, r=r, id=id)

    def heading(self, x, y, s, size=29, fill=INK, sub=None, sub_fill=MUTED):
        """Panel heading with an optional list of subtitle lines below it."""
        self.text(x, y, s, size=size, weight=800, fill=fill)
        if sub:
            self.lines(x, y + 26, sub, size=14, lh=18, fill=sub_fill)

    def card(self, x, y, w, h, title=None, number=None, id=None):
        """White card with optional numbered title (stage cards in a flow)."""
        self.rect(x, y, w, h, "#FFFFFF", CARD_S, r=14, id=id)
        if number is not None:
            self.badge_number(x + 34, y + 36, number, r=16)
        if title:
            self.text(x + (60 if number is not None else 18), y + 44, title, size=21, weight=800)

    def stacked_group(self, x, y, w, h, kind, title, tag=None, id=None):
        """A card that reads as 'one of a stack': offset shadow, kind colour, left stripe, title, and
        an optional right-aligned note (e.g. when the group is shown). tag = label or (label, width)."""
        fill, stroke, shadow, tf, tt = KIND[kind]
        self.rect(x + 5, y + 5, w, h, shadow, r=10)
        self.rect(x, y, w, h, fill, stroke, r=10, sw=1.4, id=id)
        self.rect(x, y + 10, 6, h - 20, stroke, r=3)
        self.text(x + 20, y + 29, title, size=18, weight=700)
        if tag:   # plain right-aligned text, not a pill: the rows already carry many pills
            label = tag[0] if isinstance(tag, tuple) else tag
            self.text(x + w - PAD - 4, y + 29, label, size=13.5, weight=500, fill="#2E2E36", anchor="end")

    def table_header(self, x, y, w, columns, dividers, fill="#3D3D42"):
        """Dark header band. columns = [(x, label, anchor)], dividers = [x, ...]."""
        self.rect(x, y, w, 32, fill, CHAR_S, r=8)
        for cx, label, anchor in columns:
            self.text(cx, y + 21, label, size=12.5, weight=700, fill="#E4E4EA", anchor=anchor)
        for dx in dividers:
            self.path(f"M{dx} {y + 7} V{y + 25}", color="#66666E", w=1)

    def table_row(self, x, y, w, dividers, stroke="#DAD1F5", h=36):
        """White row with faint column dividers aligned to the header. Fill the cells yourself."""
        self.rect(x, y, w, h, "#FFFFFF", stroke, r=7)
        for dx in dividers:
            self.path(f"M{dx} {y + 7} V{y + h - 7}", color="#E3E0EC", w=1)

    def step(self, x, y, w, n, title, body=None, chip=None, h=None, id=None):
        """Numbered step card. chip = (label, fill, stroke) shown at the right."""
        h = h or (50 if not body else 40 + 17 * len(body))
        self.rect(x, y, w, h, "#FFFFFF", "#DCD3F5", r=9, id=id)
        self.badge_number(x + 24, y + 24, n)
        self.text(x + 46, y + 29, title, size=15.5, weight=700)
        if chip:
            label, cf, cs = chip
            cw = 9 * len(label) + 18
            self.rect(x + w - PAD - cw, y + 11, cw, 26, cf, cs, r=6, sw=1.4)
            self.text(x + w - PAD - cw / 2, y + 29, label, size=14, weight=600, anchor="middle")
        if body:
            self.lines(x + 46, y + 50, body, size=12.5, lh=17, fill=MUTED)
        return y + h + 10

    def aside(self, x, y, lines, w=200, title=None, lead=None, id=None, size=13.5, lh=18):
        """A note: an open square bracket with muted italic text beside it, no box or fill. Use it
        for every note (a caveat, a "may happen", a "good to know"), so a note never reads as a
        step. lead = (x, y), the point on the thing it annotates (usually a card's bottom or side
        edge): a dotted leader runs from there straight to the middle of the bracket's side,
        vertical then horizontal, never into a corner. Keep lead x at least 16px left of x so the
        turn shows. `id` names an invisible box round the note for an artifact region.
        Returns the bottom y."""
        rows = ([title] if title else []) + list(lines)
        h = len(rows) * lh + 22
        mid = y + h / 2
        if lead:
            lx, ly = lead
            self.path(f"M{lx} {ly} V{mid} H{x}", color=MUTED, w=1.4, dash="2 4")
        if id:
            self.rect(x, y, w, h, "none", id=id, r=0)
        self.path(f"M{x + 10} {y} H{x} V{y + h} H{x + 10}", color=MUTED, w=1.6)
        for i, s in enumerate(rows):
            bold = 700 if (title and i == 0) else 400
            self.text(x + 16, y + 22 + i * lh, s, size=size, weight=bold, fill=MUTED, style="italic")
        return y + h

    def note(self, x, y, w, h, title, body, bullets=False, id=None):
        """Yellow callout. Legacy (the reference diagrams use it): for new notes use `aside`."""
        self.rect(x, y, w, h, YEL, YEL_S, r=9, id=id)
        self.text(x + PAD, y + 26, title, size=15, weight=700)
        for i, s in enumerate(body):
            if bullets:
                self.text(x + PAD, y + 50 + 19 * i, "•", size=13)
            self.text(x + PAD + (12 if bullets else 0), y + 50 + 19 * i, s, size=13)

    def bottom_bar(self, y, parts):
        """Full-width yellow summary bar. parts = [(bold label, plain text), ...] joined by a middot."""
        self.rect(20, y, self.W - 40, 40, YEL, YEL_S, r=10)
        spans = []
        for i, (label, rest) in enumerate(parts):
            sep = '<tspan dx="14">·</tspan><tspan dx="14"' if i else '<tspan'
            spans.append(f'{sep} font-weight="800">{esc(label)}</tspan> {esc(rest)}')
        self.raw(f'<text x="{self.W / 2}" y="{y + 27}" font-size="19" fill="{INK}" text-anchor="middle">'
                 + "".join(spans) + "</text>")

    # ---------- icons and end cells ----------
    def icon(self, cx, cy, name, size=20, color=INK, sw=1.8):
        """One of `ICONS`, centred on (cx, cy), `size` pixels square, drawn in `color`."""
        k = size / 24
        self.raw(f'<g transform="translate({cx - size / 2} {cy - size / 2}) scale({k})" color="{color}" '
                 f'fill="none" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" '
                 f'stroke-linejoin="round">' + "".join(ICONS[name]) + "</g>")

    def end_cell(self, x, y, h, kind, icon, label=None, cell_w=86, r=8, top=None, dashed=False):
        """The coloured left end of a row or box: says what kind of thing it is (colour and icon)
        and which product or medium (the label, under the icon; a list for two lines, or "A · B",
        which splits at the dot). `kind` is a `KIND` entry: the cell takes its tag fill, its stroke
        for the dividing line and its tag text for the icon and label. The icon and label sit
        centred in the cell, top to bottom, however tall the box (keep them centred: `top`, a
        y offset to start from, is only for an unusual case). Returns the cell's right edge."""
        fill, stroke, _, tf, tt = kind
        self.raw(f'<path d="M{x + r} {y} H{x + cell_w} V{y + h} H{x + r} A{r} {r} 0 0 1 {x} {y + h - r} '
                 f'V{y + r} A{r} {r} 0 0 1 {x + r} {y} z" fill="{tf}"/>')
        da = ' stroke-dasharray="6 4"' if dashed else ""
        self.raw(f'<path d="M{x + cell_w} {y} V{y + h}" stroke="{stroke}" stroke-width="1.2"{da}/>')
        rows = [] if not label else (label if isinstance(label, (list, tuple)) else label.split(" · "))
        isz = 20 if len(rows) < 2 else 16
        block = isz + (6 + len(rows) * 13 if rows else 0)
        y0 = (y + (h - block) / 2) if top is None else y + top
        self.icon(x + cell_w / 2, y0 + isz / 2, icon, size=isz, color=tt)
        for i, t in enumerate(rows):
            self.text(x + cell_w / 2, y0 + isz + 15 + i * 13, t, size=11.5, weight=700, fill=tt, anchor="middle")
        return x + cell_w

    def tool_row(self, x, y, w, h, kind, icon, label, title, note=None, unconfirmed=False, cell_w=86, id=None):
        """A white row whose coloured end cell (`end_cell`) shows what kind of thing it is and its
        product, then a title and a muted note. Unconfirmed: a dashed grey outline and an italic
        note. `id` names the row with its texts."""
        with self.group(id=id):
            self.rect(x, y, w, h, "#FFFFFF", r=8)
            tx = self.end_cell(x, y, h, kind, icon, label, cell_w=cell_w, dashed=unconfirmed) + 14
            if note:
                self.text(tx, y + h / 2 - 3, title, size=15, weight=700)
                self.text(tx, y + h / 2 + 15, note, size=12.5, fill=MUTED, style="italic" if unconfirmed else "")
            else:
                self.text(tx, y + h / 2 + 5, title, size=15, weight=700)
            self.rect(x, y, w, h, "none", "#8E8E99" if unconfirmed else kind[1], r=8, sw=1.4,
                      dash="6 4" if unconfirmed else None)

    def hero_box(self, x, y, w, h, title, modules, subtitle=None, note=None, icon="core",
                 label="Core · system", cell_w=104, cols=2, tile_h=52, gap=14, pad=24, head_h=74):
        """The charcoal hero box for the one main system on a landscape diagram (the system of
        record that everything else feeds), in the end-cell style: a darker end cell with a large
        icon and what it is (`label`, split at " · "), the title top left (`subtitle` beside it),
        and its modules as tiles in a `cols`-column grid, centred in the space under the heading.
        A module is a name, or (name, one muted line). `note`: an italic line along the bottom.
        Wrap it in `with d.group(id=...)` to name it with its texts."""
        r, edge, cell = 14, "#4A4A50", "#1E1E21"
        self.rect(x, y, w, h, CHAR, r=r)
        self.raw(f'<path d="M{x + r} {y} H{x + cell_w} V{y + h} H{x + r} A{r} {r} 0 0 1 {x} {y + h - r} '
                 f'V{y + r} A{r} {r} 0 0 1 {x + r} {y} z" fill="{cell}"/>')
        self.raw(f'<path d="M{x + cell_w} {y} V{y + h}" stroke="{edge}" stroke-width="1.2"/>')
        rows = label.split(" · ") if label else []
        block = 34 + (10 + len(rows) * 16 if rows else 0)
        y0 = y + (h - block) / 2
        self.icon(x + cell_w / 2, y0 + 17, icon, size=34, color="#FFFFFF", sw=1.6)
        for i, t in enumerate(rows):
            self.text(x + cell_w / 2, y0 + 58 + i * 16, t, size=13, weight=700, fill=LIGHT, anchor="middle")
        tx = x + cell_w + pad
        self.text(tx, y + 46, title, size=30, weight=800, fill="#FFFFFF")
        if subtitle:
            self.text(tx + len(title) * 16 + 16, y + 45, subtitle, size=14, fill=LIGHT)
        tw = (x + w - pad - tx - gap * (cols - 1)) / cols
        nrows = (len(modules) + cols - 1) // cols
        avail = h - head_h - (40 if note else pad)
        gy = y + head_h + max(0, (avail - (nrows * tile_h + (nrows - 1) * gap)) / 2)
        for i, m in enumerate(modules):
            name, line = (m, None) if isinstance(m, str) else m
            cx = tx + (i % cols) * (tw + gap)
            cy = gy + (i // cols) * (tile_h + gap)
            self.rect(cx, cy, tw, tile_h, "#3A3A3E", CHAR_S, r=8)
            if line:
                self.text(cx + 16, cy + tile_h / 2 - 3, name, size=15.5, weight=700, fill="#FFFFFF")
                self.text(cx + 16, cy + tile_h / 2 + 15, line, size=12.5, fill=LIGHT)
            else:
                self.text(cx + 16, cy + tile_h / 2 + 6, name, size=16.5, weight=700, fill="#FFFFFF")
        if note:
            self.text(tx, y + h - 18, note, size=13, fill=LIGHT, style="italic")

    def icon_key(self, x, y, entries, col_w=180, pitch=34, cols=2, cell_w=40, h=26):
        """A key for end cells: each entry (kind, icon, name) as a small coloured cell and its name,
        in `cols` columns. Returns the bottom y."""
        for i, (kind, icon, name) in enumerate(entries):
            cx = x + (i % cols) * col_w
            cy = y + (i // cols) * pitch
            self.rect(cx, cy, cell_w, h, kind[3], kind[1], r=6, sw=1.2)
            self.icon(cx + cell_w / 2, cy + h / 2, icon, size=16, color=kind[4])
            self.text(cx + cell_w + 10, cy + h / 2 + 5, name, size=13.5)
        return y + ((len(entries) + cols - 1) // cols) * pitch

    # ---------- tree (body section > subgroup > leaf) ----------
    def tree_section(self, y, title, subgroups, trunk_x=40, x=56, w=372, leaf_w=244):
        """Green section box ticked off a trunk, with pale subgroup boxes and peach leaves.
        subgroups = [(name, [leaf, ...])]. Returns (bottom y, {leaf: mid y})."""
        sy = y + 44
        subs, mids = [], {}
        for sname, leaves in subgroups:
            sh = 36 + 32 * len(leaves) + 6
            subs.append((sy, sh, sname, leaves))
            sy += sh + 8
        h = sy - y + 2
        self.rect(x, y, w, h, GRN, GRN_S, r=10)
        self.path(f"M{trunk_x} {y + 26} H{x + 14}")
        self.text(x + 20, y + 33, title, size=21, weight=800)
        sub_trunk = x + 26
        self.path(f"M{sub_trunk} {y + 42} V{subs[-1][0] + 22}")
        for gy, gh, sname, leaves in subs:
            self.rect(x + 40, gy, w - 52, gh, SUB, SUB_S, r=8)
            self.path(f"M{sub_trunk} {gy + 22} H{x + 56}")
            self.text(x + 60, gy + 28, sname, size=18, weight=800)
            p_trunk = x + 76
            self.path(f"M{p_trunk} {gy + 34} V{gy + 36 + 32 * (len(leaves) - 1) + 14}", w=2.2)
            for i, leaf in enumerate(leaves):
                py = gy + 36 + 32 * i
                self.path(f"M{p_trunk} {py + 14} H{x + 102}", w=2.2)
                self.rect(x + 102, py, leaf_w, 28, PEACH, PEACH_S, r=7, sw=1.6)
                self.text(x + 114, py + 19.5, leaf, size=15.5)
                mids[leaf] = py + 14
        return y + h, mids

    def tree_collapsed(self, y, label, trunk_x=40, x=56, w=372):
        """Grey collapsed section row ticked off the trunk. Returns the next y."""
        self.rect(x, y, w, 28, "#E6E8EC", "#B9BEC6", r=8)
        self.path(f"M{trunk_x} {y + 14} H{x}")
        self.text(x + 12, y + 19.5, label, size=15, weight=700, fill="#6E7580")
        return y + 36

    def tree_trunk(self, top, last_tick_y, trunk_x=40):
        """Draw the trunk last. Start it above the first tick so the list implies a parent."""
        self.path(f"M{trunk_x} {top} V{last_tick_y}")

    # ---------- output ----------
    def svg(self):
        c = self.top_crop
        head = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {c} {self.W} {self.H - c}" '
                f'width="{self.W}" height="{self.H - c}" font-family="{FONT}">'
                f'<title>{esc(self.title)}</title>')
        return head + "\n" + "\n".join(self.out) + "\n</svg>\n"

    def save(self, path):
        with open(path, "w") as f:
            f.write(self.svg())


def esc(s):
    """Escape text for SVG. Pass plain text; & < > are handled here."""
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
