import { transcriptHTML } from './transcript.js';
// DOM side of the page: the story pane, the explore pane, the detail pane,
// the status bar and all input. The world canvas is only a picture.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const md = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const fmt = (n) => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : n.toLocaleString('en-US');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dstr = (iso) => { const d = new Date(iso + (iso.length === 10 ? 'T00:00:00Z' : '')); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
const BRAILLE = (h) => String.fromCharCode(0x2800 + [0, 0x40, 0x44, 0x46, 0x47][h] + ([0, 0x80, 0xA0, 0xB0, 0xB8][h]));
const GH = 'https://github.com/Gaurav-Gosain/tuios';

export function createUI(ctx) {
  const { S, core, panes, libs, reduced, W, WG } = ctx;
  const wk = core.weeks, chapters = core.chapters;
  const cum = (arr) => { let s = 0; return arr.map(v => (s += v)); };
  const cumCommits = cum(wk.commits), cumPrs = cum(wk.prs);
  let lastChapter = -1, lastWeek = -1;

  // chapter tabs
  $('tabs').innerHTML = chapters.map((c, i) => '<li><button data-i="' + i + '" title="' + esc(c.title) + '"><span class="n">' + (i + 1) + '</span><span class="l">' + esc(short(c.id.replace(/-/g, ' '))) + '</span></button></li>').join('');
  $('tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) { if (S.mode !== 'story') ctx.setMode('story'); ctx.goChapter(+b.dataset.i); } });
  function short(t) { return t.toLowerCase(); }

  // scrubber: a braille sparkline of commits per week
  const maxC = Math.max(...wk.commits);
  function scrubLine(n) { let s = ''; for (let i = 0; i < n; i++) { const w = Math.floor(i * W / n); const v = wk.commits[w] / maxC; s += v <= 0 ? ' ' : '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor(Math.sqrt(v) * 7.99))]; } return s; }
  function drawScrub() {
    const el = $('scrub'); const n = Math.max(10, Math.floor(el.clientWidth / 7.2));
    const line = scrubLine(n);
    el.innerHTML = esc(line) + '<div class="fill">' + esc(line) + '</div><div class="head"></div>';
  }
  drawScrub(); addEventListener('resize', drawScrub);
  const scrubTo = (ev) => { const r = $('scrub').getBoundingClientRect(); if (S.mode !== 'story') ctx.setMode('story'); ctx.setTime((ev.clientX - r.left) / r.width * W); };
  $('scrub').addEventListener('pointerdown', (ev) => { scrubTo(ev); const mv = (e2) => scrubTo(e2); addEventListener('pointermove', mv); addEventListener('pointerup', () => removeEventListener('pointermove', mv), { once: true }); });

  // the transcript: every chapter as plain text for screen readers and no-JS
  const tr = $('transcript');
  if (!tr.querySelector('section')) tr.insertAdjacentHTML('beforeend', transcriptHTML(core));

  // story pane
  function renderChapter(i) {
    const c = chapters[i];
    $('story-num').textContent = (i + 1) + '/' + chapters.length;
    $('story-title').textContent = c.title;
    $('story-dates').textContent = dstr(c.from) + ' – ' + (c.to ? dstr(c.to) : 'today');
    $('story-text').innerHTML = c.plain.map(p => '<p>' + md(p) + '</p>').join('');
    const st = c.stats || {};
    $('story-stats').innerHTML = [['commits', st.commits], ['stars', '+' + fmt(st.stars_gained || 0)], ['releases', (st.releases || []).length], ['people', st.contributors]]
      .map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + (typeof v === 'number' ? fmt(v) : esc(v ?? '0')) + '</dd></div>').join('');
    const ms = (core.firsts || []).filter(f => f.w >= c.w0 && f.w <= c.w1 && f.k !== 'commits');
    $('story-moments').innerHTML = ms.length ? '<p class="muted">firsts in this chapter</p><ul>' + ms.slice(0, 8).map(f => '<li><button class="link" data-w="' + f.w + '">' + esc(f.t) + '</button> <span class="muted">' + dstr(f.d) + '</span></li>').join('') + (ms.length > 8 ? '<li class="muted">and ' + (ms.length - 8) + ' more in explore</li>' : '') + '</ul>' : '';
    $('story-deep-text').innerHTML = '<p>' + md(c.deep || '') + '</p>';
    $('story-refs').innerHTML = (c.refs || []).map(r => '<li><a href="' + esc(r.url) + '">' + esc(r.label) + '</a></li>').join('');
    $('story').querySelector('.in').scrollTop = 0;
    $('prev').disabled = i === 0; $('next').disabled = i === chapters.length - 1;
    $('next').textContent = i === chapters.length - 1 ? 'the end' : 'next →';
    $('demo').hidden = c.id !== 'day-one';
    [...$('tabs').querySelectorAll('button')].forEach((b, j) => b.toggleAttribute('aria-current', j === i) || (j === i && b.setAttribute('aria-current', 'step')));
    [...$('tabs').querySelectorAll('button')].forEach((b, j) => { if (j === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
  }
  $('story-moments').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-w]'); if (b) ctx.setTime(+b.dataset.w + 0.5); });
  $('prev').onclick = () => (ctx.chapterAt(S.timeGoal) === 0 ? ctx.setTime(-1) : ctx.goChapter(ctx.chapterAt(S.timeGoal) - 1));
  $('next').onclick = () => ctx.goChapter(ctx.chapterAt(S.timeGoal) + 1);

  // a tiny window manager, shown as text: what tuios does, in four frames
  // each frame: windows as [x, y, w, h, title, lines]
  const demoFrames = [
    [[0, 0, 36, 6, 'shell', ['$ _']]],
    [[0, 0, 18, 6, 'shell', ['$ make', 'ok', '$ _']], [18, 0, 18, 6, 'editor', ['main.go', 'func main() {', '  ...', '}']]],
    [[0, 0, 18, 3, 'shell', ['$ _']], [0, 3, 18, 3, 'logs', ['ready']], [18, 0, 18, 6, 'editor', ['main.go', 'func main() {', '  ...', '}']]],
    [[0, 0, 18, 3, 'shell', ['$ _']], [0, 3, 18, 3, 'logs', ['ready']], [18, 0, 18, 6, 'editor', ['main.go', 'func main() {', '  ...', '}']], [16, 2, 18, 4, 'agent', ['thinking...', 'edited 3 files']]],
  ].map(drawWins);
  function drawWins(wins) {
    const W2 = 36, H2 = 6, g = Array.from({ length: H2 }, () => Array(W2).fill(' '));
    for (const [x, y, w, h, t, lines] of wins) {
      for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) g[r][c] = ' ';
      for (let c = x + 1; c < x + w - 1; c++) { g[y][c] = '─'; g[y + h - 1][c] = '─'; }
      for (let r = y + 1; r < y + h - 1; r++) { g[r][x] = '│'; g[r][x + w - 1] = '│'; }
      g[y][x] = '╭'; g[y][x + w - 1] = '╮'; g[y + h - 1][x] = '╰'; g[y + h - 1][x + w - 1] = '╯';
      const tt = ' ' + t + ' '; for (let i = 0; i < tt.length && x + 2 + i < x + w - 1; i++) g[y][x + 2 + i] = tt[i];
      lines.slice(0, h - 2).forEach((s, li) => { for (let i = 0; i < s.length && x + 2 + i < x + w - 1; i++) g[y + 1 + li][x + 2 + i] = s[i]; });
    }
    return g.map(r => r.join(''));
  }
  const demoCaps = ['one terminal, one shell', 'split it into windows', 'tile them side by side', 'float one on top, keep working'];
  let demoI = 2;
  function drawDemo() { $('demo').textContent = demoFrames[demoI].join('\n') + '\n  ' + demoCaps[demoI]; }
  drawDemo();
  if (!reduced) setInterval(() => { if (!$('demo').hidden) { demoI = (demoI + 1) % demoFrames.length; drawDemo(); } }, 1600);

  // status bar clock
  function updateClock() {
    const w = Math.min(W - 1, Math.max(0, Math.floor(S.mode === 'story' && S.timeGoal >= 0 ? S.time : W - 1)));
    const now = S.mode !== 'story' || S.timeGoal < 0;
    $('clock').innerHTML = (now ? 'today · ' : '') + 'week <b>' + (w + 1) + '</b> of ' + W + ' · ' + dstr(wk.week[w]) + ' · ' + fmt(cumCommits[w]) + ' commits · ' + fmt(wk.starsTotal[w]) + ' stars';
    const p = S.mode === 'story' && S.timeGoal >= 0 ? Math.max(0, S.time) / W : 1;
    const el = $('scrub'); const f = el.querySelector('.fill'), h = el.querySelector('.head');
    if (f) { f.style.width = (p * 100) + '%'; h.style.left = 'calc(' + (p * 100) + '% - 1px)'; }
  }

  // detail pane
  function show(title, html) { $('detail-title').textContent = title; $('detail-body').innerHTML = html; $('detail').hidden = false; }
  function hideDetail() { $('detail').hidden = true; S.selected = 0; S.dirty = true; }
  $('detail-close').onclick = hideDetail;
  let commitIdx = null, moreP = null;
  const more = () => (moreP ||= fetch('d/more.json').then(r => r.json()));
  async function commitsIndex() { if (!commitIdx) commitIdx = fetch('d/commits.json').then(r => r.json()); return commitIdx; }
  async function detailWeek(w, day) {
    const d0 = new Date(wk.week[w] + 'T00:00:00Z');
    const rels = core.releases.filter(r => r.week === w);
    const np = wk.newPeople[w];
    const dayTxt = day != null ? '<p><span class="num">' + wk.days[w * 7 + day] + '</span> commits on ' + dstr(new Date(d0.getTime() + day * 864e5).toISOString().slice(0, 10)) + '.</p>' : '';
    const base = dayTxt +
      '<p><span class="num">' + fmt(wk.commits[w]) + '</span> commits, <span class="num">+' + fmt(wk.add[w]) + '</span> / <span class="num">-' + fmt(wk.del[w]) + '</span> lines.</p>' +
      '<p><span class="num">' + wk.prs[w] + '</span> pull requests merged. <span class="num">' + wk.io[w] + '</span> issues opened, <span class="num">' + wk.ic[w] + '</span> closed.</p>' +
      '<p><span class="num">+' + wk.stars[w] + '</span> stars, <span class="num">' + fmt(wk.starsTotal[w]) + '</span> in total.</p>' +
      (rels.length ? '<p>Releases: ' + rels.map(r => '<a href="' + esc(r.url) + '">' + esc(r.tag) + '</a>').join(', ') + '</p>' : '') +
      (np.length ? '<p>First contribution: ' + np.map(p => '<a href="https://github.com/' + esc(p) + '">' + esc(p) + '</a>').join(', ') + '</p>' : '') +
      '<p class="muted">Commits this week:</p><ul id="wk-commits"><li class="muted">loading</li></ul>';
    show('week of ' + dstr(wk.week[w]), base);
    const ix = await commitsIndex();
    const lo = w * 7 + (day ?? 0), hi = day != null ? lo + 1 : w * 7 + 7;
    const rows = [];
    for (let i = 0; i < ix.day.length; i++) if (ix.day[i] >= lo && ix.day[i] < hi) rows.push(i);
    const el = document.getElementById('wk-commits'); if (!el) return;
    el.innerHTML = rows.slice(0, 40).map(i => commitLi(ix, i)).join('') + (rows.length > 40 ? '<li class="muted">and ' + (rows.length - 40) + ' more</li>' : '') || '<li class="muted">none</li>';
  }
  function commitLi(ix, i) {
    const subj = (ix.type[i] ? ix.type[i] + (ix.scope[i] ? '(' + ix.scope[i] + ')' : '') + ': ' : '') + ix.subject[i];
    return '<li><a href="' + GH + '/commit/' + ix.hash[i] + '"><code>' + ix.hash[i].slice(0, 7) + '</code></a> ' + esc(subj) + (ix.pr[i] ? ' <a class="muted" href="' + GH + '/pull/' + ix.pr[i] + '">#' + ix.pr[i] + '</a>' : '') + '</li>';
  }
  function detailPane(p) {
    if (p.pkind === 2) {
      show(p.lib, '<p>A library split out of tuios so other programs can use it.</p><p>First tag on ' + dstr(p.tags[0].date) + '. <span class="num">' + p.tags.length + '</span> tags so far.</p><ul>' +
        p.tags.map(t => '<li><a href="' + esc(t.url) + '">' + esc(t.tag) + '</a> <span class="muted">' + dstr(t.date) + '</span></li>').join('') + '</ul><p><a href="https://pkg.go.dev/' + esc(p.lib) + '">' + esc(p.lib) + ' on pkg.go.dev</a></p>');
      return;
    }
    if (p.pkind === 3) {
      show(p.t, '<p class="muted">' + dstr(p.d) + '</p>' + (p.p ? '<p>' + md(p.p) + '</p>' : '') + (p.u ? '<p><a href="' + esc(p.u) + '">open on GitHub</a></p>' : ''));
      return;
    }
    const bin = (core.growth?.binary || []).find(b => b[0] === p.tag);
    show(p.tag, '<p class="muted">' + dstr(p.date) + (p.kind === 'tag' ? ', a tag with no release page' : '') + '</p>' + (p.title ? '<p><b>' + md(p.title) + '</b></p>' : '') + (p.summary ? '<p>' + md(p.summary) + '</p>' : '') +
      (p.features ? '<p class="muted">Headline features:</p><ul>' + p.features.map(f => '<li>' + md(f) + '</li>').join('') + '</ul>' : '') +
      '<div id="rel-more"></div>' +
      '<p>' + (p.downloads ? '<span class="num">' + fmt(p.downloads) + '</span> downloads. ' : '') + (bin ? 'Linux binary: <span class="num">' + (bin[2] / 1e6).toFixed(1) + ' MB</span>.' : '') + '</p>' +
      '<p><a href="' + esc(p.url) + '">open on GitHub</a></p>');
    more().then(m => {
      const fs = m.features.filter(f => f.r === p.tag && f.p);
      const el = document.getElementById('rel-more'); if (!el || !fs.length) return;
      el.innerHTML = '<details><summary>' + fs.length + ' changes in plain words</summary><ul>' + fs.slice(0, 60).map(f => '<li>' + md(f.p) + '</li>').join('') + '</ul></details>';
    });
  }
  function select(id) {
    if (!id) { hideDetail(); return; }
    S.selected = id; S.dirty = true;
    if (id >= 400000) { show('Tilly', '<p>Tilly is the tuios mascot: a small CRT whose screen is a tiled layout.</p><p>Tilly walks with you through the story and says one line per chapter.</p>'); return; }
    if (id >= 300000) { const w = id - 300000; detailWeek(w); return; }
    if (id >= 100000) { const i = id >= 200000 ? id - 200000 : id - 100000; detailPane(panes[i]); return; }
    const w = Math.floor((id - 1) / 8), d = (id - 1) % 8; detailWeek(w, d);
  }

  // explore: search and charts
  const results = $('results');
  let resItems = [], resSel = -1;
  $('q').addEventListener('input', () => search($('q').value));
  $('q').addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); resSel = Math.max(0, Math.min(resItems.length - 1, resSel + (ev.key === 'ArrowDown' ? 1 : -1))); markSel(); }
    if (ev.key === 'Enter' && resItems[resSel]) resItems[resSel].go();
    if (ev.key === 'Escape') { $('q').blur(); }
  });
  function markSel() { [...results.children].forEach((li, i) => li.setAttribute('aria-selected', i === resSel)); results.children[resSel]?.scrollIntoView({ block: 'nearest' }); }
  results.addEventListener('click', (ev) => { const li = ev.target.closest('li'); if (li && !ev.target.closest('a')) resItems[+li.dataset.i]?.go(); });
  async function search(q) {
    q = q.trim().toLowerCase();
    resItems = [];
    if (q.length >= 2) {
      for (const [i, p] of panes.entries()) if ((p.tag + ' ' + (p.title || '') + ' ' + (p.features || []).join(' ')).toLowerCase().includes(q)) resItems.push({ k: p.pkind === 2 ? 'library' : 'release', t: p.tag + (p.title ? ' ' + p.title : ''), go: () => flyToWeek(p.week, () => select((p.pkind === 2 ? 200000 : 100000) + i)) });
      const people = new Set(); wk.newPeople.forEach((ps, w) => ps.forEach(pp => { if (pp.toLowerCase().includes(q) && !people.has(pp)) { people.add(pp); resItems.push({ k: 'person', t: pp + ' (first: ' + dstr(wk.week[w]) + ')', go: () => flyToWeek(w, () => select(300000 + w)) }); } }));
      const m = await more();
      for (const f of m.features) if ((f.t + ' ' + (f.p || '')).toLowerCase().includes(q)) resItems.push({ k: 'feature', t: (f.p || f.t) + ' (' + f.r + ')', go: () => { const i = panes.findIndex(p => p.tag === f.r); flyToWeek(f.w, () => i >= 0 && select(100000 + i)); } });
      for (const p of m.posts) if ((p.t + ' ' + (p.s || '')).toLowerCase().includes(q)) resItems.push({ k: 'blog', t: p.t, go: () => window.open(p.u, '_blank', 'noopener') });
      for (const p of m.people) if (p.l.toLowerCase().includes(q) && !people.has(p.l)) { people.add(p.l); resItems.push({ k: 'person', t: p.l + ' · ' + p.c + ' commits', go: () => flyToWeek(p.w, () => select(300000 + p.w)) }); }
      const ix = await commitsIndex();
      const prq = q.replace(/^#/, '');
      let n = 0;
      for (let i = ix.subject.length - 1; i >= 0 && n < 200; i--) {
        if (ix.subject[i].toLowerCase().includes(q) || ix.hash[i].startsWith(q) || (ix.scope[i] && ix.scope[i].toLowerCase() === q) || (/^d+$/.test(prq) && ix.pr[i] === +prq)) {
          const w = Math.floor(ix.day[i] / 7), d = ix.day[i] % 7;
          resItems.push({ k: ix.hash[i].slice(0, 7), t: (ix.type[i] ? ix.type[i] + ': ' : '') + ix.subject[i], go: () => flyToWeek(w, () => select(1 + w * 8 + d)) }); n++;
        }
      }
    }
    resSel = resItems.length ? 0 : -1;
    results.innerHTML = resItems.slice(0, 300).map((r, i) => '<li role="option" data-i="' + i + '"><span class="k">' + esc(r.k) + '</span><span class="t">' + esc(r.t) + '</span></li>').join('') ||
      (q.length >= 2 ? '<li class="muted">no match</li>' : '');
    markSel();
  }
  function flyToWeek(w, then) {
    Object.assign(S.goal, { x: w * WG, y: 1.5, z: 0, dist: 22, yaw: -0.9, pitch: 0.34 });
    then && then();
  }
  function chart(title, arr, color, fmtv) {
    const n = 42; const max = Math.max(...arr) || 1; let s = '';
    for (let i = 0; i < n; i++) { const a = Math.floor(i * arr.length / n), b = Math.max(a + 1, Math.floor((i + 1) * arr.length / n)); let v = 0; for (let j = a; j < b; j++) v = Math.max(v, arr[j]); s += '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor(v / max * 7.99))]; }
    return '<div class="chart"><b>' + esc(title) + '</b> <span class="muted">max ' + (fmtv || fmt)(max) + '</span><pre style="color:' + color + '">' + s + '</pre><div class="ax"><span>' + dstr(wk.week[0]).slice(-8) + '</span><span>' + dstr(wk.week[W - 1]).slice(-8) + '</span></div></div>';
  }
  $('charts').innerHTML = chart('commits per week', wk.commits, 'var(--mauve)') + chart('stars in total', wk.starsTotal, 'var(--yellow)') +
    chart('pull requests merged per week', wk.prs, 'var(--blue)') + chart('people active per week', wk.people, 'var(--green)') + chart('lines added per week', wk.add, 'var(--peach)') +
    (core.growth ? chart('lines of Go', core.growth.goLines, 'var(--teal)') + chart('tests', core.growth.tests, 'var(--sky)') +
      chart('Linux binary size per release', core.growth.binary.map(b => b[2]), 'var(--pink)', v => (v / 1e6).toFixed(1) + ' MB') : '');

  // input
  const readBtn = document.getElementById('story-read');
  function setOpen(o) { $('story').classList.toggle('open', o); readBtn.setAttribute('aria-expanded', o); readBtn.textContent = o ? 'show less' : 'read more'; }
  readBtn.addEventListener('click', () => setOpen(!$('story').classList.contains('open')));
  // on a phone a tap on the short text opens it too
  $('story').querySelector('.in').addEventListener('click', (ev) => { if (!$('story').classList.contains('open') && !ev.target.closest('a, button, summary') && readBtn.offsetParent) setOpen(true); });
  // the grab bar: drag up to open the sheet, down to close it
  const grab = $('story').querySelector('.grab'); let gy = null;
  grab.addEventListener('pointerdown', (ev) => { gy = ev.clientY; grab.setPointerCapture(ev.pointerId); });
  grab.addEventListener('pointerup', (ev) => { if (gy === null) return; const d = ev.clientY - gy; gy = null; setOpen(Math.abs(d) < 8 ? !$('story').classList.contains('open') : d < 0); });
  const cv = document.getElementById('world');
  let drag = null;
  const tip = document.getElementById('tip');
  function showTip(list, x, y) {
    if (!list.length) { tip.hidden = true; return; }
    const head = list[0].head ? list.shift() : null;
    tip.innerHTML = (head ? '<div>' + esc(head.label) + '</div>' + (list.length ? '<b>also here</b>' : '') : '<b>also here</b>') + list.slice(0, 12).map(p => '<div>' + esc(p.label + (p.title ? ' ' + p.title : '')) + '</div>').join('') + (list.length > 12 ? '<div>and ' + (list.length - 12) + ' more</div>' : '');
    tip.hidden = false;
    tip.style.left = Math.min(x + 14, innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = Math.min(y + 14, innerHeight - tip.offsetHeight - 8) + 'px';
  }
  cv.addEventListener('pointerleave', () => { tip.hidden = true; });
  cv.addEventListener('pointerdown', (ev) => { drag = { x: ev.clientX, y: ev.clientY, moved: 0, btn: ev.button, shift: ev.shiftKey }; cv.setPointerCapture(ev.pointerId); });
  cv.addEventListener('pointermove', (ev) => {
    if (drag) {
      const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y; drag.x = ev.clientX; drag.y = ev.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      if (S.mode !== 'story') {
        if (drag.btn === 2 || drag.shift || ev.pointerType === 'touch' && false) { S.goal.x -= dx * S.cam.dist * 0.0016 * Math.cos(S.cam.yaw); S.goal.z -= dx * S.cam.dist * 0.0016 * Math.sin(S.cam.yaw); }
        else { S.goal.yaw += dx * 0.005; S.goal.pitch = Math.max(0.02, Math.min(1.45, S.goal.pitch + dy * 0.004)); }
      } else if (ev.pointerType === 'touch') { ctx.setTime(S.timeGoal - dx * 0.03 - dy * 0.03); }
      S.dirty = true;
    } else {
      const id = ctx.pickAt(ev.clientX, ev.clientY);
      const hov = id >= 100000 || S.mode !== 'story' ? id : 0;
      if (hov !== S.hover) { S.hover = hov; S.dirty = true; cv.style.cursor = hov ? 'pointer' : ''; }
      else showTip(id >= 100000 && id < 300000 ? ctx.foldedInto(id) : [], ev.clientX, ev.clientY);
    }
  });
  cv.addEventListener('pointerup', (ev) => { if (drag && drag.moved < 6) { const id = ctx.pickAt(ev.clientX, ev.clientY); if (S.mode === 'internals') { /* the map is HTML */ } else if (S.mode === 'explore' || id >= 100000) select(id); else if (S.mode === 'story' && id > 0) ctx.setTime(Math.floor((id - 1) / 8) + 0.5); } drag = null; });
  cv.addEventListener('contextmenu', (ev) => ev.preventDefault());
  addEventListener('wheel', (ev) => {
    if (ev.target.closest('.pane')) return;
    ev.preventDefault();
    // a horizontal strip (the flow list) takes the wheel and scrolls sideways
    const hs = ev.target.closest('.flows');
    if (hs) { const d = (Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY) * (ev.deltaMode === 1 ? 16 : 1); hs.scrollLeft += d; return; }
    const dy = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
    if (S.mode === 'story') ctx.setTime(S.timeGoal + dy * 0.004);
    else S.goal.dist = Math.max(4, Math.min(140, S.goal.dist * Math.exp(dy * 0.0012)));
  }, { passive: false });
  // pinch zoom on touch in explore
  addEventListener('keydown', (ev) => {
    if (ev.target.matches('input, textarea')) return;
    const k = ev.key;
    if (k === '?') { $('keys').hidden = !$('keys').hidden; return; }
    const cat = ctx.cats[S.mode];
    if (k === 'Escape') { $('keys').hidden = true; hideDetail(); if (S.mode === 'internals') ctx.board.key(ev); else if (cat) cat.key(ev); return; }
    if (k === '/') { ev.preventDefault(); if (S.mode === 'internals') { $('iq').focus(); return; } if (cat) { cat.focusSearch(); return; } if (S.mode !== 'explore') ctx.setMode('explore'); $('q').focus(); return; }
    if (k === 'i' && S.mode !== 'internals') { ctx.setMode('internals'); return; }
    if (k === 'p' && S.mode !== 'protocols') { ctx.setMode('protocols'); return; }
    if (k === 'f' && S.mode !== 'speed') { ctx.setMode('speed'); return; }
    if (k === 'e' && S.mode !== 'explore') { ctx.setMode('explore'); return; }
    if ((k === 's' && S.mode === 'explore' && ev.shiftKey) || (k === 's' && S.mode !== 'explore')) { ctx.setMode('story'); return; }
    if (S.mode === 'internals') { if (ctx.board.key(ev)) ev.preventDefault(); return; }
    if (cat) return;
    if (S.mode === 'story') {
      if (k === 'ArrowRight' || k === 'l' || k === 'PageDown') { ev.preventDefault(); ctx.goChapter(S.timeGoal < 0 ? 0 : ctx.chapterAt(S.timeGoal) + 1); }
      else if (k === 'ArrowLeft' || k === 'h' || k === 'PageUp') { ev.preventDefault(); if (S.timeGoal >= 0 && ctx.chapterAt(S.timeGoal) === 0) ctx.setTime(-1); else ctx.goChapter(ctx.chapterAt(S.timeGoal) - 1); }
      else if (k === 'ArrowDown' || k === 'j') { ev.preventDefault(); ctx.setTime(S.timeGoal + 1); }
      else if (k === 'ArrowUp' || k === 'k') { ev.preventDefault(); ctx.setTime(S.timeGoal - 1); }
      else if (k === ' ' && !ev.target.closest('button, a, summary')) { ev.preventDefault(); S.playing = !S.playing; if (S.playing && S.timeGoal >= W - 1) ctx.setTime(0, true); }
      else if (k === 'Home') ctx.setTime(-1); else if (k === 'End') ctx.setTime(W - 1);
      else if (/^[1-9]$/.test(k)) ctx.goChapter(+k - 1);
    } else {
      const step = S.cam.dist * 0.05;
      const fx = Math.sin(S.cam.yaw), fz = -Math.cos(S.cam.yaw);
      if (k === 'w') { S.goal.x += fx * step; S.goal.z += fz * step; }
      if (k === 's') { S.goal.x -= fx * step; S.goal.z -= fz * step; }
      if (k === 'a') { S.goal.x -= -fz * step; S.goal.z -= fx * step; }
      if (k === 'd') { S.goal.x += -fz * step; S.goal.z += fx * step; }
      if (k === 'ArrowLeft') S.goal.yaw -= 0.1; if (k === 'ArrowRight') S.goal.yaw += 0.1;
      if (k === 'ArrowUp') S.goal.pitch = Math.min(1.45, S.goal.pitch + 0.06); if (k === 'ArrowDown') S.goal.pitch = Math.max(0.02, S.goal.pitch - 0.06);
      if (k === 'q' || k === '+' || k === '=') S.goal.dist = Math.max(4, S.goal.dist * 0.88);
      if (k === 'z' || k === '-') S.goal.dist = Math.min(140, S.goal.dist / 0.88);
    }
    S.dirty = true;
  });
  $('keys-close').onclick = () => { $('keys').hidden = true; };
  $('m-story').onclick = () => ctx.setMode('story');
  $('m-explore').onclick = () => ctx.setMode('explore');
  $('m-inside').onclick = () => ctx.setMode('internals');
  $('m-proto').onclick = () => ctx.setMode('protocols');
  $('m-speed').onclick = () => ctx.setMode('speed');
  $('hint').textContent = matchMedia('(pointer: coarse)').matches ? 'swipe to travel in time' : 'scroll to travel in time · ? for keys';

  // hero: the first screen, before the first commit
  const people = new Set(); wk.newPeople.forEach(ps => ps.forEach(p => people.add(p)));
  const appRel = core.releases.filter(r => r.kind !== 'lib').length;
  $('hero-facts').innerHTML = '<b>' + fmt(cumCommits[W - 1]) + '</b> commits · <b>' + W + '</b> weeks · <b>' + appRel + '</b> versions · <b>' + people.size + '</b> people';
  $('hero-start').onclick = () => ctx.goChapter(0);
  $('hero-explore').onclick = () => ctx.setMode('explore');
  let heroOn = null;
  function heroUpdate() {
    const on = S.mode === 'story' && S.timeGoal < -0.02;
    if (on === heroOn) return; heroOn = on;
    $('hero').hidden = !on; $('story').hidden = on || S.mode !== 'story';
  }

  return {
    mode(m) {
      $('m-story').setAttribute('aria-pressed', m === 'story'); $('m-explore').setAttribute('aria-pressed', m === 'explore'); $('m-inside').setAttribute('aria-pressed', m === 'internals');
      $('m-proto').setAttribute('aria-pressed', m === 'protocols'); $('m-speed').setAttribute('aria-pressed', m === 'speed');
      $('story').hidden = m !== 'story'; $('explore').hidden = m !== 'explore'; $('inside').hidden = m !== 'internals';
      $('proto').hidden = m !== 'protocols'; $('speed').hidden = m !== 'speed'; hideDetail(); heroOn = null; heroUpdate();
    },
    select,
    update(force) {
      heroUpdate();
      const i = ctx.chapterAt(Math.max(0, S.timeGoal));
      if (i !== lastChapter || force) { lastChapter = i; renderChapter(i); }
      const w = Math.floor(S.time);
      if (w !== lastWeek || force || S.mode === 'explore') { lastWeek = w; updateClock(); }
    },
  };
}


