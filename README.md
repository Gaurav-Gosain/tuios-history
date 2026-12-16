# tuios history

The source of [history.tuios.dev](https://history.tuios.dev): the story of [tuios](https://github.com/Gaurav-Gosain/tuios), a terminal window manager, from its first commit to today.

The page draws the history as a city in a terminal. Every block is one day of commits. The height of a block shows how many commits that day has. Scroll to move through time, or switch to explore mode to fly around, search and open any day, release or library.

## How it works

- `engine/` is a small Go program that draws the scene into a grid of character cells. Each cell has a glyph, a foreground colour and a background colour.
- The engine is compiled by [marmot](https://github.com/Gaurav-Gosain/marmot) to WebAssembly (`wasip1`). It exports a few functions that the page calls once per frame.
- `site/` is the page. It loads the engine, writes the camera and the data into shared memory, and draws the cells with WebGL2. Without WebGL2, a Canvas 2D renderer draws the same cells.
- `scripts/` builds the dataset in `data/` from the tuios git history, the GitHub API and the tuios.dev blog. `data/README.md` describes each file.

The first load is about 135 KB with gzip. The engine takes about 3 ms to draw a frame at 160x45 cells.

## Accessibility

- The full story is also plain text in the page, for screen readers and for browsers without JavaScript.
- Every control has a key. Press `?` to see the keys.
- With reduced motion, the page shows a still side view and jumps between chapters.

## Build

You need Go, [marmot](https://github.com/Gaurav-Gosain/marmot), [Bun](https://bun.sh), Node.js and Python 3.

Build the engine:

```sh
cd engine
marmot build -target wasip1/wasm -release -O z -s -o ../site/engine.wasm .
```

Build the site into `site/dist`:

```sh
node site/tools/build.mjs
```

Run it locally:

```sh
cd site/dist && python3 -m http.server 8080
```

Add `?stats` to the URL to see the frame rate and the engine time per frame.


## Deploy

A push to `main` that changes `site/` or `data/` runs `.github/workflows/deploy.yml`. It builds `site/dist` and deploys the Worker to history.tuios.dev. You can also start it from the Actions tab. The workflow needs the `CLOUDFLARE_API_TOKEN` secret.

The workflow does not build the engine. Build `site/engine.wasm` with marmot when `engine/` changes, and commit it.
## Rebuild the data

The scripts need the [GitHub CLI](https://cli.github.com) with a login, and a clone of tuios. Set `TUIOS_SRC` to the clone if it is not at `~/dev/tuios`.

```sh
scripts/run.sh            # use the cached GitHub data
scripts/run.sh --refresh  # fetch the GitHub data again
```

## License

MIT. See [LICENSE](LICENSE).
