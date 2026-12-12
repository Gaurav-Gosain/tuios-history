// The internals board: tuios systems as buildings, features as lit windows,
// edges as floor traces and traced flows as a packet running between them.
const GROUPS = { core: [0, 0, 8], surface: [-17, 0, 9], agents: [17, 0, 12], remote: [0, -16, 18], apps: [17, -16, 15], libs: [0, 16, 11], build: [-17, -16, 17] };
const EDGE_COL = { calls: 9, data: 12, wire: 14 };
const GH = 'https://github.com/Gaurav-Gosain/tuios';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STEP = 0.62;

export function createBoard({ eng, e, str, S, $, onMove }) {
  let D = null, sys = [], feats = [], segs = [], edges = [], flows = [], byId = new Map();
  let view = { k: 'home' }, flow = null, query = '';
  const pk = { on: false, path: [], u: 0, len: 0, wait: 0, playing: false };

  function footprint(n) {
    const w = Math.min(3.8, Math.max(1.9, 1.5 + Math.sqrt(n) * 0.16));
    const per = 4 * Math.max(1, Math.floor(w / STEP));
    return { w, h: Math.max(1.4, Math.ceil(n / per) * STEP + 0.5) };
  }

  function layout() {
    const groups = {};
    for (const s of sys) (groups[s.group] ||= []).push(s);
    for (const [g, list] of Object.entries(groups)) {
      const [gx, gz, col] = GROUPS[g] || [0, 34, 7];
      list.sort((a, b) => b.n - a.n);
      const cols = Math.ceil(Math.sqrt(list.length)), pitch = Math.max(...list.map(s => s.w)) + 4.5;
      list.forEach((s, i) => {
        const r = Math.floor(i / cols), c = i % cols, rowsN = Math.ceil(list.length / cols);
        s.x = gx + (c - (cols - 1) / 2) * pitch; s.z = gz + (r - (rowsN - 1) / 2) * pitch; s.col = col;
      });
    }
  }

  // an L-shaped route on the floor, shifted into its own lane
  function route(a, b, lane, col) {
    const o = lane * 0.42, ids = [];
    const pts = [[a.x + o, a.z + o], [b.x + o, a.z + o], [b.x + o, b.z]];
    for (let i = 0; i < 2; i++) { ids.push(segs.length); segs.push({ p: [...pts[i], ...pts[i + 1]], col, state: 0 }); }
    return { ids, pts: [[a.x, a.z], ...pts.slice(0, 2), [b.x, b.z]] };
  }

  function prepare() {
    sys = D.systems.map((s, i) => ({ ...s, i, n: 0, first: 0 }));
    sys.forEach(s => byId.set(s.id, s));
    const order = [...D.features].sort((a, b) => (byId.get(a.system)?.i ?? 999) - (byId.get(b.system)?.i ?? 999) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
    feats = order.filter(f => byId.has(f.system)).map((f, i) => ({ ...f, i }));
    feats.forEach(f => { const s = byId.get(f.system); if (!s.n) s.first = f.i; s.n++; });
    sys.forEach(s => Object.assign(s, footprint(s.n)));
    layout();
    edges = (D.edges || []).filter(ed => byId.has(ed.from) && byId.has(ed.to)).map((ed, k) => ({ ...ed, ...route(byId.get(ed.from), byId.get(ed.to), (k % 5) - 2, EDGE_COL[ed.kind] ?? 7) }));
    flows = (D.flows || []).map(f => ({ ...f, legs: f.steps.slice(1).map((st, i) => {
      const a = f.steps[i].system, b = st.system;
      const ed = edges.find(x => (x.from === a && x.to === b) || (x.from === b && x.to === a));
      if (ed) return { ids: ed.ids, pts: ed.from === a ? ed.pts : [...ed.pts].reverse() };
      const r = route(byId.get(a), byId.get(b), 0, 14); r.ids.forEach(j => segs[j].hidden = true); return r;
    }) }));
  }

  function upload() {
    const sb = eng.f32(11, sys.length * 12);
    sys.forEach((s, i) => { const [o, l] = str(s.name); s.lab = [o, l]; sb.set([s.x, s.z, s.w, s.w, s.h, s.col, s.first, s.n, o, l, 0, 0], i * 12); });
    e.setBoard(sys.length, segs.length, feats.length);
    apply();
  }

  // apply writes the dim and lit states for the current view into the engine
  function apply() {
    const sb = eng.f32(11, sys.length * 12), gb = eng.f32(12, segs.length * 6), fb = eng.u8(13, feats.length);
    const litSys = new Set(), litSeg = new Set(), litFeat = new Set();
    let dimRest = false;
    if (flow) { dimRest = true; flow.steps.forEach(st => litSys.add(st.system)); flow.legs.forEach(l => l.ids.forEach(j => litSeg.add(j))); }
    if (view.k === 'system') { dimRest = true; litSys.add(view.id); edges.forEach(ed => { if (ed.from === view.id || ed.to === view.id) { ed.ids.forEach(j => litSeg.add(j)); litSys.add(ed.from); litSys.add(ed.to); } }); }
    if (view.k === 'feature') { const f = feats[view.i]; litFeat.add(f.i); litSys.add(f.system); dimRest = true; }
    if (query) for (const f of feats) if (match(f)) litFeat.add(f.i);
    sys.forEach((s, i) => { sb[i * 12 + 10] = litSys.has(s.id) ? (flow && flow.steps[flow.at]?.system === s.id ? 2 : 0) : dimRest ? 1 : 0; });
    segs.forEach((g, j) => gb.set([...g.p, g.col, g.hidden && !litSeg.has(j) ? 3 : litSeg.has(j) ? 2 : dimRest ? 1 : 0], j * 6));
    feats.forEach(f => { fb[f.i] = litFeat.has(f.i) ? 2 : 0; });
    S.boardSearch = !!query; S.dirty = true;
  }

  const match = (f) => (f.name + ' ' + (f.usage || '') + ' ' + f.plain + ' ' + (f.keys || []).join(' ') + ' ' + f.system).toLowerCase().includes(query);
  const txt = (o) => esc(S.expert ? o.tech || o.plain : o.plain || o.tech);
  const codeLink = (c) => c && c.path ? '<a href="' + GH + '/blob/' + esc(D.source.commit) + '/' + esc(c.path) + (c.line ? '#L' + c.line : '') + '" target="_blank" rel="noopener"><code>' + esc(c.path) + (c.line ? ':' + c.line : '') + '</code></a>' + (c.sym ? ' <span class="muted">' + esc(c.sym) + '</span>' : '') : '';
  const sysBtn = (s) => '<button class="lnk" data-sys="' + esc(s.id) + '"><span class="sw" style="--c:var(--p' + s.col + ')"></span>' + esc(s.name) + ' <span class="muted">' + s.n + '</span></button>';
  const featBtn = (f) => '<button class="lnk" data-feat="' + f.i + '">' + esc(f.name) + ' <span class="muted">' + esc(f.kind) + '</span></button>';

  function render() {
    const b = $('inside-body'); let h = '';
    if (view.k === 'home' && !query) {
      h += '<p>tuios has <b>' + sys.length + '</b> systems and <b>' + feats.length + '</b> features. Each building is one system. Each lit window is one feature.</p>';
      h += '<h3>watch a flow</h3><ul class="flows">' + flows.map((f, i) => '<li><button class="lnk" data-flow="' + i + '">&#9656; ' + esc(f.title) + '</button></li>').join('') + '</ul>';
      const gs = {}; sys.forEach(s => (gs[s.group] ||= []).push(s));
      h += '<h3>systems</h3>' + Object.entries(gs).map(([g, l]) => '<div class="grp"><span class="muted">' + esc(g) + '</span> ' + l.map(sysBtn).join(' ') + '</div>').join('');
    } else if (query) {
      const fs = feats.filter(match), ss = sys.filter(s => (s.name + ' ' + s.plain).toLowerCase().includes(query));
      h += '<p class="muted">' + fs.length + ' features, ' + ss.length + ' systems</p>' + ss.map(sysBtn).join(' ') + '<ul class="res">' + fs.slice(0, 80).map(f => '<li>' + featBtn(f) + ' <span class="muted">' + esc(byId.get(f.system).name) + '</span></li>').join('') + '</ul>';
    } else if (view.k === 'system') {
      const s = byId.get(view.id);
      h += back() + '<h3 style="color:var(--p' + s.col + ')">' + esc(s.name) + '</h3><p>' + txt(s) + '</p>';
      if (s.paths?.length) h += '<p class="muted">code: ' + s.paths.map(p => codeLink({ path: p })).join(' ') + (s.lib ? ' · library <code>' + esc(s.lib) + '</code>' : '') + '</p>';
      const nb = edges.filter(ed => ed.from === s.id || ed.to === s.id);
      if (nb.length) h += '<h3>connects to</h3><ul>' + nb.map(ed => { const o = byId.get(ed.from === s.id ? ed.to : ed.from); return '<li>' + (ed.from === s.id ? '&rarr; ' : '&larr; ') + sysBtn(o) + ' <span class="muted">' + esc(ed.label || ed.kind) + '</span></li>'; }).join('') + '</ul>';
      const byKind = {}; feats.filter(f => f.system === s.id).forEach(f => (byKind[f.kind] ||= []).push(f));
      h += '<h3>' + s.n + ' features</h3>' + Object.entries(byKind).map(([k, l]) => '<p class="muted">' + esc(k) + '</p><ul class="res">' + l.map(f => '<li>' + featBtn(f) + '</li>').join('') + '</ul>').join('');
    } else if (view.k === 'feature') {
      const f = feats[view.i], s = byId.get(f.system);
      h += back() + '<h3>' + esc(f.name) + '</h3><p class="muted">' + esc(f.kind) + ' in ' + sysBtn(s) + (f.since ? ' · since ' + esc(f.since) : '') + '</p>';
      if (f.usage) h += '<pre class="use">' + esc(f.usage) + '</pre>';
      h += '<p>' + txt(f) + '</p>';
      if (f.keys?.length) h += '<p>keys: ' + f.keys.map(k => '<kbd>' + esc(k) + '</kbd>').join(' ') + '</p>';
      if (f.flags?.length) h += '<p>flags: ' + f.flags.map(k => '<code>' + esc(k) + '</code>').join(' ') + '</p>';
      if (f.code?.length) h += '<p class="muted">code:</p><ul>' + f.code.map(c => '<li>' + codeLink(c) + '</li>').join('') + '</ul>';
      if (f.docs) h += '<p><a href="' + esc(f.docs) + '" target="_blank" rel="noopener">read the docs</a></p>';
      const rel = (f.related || []).map(id => feats.find(x => x.id === id)).filter(Boolean);
      if (rel.length) h += '<p class="muted">related:</p>' + rel.map(featBtn).join(' ');
    } else if (view.k === 'flow') {
      const f = flow;
      h += back() + '<h3>' + esc(f.title) + '</h3><p>' + txt(f) + '</p><ol class="steps">' + f.steps.map((st, i) => '<li class="' + (i === f.at ? 'on' : i < f.at ? 'done' : '') + '"><button class="lnk" data-step="' + i + '"><b>' + esc(byId.get(st.system)?.name) + '</b></button> ' + txt(st) + (S.expert && st.code ? '<br>' + codeLink(st.code) : '') + '</li>').join('') + '</ol>';
      h += '<p class="nav"><button data-act="prev">&larr; back</button> <button data-act="play">' + (pk.playing ? 'pause' : 'play') + '</button> <button data-act="next">next &rarr;</button></p>';
    }
    b.innerHTML = h;
  }
  const back = () => '<button class="lnk back" data-act="home">&larr; all systems</button>';

  function focusOn(x, z, dist) { Object.assign(S.goal, { x, y: 1, z, dist, yaw: S.goal.yaw, pitch: Math.max(0.42, S.goal.pitch) }); S.dirty = true; }
  function overview() { Object.assign(S.goal, { x: 0, y: 0, z: 1, dist: 52, yaw: 0, pitch: 0.7 }); }

  function show(v) {
    view = v; if (v.k !== 'flow') { flow = null; pk.on = false; pk.playing = false; }
    if (v.k === 'system') { const s = byId.get(v.id); focusOn(s.x, s.z, 18 + s.h * 2); }
    if (v.k === 'feature') { const s = byId.get(feats[v.i].system); focusOn(s.x, s.z, 14 + s.h * 1.5); }
    if (v.k === 'home') overview();
    apply(); render(); onMove?.();
  }
  function startFlow(i) { flow = { ...flows[i], at: 0 }; view = { k: 'flow' }; goStep(0); pk.playing = !S.reduced; render(); }
  function goStep(i) {
    if (!flow) return;
    i = Math.max(0, Math.min(flow.steps.length - 1, i));
    const from = flow.at; flow.at = i;
    const s = byId.get(flow.steps[i].system);
    if (i === from + 1 && !S.reduced) { pk.path = flow.legs[from].pts; pk.len = pathLen(pk.path); pk.u = 0; }
    else { pk.path = [[s.x, s.z]]; pk.len = 0; pk.u = 0; }
    pk.on = true; pk.wait = 0;
    focusOn(s.x, s.z, 34);
    apply(); render();
  }
  const pathLen = (p) => { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; };
  function pointAt(p, u) { for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (u <= l) { const t = l ? u / l : 0; return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t]; } u -= l; } return p[p.length - 1]; }

  function tick(dt, cb) {
    cb[45] = 1; cb[49] = query ? 1 : 0; cb[48] = pk.on ? 1 : 0;
    if (!pk.on) return;
    if (pk.u < pk.len) { pk.u = Math.min(pk.len, pk.u + dt * 14); S.dirty = true; }
    else if (pk.playing && flow) { pk.wait += dt; if (pk.wait > 2.6) { if (flow.at < flow.steps.length - 1) goStep(flow.at + 1); else { pk.playing = false; render(); } } }
    const [x, z] = pointAt(pk.path, pk.u); cb[46] = x; cb[47] = z;
    // at rest the packet sits on the roof of the current system
    const s = flow && byId.get(flow.steps[flow.at].system);
    cb[50] = pk.u >= pk.len && s ? 0.3 + s.h + 0.2 : 0.1;
  }

  function select(id) {
    if (id >= 600000) show({ k: 'feature', i: id - 600000 });
    else if (id >= 500000) show({ k: 'system', id: sys[id - 500000].id });
  }
  function hoverText(id) {
    if (id >= 600000) { const f = feats[id - 600000]; return f ? f.name + ' · ' + f.kind : ''; }
    if (id >= 500000) { const s = sys[id - 500000]; return s ? s.name + ' · ' + s.n + ' features' : ''; }
    return '';
  }

  $('inside-body').addEventListener('click', (ev) => {
    const t = ev.target.closest('button'); if (!t) return;
    const d = t.dataset;
    if (d.sys) { query = ''; $('iq').value = ''; show({ k: 'system', id: d.sys }); }
    else if (d.feat) { query = ''; $('iq').value = ''; show({ k: 'feature', i: +d.feat }); }
    else if (d.flow) startFlow(+d.flow);
    else if (d.step) { pk.playing = false; goStep(+d.step); }
    else if (d.act === 'home') show({ k: 'home' });
    else if (d.act === 'next') { pk.playing = false; goStep(flow.at + 1); }
    else if (d.act === 'prev') { pk.playing = false; goStep(flow.at - 1); }
    else if (d.act === 'play') { pk.playing = !pk.playing; if (pk.playing && flow.at === flow.steps.length - 1) goStep(0); render(); }
  });
  $('iq').addEventListener('input', () => { query = $('iq').value.trim().toLowerCase(); apply(); render(); });
  $('depth').addEventListener('click', () => { S.expert = !S.expert; $('depth').setAttribute('aria-pressed', S.expert); $('depth').textContent = S.expert ? 'expert' : 'plain'; render(); });

  let loading = null;
  return {
    async open() {
      if (!loading) loading = fetch('d/internals.json').then(r => r.json()).then(d => { D = d; prepare(); upload(); render(); });
      await loading; if (view.k === 'home') overview(); apply();
    },
    tick, select, hoverText, show, startFlow, goStep,
    folded(f, id) { const out = []; for (let i = 0; i < sys.length; i++) if (f[i] === id) out.push({ label: sys[i].name }); return out; },
    get ready() { return !!D; }, get stats() { return D && { systems: sys.length, features: feats.length, segments: segs.length, flows: flows.length }; },
  };
}
