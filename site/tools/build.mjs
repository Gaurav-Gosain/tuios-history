// Builds site/dist: one minified script, inlined CSS, the story as static
// text in the page, and the engine, data, font and images with content
// hashes in their names. Run from the repo root: node site/tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const site = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(site, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'd'), { recursive: true });

const hashed = new Map();
function emit(rel, buf) {
  const h = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
  const ext = path.extname(rel);
  const out = rel.slice(0, -ext.length) + '.' + h + ext;
  fs.mkdirSync(path.dirname(path.join(dist, out)), { recursive: true });
  fs.writeFileSync(path.join(dist, out), buf);
  hashed.set(rel, out);
  return out;
}
for (const rel of ['engine.wasm', 'd/core.json', 'd/more.json', 'd/commits.json', 'img/tilly3d/tilly.bin', 'fonts/jbm.woff2', 'img/tilly.svg', 'img/wordmark.svg']) emit(rel, fs.readFileSync(path.join(site, rel)));
// the internals map ships only once the real dataset exists
if (fs.existsSync(path.join(site, '..', 'data', 'internals.json'))) emit('d/internals.json', fs.readFileSync(path.join(site, 'd/internals.json')));
for (const rel of ['d/protocols.json', 'd/speed.json']) if (fs.existsSync(path.join(site, rel))) emit(rel, fs.readFileSync(path.join(site, rel)));
const deepD = path.join(site, 'd/deep');
if (fs.existsSync(deepD)) for (const f of fs.readdirSync(deepD)) emit('d/deep/' + f, fs.readFileSync(path.join(deepD, f)));

// bundle the script, then point its asset URLs at the hashed files
execFileSync('bun', ['build', path.join(site, 'src/app.js'), '--minify', '--target=browser', '--outfile', path.join(dist, 'app.tmp.js')], { stdio: 'inherit' });
let js = fs.readFileSync(path.join(dist, 'app.tmp.js'), 'utf8');
fs.rmSync(path.join(dist, 'app.tmp.js'));
for (const [rel, out] of hashed) js = js.split(JSON.stringify(rel)).join(JSON.stringify(out)).split("'" + rel + "'").join("'" + out + "'");
// deep pages load by system id, so the page gets a map to their hashed names
const deepMap = Object.fromEntries([...hashed].filter(([r]) => r.startsWith('d/deep/')).map(([r, o]) => [path.basename(r, '.json'), o]));
if (Object.keys(deepMap).length) js = 'self.__deep=' + JSON.stringify(deepMap) + ';' + js;
const jsOut = emit('app.js', Buffer.from(js));

let css = fs.readFileSync(path.join(site, 'src/style.css'), 'utf8');
css = css.replace('../fonts/jbm.woff2', hashed.get('fonts/jbm.woff2'));
css = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>])\s*/g, '$1').replace(/;}/g, '}').trim();

const { transcriptHTML } = await import(path.join(site, 'src/transcript.js'));
const core = JSON.parse(fs.readFileSync(path.join(site, 'd/core.json'), 'utf8'));
let html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
html = html.replace('<link rel="stylesheet" href="src/style.css">', '<style>' + css + '</style>')
  .replace('<script type="module" src="src/app.js"></script>', '<script type="module" src="' + jsOut + '"></script>')
  .replace('<!--TRANSCRIPT-->', transcriptHTML(core));
for (const [rel, out] of hashed) html = html.split('"' + rel + '"').join('"' + out + '"');
html = html.replace(/>\s+</g, '><');
fs.writeFileSync(path.join(dist, 'index.html'), html);
fs.writeFileSync(path.join(dist, '_headers'), [
  '/*', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: strict-origin-when-cross-origin',
  '/*.wasm', '  Cache-Control: public, max-age=31536000, immutable',
  '/d/*', '  Cache-Control: public, max-age=31536000, immutable',
  '/fonts/*', '  Cache-Control: public, max-age=31536000, immutable',
  '/img/*', '  Cache-Control: public, max-age=31536000, immutable',
  '/app.*', '  Cache-Control: public, max-age=31536000, immutable', ''].join('\n'));

let total = 0;
for (const f of fs.readdirSync(dist, { recursive: true })) {
  const p = path.join(dist, f); if (fs.statSync(p).isDirectory() || f === '_headers') continue;
  const gz = execFileSync('gzip', ['-9c', p]).length;
  if (!/commits|more|internals|protocols|speed|deep|tilly\.[0-9a-f]+\.bin/.test(f)) total += gz;
  console.log(String(fs.statSync(p).size).padStart(8), String(gz).padStart(8), f);
}
console.log('first load, gzip:', total);
