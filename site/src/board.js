// The internals page: a runtime map of what runs when you use tuios, with a
// page per system. A flow plays on the map as a packet that hops from part to
// part, one step at a time.
import { createRuntimeMap } from './runtime.js';

const GH = 'https://github.com/Gaurav-Gosain/tuios';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// the systems by layer, top to bottom; a layer has a palette slot for its colour
const LAYERS = [
  { id: 'agents', name: 'agents', col: 12, systems: ['agents', 'tml'] },
  { id: 'apps', name: 'other front ends', col: 15, systems: ['web', 'guios', 'mobile'] },
  { id: 'tui', name: 'the terminal UI', col: 9, systems: ['layout', 'input', 'copy', 'sidebar', 'appearance', 'config', 'plugins', 'cli'] },
  { id: 'client', name: 'client and renderer', col: 10, systems: ['client', 'render'] },
  { id: 'wire', name: 'protocol and wire', col: 18, systems: ['trp', 'transfer', 'hosts'] },
  { id: 'daemon', name: 'daemon and sessions', col: 8, systems: ['daemon', 'sessions', 'toolkit'] },
  { id: 'vt', name: 'terminal emulator', col: 17, systems: ['vt'] },
  { id: 'os', name: 'OS and PTY', col: 14, systems: ['pty'] },
  { id: 'side', name: 'libraries and build', col: 11, systems: ['libraries', 'build'] },
];
const SHORT = { daemon: 'Daemon', client: 'Client', pty: 'PTY', vt: 'VT', render: 'Renderer', appearance: 'Themes', layout: 'Layout', input: 'Input', copy: 'Copy mode', config: 'Config', cli: 'CLI', sessions: 'Sessions', sidebar: 'Rail', agents: 'Agents', tml: 'TML', plugins: 'Plugins', hosts: 'Hosts', trp: 'TRP', transfer: 'Transfer', web: 'Web', guios: 'guios', mobile: 'Phone', libraries: 'Libraries', build: 'Build', toolkit: 'Helpers' };
const TABS = [['overview', 'at a glance'], ['how', 'how it works'], ['ties', 'ties'], ['features', 'features'], ['sequences', 'sequences'], ['history', 'history']];
// end-to-end figures that a test records; docs/perf.md has the method
const MEASURED = {
  'key-to-shell': 'A key shows on screen 8.2 ms after you press it (p50, one pane). The slowest 1% take 9.6 ms.',
  'output-to-pixels': 'A key shows on screen 8.2 ms after you press it (p50, one pane). The slowest 1% take 9.6 ms.',
};

export function createBoard({ S, $ }) {
  let D = null, sys = [], feats = [], edges = [], flows = [], byId = new Map(), featById = new Map(), layers = [];
  let view = { k: 'home' }, flow = null, query = '', fquery = '', playing = false, timer = 0, map = null, cwPage = 7.8;
  const deep = new Map(), seqAt = {};
  const page = $('ipage'), stage = $('imap'), strip = $('istrip');

  function prepare() {
    sys = D.systems.map((s, i) => ({ ...s, i, n: 0 }));
    sys.forEach(s => byId.set(s.id, s));
    const order = [...D.features].sort((a, b) => (byId.get(a.system)?.i ?? 999) - (byId.get(b.system)?.i ?? 999) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
    feats = order.filter(f => byId.has(f.system)).map((f, i) => ({ ...f, i }));
    feats.forEach(f => { byId.get(f.system).n++; if (f.id) featById.set(f.id, f); });
    // a system no layer names joins the terminal UI layer
    const placed = new Set(LAYERS.flatMap(l => l.systems));
    const extra = sys.filter(s => !placed.has(s.id)).map(s => s.id);
    layers = LAYERS.map(l => ({ ...l, list: [...l.systems, ...(l.id === 'tui' ? extra : [])].map(id => byId.get(id)).filter(Boolean) }));
    layers.forEach(L => L.list.forEach(s => { s.col = L.col; s.layer = L; }));
    edges = (D.edges || []).filter(ed => byId.has(ed.from) && byId.has(ed.to) && ed.from !== ed.to);
    flows = (D.flows || []).map(f => ({ ...f }));
    map = createRuntimeMap({
      root: stage, systems: byId,
      onOpen: (id) => byId.has(id) && show({ k: 'system', id, tab: 'overview' }),
      onHover: (n, s) => '<b class="c' + n.col + '">' + esc(n.inner ? map.nodeName(n.id) : n.title) + '</b>' + (s ? '<br>' + esc(first(s.plain)) + '<br><span class="muted">' + esc(s.name) + ', ' + s.n + ' features. Click to open.</span>' : ''),
    });
  }
  const first = (t) => String(t || '').split(/(?<=\.)\s/)[0];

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
    const parts = ['<a class="lnk" href="#internals">map</a>'];
    const s = view.id && byId.get(view.id);
    if (s) { parts.push('<span class="muted">' + esc(s.layer?.name) + '</span>'); parts.push(view.k === 'system' ? '<b>' + esc(s.name) + '</b>' : sysLink(s)); }
    if (view.k === 'feature') parts.push('<b>' + esc(feats[view.i].name) + '</b>');
    return '<a class="back" href="#internals">&larr; back to the map</a><nav class="crumbs" aria-label="Breadcrumb">' + parts.join(' <span class="muted">&rsaquo;</span> ') + '</nav>';
  }

  // the left column: every system as a chip, by layer
  function side() {
    if (query) return searchView();
    let h = '<p class="muted">The map shows what runs when you use tuios. Click a box or a name to read how it works.</p>';
    if (flows.some(f => f.id === 'tour')) h += '<p><a class="tour" href="#internals/flow/tour">How tuios works in 5 minutes &rsaquo;</a></p>';
    return h + sideChips();
  }
  function sideChips() {
    return layers.filter(L => L.list.length).map(L => '<h3>' + esc(L.name) + '</h3><div class="chips">' + L.list.map(s => '<a class="chip' + (view.id === s.id && view.k !== 'flow' ? ' on' : '') + '" style="--c:var(--p' + s.col + ')" href="#internals/sys/' + esc(s.id) + '">' + esc(SHORT[s.id] || s.name) + ' <span class="muted">' + s.n + '</span></a>').join('') + '</div>').join('');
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
    const pw = page.clientWidth || innerWidth - 16;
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
    return h + Object.entries(byKind).map(([k, l]) => '<details open><summary>' + esc(k) + ' <span class="muted">' + l.length + '</span></summary><ul class="res">' + l.map(f => '<li>' + featLink(f) + (f.plain ? ' <span class="muted">' + esc(f.plain.split(/(?<=\.)\s/)[0]) + '</span>' : '') + '</li>').join('') + '</ul></details>').join('');
  }

  // the system diagram: the system box lists its packages; what calls it stands
  // on the left, what it calls on the right, each label wrapped to fit
  function diagram(s, dp) {
    const ts = tiesOf(s, dp).sort((a, b) => (b.critical ? 1 : 0) - (a.critical ? 1 : 0) || (b.weight || 0) - (a.weight || 0));
    const left = [], right = [];
    for (const t of ts) (t.dir === 'in' ? left : t.dir === 'out' ? right : left.length <= right.length ? left : right).push(t);
    const pk = (s.paths || []).map(p => p.replace(/^internal\//, '').replace(/\/$/, ''));
    const name = SHORT[s.id] || s.name;
    const bw = Math.min(26, Math.max(name.length, ...pk.map(p => p.length)) + 4);
    const avail = Math.floor((page.clientWidth - 48) / cwPage);
    const nW = Math.max(6, ...ts.map(t => (SHORT[t.other.id] || t.other.name).length)) + 1;
    const A = Math.min(30, Math.floor((avail - bw) / 2) - nW - 3);
    const link = (o, w) => '<a href="#internals/sys/' + esc(o.id) + '"><u>' + esc(SHORT[o.id] || o.name) + '</u></a>' + ' '.repeat(Math.max(0, w - (SHORT[o.id] || o.name).length));
    const lab = (t) => (t.first || t.over || t.mode || '').split(/;\s*/)[0];
    const pkRows = pk.slice(0, 8).map(p => p.length > bw - 3 ? p.slice(0, bw - 4) + '~' : p);
    if (A < 12) {
      // a narrow screen: the box, then the ties as a list that wraps
      let g = '┌' + '─'.repeat(bw - 2) + '┐\n│ <b>' + esc(name.padEnd(bw - 3)) + '</b>│\n' + pkRows.map(p => '│ <i>' + esc(p.padEnd(bw - 3)) + '</i>│\n').join('') + '└' + '─'.repeat(bw - 2) + '┘';
      const li = (t, arrow) => '<li>' + arrow + ' <a href="#internals/sys/' + esc(t.other.id) + '">' + esc(SHORT[t.other.id] || t.other.name) + '</a> <span class="muted">' + esc(lab(t)) + '</span></li>';
      return '<pre class="dia">' + g + '</pre>' + (left.length ? '<p class="muted">calls in</p><ul class="tlist">' + left.slice(0, 8).map(t => li(t, t.dir === 'both' ? '&#8596;' : '&middot;')).join('') + '</ul>' : '') + (right.length ? '<p class="muted">calls out</p><ul class="tlist">' + right.slice(0, 8).map(t => li(t, t.dir === 'both' ? '&#8596;' : '&middot;')).join('') + '</ul>' : '');
    }
    // wrap a label into lines of at most A - 2 cells
    const wrap = (t) => { const out = []; let cur = ''; for (const w of lab(t).split(/\s+/).filter(Boolean)) { const ww = w.length > A - 4 ? w.slice(0, A - 5) + '~' : w; if (cur && cur.length + 1 + ww.length > A - 4) { out.push(cur); cur = ww; } else cur = cur ? cur + ' ' + ww : ww; } if (cur || !out.length) out.push(cur); return out.slice(0, 3); };
    const MAX = 7, rowsOf = (list) => { const r = []; list.slice(0, MAX).forEach((t, k) => { if (k) r.push(null); wrap(t).forEach((l, j) => r.push({ t, l, j })); }); return r; };
    const L = rowsOf(left), R = rowsOf(right);
    const inner = Math.max(L.length, R.length, pkRows.length + 1);
    const rows = inner + 2, offL = 1 + Math.floor((inner - L.length) / 2), offR = 1 + Math.floor((inner - R.length) / 2);
    let g = '';
    for (let r = 0; r < rows; r++) {
      const a = L[r - offL], b = R[r - offR], topR = r === 0, bot = r === rows - 1;
      let lhs = ' '.repeat(nW + A);
      if (a && a.j === 0) lhs = link(a.t.other, nW) + (a.t.dir === 'both' ? '◂' : '─') + '<em>' + esc((' ' + a.l + ' ').padEnd(A - 2, '─')) + '</em>▸';
      else if (a) lhs = ' '.repeat(nW + 1) + '<em>' + esc((' ' + a.l).padEnd(A - 2)) + '</em> ';
      const le = topR ? '┌' : bot ? '└' : a && a.j === 0 ? '┤' : '│', re = topR ? '┐' : bot ? '┘' : b && b.j === 0 ? '├' : '│';
      const body = topR || bot ? '─'.repeat(bw - 2) : r === 1 ? ' <b>' + esc(name.padEnd(bw - 3)) + '</b>' : pkRows[r - 2] ? ' <i>' + esc(pkRows[r - 2].padEnd(bw - 3)) + '</i>' : ' '.repeat(bw - 2);
      let rhs = '';
      if (b && b.j === 0) rhs = (b.t.dir === 'both' ? '◂' : '─') + '<em>' + esc((' ' + b.l + ' ').padEnd(A - 2, '─')) + '</em>▸' + link(b.t.other, 0);
      else if (b) rhs = ' <em>' + esc(' ' + b.l) + '</em>';
      g += lhs + le + body + re + rhs + '\n';
    }
    const more = Math.max(0, left.length - MAX) + Math.max(0, right.length - MAX);
    return '<pre class="dia">' + g + '</pre>' + (more ? '<p class="muted">' + more + ' more ties are on the ties tab.</p>' : '');
  }

  // machine code of every system as a bar, this one lit
  function codeChart(s) {
    const xs = sys.filter(x => x.mcode).sort((a, b) => b.mcode - a.mcode);
    if (!xs.length || !s.mcode) return '';
    const max = xs[0].mcode, kb = (v) => v >= 1024 ? (v / 1024).toFixed(2) + ' MB' : Math.round(v) + ' KB';
    return '<h4>machine code, by system</h4>' + xs.map(x => '<a class="bar' + (x.id === s.id ? ' on' : '') + '" href="#internals/sys/' + esc(x.id) + '"><span class="n">' + esc(SHORT[x.id] || x.name) + '</span><span class="b" style="width:' + Math.max(1, x.mcode / max * 100) + '%"></span><span class="v">' + kb(x.mcode) + '</span></a>').join('');
  }
  // two or three lines to try it: commands first, then keys
  function tryIt(dp) {
    const su = dp?.surfaces || {}, out = [];
    for (const id of [].concat(su.commands || [])) { const f = featById.get(id); if (f?.usage && out.length < 2) out.push('<div class="try"><code>' + esc(f.usage.replace(/ \[flags\]/, '')) + '</code><br><span>' + esc(first(f.plain)) + '</span></div>'); }
    for (const id of [].concat(su.keys || [])) { const f = featById.get(id); if (f?.keys?.length && out.length < 3) out.push('<div class="try"><kbd>' + esc([].concat(f.keys)[0]) + '</kbd> ' + esc(f.name) + '<br><span>' + esc(first(f.plain)) + '</span></div>'); }
    return out.length ? '<h4>try it</h4>' + out.join('') : '';
  }

  function systemView(s) {
    const dp = deep.get(s.id), tab = view.tab || 'overview';
    const has = { overview: 1, how: dp?.how || s.tech, ties: 1, features: 1, sequences: dp?.sequences?.length, history: dp?.history?.length || s.since };
    let h = crumbs() + '<h2 class="sys" style="--c:var(--p' + s.col + ')">' + esc(s.name) + '</h2>';
    h += '<p class="lead">' + esc(dp?.what || s.plain) + '</p>' + diagram(s, dp);
    h += '<div class="tabs" role="tablist">' + TABS.filter(([k]) => has[k]).map(([k, l]) => '<a role="tab" aria-selected="' + (k === tab) + '" href="' + hashFor({ k: 'system', id: s.id, tab: k }) + '">' + l + (k === 'features' ? ' <span class="muted">' + s.n + '</span>' : '') + '</a>').join('') + '</div><div class="tabbody">';
    if (tab === 'overview') {
      const t = tryIt(dp), c = codeChart(s);
      if (t || c) h += '<div class="glance">' + (t ? '<div>' + t + '</div>' : '') + (c ? '<div>' + c + '</div>' : '') + '</div>';
      const nums = (dp?.numbers || []).filter(x => !/machine code/i.test(x.metric) || /saved/i.test(x.metric));
      if (nums.length) h += '<h4>numbers</h4><div class="tiles">' + nums.map(x => '<div class="tile" title="' + esc(x.how) + '"><div class="big">' + esc(x.value) + (x.unit ? ' <small>' + esc(x.unit) + '</small>' : '') + '</div><div class="l">' + esc(x.metric) + '</div></div>').join('') + '</div>';
      if (dp?.why) h += '<h4>why it exists</h4><p>' + esc(dp.why) + '</p>';
      if (dp?.surfaces?.text) h += '<h4>where you meet it</h4><p>' + esc(dp.surfaces.text) + '</p>';
      if (s.runs) h += '<h4>how it runs</h4><p>' + esc(s.runs) + '</p>';
      if (s.dataflow) h += '<h4>what goes in and out</h4><p>' + esc(s.dataflow) + '</p>';
      if (dp?.glossary?.length) h += '<h4>words</h4><dl>' + dp.glossary.map(g => '<dt>' + esc(g.term) + '</dt><dd>' + esc(g.text) + '</dd>').join('') + '</dl>';
      h += '<p class="muted">' + [s.n + ' features', s.since ? 'since ' + esc(s.since) : '', s.lib ? 'library <code>' + esc(s.lib) + '</code>' : '', [].concat(s.docs || []).length ? 'docs ' + docLinks(s.docs) : ''].filter(Boolean).join(' &middot; ') + '</p>';
      if (s.paths?.length) h += '<p class="muted">code: ' + s.paths.map(p => '<a href="' + GH + '/tree/' + esc(D.source.commit) + '/' + esc(p) + '" target="_blank" rel="noopener"><code>' + esc(p) + '</code></a>').join(' ') + '</p>';
      if (!dp && s.deep) h += '<p class="muted">Loading the page.</p>';
    } else if (tab === 'how') {
      if (Array.isArray(dp?.how)) h += dp.how.map(sec => '<h4>' + esc(sec.title) + '</h4>' + md(sec.text, dp.refs)).join('');
      else if (dp?.how) h += md(dp.how, dp.refs);
      else h += '<p>' + esc(s.tech) + '</p>';
      if (dp?.failure?.length) h += '<h4>when it goes wrong</h4>' + dp.failure.map(x => x.text ? md(x.text, dp.refs) : '<div class="fail"><p><b>' + esc(x.when) + '</b></p>' + (x.then ? md(x.then, dp.refs) : '') + (x.recover ? '<p class="muted">recovery: ' + esc(x.recover) + '</p>' : '') + '</div>').join('');
      if (s.keyFiles?.length) h += '<h4>key files</h4><ul>' + s.keyFiles.map(c => '<li>' + codeLink(c) + '</li>').join('') + '</ul>';
    } else if (tab === 'ties') h += tiesView(s, dp);
    else if (tab === 'features') h += featuresView(s);
    else if (tab === 'sequences') h += seqView(s, dp);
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

  // the strip under the map: the caption of the current step and every flow
  function stripView() {
    let cap;
    if (flow) {
      const st = flow.steps[flow.at], s = byId.get(st.system), n = flow.node;
      cap = '<div class="ch"><b class="ft">' + esc(flow.title) + '</b> <span class="muted">step ' + (flow.at + 1) + ' of ' + flow.steps.length + (n ? ', in the ' + esc(map.nodeName(n.id)) : '') + '</span>'
        + '<span class="ctl"><button data-act="prev" aria-label="Back one step">&larr;</button><button data-act="play">' + (playing ? 'pause' : 'play') + '</button><button data-act="next" aria-label="Next step">&rarr;</button><button data-act="close">map</button></span></div>'
        + '<p class="st">' + txt(st) + ' <span class="muted">' + sysLink(s) + (S.expert && st.code ? ' &middot; ' + codeLink(st.code) : '') + '</span></p>'
        + '<div class="dots">' + flow.steps.map((_, i) => '<button data-step="' + i + '" class="' + (i === flow.at ? 'on' : i < flow.at ? 'done' : '') + '" aria-label="Step ' + (i + 1) + '"></button>').join('') + '</div>'
        + (MEASURED[flow.id] ? '<p class="meas">' + esc(MEASURED[flow.id]) + ' <a href="' + GH + '/blob/' + esc(D.source.commit) + '/docs/perf.md#2026-08-input-latency" target="_blank" rel="noopener">read the method</a></p>' : '');
    } else cap = '<div class="ch"><b class="ft">Watch a flow.</b> <span class="muted">Pick one below. A dot moves from part to part, and each step lights up.</span></div><p class="muted keys">In a flow, use the arrow keys or j and k to step. Space pauses the flow. Esc goes back to the map.</p>';
    return '<div class="cap">' + cap + '</div><div class="flows">' + flows.map((f, i) => '<a class="f' + (flow?.id === f.id ? ' on' : '') + '" href="#internals/flow/' + esc(f.id) + '">' + esc(f.title) + '</a>').join('') + '</div>';
  }

  function render() {
    const onPage = view.k === 'system' || view.k === 'feature';
    $('inside').classList.toggle('paged', onPage);
    $('inside-body').innerHTML = side();
    page.hidden = !onPage; stage.hidden = onPage; strip.hidden = onPage;
    if (onPage) page.innerHTML = view.k === 'system' ? systemView(byId.get(view.id)) : crumbs() + featureView(feats[view.i]);
    else strip.innerHTML = stripView();
    const fq = $('fq');
    if (fq) fq.addEventListener('input', () => { fquery = fq.value.trim().toLowerCase(); const pos = fq.selectionStart; render(); const n = $('fq'); n.focus(); n.setSelectionRange(pos, pos); });
  }
  function fitMap() {
    if (!map || stage.hidden) return;
    // the map takes the room the strip leaves
    if (innerWidth > 760) stage.style.bottom = (strip.offsetHeight + 10) + 'px'; else stage.style.bottom = '';
    const r = stage.getBoundingClientRect();
    map.fit(r.width, r.height);
  }
  function measure() {
    const p = document.createElement('pre'); p.className = 'dia'; p.style.cssText = 'position:absolute;visibility:hidden'; p.textContent = 'x'.repeat(50);
    page.appendChild(p); cwPage = p.getBoundingClientRect().width / 50 || 7.8; p.remove();
  }

  async function loadDeep(id) {
    const s = byId.get(id);
    if (!s?.deep || deep.has(id)) return;
    try { deep.set(id, await (await fetch(self.__deep?.[id] || 'd/deep/' + id + '.json')).json()); } catch { deep.set(id, null); }
    if (view.id === id) render();
  }

  function show(v, push = true) {
    const was = view;
    if (v.k !== 'flow') { flow = null; playing = false; clearTimeout(timer); }
    if (v.k === 'system' && v.id !== view.id) fquery = '';
    if (v.k === 'system' && v.tab === 'numbers') v.tab = 'overview';
    view = v;
    if (push && location.hash !== hashFor(v)) history.pushState(null, '', hashFor(v));
    if (v.k === 'system') loadDeep(v.id);
    if (v.k === 'feature') view.id = feats[v.i].system;
    if (v.k === 'flow') { render(); fitMap(); startFlow(v.fi); return; }
    render();
    if (v.k === 'home') { fitMap(); map.clear(); }
    if (v.k !== was.k || v.id !== was.id) { page.scrollTop = 0; $('inside').scrollTop = 0; }
    if (v.k === 'system' && !page.hidden) { measure(); render(); }
  }
  function startFlow(i) { flow = { ...flows[i], at: 0 }; view = { k: 'flow', id: flows[i].id, fi: i }; playing = !S.reduced; goStep(0); }
  function goStep(i) {
    if (!flow) return;
    flow.at = Math.max(0, Math.min(flow.steps.length - 1, i));
    flow.node = map.step(flow, flow.at, S.reduced);
    strip.innerHTML = stripView();
    strip.querySelector('.flows a.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    clearTimeout(timer);
    // a step stays long enough to read its caption
    if (playing) timer = setTimeout(() => { if (!flow) return; if (flow.at < flow.steps.length - 1) goStep(flow.at + 1); else { playing = false; strip.innerHTML = stripView(); } }, Math.max(3000, (flow.steps[flow.at].plain || '').length * 40));
  }
  function setPlay(on) { playing = on; if (on && flow.at === flow.steps.length - 1) goStep(0); else goStep(flow.at); }

  // keys: arrows or j/k step a flow, space pauses it, Escape goes back to the map
  function key(ev) {
    const k = ev.key;
    if (ev.target.closest?.('input, textarea')) return false;
    if (k === 'Escape') { if (view.k !== 'home') { show({ k: 'home' }); return true; } return false; }
    if (view.k !== 'flow' || !flow) return false;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'j' || k === 'l') { playing = false; goStep(flow.at + 1); return true; }
    if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'k' || k === 'h') { playing = false; goStep(flow.at - 1); return true; }
    if (k === ' ') { setPlay(!playing); return true; }
    return false;
  }

  $('inside').addEventListener('click', (ev) => {
    const a = ev.target.closest('a[href^="#internals"]');
    if (a) { ev.preventDefault(); query = ''; $('iq').value = ''; const v = parse(a.getAttribute('href')); if (v) show(v); return; }
    const t = ev.target.closest('button'); if (!t) return;
    const d = t.dataset, s = view.id && byId.get(view.id);
    if (d.tie && s) { const box = $('tie-detail'); box.innerHTML = tieDetail(s, +d.tie); box.scrollIntoView({ block: 'nearest' }); }
    else if (d.seq && s) { seqAt[s.id + ':i'] = +d.seq; render(); }
    else if (d.seqstep && s) { seqAt[s.id + ':' + (seqAt[s.id + ':i'] || 0)] = +d.seqstep; render(); }
    else if (d.seqmove && s) { const k = s.id + ':' + (seqAt[s.id + ':i'] || 0); const n = (deep.get(s.id)?.sequences?.[seqAt[s.id + ':i'] || 0]?.steps.length || 1) - 1; seqAt[k] = Math.max(0, Math.min(n, (seqAt[k] || 0) + +d.seqmove)); render(); }
    else if (d.step && flow) { playing = false; goStep(+d.step); }
    else if (d.act === 'next' && flow) { playing = false; goStep(flow.at + 1); }
    else if (d.act === 'prev' && flow) { playing = false; goStep(flow.at - 1); }
    else if (d.act === 'play' && flow) setPlay(!playing);
    else if (d.act === 'close') show({ k: 'home' });
  });
  addEventListener('popstate', () => { if (S.mode !== 'internals' || !D) return; const v = parse(location.hash); if (v) show(v, false); });
  addEventListener('resize', () => { if (S.mode !== 'internals' || !D) return; fitMap(); if (view.k === 'system') { measure(); render(); } });
  $('iq').addEventListener('input', () => { query = $('iq').value.trim().toLowerCase(); $('inside-body').innerHTML = side(); });
  $('depth').addEventListener('click', () => { S.expert = !S.expert; $('depth').setAttribute('aria-pressed', S.expert); $('depth').textContent = S.expert ? 'expert' : 'plain'; render(); });

  let loading = null;
  return {
    async open() {
      if (!loading) loading = fetch('d/internals.json').then(r => r.json()).then(d => { D = d; prepare(); });
      await loading;
      const v = parse(location.hash) || { k: 'home' };
      show(v, false);
      if (!location.hash.startsWith('#internals')) history.replaceState(null, '', '#internals');
    },
    close() { flow = null; playing = false; clearTimeout(timer); map?.show(true); if (location.hash.startsWith('#internals')) history.replaceState(null, '', location.pathname + location.search); },
    key, show,
    get ready() { return !!D; }, get stats() { return D && { systems: sys.length, features: feats.length, flows: flows.length }; },
  };
}
