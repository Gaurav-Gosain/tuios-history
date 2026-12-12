// The internals board: tuios as a stack of layers, one tower per system and
// one lit window per feature. A system page explains each system in depth,
// and a flow is a packet that hops from tower to tower.
const GH = 'https://github.com/Gaurav-Gosain/tuios';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STEP = 0.62;

// the stack, top to bottom; a layer has a palette slot for its colour
const LAYERS = [
  { id: 'agents', name: 'agents', col: 12, systems: ['agents', 'tml'] },
  { id: 'apps', name: 'other front ends', col: 15, systems: ['web', 'guios', 'mobile'] },
  { id: 'tui', name: 'the terminal UI', col: 9, systems: ['layout', 'input', 'copy', 'sidebar', 'appearance', 'config', 'plugins', 'cli'] },
  { id: 'client', name: 'client and renderer', col: 10, systems: ['client', 'render'] },
  { id: 'wire', name: 'protocol and wire', col: 18, systems: ['trp', 'transfer', 'hosts'] },
  { id: 'daemon', name: 'daemon and sessions', col: 8, systems: ['daemon', 'sessions', 'toolkit'] },
  { id: 'vt', name: 'terminal emulator', col: 17, systems: ['vt'] },
  { id: 'os', name: 'OS and PTY', col: 14, systems: ['pty'] },
];
const SIDE = { id: 'side', name: 'libraries and build', col: 11, systems: ['libraries', 'build'] };
const SHORT = { daemon: 'Daemon', client: 'Client', pty: 'PTY', vt: 'VT', render: 'Renderer', appearance: 'Themes', layout: 'Layout', input: 'Input', copy: 'Copy mode', config: 'Config', cli: 'CLI', sessions: 'Sessions', sidebar: 'Rail', agents: 'Agents', tml: 'TML', plugins: 'Plugins', hosts: 'Hosts', trp: 'TRP', transfer: 'Transfer', web: 'Web', guios: 'guios', mobile: 'Phone', libraries: 'Libraries', build: 'Build', toolkit: 'Helpers' };
const TABS = [['overview', 'overview'], ['how', 'how it works'], ['ties', 'ties'], ['features', 'features'], ['sequences', 'sequences'], ['numbers', 'numbers'], ['history', 'history']];
const ROW_Z = 3.0, ROW_Y = 3.4, GAP = 1.0;

export function createBoard({ eng, e, str, S, $, onMove }) {
  let D = null, sys = [], feats = [], edges = [], flows = [], byId = new Map(), featById = new Map();
  let layers = [], slabs = [], bbox = { x0: -20, x1: 20, y0: 0, y1: 10, z0: -40, z1: 4 };
  let view = { k: 'home' }, flow = null, query = '', fquery = '';
  const deep = new Map(), seqAt = {};
  const pk = { on: false, path: [], u: 0, len: 0, wait: 0, playing: false };

  // tower size: wider for more features, taller when the faces fill up
  function size(n) {
    const w = 5.6, d = 1.8;
    const per = 2 * Math.floor(w / STEP) + 2 * Math.floor(d / STEP);
    return { w, d, h: Math.min(2.7, Math.max(1.5, Math.ceil(n / per) * STEP + 0.6)) };
  }

  function layout() {
    const all = [...LAYERS, SIDE];
    const placed = new Set(all.flatMap(l => l.systems));
    // a system the stack does not name joins the terminal UI layer
    const extra = sys.filter(s => !placed.has(s.id)).map(s => s.id);
    layers = LAYERS.map((l, i) => ({ ...l, k: LAYERS.length - 1 - i, list: [...l.systems, ...(l.id === 'tui' ? extra : [])].map(id => byId.get(id)).filter(Boolean) }));
    // a phone folds a wide layer into two rows, so the stack stays narrow
    const narrow = innerWidth < 760;
    let maxW = 0;
    for (const L of layers) {
      if (L.list.length > 5) L.list.forEach(s => { s.w = 4.6; });
      const per = narrow && L.list.length > 4 ? Math.ceil(L.list.length / 2) : L.list.length;
      L.rows = [];
      for (let i = 0; i < L.list.length; i += per) L.rows.push(L.list.slice(i, i + per));
      L.width = Math.max(...L.rows.map(r => r.reduce((a, s) => a + s.w, 0) + GAP * Math.max(0, r.length - 1)), 0);
      maxW = Math.max(maxW, L.width);
    }
    slabs = [];
    let zAt = 0, yAt = 0;
    for (const L of [...layers].reverse()) {
      const n = Math.max(1, L.rows.length);
      L.rows.forEach((row, ri) => {
        // a folded row stands behind and above the first, so both show
        const z = zAt - ri * ROW_Z, y = yAt + ri * ROW_Y * 0.7, rw = row.reduce((a, s) => a + s.w, 0) + GAP * Math.max(0, row.length - 1);
        let x = -rw / 2;
        for (const s of row) { s.x = x + s.w / 2; s.z = z; s.y0 = y; s.col = L.col; s.layer = L; x += s.w + GAP; }
        slabs.push({ x: 0, z, w: L.width + 3, d: ROW_Z - 0.8, y, col: L.col, name: ri ? '' : L.name });
      });
      if (!L.rows.length) slabs.push({ x: 0, z: zAt, w: 3, d: ROW_Z - 0.8, y: yAt, col: L.col, name: L.name });
      zAt -= n * ROW_Z; yAt += ROW_Y * (1 + 0.7 * (n - 1));
    }
    // libraries and build stand beside the stack, on a slab of their own
    const side = SIDE.systems.map(id => byId.get(id)).filter(Boolean);
    const sx = maxW / 2 + 3, sl = { ...SIDE, k: 1, list: side };
    side.forEach((s, i) => { s.x = sx + s.w / 2; s.z = -i * ROW_Z; s.y0 = i * ROW_Y; s.col = SIDE.col; s.layer = sl; slabs.push({ x: s.x, z: s.z, w: s.w + 1.4, d: ROW_Z - 0.8, y: s.y0, col: SIDE.col, name: i ? '' : SIDE.name, side: true }); });
    layers.push(sl);
    const xs = sys.map(s => s.x), zs = sys.map(s => s.z), ys = sys.map(s => s.y0 + s.h);
    bbox = { x0: Math.min(...xs) - 4, x1: Math.max(...xs) + (innerWidth < 760 ? 4 : 9), y0: 0, y1: Math.max(...ys), z0: Math.min(...zs) - 3, z1: Math.max(...zs) + 3 };
  }

  function prepare() {
    sys = D.systems.map((s, i) => ({ ...s, i, n: 0, first: 0 }));
    sys.forEach(s => byId.set(s.id, s));
    const order = [...D.features].sort((a, b) => (byId.get(a.system)?.i ?? 999) - (byId.get(b.system)?.i ?? 999) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
    feats = order.filter(f => byId.has(f.system)).map((f, i) => ({ ...f, i }));
    feats.forEach(f => { const s = byId.get(f.system); if (!s.n) s.first = f.i; s.n++; if (f.id) featById.set(f.id, f); });
    sys.forEach(s => { s.via = feats.filter(f => f.via === s.id).length; Object.assign(s, size(s.n)); });
    layout();
    edges = (D.edges || []).filter(ed => byId.has(ed.from) && byId.has(ed.to) && ed.from !== ed.to);
    flows = (D.flows || []).map(f => ({ ...f }));
  }

  function upload() {
    const n = sys.length + slabs.length;
    const sb = eng.f32(11, n * 12);
    sys.forEach((s, i) => { const [o, l] = str(SHORT[s.id] || s.name); sb.set([s.x, s.z, s.w, s.d, s.h, s.col, s.first, s.n, o, l, 0, s.y0], i * 12); });
    slabs.forEach((b, j) => sb.set([b.x, b.z, b.w, b.d, 0, b.col, 0, 0, 0, 0, 4, b.y], (sys.length + j) * 12));
    e.setBoard(n, 0, feats.length);
    // layer names on the front edge of each slab, at the left
    const lb = eng.f32(15, slabs.length * 7);
    slabs.forEach((b, j) => { const [o, l] = str(b.name.toUpperCase()); const L = layers.find(x => x.name === b.name); if (b.side) { lb.set([b.x, b.y, b.z + b.d / 2 + 0.9, o, l, b.col, 2], j * 7); return; } const xr = L && L.list.length ? Math.max(...L.list.map(s => s.x + s.w / 2)) + 1.2 : b.x - b.w / 2 + 0.6; lb.set([xr, b.y, b.z + b.d / 2 - 0.3, o, l, b.col, 1], j * 7); });
    // a phone shows the layer names in the panel list only
    e.setBoardLabels(innerWidth < 760 ? 0 : slabs.length);
    apply();
  }

  // apply writes the dim and lit states for the current view into the engine
  function apply() {
    if (!D) return;
    const sb = eng.f32(11, (sys.length + slabs.length) * 12), fb = eng.u8(13, feats.length);
    const lit = new Set(), litFeat = new Set();
    let dim = false;
    if (flow) { dim = true; flow.steps.forEach(st => lit.add(st.system)); }
    const open = view.id;
    if ((view.k === 'system' || view.k === 'feature') && open) {
      dim = true; lit.add(open);
      edges.forEach(ed => { if (ed.from === open) lit.add(ed.to); if (ed.to === open) lit.add(ed.from); });
    }
    if (view.k === 'feature') litFeat.add(view.i);
    const q = query || fquery;
    if (q) for (const f of feats) if ((!fquery || f.system === open) && match(f, q)) litFeat.add(f.i);
    sys.forEach((s, i) => { sb[i * 12 + 10] = lit.has(s.id) ? (s.id === open || (flow && flow.steps[flow.at]?.system === s.id) ? 2 : 0) : dim ? 1 : 0; });
    feats.forEach(f => { fb[f.i] = litFeat.has(f.i) ? 2 : 0; });
    S.boardSearch = !!q; S.dirty = true;
  }

  const match = (f, q) => (f.name + ' ' + (f.usage || '') + ' ' + (f.plain || '') + ' ' + (f.keys || []).join(' ') + ' ' + f.system).toLowerCase().includes(q);
  const txt = (o) => esc(S.expert ? o.tech || o.plain : o.plain || o.tech);
  const ghLink = (p, line) => GH + '/blob/' + esc(D.source.commit) + '/' + esc(p) + (line ? '#L' + line : '');
  const codeLink = (c) => c && c.path ? '<a href="' + ghLink(c.path, c.line) + '" target="_blank" rel="noopener"><code>' + esc(c.path) + (c.line ? ':' + c.line : '') + '</code></a>' + (c.sym ? ' <span class="muted">' + esc(c.sym) + '</span>' : '') : '';
  const sysLink = (s) => s ? '<a class="lnk" href="#internals/sys/' + esc(s.id) + '"><span class="sw" style="--c:var(--p' + s.col + ')"></span>' + esc(s.name) + '</a>' : '';
  const featLink = (f) => '<a class="lnk" href="' + hashFor({ k: 'feature', i: f.i }) + '">' + esc(f.name) + '</a>';

  // a small markdown reader for the deep pages: headings, lists, code,
  // bold and links, where a code: link points at the source on GitHub
  // docs may be one URL or a list: one link each, named by the last part of its path
  function docLinks(d) {
    return [].concat(d || []).filter(Boolean).map(u => {
      const url = /^https?:/.test(u) ? u : 'https://tuios.dev/docs/' + u;
      const short = url.replace(/[#?].*$/, '').replace(/\/+$/, '').split('/').pop() || 'docs';
      return '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(short) + '</a>';
    }).join(', ');
  }
  function md(src, refs) {
    const line = (p, sym) => (refs || []).find(r => r.path === p && (!sym || r.sym === sym))?.line;
    const inline = (s) => esc(s)
      .replace(/\x60([^\x60]+)\x60/g, (_, c) => { const m = /^([\w./-]+\.go)(?::([A-Za-z_][\w.]*))?$/.exec(c); return m ? '<a href="' + ghLink(m[1], line(m[1], m[2])) + '" target="_blank" rel="noopener"><code>' + c + '</code></a>' : '<code>' + c + '</code>'; })
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/\[([^\]]+)\]\(code:([^)#]+)(?:#([^)]+))?\)/g, (_, l, p, sym) => '<a href="' + ghLink(p, line(p, sym)) + '" target="_blank" rel="noopener"><code>' + l + '</code></a>')
      .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    let h = '', list = false;
    // YAML folds long text into hard lines: join a paragraph back into one line
    const joined = [];
    for (const raw of String(src || '').split('\n')) {
      const t = raw.trim(), prev = joined.length ? joined[joined.length - 1] : '';
      if (t && prev.trim() && !/^([-*] |#{1,4} )/.test(t) && !/^#{1,4} /.test(prev.trim())) joined[joined.length - 1] = prev + ' ' + t;
      else joined.push(raw);
    }
    for (const raw of joined) {
      const l = raw.trimEnd();
      if (/^\s*[-*] /.test(l)) { if (!list) { h += '<ul>'; list = true; } h += '<li>' + inline(l.replace(/^\s*[-*] /, '')) + '</li>'; continue; }
      if (list) { h += '</ul>'; list = false; }
      if (/^#{1,4} /.test(l)) h += '<h4>' + inline(l.replace(/^#+ /, '')) + '</h4>';
      else if (l.trim()) h += '<p>' + inline(l) + '</p>';
    }
    return h + (list ? '</ul>' : '');
  }

  // URL per view, so the browser back button and shared links work
  function hashFor(v) {
    if (v.k === 'system') return '#internals/sys/' + v.id + (v.tab && v.tab !== 'overview' ? '/' + v.tab : '');
    if (v.k === 'feature') { const f = feats[v.i]; return '#internals/feat/' + encodeURIComponent(f.id || f.i); }
    if (v.k === 'flow') return '#internals/flow/' + v.id;
    return '#internals';
  }
  function parse(h) {
    const p = h.replace(/^#/, '').split('/').map(decodeURIComponent);
    if (p[0] !== 'internals') return null;
    if (p[1] === 'sys' && byId.has(p[2])) return { k: 'system', id: p[2], tab: p[3] || 'overview' };
    if (p[1] === 'feat') { const f = featById.get(p[2]) || feats[+p[2]]; if (f) return { k: 'feature', i: f.i, id: f.system }; }
    if (p[1] === 'flow') { const i = flows.findIndex(f => f.id === p[2]); if (i >= 0) return { k: 'flow', id: p[2], fi: i }; }
    return { k: 'home' };
  }

  function crumbs() {
    const parts = ['<a class="lnk" href="#internals">internals</a>'];
    const s = view.id && byId.get(view.id);
    if (s) { parts.push('<span class="muted">' + esc(s.layer?.name) + '</span>'); parts.push(view.k === 'system' ? '<b>' + esc(s.name) + '</b>' : sysLink(s)); }
    if (view.k === 'feature') parts.push('<b>' + esc(feats[view.i].name) + '</b>');
    if (view.k === 'flow' && flow) parts.push('<b>' + esc(flow.title) + '</b>');
    return '<nav class="crumbs" aria-label="Breadcrumb">' + parts.join(' <span class="muted">&rsaquo;</span> ') + '</nav>';
  }

  function home() {
    let h = '<p>tuios is a stack of <b>' + sys.length + '</b> systems with <b>' + feats.length + '</b> features. Each tower is one system. Each lit window is one feature. Click a tower to read how it works.</p>';
    const tour = flows.findIndex(f => f.id === 'tour');
    if (tour >= 0) h += '<p><a class="tour" href="#internals/flow/tour">How tuios works in 5 minutes &rsaquo;</a></p>';
    h += '<h3>layers, top to bottom</h3>' + layers.map(L => '<div class="grp"><span class="muted">' + esc(L.name) + '</span> ' + L.list.map(s => sysLink(s) + ' <span class="muted">' + s.n + '</span>').join(' ') + '</div>').join('');
    h += '<h3>watch a flow</h3><ul class="flows">' + flows.filter(f => f.id !== 'tour').map(f => '<li><a class="lnk" href="#internals/flow/' + esc(f.id) + '">&#9656; ' + esc(f.title) + '</a></li>').join('') + '</ul>';
    return h;
  }

  function searchView() {
    const fs = feats.filter(f => match(f, query)), ss = sys.filter(s => (s.name + ' ' + s.plain).toLowerCase().includes(query));
    let h = '<p class="muted">' + fs.length + ' features and ' + ss.length + ' systems match.</p>';
    if (ss.length) h += '<p>' + ss.map(sysLink).join(' ') + '</p>';
    return h + '<ul class="res">' + fs.slice(0, 120).map(f => '<li>' + featLink(f) + ' <span class="muted">' + esc(f.kind) + ' in ' + esc(byId.get(f.system)?.name) + '</span></li>').join('') + '</ul>';
  }

  // ties: the systems on each side and what crosses each edge
  function tiesOf(s, dp) {
    if (dp?.ties?.length) return dp.ties.filter(t => byId.has(t.to || t.system)).map(t => ({ other: byId.get(t.to || t.system), dir: t.dir || 'out', over: [].concat(t.over || t.via || []).join(', '), first: [].concat(t.over || t.via || [])[0] || '', mode: t.mode, why: t.why || t.text, critical: t.critical, code: t.code }));
    return edges.filter(ed => ed.from === s.id || ed.to === s.id).map(ed => ({ other: byId.get(ed.from === s.id ? ed.to : ed.from), dir: ed.from === s.id ? 'out' : 'in', over: ed.label || ed.kind, mode: ed.kind, weight: ed.weight }));
  }
  function tiesView(s, dp) {
    const ts = tiesOf(s, dp).sort((a, b) => (b.critical ? 1 : 0) - (a.critical ? 1 : 0) || (b.weight || 0) - (a.weight || 0));
    const nm = (t) => SHORT[t.other.id] || t.other.name, lab = (t) => String(t.first ?? t.over ?? '').split(/;\s*/)[0];
    // wrap a label into lines of at most n characters, breaking after separators, never cutting it short
    const wrap = (x, n) => {
      const out = []; let cur = '';
      for (const w of x.split(/(?<=[\s.,/-])/)) {
        if (cur && (cur + w).trimEnd().length > n) { out.push(cur.trimEnd()); cur = ''; }
        let p = w; while (p.length > n) { out.push(p.slice(0, n)); p = p.slice(n); }
        cur += p;
      }
      if (cur.trim() || !out.length) out.push(cur.trimEnd());
      return out;
    };
    const body = document.getElementById('inside-body');
    const fs = parseFloat(getComputedStyle(body || document.body).fontSize) || 13;
    // the panel width is known from the layout, before the panel has finished growing
    const pw = innerWidth < 760 ? innerWidth - 16 : Math.min(760, innerWidth * 0.52);
    const avail = Math.max(30, Math.floor((pw - 60) / (fs * 0.6)));
    const name = SHORT[s.id] || s.name, bw = name.length + 4;
    const btn = (i, txt) => '<button class="tie" data-tie="' + i + '">' + esc(txt) + '</button>';
    const ins = ts.filter(t => t.dir !== 'out'), outs = ts.filter(t => t.dir === 'out');
    const nW = Math.max(4, ...ts.map(t => nm(t).length));
    const longest = Math.max(6, ...ts.map(t => lab(t).length));
    const two = 2 * (nW + 1) + bw + 2 * 8 <= avail;
    let g = '';
    if (two) {
      // two sides: callers on the left, callees on the right, one closed box between
      const A = Math.max(8, Math.min(longest + 4, Math.floor((avail - 2 * (nW + 1) - bw) / 2)));
      const side = (list, left) => list.flatMap(t => {
        const ls = wrap(lab(t), A - 4), i = ts.indexOf(t);
        return ls.map((l, k) => {
          if (k) return { i, txt: left ? ' '.repeat(nW + 1) + ' ' + l.padEnd(A - 1) : ' ' + l.padEnd(A - 1) + ' ' + ' '.repeat(nW), join: false };
          const line = (left && t.dir === 'both' ? '<' : '─') + ' ' + l + ' ' + '─'.repeat(Math.max(0, A - l.length - 4)) + (left || t.dir !== 'both' ? '>' : '─');
          return { i, txt: left ? nm(t).padEnd(nW) + ' ' + line : line + ' ' + nm(t), join: true };
        });
      });
      const L = side(ins, true), R = side(outs, false), H = Math.max(L.length, R.length, 1) + 2, mid = Math.floor(H / 2);
      const blankL = ' '.repeat(nW + 1 + A);
      for (let r = 0; r < H; r++) {
        const a = r > 0 ? L[r - 1] : null, b = r > 0 ? R[r - 1] : null;
        const top = r === 0, bot = r === H - 1;
        const lEdge = top ? '┌' : bot ? '└' : a?.join ? '┤' : '│', rEdge = top ? '┐' : bot ? '┘' : b?.join ? '├' : '│';
        const inner = top || bot ? '─'.repeat(bw - 2) : r === mid ? ' <b>' + esc(name) + '</b> ' : ' '.repeat(bw - 2);
        g += (a ? btn(a.i, a.txt) : blankL) + lEdge + inner + rEdge + (b ? btn(b.i, b.txt) : '') + '\n';
      }
    } else {
      // narrow: the box on top, then one line per tie with its label wrapped beneath
      g += '┌' + '─'.repeat(bw - 2) + '┐\n│ <b>' + esc(name) + '</b> │\n└┬' + '─'.repeat(bw - 3) + '┘\n';
      ts.forEach((t, i) => {
        const last = i === ts.length - 1, arrow = t.dir === 'in' ? '<──' : t.dir === 'both' ? '<─>' : '──>';
        g += ' ' + (last ? '└' : '├') + btn(i, arrow + ' ' + nm(t)) + '\n';
        for (const l of wrap(lab(t), avail - 8)) g += ' ' + (last ? ' ' : '│') + '     ' + btn(i, l) + '\n';
      });
    }
    let h = '<p class="muted">' + (two ? 'Left: what calls in, or talks both ways. Right: what it calls.' : 'An arrow to the left calls in. An arrow to the right is called.') + ' Click a line to see what crosses it.</p><pre class="graph">' + g + '</pre><div id="tie-detail"></div>';
    h += '<ul class="ties">' + ts.map((t, i) => '<li><button class="lnk" data-tie="' + i + '">' + (t.dir === 'in' ? '&larr; ' : t.dir === 'both' ? '&harr; ' : '&rarr; ') + esc(t.other.name) + '</button> <span class="muted">' + esc(t.over) + '</span></li>').join('') + '</ul>';
    return h;
  }

  function tieDetail(s, i) {
    const t = tiesOf(s, deep.get(s.id))[i]; if (!t) return '';
    return '<div class="tiebox"><p><b>' + esc(s.name) + '</b> ' + (t.dir === 'in' ? '&larr;' : t.dir === 'both' ? '&harr;' : '&rarr;') + ' ' + sysLink(t.other) + '</p>'
      + (t.over ? '<p>crosses: <code>' + esc(t.over) + '</code>' + (t.mode ? ' <span class="muted">' + esc(t.mode) + '</span>' : '') + (t.critical ? ' <span class="crit">critical</span>' : '') + '</p>' : '')
      + (t.why ? '<p>' + esc(t.why) + '</p>' : '') + (t.code ? '<p>' + codeLink(t.code) + '</p>' : '') + '</div>';
  }

  // a sequence diagram drawn in cells: one column per participant, one row
  // per message, the current step lit
  function seqView(s, dp) {
    const list = dp?.sequences || [];
    if (!list.length) return '<p class="muted">No sequence diagrams for this system yet.</p>';
    const si = Math.min(seqAt[s.id + ':i'] || 0, list.length - 1), sq = list[si];
    const at = Math.min(seqAt[s.id + ':' + si] || 0, sq.steps.length - 1);
    const ps = sq.participants, W = Math.max(12, Math.min(22, Math.floor(84 / ps.length))), col = (id) => Math.max(0, ps.findIndex(p => p.id === id));
    const lane = (k, ch) => { let r = ''; for (let j = 0; j < ps.length; j++) r += (j === k ? ch : '│').padStart(Math.floor(W / 2) + 1).padEnd(W); return r; };
    let g = ps.map(p => { const l = (p.label || p.id).slice(0, W - 1); return l.padStart(Math.floor((W + l.length) / 2)).padEnd(W); }).join('') + '\n' + lane(-1) + '\n';
    sq.steps.forEach((st, k) => {
      const a = col(st.from), b = col(st.to), lo = Math.min(a, b), hi = Math.max(a, b);
      let row = '';
      for (let j = 0; j < ps.length; j++) {
        const c = j * W + Math.floor(W / 2);
        row = row.padEnd(c) + '│';
      }
      const chars = [...row.padEnd(ps.length * W)];
      const x0 = lo * W + Math.floor(W / 2) + 1, x1 = hi * W + Math.floor(W / 2) - 1;
      if (a === b) { const m = (' ↺ ' + st.msg).slice(0, W * 1.6); for (let i = 0; i < m.length; i++) chars[x0 + i] = m[i]; }
      else {
        for (let x = x0; x <= x1; x++) chars[x] = '─';
        chars[a < b ? x1 : x0] = a < b ? '>' : '<';
      }
      // the message sits on its own line above the arrow, so it is never cut short
      const top = [...lane(-1).padEnd(ps.length * W)];
      if (a !== b) { const m = ' ' + st.msg + ' ', start = Math.max(0, a < b ? x0 : Math.min(x1 - m.length + 1, ps.length * W - m.length)); for (let i = 0; i < m.length; i++) top[start + i] = m[i]; }
      const line = (a !== b ? esc(top.join('').trimEnd()) + '\n' : '') + esc(chars.join('').trimEnd());
      g += '<button class="seqrow' + (k === at ? ' on' : '') + '" data-seqstep="' + k + '">' + line + '</button>\n' + lane(-1) + '\n';
    });
    const st = sq.steps[at];
    let h = list.length > 1 ? '<p>' + list.map((q, i) => '<button class="chip" data-seq="' + i + '" aria-pressed="' + (i === si) + '">' + esc(q.title) + '</button>').join(' ') + '</p>' : '<h4>' + esc(sq.title) + '</h4>';
    h += '<pre class="seq">' + g + '</pre>';
    h += '<div class="nav"><button data-seqmove="-1">&larr; step</button><span class="hint">step ' + (at + 1) + ' of ' + sq.steps.length + '</span><button data-seqmove="1">step &rarr;</button></div>';
    h += '<p><b>' + esc(st.msg) + '</b>' + (st.note ? ': ' + esc(st.note) : '') + '</p>' + (st.code ? '<p>' + codeLink(st.code) + '</p>' : '');
    return h;
  }

  function featuresView(s) {
    const fs = feats.filter(f => f.system === s.id && (!fquery || match(f, fquery)));
    const byKind = {}; fs.forEach(f => (byKind[f.kind] ||= []).push(f));
    let h = '<div class="irow"><input id="fq" type="search" placeholder="search ' + s.n + ' features of ' + esc(s.name) + '" aria-label="Search the features of this system" value="' + esc(fquery) + '"></div>';
    if (s.via) h += '<p class="muted">' + s.via + ' more features of other systems are reached through ' + esc(s.name) + '.</p>';
    if (!s.n) h += '<p class="muted">' + esc(s.name) + ' has no commands, keys or options of its own. It works under the systems above it.</p>';
    return h + Object.entries(byKind).map(([k, l]) => '<details open><summary>' + esc(k) + ' <span class="muted">' + l.length + '</span></summary><ul class="res">' + l.map(f => '<li>' + featLink(f) + (f.plain ? ' <span class="muted">' + esc(f.plain.split('. ')[0].slice(0, 90)) + '</span>' : '') + '</li>').join('') + '</ul></details>').join('');
  }

  function systemView(s) {
    const dp = deep.get(s.id), tab = view.tab || 'overview';
    const has = { overview: 1, how: dp?.how || s.tech, ties: 1, features: 1, sequences: dp?.sequences?.length, numbers: dp?.numbers?.length || s.size, history: dp?.history?.length || s.since };
    let h = '<h2 class="sys" style="--c:var(--p' + s.col + ')">' + esc(s.name) + '</h2>';
    h += '<div class="tabs" role="tablist">' + TABS.filter(([k]) => has[k]).map(([k, l]) => '<a role="tab" aria-selected="' + (k === tab) + '" href="' + hashFor({ k: 'system', id: s.id, tab: k }) + '">' + l + '</a>').join('') + '</div><div class="tabbody">';
    if (tab === 'overview') {
      h += '<p class="lead">' + esc(dp?.what || s.plain) + '</p>';
      if (dp?.why) h += '<h4>why it exists</h4><p>' + esc(dp.why) + '</p>';
      if (dp?.surfaces?.text) h += '<h4>where you meet it</h4><p>' + esc(dp.surfaces.text) + '</p>';
      if (s.runs) h += '<h4>how it runs</h4><p>' + esc(s.runs) + '</p>';
      if (s.dataflow) h += '<h4>what goes in and out</h4><p>' + esc(s.dataflow) + '</p>';
      h += '<p class="muted">' + [s.n + ' features', s.since ? 'since ' + esc(s.since) : '', s.lib ? 'library <code>' + esc(s.lib) + '</code>' : '', [].concat(s.docs || []).length ? 'docs ' + docLinks(s.docs) : ''].filter(Boolean).join(' &middot; ') + '</p>';
      if (s.paths?.length) h += '<p class="muted">code: ' + s.paths.map(p => '<a href="' + GH + '/tree/' + esc(D.source.commit) + '/' + esc(p) + '" target="_blank" rel="noopener"><code>' + esc(p) + '</code></a>').join(' ') + '</p>';
      if (dp?.glossary?.length) h += '<h4>words</h4><dl>' + dp.glossary.map(g => '<dt>' + esc(g.term) + '</dt><dd>' + esc(g.text) + '</dd>').join('') + '</dl>';
    } else if (tab === 'how') {
      if (Array.isArray(dp?.how)) h += dp.how.map(sec => '<h4>' + esc(sec.title) + '</h4>' + md(sec.text, dp.refs)).join('');
      else if (dp?.how) h += md(dp.how, dp.refs);
      else h += '<p>' + esc(s.tech) + '</p>';
      if (dp?.failure?.length) h += '<h4>when it goes wrong</h4>' + dp.failure.map(x => x.text ? md(x.text, dp.refs) : '<div class="fail"><p><b>' + esc(x.when) + '</b></p>' + (x.then ? md(x.then, dp.refs) : '') + (x.recover ? '<p class="muted">recovery: ' + esc(x.recover) + '</p>' : '') + '</div>').join('');
      if (s.keyFiles?.length) h += '<h4>key files</h4><ul>' + s.keyFiles.map(c => '<li>' + codeLink(c) + '</li>').join('') + '</ul>';
    } else if (tab === 'ties') h += tiesView(s, dp);
    else if (tab === 'features') h += featuresView(s);
    else if (tab === 'sequences') h += seqView(s, dp);
    else if (tab === 'numbers') h += dp?.numbers?.length ? '<table class="nums">' + dp.numbers.map(x => '<tr><td>' + esc(x.metric) + '</td><td><b>' + esc(x.value) + (x.unit ? ' ' + esc(x.unit) : '') + '</b></td></tr><tr class="how"><td colspan="2">' + esc(x.how) + '</td></tr>').join('') + '</table>' : '<p>binary size of its packages: <b>' + esc(typeof s.size === 'object' ? JSON.stringify(s.size) : s.size) + '</b></p>';
    else if (tab === 'history') h += dp?.history?.length ? '<ol class="hist">' + dp.history.map(x => '<li><span class="muted">' + esc(x.date) + (x.release ? ' ' + esc(x.release) : '') + '</span> ' + esc(x.text) + (x.pr ? ' <a href="' + GH + '/pull/' + esc(x.pr) + '" target="_blank" rel="noopener">#' + esc(x.pr) + '</a>' : '') + '</li>').join('') + '</ol>' : '<p>since ' + esc(s.since) + '</p>';
    return h + '</div>';
  }

  function featureView(f) {
    let h = '<h2>' + esc(f.name) + '</h2><p class="muted">' + esc(f.kind) + ' in ' + sysLink(byId.get(f.system)) + (f.via ? ', reached through ' + sysLink(byId.get(f.via)) : '') + (f.since ? ' &middot; since ' + esc(typeof f.since === 'string' ? f.since : f.since.release || f.since.date) : '') + '</p>';
    if (f.usage) h += '<pre class="use">' + esc(f.usage) + '</pre>';
    h += '<p>' + txt(f) + '</p>';
    if (f.keys?.length) h += '<p>keys: ' + f.keys.map(k => '<kbd>' + esc(k) + '</kbd>').join(' ') + '</p>';
    if (f.flags?.length) h += '<p>flags: ' + f.flags.map(k => '<code>' + esc(typeof k === 'string' ? k : k.name || JSON.stringify(k)) + '</code>').join(' ') + '</p>';
    if (f.type || (f.default != null && f.default !== '')) h += '<p class="muted">' + (f.type ? 'type <code>' + esc(f.type) + '</code> ' : '') + (f.default != null && f.default !== '' ? 'default <code>' + esc(f.default) + '</code>' : '') + '</p>';
    if (f.code?.length) h += '<h4>code</h4><ul>' + f.code.map(c => '<li>' + codeLink(c) + '</li>').join('') + '</ul>';
    if ([].concat(f.docs || []).length) h += '<p>read the docs: ' + docLinks(f.docs) + '</p>';
    const rel = (f.related || []).map(id => featById.get(id)).filter(Boolean);
    if (rel.length) h += '<h4>related</h4><p>' + rel.map(featLink).join(' &middot; ') + '</p>';
    return h;
  }

  function flowView() {
    const f = flow;
    let h = '<h2>' + esc(f.title) + '</h2><p>' + txt(f) + '</p><ol class="steps">' + f.steps.map((st, i) => '<li class="' + (i === f.at ? 'on' : i < f.at ? 'done' : '') + '"><button class="lnk" data-step="' + i + '"><b>' + esc(byId.get(st.system)?.name) + '</b></button> ' + txt(st) + (S.expert && st.code ? '<br>' + codeLink(st.code) : '') + '</li>').join('') + '</ol>';
    return h + '<div class="nav"><button data-act="prev">&larr; back</button><button data-act="play">' + (pk.playing ? 'pause' : 'play') + '</button><button data-act="next">next &rarr;</button></div>';
  }

  function render() {
    const b = $('inside-body');
    const wide = view.k === 'system' || view.k === 'feature';
    $('inside').classList.toggle('wide', wide);
    let h = view.k === 'home' ? '' : crumbs();
    if (query && view.k === 'home') h += searchView();
    else if (view.k === 'home') h += home();
    else if (view.k === 'system') h += systemView(byId.get(view.id));
    else if (view.k === 'feature') h += featureView(feats[view.i]);
    else if (view.k === 'flow' && flow) h += flowView();
    b.innerHTML = h;
    const fq = $('fq');
    if (fq) fq.addEventListener('input', () => { fquery = fq.value.trim().toLowerCase(); apply(); const pos = fq.selectionStart; render(); const n = $('fq'); n.focus(); n.setSelectionRange(pos, pos); });
  }

  function focusOn(s, dist) {
    Object.assign(S.goal, { x: s.x, y: s.y0 + s.h * 0.6, z: s.z, dist, yaw: 0, pitch: 0.3 }); S.dirty = true;
  }
  function overview() {
    const w = bbox.x1 - bbox.x0, tanY = Math.tan((innerWidth < 760 ? 0.85 : 0.7) / 2);
    const tanX = tanY * innerWidth / innerHeight, frac = innerWidth < 760 ? 0.84 : 0.64, p = 0.3;
    const vert = (bbox.y1 - bbox.y0) * Math.cos(p) + (bbox.z1 - bbox.z0) * Math.sin(p);
    const dist = Math.max(w / (2 * tanX * frac), vert / (2 * tanY * (innerWidth < 760 ? 0.72 : 0.9)));
    Object.assign(S.goal, { x: (bbox.x0 + bbox.x1) / 2, y: (bbox.y0 + bbox.y1) / 2 + (innerWidth < 760 ? vert * 0.1 : 0), z: (bbox.z0 + bbox.z1) / 2, dist, yaw: 0, pitch: p });
    S.dirty = true;
  }

  async function loadDeep(id) {
    const s = byId.get(id);
    if (!s?.deep || deep.has(id)) return;
    try { deep.set(id, await (await fetch(self.__deep?.[id] || 'd/deep/' + id + '.json')).json()); } catch { deep.set(id, null); }
    if (view.id === id) render();
  }

  function show(v, push = true) {
    if (v.k !== 'flow') { flow = null; pk.on = false; pk.playing = false; }
    if (v.k === 'system' && v.id !== view.id) fquery = '';
    view = v;
    if (push && location.hash !== hashFor(v)) history.pushState(null, '', hashFor(v));
    if (v.k === 'system') { const s = byId.get(v.id); focusOn(s, 24 + s.h * 2.2); loadDeep(v.id); }
    if (v.k === 'feature') { const s = byId.get(feats[v.i].system); view.id = s.id; focusOn(s, 12 + s.h * 1.6); }
    if (v.k === 'flow') { startFlow(v.fi); return; }
    if (v.k === 'home') overview();
    apply(); render(); onMove?.();
  }
  function startFlow(i) { flow = { ...flows[i], at: 0 }; view = { k: 'flow', id: flows[i].id, fi: i }; goStep(0); pk.playing = !S.reduced; render(); }
  const top = (s) => [s.x, s.y0 + 0.3 + s.h + 0.2, s.z];
  function goStep(i) {
    if (!flow) return;
    i = Math.max(0, Math.min(flow.steps.length - 1, i));
    const from = flow.at; flow.at = i;
    const s = byId.get(flow.steps[i].system), a = byId.get(flow.steps[from]?.system);
    if (i === from + 1 && a && a !== s && !S.reduced) {
      // an arc through the air from one roof to the next
      const p0 = top(a), p1 = top(s), lift = 2 + Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) * 0.15;
      pk.path = Array.from({ length: 13 }, (_, k) => { const t = k / 12; return [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t + Math.sin(t * Math.PI) * lift, p0[2] + (p1[2] - p0[2]) * t]; });
    } else pk.path = [top(s)];
    pk.len = pathLen(pk.path); pk.u = 0; pk.on = true; pk.wait = 0;
    focusOn(s, 30);
    apply(); render();
  }
  const pathLen = (p) => { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]); return l; };
  function pointAt(p, u) {
    for (let i = 1; i < p.length; i++) {
      const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]);
      if (u <= l) { const t = l ? u / l : 0; return p[i - 1].map((v, k) => v + (p[i][k] - v) * t); }
      u -= l;
    }
    return p[p.length - 1];
  }

  function tick(dt, cb) {
    cb[45] = 1; cb[49] = (query || fquery) ? 1 : 0; cb[48] = pk.on ? 1 : 0;
    if (!pk.on) return;
    if (pk.u < pk.len) { pk.u = Math.min(pk.len, pk.u + dt * 14); S.dirty = true; }
    else if (pk.playing && flow) { pk.wait += dt; if (pk.wait > 2.6) { if (flow.at < flow.steps.length - 1) goStep(flow.at + 1); else { pk.playing = false; render(); } } }
    const [x, y, z] = pointAt(pk.path, pk.u); cb[46] = x; cb[47] = z; cb[50] = y;
  }

  function select(id) {
    if (id >= 600000) { const f = feats[id - 600000]; if (f) show({ k: 'feature', i: f.i, id: f.system }); }
    else if (id >= 500000 && sys[id - 500000]) show({ k: 'system', id: sys[id - 500000].id, tab: 'overview' });
  }
  function hoverText(id) {
    if (id >= 600000) { const f = feats[id - 600000]; return f ? f.name + ' · ' + f.kind : ''; }
    if (id >= 500000) { const s = sys[id - 500000]; return s ? s.name + ' · ' + s.n + ' features' : ''; }
    return '';
  }

  $('inside-body').addEventListener('click', (ev) => {
    const a = ev.target.closest('a[href^="#internals"]');
    if (a) { ev.preventDefault(); query = ''; $('iq').value = ''; const v = parse(a.getAttribute('href')); if (v) show(v); return; }
    const t = ev.target.closest('button'); if (!t) return;
    const d = t.dataset, s = view.id && byId.get(view.id);
    if (d.tie && s) { const box = $('tie-detail'); box.innerHTML = tieDetail(s, +d.tie); box.scrollIntoView({ block: 'nearest' }); }
    else if (d.seq && s) { seqAt[s.id + ':i'] = +d.seq; render(); }
    else if (d.seqstep && s) { seqAt[s.id + ':' + (seqAt[s.id + ':i'] || 0)] = +d.seqstep; render(); }
    else if (d.seqmove && s) { const k = s.id + ':' + (seqAt[s.id + ':i'] || 0); const n = (deep.get(s.id)?.sequences?.[seqAt[s.id + ':i'] || 0]?.steps.length || 1) - 1; seqAt[k] = Math.max(0, Math.min(n, (seqAt[k] || 0) + +d.seqmove)); render(); }
    else if (d.step) { pk.playing = false; goStep(+d.step); }
    else if (d.act === 'next') { pk.playing = false; goStep(flow.at + 1); }
    else if (d.act === 'prev') { pk.playing = false; goStep(flow.at - 1); }
    else if (d.act === 'play') { pk.playing = !pk.playing; if (pk.playing && flow.at === flow.steps.length - 1) goStep(0); render(); }
  });
  addEventListener('popstate', () => { if (S.mode !== 'internals' || !D) return; const v = parse(location.hash); if (v) show(v, false); });
  $('iq').addEventListener('input', () => { query = $('iq').value.trim().toLowerCase(); if (query && view.k !== 'home') show({ k: 'home' }); else { apply(); render(); } });
  $('depth').addEventListener('click', () => { S.expert = !S.expert; $('depth').setAttribute('aria-pressed', S.expert); $('depth').textContent = S.expert ? 'expert' : 'plain'; render(); });

  let loading = null;
  return {
    async open() {
      if (!loading) loading = fetch('d/internals.json').then(r => r.json()).then(d => { D = d; prepare(); upload(); });
      await loading;
      const v = parse(location.hash) || { k: 'home' };
      show(v, false);
      if (!location.hash.startsWith('#internals')) history.replaceState(null, '', '#internals');
    },
    close() { if (location.hash.startsWith('#internals')) history.replaceState(null, '', location.pathname + location.search); },
    tick, select, hoverText, show, startFlow, goStep,
    folded(f, id) { const out = []; for (let i = 0; i < sys.length; i++) if (f[i] === id) out.push({ label: sys[i].name }); return out; },
    get ready() { return !!D; }, get stats() { return D && { systems: sys.length, features: feats.length, flows: flows.length }; },
  };
}
