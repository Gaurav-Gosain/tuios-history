# Design notes

## The idea in one line

The history of tuios is a city, drawn in a terminal. Every block is one day of
commits. You fly over it from the first commit to today.

## Why this shape

- **A contribution graph, in 3D.** Developers know the GitHub contribution
  graph: weeks left to right, days top to bottom. Here each square stands up as
  a block whose height is that day's commits. Nobody needs a legend.
- **The page is a terminal.** A small Go engine rasterizes the scene into a
  grid of character cells: a glyph, a foreground and a background colour per
  cell. Faces are filled with shade glyphs per direction, edges get a one-cell
  outline (the sticker look of the brand), the floor is a dotted grid, and
  release labels are floating windows with rounded box borders. It looks like
  tuios is drawing it.
- **Time is space.** Scrolling moves time. The city grows week by week as you
  scroll. The camera stands a little ahead of the newest week and looks back
  over the past, so the present is always big and close and the past trails to
  the horizon.
- **The page is a window manager.** The story, the explore panel and the
  detail panel are windows with titles in their borders. The status bar at the
  bottom is the tuios bar: chapters are workspaces (keys 1 to 9), a sparkline
  scrubber, and a clock that says which week you are in.

## What is in the world

| Thing | What it means |
| --- | --- |
| Block | one day; height = commits that day (square root scale) |
| Block colour | the chapter (era) the week belongs to |
| Floating window | an app release; majors always, patch releases when you zoom in |
| Island with a bridge | a library split out of tuios (vt, tml, loom, sketch, ...), placed at the week of its first tag |
| Coloured light | a person's first contribution, above the week it happened |
| Falling star | people starring the repo that week (one per star, capped) |
| Blinking yellow cursor | the head of history: the week you are in |

## Two depths on one page

1. **Story (default).** The hero shows the whole skyline and four numbers
   (commits, weeks, versions, people). "Start the story" rewinds the city to
   the first day, then each chapter from `story.json` appears in a window with
   Tilly, short plain sentences, four measured numbers, and "go deeper" for the
   expert note and links. Chapter one shows what a terminal window manager is,
   as a small text animation: one shell, split, tiled, one window floating.
2. **Explore.** Free camera (drag to orbit, scroll to zoom, WASD and arrows),
   search over every commit, release, library and person (`/`), charts of
   commits, stars, pull requests, people and lines per week, and a detail
   window for anything you click: a day, a week, a release, a library, a light.

"Try it in your browser" links to tuios.dev/learn from the top bar. The last
chapter ends on it.

## Accessibility and fallbacks

- The canvas is `aria-hidden`. The full story is real text in the page (a
  transcript of every chapter for screen readers and for no-JS), and the story
  window is a polite live region.
- Every control has a key. `?` lists them.
- `prefers-reduced-motion`: no flight, no rain, no blinking; the camera
  switches to a flat side view (an orthographic bar chart of the same city) and
  jumps between chapters.
- No WebGL2: a Canvas 2D renderer draws the same cells, only when the picture
  changes.
- Phone: larger cells, fewer stars, the story window becomes a bottom sheet,
  swipe moves time.
- Sound: none.

## Engine and build

- Go in `engine/`, compiled by **marmot** to `wasip1/wasm` with
  `//go:wasmexport` functions. JavaScript loads it with a 40-line WASI shim,
  writes data and the camera into shared buffers, calls `frame()`, and uploads
  two RGBA8UI cell textures to a WebGL2 shader that draws glyphs from an atlas
  built at load time (blocks and box lines are drawn by hand so they join).
- marmot can also build for `-target web`. This site uses `wasip1` with
  exports instead: it keeps the wasm small, the page owns the loop and the DOM,
  and the engine stays a pure function of its buffers.

## Numbers

| Item | Gzip |
| --- | --- |
| engine.wasm (marmot -release -O z) | 76 KB |
| core data (weeks, releases, chapters) | 18 KB |
| script, CSS and HTML | 23 KB |
| font subset (JetBrains Mono) | 13 KB |
| SVG (Tilly, wordmark) | 2.5 KB |
| **First load** | **about 133 KB** |
| features, people and posts (loaded on first use) | 31 KB |
| commit search index (loaded on first search or click) | 256 KB |

Engine frame time is about 3 to 3.5 ms at 160x45 to 180x56 cells, measured in
headless Chromium on the software GL path (SwiftShader).
