# history-timeline.org — the web app

Next 16 app. `npm run dev` to work, `npm run build` and `npm run lint` before a release.

## Where things live

- `src/app/page.tsx` renders `<Lab />`. `src/app/layout.tsx` loads the CSS in order:
  tokens → shell → app (which imports selcard) → topbar → globals.
- `src/components/Lab.tsx` is the shell. It mounts every view's DOM once, owns which
  view is showing (`GROUPS`, `?v=`, localStorage, keys 1/2/3, T for appearance), the
  top bar and search field, the floating panels, the selection card and the bottom
  time rail, and wires them to the renderers. `TopMenu.tsx` is the dropdown,
  `Onboarding.tsx` the welcome and per-view notes.
- `src/render/` has one file per view, drawn on canvas outside React:
  - Timeline: `timeline.ts` (lanes from `layers.ts`, `layerpanel.ts`, `pocket.ts`), bottom bar `timerail.ts`
  - Map: `map.ts` (+ `maplayers.ts`, `mapnav.ts`, `frame.ts`), People `population.ts`,
    Horizon `horizon.ts`, Deep time `globe.ts` + `globe/`
  - Flow: `flow.ts`; Beliefs and Ideologies `braid.ts`
  - Hidden from the switcher: Connections `connections.ts`, Cube `cube.ts` + `cube3d/`,
    Concepts `gallery.ts`, Vertical `vertical.ts`
  - Shared by all: `shared.ts` (data store, year formatters `fmtYear`/`fmtRange`, `esc`,
    tokens), `selcard.ts` (the card), `search.ts`, `subject.ts`, `relations.ts`, `gesture.ts`
- `src/styles/`: `tokens.css` owns every colour; `shell.css` the chrome; `app.css`,
  `selcard.css`, `topbar.css` and per-view sheets the rest. `src/data/events.ts` is the
  event corpus.

## Data: `npm run data`

Writes the JSON the app fetches from `public/data/` (all committed):
- `build-data.mjs`: `../prototypes/worlds.js` and `datasets.js` → `worlds.json`,
  `datasets.json`; `../data/relations/` → `relations.json`; `../data/lanes.json` → `lanes.json`.
- `build-cube-data.mjs`: `worlds.js` → `world-block.json` (simplified rings for the cube).
- `build-polities.mjs`: `../data/polities-*.json` + `world-block.json` → `polities.json`,
  `map-polities.json`.

`build-thumbs.mjs` (`thumbs.json`) and `build-paleo.mjs` (`paleo/`) are run by hand.

## The comment rule

A comment says why the code is this way now, in 3 lines or fewer. Owner quotes, rounds,
audit IDs and "it used to…" go in the commit message and in `../DECISIONS.md`.
