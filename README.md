# Requirements Board

A local board for reading, editing and arranging a requirements catalogue that lives as Markdown
files in git. You and Claude Code edit the same files: you work on the board, the agent skills turn
meeting notes and decisions into requirements, and git keeps the history.

![The board in Mapped mode: an epic, its features and stories across Now and Later swimlanes](docs/images/board.png)

The board is a dev tool. It never ships with the app the catalogue describes, and it isn't deployed:
its dev server is its file API. To show the catalogue to people outside the team, you can export a
read-only [snapshot](#share-a-read-only-snapshot).

## What it does

- **A story map of the catalogue.** Epics, features and stories on a pannable canvas. In **Mapped**
  mode you drag cards between features and swimlanes and the board rewrites their files. **Freeform**
  mode lets you arrange cards however you like.
- **Full-detail card sheets.** Click a card to read and edit the whole requirement: description,
  acceptance criteria, status, screenshots, sources and linked artifacts. A save changes only the
  lines it touched, and edits an agent makes at the same time are merged, not overwritten.
- **Artifacts.** Diagrams (SVG, images, mermaid), transcripts, Markdown and PDFs sit beside the
  requirements. Cards can point at a spot inside one. Stepped diagrams play through one step at a time.
- **Outstanding items.** Open questions and requirements with no known source, with the cards each
  one affects.
- **Outline and Diff review.** The whole catalogue as a tree, and a review of what changed between
  any two git states, word by word.
- **Card history.** A timeline for every card, built from the board's own journal and from git.
- **Live updates.** When an agent edits a file, the change appears on the board straight away.

| Card sheet | Stepped diagram | Outline |
| --- | --- | --- |
| ![A card's sheet docked beside the board](docs/images/card-sheet.png) | ![The requirements loop diagram with its steps listed](docs/images/artifact.png) | ![The catalogue as a collapsible tree with statuses](docs/images/outline.png) |

## Quick start

You need Node 22.18 or later.

```sh
npm install
npm run dev        # http://localhost:5180
```

The board opens on an example catalogue whose cards explain how the board works. Read them, then
delete them and start your own. `START-HERE.html` and the board's About page (the ⓘ in the masthead)
walk a new user through the whole loop. Settings (the cog) sets the project name, accent colour,
components, statuses and writing voice.

## How the kit is laid out

| Folder | What it holds |
| --- | --- |
| `src/`, `server/`, `shared/`, `scripts/` | The app. It's generic, and reads each project's vocabulary from `requirements/board.config.json`. |
| `requirements/` | The project's catalogue, the only project data: stories, questions, notes, change logs, artifacts, screenshots. [`requirements/SCHEMA.md`](requirements/SCHEMA.md) defines the file format. |
| `agent/` | The Claude Code skills and workflows that maintain the catalogue. `npm run install-skills` installs them into the host repo's `.claude/`. |

## Working with Claude Code

The skills in `agent/skills/` read and write the same catalogue files the board does:

| Skill | What it does |
| --- | --- |
| `/update-requirements` | Files meeting transcripts, notes or decisions as evidence, then updates epics, features, stories and questions to match. |
| `/update-build-plan` | Re-grades changed requirements against the app and updates the phased build plan. |
| `/run-build-phase` | Builds one phase of that plan, start to finish, in a fresh session. |
| `/add-artifact` | Registers a diagram, transcript or document as an artifact and links requirements to it. |
| `/svg-diagram` | Draws an explainer diagram (optionally stepped) in the board's house style. |
| `/transcript-reconciler` | Merges several imperfect transcripts of one meeting into one speaker-attributed transcript. |
| `/consistency-review` | Checks the whole catalogue for drift against the latest decisions and proposes exact edits. |

Workflows in `agent/workflows/` link requirements to each other across the catalogue and run the
consistency review at scale.

## Common commands

```sh
npm run dev             # start the board (BOARD_PORT moves it from 5180)
npm run verify          # typecheck, unit tests, catalogue check, agent tool tests
npm run check           # validate the catalogue; exits 1 on errors
npm test                # Vitest unit tests
npm run test:e2e        # Playwright end-to-end tests on a fixture catalogue
npm run artifact:new    # register a file or mermaid diagram as an artifact (-- --help)
npm run capture         # screenshot your app from recipes and link the images to cards
npm run snapshot        # build a read-only copy to host (-- --out <folder>)
npm run install-skills  # install the skills and workflows into the repo's .claude/
```

The [technical reference](docs/REFERENCE.md) lists every command and environment variable.

## Share a read-only snapshot

`npm run snapshot -- --out <folder>` writes a static, read-only copy of the board that you can host
anywhere, such as GitHub Pages or Cloudflare Pages. Readers can't edit it, but they can answer
questions, comment and suggest edits, then send their responses back as a file for
`/update-requirements` to take in. The snapshot holds the whole catalogue, so put it behind a
sign-in unless it's meant to be public.

## Use it in another repo

[`ADOPTING.md`](ADOPTING.md) is the checklist, written for an agent to follow in the new repo: what
to copy, the catalogue skeleton, `board.config.json`, the skills' "This repo" blocks, root scripts
and checks.

## Further reading

- [`docs/REFERENCE.md`](docs/REFERENCE.md): how it works inside, including the file API, project
  config, screenshot capture, artifacts, linking and snapshots
- [`DESIGN.md`](DESIGN.md): the visual design rules (read before changing the UI)
- [`requirements/SCHEMA.md`](requirements/SCHEMA.md): the catalogue file format
- [`CHANGELOG.md`](CHANGELOG.md): what changed in each kit version

Built with Vite, React 18, TypeScript, Zustand and React Flow (`@xyflow/react`).
