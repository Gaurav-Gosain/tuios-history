import { loadEngine } from './engine.js';
import { buildAtlas, createGL } from './gl.js';
import { createC2D } from './c2d.js';
import { createUI } from './ui.js';
import { encode } from './glyphs.js';
import { createBoard } from './board.js';
import { createCatalog } from './catalog.js';

const PAL = ['11111b', '181825', '1e1e2e', '313244', '45475a', '6c7086', 'cdd6f4', 'a6adc8', 'cba6f7', '89b4fa', '74c7ec', '94e2d5', 'a6e3a1', 'f9e2af', 'fab387', 'f5c2e7', 'f38ba8', 'b4befe', '89dceb'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// modes that are plain HTML pages: the 3D loop sleeps while one is open
const PAGE_MODES = new Set(['internals', 'protocols', 'speed']);
export const WG = 1.3; // world units per week, as weekGap in engine/scene.go
// Tilly's line and mood (0 plain, 1 happy, 2 sleepy, 3 surprised) per chapter id.
const TILLY = {
  'day-one': ['hello, world.', 0], 'launch-week': ['people found us!', 3], colour: ['ooh, colours.', 1], sessions: ['close it. it stays.', 1],
  pause: ['shh... still here.', 2], rebuild: ['back, with agents.', 3], agents: ['so many agents!', 1], desktop: ['a window of my own.', 1], wire: ['new wire. new phone.', 3],
};
const C = { tx: 0, ty: 1, tz: 2, yaw: 3, pitch: 4, dist: 5, fov: 6, ortho: 7, asp: 8, time: 9, focus: 10, rain: 11, quality: 12, hover: 13, reveal: 14, sel: 15, lights: 16, density: 17, shiftX: 18, rainFrom: 19, shiftY: 20, bubOff: 21, bubLen: 22, occN: 23, occ: 24, tillyX: 40, tillyMood: 41, tillyWalk: 42, tillyFace: 43, moments: 44 };

const params = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || params.has('calm');
const canvas = document.getElementById('world');

const S = {
  mode: 'story', time: -1, timeGoal: -1, playing: false, playSpeed: 1.6,
  cam: { x: 0, y: 1, z: 0, yaw: -0.55, pitch: 0.36, dist: 18 },
  goal: { x: 0, y: 1, z: 0, yaw: -0.55, pitch: 0.36, dist: 18 },
  reveal: 0.5, hover: 0, selected: 0, t: 0, frameMs: 0, ortho: reduced, dirty: true, tillyX: 0, tillyFace: 1,
};

async function main() {
  const t0 = performance.now();
  const [eng, core] = await Promise.all([loadEngine('engine.wasm'), fetch('d/core.json').then(r => r.json())]);
  const e = eng.e, W = core.W, wk = core.weeks;
  eng.u32(6, 32).set(PAL.map(h => parseInt(h, 16)));
  eng.f32(1, W * 7).set(wk.days);
  const meta = eng.f32(2, W * 8);
  const chapterOf = (w) => { let k = 0; core.chapters.forEach((c, i) => { if (w >= c.w0) k = i; }); return k; };
  for (let i = 0; i < W; i++) meta.set([chapterOf(i), wk.stars[i], wk.newPeople[i].length, wk.prs[i]], i * 8);
  let so = 0;
  // get the view each time: memory can grow and detach an old one
  const str = (s) => { const b = encode(s); eng.u8(5, 32768).set(b, so); const o = so; so += b.length; return [o, b.length]; };

  // panes: app releases, one island per library, star milestones
  const panes = [];
  for (const r of core.releases) {
    if (r.kind === 'lib') continue;
    panes.push({ ...r, pkind: /^v\d+\.\d+\.0$/.test(r.tag) || r.tag === 'v0.0.1' ? 0 : 1, label: r.tag });
  }
  const libs = new Map();
  for (const r of core.releases) if (r.kind === 'lib') { const k = r.lib || r.tag.split('/')[0]; if (!libs.has(k)) libs.set(k, { lib: k, week: r.week, tags: [] }); libs.get(k).tags.push(r); }
  for (const l of libs.values()) panes.push({ ...l, pkind: 2, label: l.lib.replace(/^tuios\.dev\//, ''), tag: l.lib });
  for (const f of core.firsts || []) if (f.k === 'stars' && /^[\d,]+ stars$/.test(f.t)) panes.push({ ...f, pkind: 3, week: f.w, label: '✦ ' + f.t, tag: f.t });
  const rel = eng.f32(3, panes.length * 4);
  panes.forEach((p, i) => { const [o, l] = str(p.label); rel.set([p.week, o, l, p.pkind], i * 4); });
  const labs = [];
  wk.week.forEach((w, i) => { const d = new Date(w + 'T00:00:00Z'); const p = i ? new Date(wk.week[i - 1] + 'T00:00:00Z') : null;
    if (!p || p.getUTCMonth() !== d.getUTCMonth()) labs.push([i, MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear()]); });
  const lab = eng.f32(4, labs.length * 4);
  labs.forEach(([w, s], i) => { const [o, l] = str(s); lab.set([w, o, l, 0], i * 4); });
  const bubbles = core.chapters.map(c => str((TILLY[c.id] || ['', 0])[0]));
  e.setCounts(W, panes.length, labs.length);

  // renderer
  let R = params.has('nogl') ? null : createGL(canvas);
  const gl2 = !!R;
  if (!R) { R = createC2D(canvas); document.body.classList.add('nogl'); }
  let cols = 0, rows = 0, cw = 0, ch = 0, dpr = 1;
  const small = () => innerWidth < 760;
  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, gl2 ? 2 : 1);
    ch = Math.round((small() ? 13 : 16) * dpr); cw = Math.round(ch * 0.5);
    cols = Math.ceil(innerWidth * dpr / cw); rows = Math.ceil(innerHeight * dpr / ch);
    e.resize(cols, rows);
    R.resize(cols, rows, cols * cw, rows * ch);
    canvas.style.width = (cols * cw / dpr) + 'px'; canvas.style.height = (rows * ch / dpr) + 'px';
    const font = '500 ' + Math.round(ch * 0.78) + 'px "JetBrains Mono", ui-monospace, monospace';
    R.setAtlas(gl2 ? buildAtlas(cw, ch, font) : null, cw, ch, font);
    S.dirty = true;
  }
  await Promise.race([document.fonts.load('500 16px "JetBrains Mono"'), new Promise(r => setTimeout(r, 400))]).catch(() => {});
  layout();
  addEventListener('resize', layout);

  const chapterAt = (w) => chapterOf(Math.floor(Math.max(0, w)));
  function setTime(w, snap) { S.timeGoal = Math.max(-1, Math.min(W - 0.001, w)); if (snap || reduced) S.time = S.timeGoal; S.dirty = true; }
  function goChapter(i) { const c = core.chapters[Math.max(0, Math.min(core.chapters.length - 1, i))]; setTime(c.w0 + 0.5); }
  function setMode(m) {
    if (S.mode !== m) { if (S.mode === 'internals') board.close(); else cats[S.mode]?.close(); }
    if (m === 'internals') board.open();
    else cats[m]?.open();
    S.mode = m;
    if (S.asleep && !PAGE_MODES.has(m)) { S.asleep = false; last = performance.now(); requestAnimationFrame(tick); } document.body.className = m + (gl2 ? '' : ' nogl'); S.selected = 0; S.dirty = true;
    if (m === 'explore') Object.assign(S.goal, reduced ? { x: W / 2 * WG, y: 4, z: 0, dist: 60, yaw: 0, pitch: 0.02 } : { x: (W - 14) * WG, y: 2, z: -2, dist: 50, yaw: -0.8, pitch: 0.36 });
    ui.mode(m);
  }
  function pickAt(px, py) {
    const c = Math.floor(px * dpr / cw), r = Math.floor(py * dpr / ch);
    if (c < 0 || r < 0 || c >= cols || r >= rows) return 0;
    return eng.i32(9, cols * rows)[r * cols + c];
  }
  // the labels the engine folded into pane id this frame ("+N more")
  function foldedInto(id) { const f = eng.i32(10, panes.length); const out = []; for (let i = 0; i < panes.length; i++) if (f[i] === id) out.push(panes[i]); return out; }
  S.reduced = reduced;
  // the internals mode stays behind ?internals until its dataset is final
  S.inside = params.has('internals') || params.get('mode') === 'internals' || location.hash.startsWith('#internals');
  document.getElementById('m-inside').hidden = false;
  // the 3D Tilly mesh, loaded after the first frame; the sprite stays for
  // reduced motion and until the mesh arrives
  let tilly3d = false;
  if (!reduced && !params.has('flat')) fetch('img/tilly3d/tilly.bin').then(r => r.ok ? r.arrayBuffer() : null).then(ab => {
    if (!ab || ab.byteLength > 96 * 1024) return;
    eng.u8(14, ab.byteLength).set(new Uint8Array(ab));
    tilly3d = e.setTillyMesh(ab.byteLength) > 0; S.dirty = true;
  }).catch(() => {});
  const board = createBoard({ eng, e, str, S, $: (id) => document.getElementById(id) });
  const cats = Object.fromEntries(['protocols', 'speed'].map(k => [k, createCatalog({ kind: k, S, $: (id) => document.getElementById(id) })]));
  const ui = createUI({ S, core, panes, libs, reduced, W, WG, pickAt, setMode, goChapter, setTime, chapterAt, foldedInto, board, cats });

  // story camera: a little ahead of the current week, looking back
  function storyGoal() {
    if (S.timeGoal < 0) {
      Object.assign(S.goal, small() ? { x: (W - 10) * WG, y: 2, z: 0, yaw: -1.0, pitch: 0.4, dist: 62 }
        : { x: (W - 14) * WG, y: 2, z: -1, yaw: -1.02 + Math.sin(S.t * 0.07) * 0.08, pitch: 0.34, dist: 50 });
      return;
    }
    const w = Math.max(0, S.time), k = chapterAt(w);
    if (S.ortho) { Object.assign(S.goal, { x: Math.max(w - 10, 16) * WG, y: 6, z: 0, yaw: 0, pitch: 0, dist: 34 }); return; }
    const swing = [-1.1, -0.95, -1.2, -1.0, -0.9, -1.15, -1.05, -1.25, -0.95][k % 9];
    let busy = 1; for (let j = Math.max(0, Math.floor(w) - 3) * 7; j < Math.floor(w + 1) * 7; j++) busy = Math.max(busy, wk.days[j] || 0);
    busy = Math.sqrt(busy);
    Object.assign(S.goal, { x: (w - 1) * WG, y: 0.6 + busy * 0.28, z: 0.5, yaw: swing + Math.sin(w * 0.12) * 0.05, pitch: 0.24 + Math.min(0.12, busy * 0.007), dist: 17 + busy * 0.75 });
  }

  // DOM panels the labels must stay out of, in cells
  let occ = [], occAt = 0;
  function measurePanels(now) {
    if (now - occAt < 200) return; occAt = now;
    occ = [];
    for (const id of ['story', 'explore', 'detail', 'hero', 'top', 'inside']) {
      const el = document.getElementById(id); if (!el || el.hidden) continue;
      const r = el.getBoundingClientRect(); if (!r.width) continue;
      occ.push([Math.floor(r.left * dpr / cw) - 1, Math.floor(r.top * dpr / ch) - 1, Math.ceil(r.right * dpr / cw), Math.ceil(r.bottom * dpr / ch)]);
    }
  }

  // settle snaps every animation to its goal (used for still frames)
  const settle = () => { S.time = S.timeGoal; if (S.mode === 'story') storyGoal(); Object.assign(S.cam, S.goal); S.reveal = S.mode === 'explore' || S.timeGoal < 0 ? W + 2 : S.time + 1; S.tillyX = Math.max(0, S.time) + 0.3; S.dirty = true; };
  window.__hist = { S, core, panes, board, cats, setMode, goChapter, setTime, ui, eng, settle, get grid() { return { cols, rows, cw, ch, dpr }; } };
  if (params.has('mode')) setMode(params.get('mode'));
  else if (S.inside) setMode('internals'); // the link opens the board itself
  else if (/^#(protocols|speed)\b/.test(location.hash)) setMode(location.hash.slice(1).split('/')[0]);
  if (params.has('ch')) goChapter(+params.get('ch'));
  if (params.has('w')) setTime(+params.get('w'), true);
  if (S.mode === 'story') { storyGoal(); Object.assign(S.cam, S.goal); S.tillyX = Math.max(0, S.time); }
  ui.update(true);

  let last = performance.now(), n = 0, fAcc = 0, acc = 0;
  const stats = params.has('stats') ? Object.assign(document.body.appendChild(document.createElement('div')), { id: 'stats' }) : null;
  function tick(now) {
    // the internals page is plain HTML: the 3D loop sleeps until another mode wakes it
    if (PAGE_MODES.has(S.mode)) { S.asleep = true; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!reduced) S.t += dt;
    if (S.playing) { S.timeGoal = Math.min(W - 0.001, S.timeGoal + dt * S.playSpeed); if (S.timeGoal >= W - 0.01) S.playing = false; }
    S.time += (S.timeGoal - S.time) * (reduced ? 1 : 1 - Math.exp(-dt * 4));
    if (S.mode === 'story') storyGoal();
    const k = reduced ? 1 : 1 - Math.exp(-dt * 2.6);
    let moving = false;
    for (const key of ['x', 'y', 'z', 'yaw', 'pitch', 'dist']) { const d = S.goal[key] - S.cam[key]; if (Math.abs(d) > 1e-4) moving = true; S.cam[key] += d * k; }
    const rg = S.mode === 'explore' || S.timeGoal < 0 ? W + 2 : S.time + 1;
    if (Math.abs(rg - S.reveal) > 1e-3) moving = true;
    S.reveal += (rg - S.reveal) * (reduced ? 1 : 1 - Math.exp(-dt * (rg < S.reveal ? 2.2 : 3)));
    // Tilly walks toward the current week
    const tg = Math.max(0, S.time) + 0.3, dx = tg - S.tillyX;
    const walking = Math.abs(dx) > 0.05;
    if (walking) { S.tillyFace = dx > 0 ? 1 : -1; S.tillyX += Math.sign(dx) * Math.min(Math.abs(dx), dt * Math.max(2, Math.abs(dx) * 3)); }
    if (reduced) S.tillyX = tg;
    measurePanels(now);
    if (gl2 || moving || S.dirty || now - acc > 120) {
      acc = now;
      const cb = eng.f32(0, 64), c = S.cam;
      const story = S.mode === 'story', hero = story && S.timeGoal < 0;
      cb[C.tx] = c.x; cb[C.ty] = c.y; cb[C.tz] = c.z; cb[C.yaw] = c.yaw; cb[C.pitch] = c.pitch; cb[C.dist] = c.dist;
      cb[C.fov] = small() ? 0.85 : 0.7; cb[C.ortho] = S.ortho ? 1 : 0; cb[C.asp] = ch / cw; cb[C.time] = S.t;
      cb[C.focus] = story && !hero ? Math.max(-1, S.time) : -2;
      cb[C.rain] = reduced ? 0 : small() ? 0.4 : story ? 1 : 0.5; cb[C.rainFrom] = story && !hero ? S.time - 5 : W - 6;
      cb[C.quality] = small() ? 0 : 1; cb[C.hover] = S.hover; cb[C.reveal] = S.reveal; cb[C.sel] = S.selected;
      cb[C.lights] = reduced ? 0 : 1; cb[C.density] = !story && S.cam.dist < 30 ? 2 : 1; cb[C.moments] = 1;
      cb[45] = 0;
      const sxg = small() ? 0 : !story ? 0 : hero ? 0.36 : Math.min(0.45, 520 / innerWidth);
      const syg = !small() ? 0 : hero ? -0.42 : story ? 0.62 : 0.4;
      S.shiftX = (S.shiftX ?? sxg) + (sxg - (S.shiftX ?? sxg)) * k; S.shiftY = (S.shiftY ?? syg) + (syg - (S.shiftY ?? syg)) * k;
      cb[C.shiftX] = S.shiftX; cb[C.shiftY] = S.shiftY;
      const chi = chapterAt(S.time);
      const showTilly = story && !hero && !S.ortho;
      cb[C.tillyX] = showTilly ? S.tillyX : -1;
      cb[C.tillyMood] = (TILLY[core.chapters[chi].id] || ['', 0])[1]; cb[C.tillyWalk] = walking && !reduced ? 1 : 0; cb[C.tillyFace] = S.tillyFace;
      // she turns toward the way she walks, and back to the camera at rest
      const faceCam = tilly3d ? 0 : -S.cam.yaw, yg = walking ? S.tillyFace * (tilly3d ? 0.12 : Math.PI / 2 * 0.4) + faceCam * 0.6 : faceCam;
      S.tillyYaw = (S.tillyYaw ?? yg) + (yg - (S.tillyYaw ?? yg)) * Math.min(1, dt * 6);
      cb[51] = tilly3d && !S.ortho ? 1 : 0; cb[52] = S.tillyYaw; cb[53] = Math.max(8, Math.min(14, Math.round(rows * 0.24), Math.round(cols * 0.2))); cb[54] = ch / (2 * cw);
      const bub = showTilly && !walking ? bubbles[chi] : [0, 0]; cb[C.bubOff] = bub[0]; cb[C.bubLen] = bub[1];
      cb[C.occN] = Math.min(4, occ.length); occ.slice(0, 4).forEach((o, i) => cb.set(o, C.occ + i * 4));
      const a = performance.now();
      const cells = e.frame(S.t);
      const b = performance.now();
      R.draw(eng.u8(7, cells * 4), eng.u8(8, cells * 4));
      fAcc += b - a; if (++n === 60) { S.frameMs = fAcc / 60; S.fps = 60000 / (now - (S.fpsAt || now - 1000)); S.fpsAt = now; fAcc = 0; n = 0; if (stats) stats.textContent = S.fps.toFixed(0) + ' fps · engine ' + S.frameMs.toFixed(2) + ' ms · ' + cols + 'x' + rows + ' cells'; }
      S.dirty = false;
    }
    ui.update();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  S.startMs = performance.now() - t0;
  document.documentElement.dataset.ready = '1';
}
// When the tab comes back into view, look once for a newer deploy: a HEAD for
// the page ETag, and only when it changed, the page itself, to see whether it
// still loads this script. No polling while the tab is hidden.
function watchDeploy() {
  const me = [...document.scripts].map(s => s.getAttribute('src')).find(s => s && /app\.[0-9a-f]+\.js$/.test(s));
  if (!me) return; // the dev server has no hashed bundle
  let seen = null, last = 0, shown = false;
  async function check() {
    if (shown || document.visibilityState !== 'visible' || Date.now() - last < 60000) return;
    last = Date.now();
    try {
      const head = await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' });
      const tag = head.headers.get('etag') || head.headers.get('last-modified');
      if (tag && tag === seen) return;
      seen = tag;
      const page = await (await fetch(location.pathname, { cache: 'no-store' })).text();
      if (page.includes(me)) return;
      shown = true;
      const note = document.createElement('div');
      note.id = 'newver';
      note.innerHTML = 'A new version of this page is available. <button type="button">reload</button>';
      note.querySelector('button').onclick = () => location.reload();
      document.body.appendChild(note);
    } catch {}
  }
  document.addEventListener('visibilitychange', check);
  addEventListener('focus', check);
}
watchDeploy();
main().catch(err => { console.error(err); document.body.dataset.error = String(err && err.stack || err); document.body.classList.add('failed'); });
