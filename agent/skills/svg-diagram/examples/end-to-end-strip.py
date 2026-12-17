"""End-to-end strip: one piece of work's whole journey on a single long, narrow line.

Each stage is a pale panel named for what happens there, with who does it underneath. Its steps
are white cards on one spine that runs the length of the drawing, with chevrons between cards and
between panels. Under each card hangs a short note on a tick, then the tools or records the step
uses as pills, an optional marker pill (here "Done by hand"), and, for a point still to confirm, a
dashed card with a bracketed italic note.

Each panel is a group (`#request` ...) holding its cards, and each card is a group of its own
(`#raise-request` ...), so regions can point at a whole stage or one step, and a sidecar's `steps`
can reveal the strip a stage at a time with `step_view: follow` (the view carries the reader along).

Neutral: a purchase request's journey, no project content. Usage:
    python3 examples/end-to-end-strip.py <out.svg>
"""
import os
import sys
import textwrap

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from svgkit import *  # noqa: E402,F403

# Kinds of tool or record a step uses: fill, stroke, text. One colour per kind, shown in the key.
TK = {
    "system": (GOOD_F, "#8DB9DE", GOOD_T),
    "sheet": (UNITS_F, UNITS_S, UNITS_T),
    "paper": (PERSON_F, PERSON_S, PERSON_T),
}
ROSE_F, ROSE_S, _, _, ROSE_T = KIND["rose"]
MARK = "Done by hand"            # the marker pill's label

# ---------- layout ----------
M = 20                           # outer margin
CW, CHH = 196, 62                # card width and height
GX = 52                          # gap between cards in a panel (holds a chevron)
PG = 56                          # gap between panels (holds a chevron)
PP = 18                          # panel inner padding
TS, TL = 13.5, 18                # note text size and line height
KEY_Y = M
PY = 64                          # panel top
CY = PY + 64                     # card top
SPINE = CY + CHH / 2             # the one line every card sits on
AV = CW + GX - 20                # a note may run a little wider than its card

# (panel id, title, who, cards). A card: id, title, note, tools [(label, kind)], marked, unconfirmed.
STAGES = [
    ("request", "Request", "Anyone who needs something bought", [
        dict(id="raise-request", title="Request raised",
             note="The requester fills in a request form with what is needed and why.",
             tools=[("Request form", "paper")]),
        dict(id="quotes-gathered", title="Quotes gathered",
             note="Two or three suppliers are asked for a price.",
             tools=[("Email", "system")]),
    ]),
    ("approval", "Approval", "The budget holder", [
        dict(id="request-approved", title="Request approved",
             note="The budget holder signs the form and picks a supplier.",
             tools=[("Request form", "paper")],
             unconfirmed="Who approves when the budget holder is away."),
    ]),
    ("ordering", "Ordering", "Purchasing", [
        dict(id="order-raised", title="Order raised",
             note="The approved request is typed into the purchasing system as an order.",
             tools=[("Purchasing system", "system")], marked=True),
        dict(id="order-tracked", title="Order tracked",
             note="Open orders and their due dates are kept in a spreadsheet.",
             tools=[("Orders sheet", "sheet")], marked=True),
    ]),
    ("receiving", "Receiving", "Stores", [
        dict(id="goods-received", title="Goods received",
             note="The delivery is counted against the order and the slip is filed.",
             tools=[("Delivery slip", "paper")]),
    ]),
    ("paying", "Paying", "Finance", [
        dict(id="invoice-matched", title="Invoice matched",
             note="The supplier's invoice is matched to the order and the slip.",
             tools=[("Purchasing system", "system")], marked=True),
        dict(id="supplier-paid", title="Supplier paid",
             note="The invoice is paid in the next payment run.",
             tools=[("Accounts", "system")]),
    ]),
]


def wrap(t, size, avail):
    return textwrap.wrap(t, width=int(avail / (size * 0.5)))


def chip_w(label):
    return round(len(label) * 7.0 + 24)


def below(c):
    """Height under a card: tick, note, unconfirmed note, tools and marker."""
    h = 14 + len(wrap(c["note"], TS, AV)) * TL
    if c.get("unconfirmed"):
        h += 8 + len(wrap(c["unconfirmed"], TS, AV - 24)) * TL + 6
    h += 12 + len(c["tools"]) * 30
    if c.get("marked"):
        h += 32
    return h


BELOW = max(below(c) for *_, cs in STAGES for c in cs)
PH = (CY - PY) + CHH + BELOW + 6

xs, x = [], M
for *_, cs in STAGES:
    pw = PP * 2 + len(cs) * CW + (len(cs) - 1) * GX
    xs.append((x, pw))
    x += pw + PG
W = x - PG + M
H = PY + PH + M

d = Diagram(W, H, title="A purchase request's journey")

# ---------- key ----------
kx = M
d.text(kx, KEY_Y + 17, "Key", size=15, weight=800)
kx += 44
for label, k in [("System", "system"), ("Spreadsheet", "sheet"), ("Paper", "paper")]:
    f, s, t = TK[k]
    w = chip_w(label)
    d.pill(kx + w / 2, KEY_Y + 2, w, label, f, t, stroke=s, size=12.5, h=24)
    kx += w + 10
w = chip_w(MARK) + 4
d.pill(kx + w / 2, KEY_Y + 2, w, MARK, ROSE_F, ROSE_T, stroke=ROSE_S, size=12.5, h=24)
kx += w + 10
d.rect(kx, KEY_Y + 2, 150, 24, "#FFFFFF", "#8A8A95", r=7, dash="5 4")
d.text(kx + 75, KEY_Y + 18.5, "Not yet confirmed", size=12.5, weight=600, fill=MUTED, anchor="middle")

# ---------- the spine, under everything ----------
d.path(f"M{M + 4} {SPINE} H{W - M - 4}", color=ACCENT, w=2)

# ---------- stages and their cards ----------
for (pid, title, who, cs), (px, pw) in zip(STAGES, xs):
    with d.group(id=pid):
        d.panel(px, PY, pw, PH, BLUE, BLUE_S, r=12)
        d.text(px + PP, PY + 27, title, size=17, weight=800)
        d.text(px + PP, PY + 47, who, size=12.5, fill=MUTED)
        for i, c in enumerate(cs):
            cx0 = px + PP + i * (CW + GX)
            mid = cx0 + CW / 2
            with d.group(id=c["id"]):
                dash = "6 4" if c.get("unconfirmed") else None
                d.rect(cx0, CY, CW, CHH, "#FFFFFF", "#8A8A95" if dash else CARD_S, r=9, sw=1.4, dash=dash)
                tl = wrap(c["title"], 15, CW - 24)
                d.lines(mid, SPINE - (len(tl) - 1) * 9 + 5, tl, size=15, lh=18, weight=700, anchor="middle")
                y = CY + CHH
                d.path(f"M{mid} {y} V{y + 12}", color=BLUE_S, w=1.4)
                y += 14
                nl = wrap(c["note"], TS, AV)
                d.lines(mid, y + 12, nl, size=TS, lh=TL, fill=MUTED, anchor="middle")
                y += len(nl) * TL
                if c.get("unconfirmed"):
                    ul = wrap(c["unconfirmed"], TS, AV - 24)
                    y += 8
                    bx = mid - (AV - 24) / 2 - 4
                    d.path(f"M{bx + 7} {y} H{bx} V{y + len(ul) * TL + 6} H{bx + 7}", color="#8A8A95", w=1.3)
                    d.lines(bx + 14, y + 13, ul, size=TS, lh=TL, fill=MUTED, style="italic")
                    y += len(ul) * TL + 6
                y += 12
                for label, k in c["tools"]:
                    f, s, t = TK[k]
                    d.pill(mid, y, chip_w(label), label, f, t, stroke=s, size=12.5, h=24)
                    y += 30
                if c.get("marked"):
                    d.pill(mid, y + 2, chip_w(MARK) + 4, MARK, ROSE_F, ROSE_T, stroke=ROSE_S, size=12.5, h=24)
            if i < len(cs) - 1:
                d.chevron(cx0 + CW + GX / 2, SPINE)
    if pid != STAGES[-1][0]:
        d.chevron(px + pw + PG / 2, SPINE)

d.save(sys.argv[1])
