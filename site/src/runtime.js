// The runtime map: what runs, and what crosses between the parts, drawn in
// text cells. A flow plays on it as a packet that hops from part to part. A
// wide screen gets the landscape layout, a phone the tall one.

// the parts inside the daemon; a flow lights the exact one it touches
const INNER = [
  { id: 'd-sess', sys: 'sessions', t: ['sessions', 'layout'], short: 'sessions' },
  { id: 'd-agent', sys: 'agents', t: ['agent', 'state'], short: 'agent state' },
  { id: 'd-xfer', sys: 'transfer', t: ['file', 'transfers'], short: 'transfers' },
  { id: 'd-plug', sys: 'plugins', t: ['plugin', 'host'], short: 'plugin host' },
  { id: 'd-vt', sys: 'vt', t: ['VT per', 'pane'], short: 'VT per pane' },
  { id: 'd-ring', sys: 'daemon', t: ['replay', 'ring'], short: 'replay ring' },
];

const WIDE = {
  W: 124, H: 44,
  nodes: [
    { id: 'term', x: 14, y: 1, w: 22, h: 5, title: 'your terminal', sub: ['kitty, Ghostty, any'], sys: 'render', col: 9 },
    { id: 'tab', x: 62, y: 1, w: 20, h: 5, title: 'browser tab', sub: ['tuios in a page'], sys: 'web', col: 15 },
    { id: 'client', x: 14, y: 9, w: 22, h: 6, title: 'tuios client', sub: ['input, layout,', 'renderer, own VT'], sys: 'client', col: 10 },
    { id: 'guios', x: 40, y: 9, w: 18, h: 6, title: 'guios', sub: ['desktop app,', 'GPU window'], sys: 'guios', col: 15 },
    { id: 'web', x: 62, y: 9, w: 20, h: 6, title: 'tuios-web', sub: ['one client', 'per tab'], sys: 'web', col: 15 },
    { id: 'phone', x: 88, y: 9, w: 18, h: 6, title: 'phone app', sub: ['Android,', 'paired once'], sys: 'mobile', col: 15 },
    { id: 'trp', x: 88, y: 18, w: 18, h: 4, title: 'TRP server', sub: ['QUIC, tuios://'], sys: 'trp', col: 18 },
    { id: 'daemon', x: 11, y: 23, w: 76, h: 9, title: 'tuios daemon', sub: [], sys: 'daemon', col: 8 },
    ...INNER.map((n, i) => ({ id: n.id, parent: 'daemon', x: 13 + i * 12, y: 26, w: 11, h: 4, title: n.t[0], sub: [n.t[1]], sys: n.sys, col: 8, inner: true })),
    { id: 'remote', x: 98, y: 23, w: 24, h: 8, title: 'another machine', sub: ['its own daemon,', 'its own panes'], sys: 'hosts', col: 18 },
    { id: 'shell', x: 12, y: 37, w: 18, h: 5, title: 'PTY · shell', sub: ['zsh, fish, bash'], sys: 'pty', col: 14 },
    { id: 'prog', x: 33, y: 37, w: 18, h: 5, title: 'PTY · program', sub: ['vim, htop, ssh'], sys: 'pty', col: 14 },
    { id: 'agent', x: 54, y: 37, w: 20, h: 5, title: 'PTY · agent', sub: ['Claude Code, Codex'], sys: 'agents', col: 12 },
    { id: 'plugins', x: 78, y: 37, w: 16, h: 5, title: 'plugins', sub: ['own processes'], sys: 'plugins', col: 9 },
    { id: 'rex', x: 102, y: 37, w: 14, h: 5, title: 'Rex', sub: ['agent server'], sys: 'plugins', col: 9 },
  ],
  edges: [
    { a: 'term', b: 'client', pts: [[25, 5], [25, 9]], label: [27, 7, 'keys down, cells up'] },
    { a: 'tab', b: 'web', pts: [[72, 5], [72, 9]], label: [74, 7, 'sip stream'] },
    { a: 'client', b: 'daemon', pts: [[25, 14], [25, 19], [49, 19], [49, 23]] },
    { a: 'guios', b: 'daemon', pts: [[49, 14], [49, 23]] },
    { a: 'web', b: 'daemon', pts: [[72, 14], [72, 19], [49, 19], [49, 23]] },
    { a: 'trp', b: 'daemon', pts: [[88, 19], [49, 19], [49, 23]] },
    { a: 'phone', b: 'trp', pts: [[97, 14], [97, 18]], label: [99, 16, 'QUIC or SSH'] },
    { a: 'daemon', b: 'remote', pts: [[86, 27], [98, 27]], label: [88, 26, 'host link'], label2: [88, 28, 'SSH or TRP'] },
    { a: 'daemon', b: 'shell', pts: [[40, 31], [40, 34], [21, 34], [21, 37]] },
    { a: 'daemon', b: 'prog', pts: [[40, 31], [40, 34], [42, 34], [42, 37]] },
    { a: 'daemon', b: 'agent', pts: [[40, 31], [40, 34], [64, 34], [64, 37]] },
    { a: 'daemon', b: 'plugins', pts: [[40, 31], [40, 34], [86, 34], [86, 37]] },
    { a: 'agent', b: 'daemon', pts: [[70, 37], [70, 31]], label: [72, 33, 'hook verbs'], hook: true },
    { a: 'plugins', b: 'rex', pts: [[93, 39], [102, 39]], label: [94, 38, 'Rex link'] },
  ],
  notes: [[42, 32, 'PTY bytes'], [51, 20, 'unix socket'], [51, 21, 'verb lines, pane frames, gob state']],
  bands: [[0, 6, 'you see'], [8, 15, 'clients'], [17, 21, 'transport'], [23, 32, 'daemon'], [34, 42, 'panes']],
};

const TALL = {
  W: 48, H: 50,
  nodes: [
    { id: 'term', x: 1, y: 0, w: 15, h: 4, title: 'your terminal', sub: ['any terminal'], sys: 'render', col: 9 },
    { id: 'tab', x: 33, y: 0, w: 15, h: 4, title: 'browser tab', sub: ['in a page'], sys: 'web', col: 15 },
    { id: 'client', x: 1, y: 6, w: 15, h: 5, title: 'tuios client', sub: ['input, layout', 'renderer, VT'], sys: 'client', col: 10 },
    { id: 'guios', x: 17, y: 6, w: 15, h: 5, title: 'guios', sub: ['desktop app', 'GPU window'], sys: 'guios', col: 15 },
    { id: 'web', x: 33, y: 6, w: 15, h: 5, title: 'tuios-web', sub: ['one client', 'per tab'], sys: 'web', col: 15 },
    { id: 'phone', x: 33, y: 12, w: 15, h: 4, title: 'phone app', sub: ['Android'], sys: 'mobile', col: 15 },
    { id: 'trp', x: 33, y: 18, w: 15, h: 4, title: 'TRP server', sub: ['QUIC'], sys: 'trp', col: 18 },
    { id: 'daemon', x: 1, y: 25, w: 46, h: 11, title: 'tuios daemon', sub: [], sys: 'daemon', col: 8 },
    ...INNER.map((n, i) => ({ id: n.id, parent: 'daemon', x: 3 + (i % 3) * 14, y: 28 + Math.floor(i / 3) * 3, w: 13, h: 3, title: n.short, sub: [], sys: n.sys, col: 8, inner: true })),
    { id: 'shell', x: 1, y: 39, w: 14, h: 4, title: 'shell', sub: ['zsh, fish'], sys: 'pty', col: 14 },
    { id: 'prog', x: 16, y: 39, w: 14, h: 4, title: 'program', sub: ['vim, htop'], sys: 'pty', col: 14 },
    { id: 'agent', x: 31, y: 39, w: 14, h: 4, title: 'agent', sub: ['Claude Code'], sys: 'agents', col: 12 },
    { id: 'plugins', x: 1, y: 45, w: 15, h: 4, title: 'plugins', sub: ['own processes'], sys: 'plugins', col: 9 },
    { id: 'rex', x: 19, y: 45, w: 11, h: 4, title: 'Rex', sub: ['agents'], sys: 'plugins', col: 9 },
    { id: 'remote', x: 31, y: 45, w: 15, h: 4, title: 'other machine', sub: ['own daemon'], sys: 'hosts', col: 18 },
  ],
  edges: [
    { a: 'term', b: 'client', pts: [[8, 3], [8, 6]], label: [10, 4, 'keys down,'], label2: [10, 5, 'cells up'] },
    { a: 'tab', b: 'web', pts: [[40, 3], [40, 6]], label: [42, 4, 'sip'] },
    { a: 'client', b: 'daemon', pts: [[5, 10], [5, 23], [24, 23], [24, 25]] },
    { a: 'guios', b: 'daemon', pts: [[24, 10], [24, 25]] },
    { a: 'web', b: 'daemon', pts: [[33, 8], [32, 8], [32, 23], [24, 23], [24, 25]] },
    { a: 'trp', b: 'daemon', pts: [[40, 21], [40, 23], [24, 23], [24, 25]] },
    { a: 'phone', b: 'trp', pts: [[40, 15], [40, 18]], label: [42, 16, 'QUIC'], label2: [42, 17, 'SSH'] },
    { a: 'daemon', b: 'shell', pts: [[24, 35], [24, 37], [8, 37], [8, 39]] },
    { a: 'daemon', b: 'prog', pts: [[24, 35], [24, 37], [23, 37], [23, 39]] },
    { a: 'daemon', b: 'agent', pts: [[24, 35], [24, 37], [37, 37], [37, 39]] },
    { a: 'agent', b: 'daemon', pts: [[42, 39], [42, 35]], hook: true },
    { a: 'daemon', b: 'plugins', pts: [[24, 35], [24, 37], [15, 37], [15, 43], [8, 43], [8, 45]] },
    { a: 'plugins', b: 'rex', pts: [[15, 47], [19, 47]] },
    { a: 'daemon', b: 'remote', pts: [[46, 30], [47, 30], [47, 47], [45, 47]], label: [33, 43, 'host link'], label2: [33, 44, 'SSH or TRP'] },
  ],
  notes: [[7, 24, 'unix socket'], [26, 36, 'PTY bytes']],
  bands: [[0, 4, ''], [6, 16, ''], [17, 23, ''], [25, 36, ''], [38, 49, '']],
};

// which part runs a flow step: by the code path first, then by the system
const PATH_NODE = [[/^internal\/(app|input|render|layout|terminal|ui|clientui|theme|copymode|sidebar)\b/, 'client'], [/^internal\/agenthook\b/, 'agent'],
  [/^internal\/(session|daemon|transfer|hooks|pluginhost|agentstate|service)\b|^cmd\/tuios-server|^vt\//, 'daemon'], [/^internal\/(pty|ptyspawn)\b/, 'shell'],
  [/^internal\/(federation|hostsync)\b/, 'remote'], [/^internal\/trp|^trp\//, 'trp'], [/^cmd\/guios|^internal\/(guios|appui)/, 'guios'], [/^cmd\/tuios-web|^internal\/web/, 'web'], [/^cmd\/tuios\b|^internal\/config\b/, 'client']];
const SYS_NODE = { client: 'client', input: 'client', render: 'client', layout: 'client', appearance: 'client', copy: 'client', sidebar: 'client', cli: 'client', tml: 'client',
  daemon: 'daemon', sessions: 'daemon', transfer: 'daemon', pty: 'shell', agents: 'daemon', plugins: 'plugins', hosts: 'remote', trp: 'trp', web: 'web', guios: 'guios', mobile: 'phone' };
// a system that lives in one process names it; a shared one is placed by the code path of the step
const SHARED = new Set(['vt', 'sessions', 'config', 'toolkit', 'agents', 'pty', 'libraries', 'build', 'transfer', 'hosts', 'tml']);
const INNER_SYS = { sessions: 'd-sess', agents: 'd-agent', transfer: 'd-xfer', vt: 'd-vt', plugins: 'd-plug' };

const HEAVY = { '─': '━', '│': '┃', '┌': '┏', '┐': '┓', '└': '┗', '┘': '┛', '├': '┣', '┤': '┫', '┬': '┳', '┴': '┻', '┼': '╋', '╵': '╹', '╶': '╺', '╷': '╻', '╴': '╸' };
const DIRS = { 1: '╵', 2: '╶', 4: '╷', 8: '╴', 3: '└', 5: '│', 6: '┌', 9: '┘', 10: '─', 12: '┐', 7: '├', 11: '┴', 13: '┤', 14: '┬', 15: '┼' };
const escH = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function stepNode(st, last) {
  const p = st.code?.path || '';
  let n;
  // the replay ring keeps the last bytes of every pane
  if (/^internal\/session\b/.test(p) && /replay|\bring\b|are kept/i.test(st.plain || st.text || '')) return 'd-ring';
  if (!SHARED.has(st.system) && SYS_NODE[st.system]) n = SYS_NODE[st.system];
  // the program side of a PTY is the shell, unless the client writes it directly
  else if (st.system === 'pty') n = /^internal\/(terminal|app|input)\b/.test(p) ? 'client' : 'shell';
  // an agent runs tuios commands from its own pane
  else if (st.system === 'agents' && /^cmd\/tuios\b|^internal\/agenthook\b/.test(p)) n = 'agent';
  else if (st.system === 'vt' && /^internal\/(terminal|app)\b/.test(p)) n = 'client';
  else n = PATH_NODE.find(([rx]) => rx.test(p))?.[1] || (last && (last.startsWith('d-') ? 'daemon' : last)) || SYS_NODE[st.system] || 'daemon';
  if (n !== 'daemon') return n;
  // inside the daemon, name the part
  if (INNER_SYS[st.system]) return INNER_SYS[st.system];
  if (/agent_state|ask_human/.test(p)) return 'd-agent';
  if (/transfer/.test(p)) return 'd-xfer';
  if (/pluginhost|\/hooks\//.test(p)) return 'd-plug';
  return 'daemon';
}

export function createRuntimeMap({ root, systems, onOpen, onHover }) {
  const el = document.createElement('div');
  el.id = 'rmap';
  el.innerHTML = '<pre class="grid" aria-hidden="true"></pre><span class="pk" hidden>●</span><div class="card" hidden></div>';
  root.appendChild(el);
  const pre = el.querySelector('pre'), pkt = el.querySelector('.pk'), card = el.querySelector('.card');
  let L = WIDE, byId = new Map(L.nodes.map(n => [n.id, n]));
  let lit = new Set(), litNode = null;
  const top = (id) => byId.get(id)?.parent || id;

  function draw() {
    const { W, H } = L;
    const mask = new Uint8Array(W * H), ch = new Array(W * H).fill(' '), cls = new Array(W * H).fill(''), node = new Array(W * H).fill('');
    const add = (x, y, m) => { if (x >= 0 && x < W && y >= 0 && y < H) mask[y * W + x] |= m; };
    const seg = (x0, y0, x1, y1) => {
      if (y0 === y1) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) { if (x > Math.min(x0, x1)) add(x, y0, 8); if (x < Math.max(x0, x1)) add(x, y0, 2); }
      else for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) { if (y > Math.min(y0, y1)) add(x0, y, 1); if (y < Math.max(y0, y1)) add(x0, y, 4); }
    };
    for (const [y0, y1] of L.bands) for (let y = y0; y <= y1; y++) for (let x = 0; x < W; x++) cls[y * W + x] = 'band';
    L.edges.forEach((e, i) => {
      const c = lit.has(i) ? 'e on' : 'e';
      for (let k = 1; k < e.pts.length; k++) {
        seg(...e.pts[k - 1], ...e.pts[k]);
        const [x0, y0] = e.pts[k - 1], [x1, y1] = e.pts[k];
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) { const j = y * W + x; if (c === 'e on' || !cls[j].startsWith('e')) cls[j] = c; }
      }
    });
    for (const n of L.nodes) {
      const on = litNode === n.id || (n.id === 'daemon' && litNode?.startsWith('d-')) ? ' on' : '', hot = litNode === n.id ? ' hot' : '';
      if (n.inner) for (let y = n.y; y < n.y + n.h; y++) for (let x = n.x; x < n.x + n.w; x++) mask[y * W + x] = 0;
      seg(n.x, n.y, n.x + n.w - 1, n.y); seg(n.x, n.y + n.h - 1, n.x + n.w - 1, n.y + n.h - 1); seg(n.x, n.y, n.x, n.y + n.h - 1); seg(n.x + n.w - 1, n.y, n.x + n.w - 1, n.y + n.h - 1);
      for (let y = n.y; y < n.y + n.h; y++) for (let x = n.x; x < n.x + n.w; x++) { const j = y * W + x; node[j] = n.id; cls[j] = (y === n.y || y === n.y + n.h - 1 || x === n.x || x === n.x + n.w - 1 ? 'bx' : 'in') + ' c' + n.col + (n.inner ? ' ib' + hot : on); }
    }
    for (let j = 0; j < W * H; j++) if (mask[j]) { ch[j] = DIRS[mask[j]] || '┼'; if (cls[j] === 'e on') ch[j] = HEAVY[ch[j]] || ch[j]; }
    const put = (x, y, s, c) => { for (let i = 0; i < s.length && x + i < W; i++) { const j = y * W + x + i; ch[j] = s[i]; if (c) cls[j] = c; } };
    // arrowheads where a link enters a box
    L.edges.forEach((e) => { const [x1, y1] = e.pts[e.pts.length - 1], [x0, y0] = e.pts[e.pts.length - 2]; ch[y1 * W + x1] = y1 > y0 ? '▾' : y1 < y0 ? '▴' : x1 > x0 ? '▸' : '◂'; });
    for (const n of L.nodes) {
      const on = (litNode === n.id ? (n.inner ? ' hot' : ' on') : '') + (n.inner ? ' ib' : '');
      put(n.x + Math.floor((n.w - n.title.length) / 2), n.y + 1, n.title, 'tt c' + n.col + on);
      n.sub.forEach((s, k) => put(n.x + Math.floor((n.w - s.length) / 2), n.y + 2 + k, s, 'sb' + on));
    }
    L.edges.forEach((e, i) => { for (const lb of [e.label, e.label2]) if (lb) put(lb[0], lb[1], lb[2], 'lb' + (lit.has(i) ? ' on' : '')); });
    for (const [x, y, s] of L.notes) put(x, y, s, 'lb');
    for (const [y0, , name] of L.bands) if (name) put(1, y0 + 1, name, 'bn');
    let out = '';
    for (let y = 0; y < H; y++) {
      let run = '', rc = null, rn = null;
      const flush = () => { if (run) out += '<span class="' + rc + '"' + (rn ? ' data-node="' + rn + '"' : '') + '>' + escH(run) + '</span>'; run = ''; };
      for (let x = 0; x < W; x++) { const j = y * W + x; if (cls[j] !== rc || node[j] !== rn) { flush(); rc = cls[j]; rn = node[j]; } run += ch[j]; }
      flush(); out += '\n';
    }
    pre.innerHTML = out;
  }

  // fit the grid to the width; a tall layout scrolls with the page
  let cw = 8, lh = 16;
  function fit(width, height) {
    const next = width < 640 ? TALL : WIDE;
    if (next !== L) { L = next; byId = new Map(L.nodes.map(n => [n.id, n])); }
    const fs = Math.max(7, Math.min(18, width / (L.W * 0.6), L === TALL ? 99 : height / (L.H * 1.2)));
    pre.style.fontSize = fs + 'px'; pre.style.lineHeight = (fs * 1.2) + 'px';
    cw = fs * 0.6; lh = fs * 1.2;
    pre.style.marginLeft = Math.max(0, (width - L.W * cw) / 2) + 'px';
    pre.style.marginTop = L === TALL ? '0px' : Math.max(0, (height - L.H * lh) / 2) + 'px';
    pkt.style.fontSize = pre.style.fontSize; pkt.style.lineHeight = pre.style.lineHeight;
    draw();
  }

  const nodeAt = (ev) => byId.get(ev.target.closest?.('[data-node]')?.dataset.node);
  pre.addEventListener('mousemove', (ev) => {
    const n = nodeAt(ev);
    if (!n || !onHover) { card.hidden = true; return; }
    card.innerHTML = onHover(n, systems.get(n.sys));
    card.hidden = false;
    const r = el.getBoundingClientRect();
    card.style.left = Math.max(0, Math.min(ev.clientX - r.left + 14, r.width - 300)) + 'px';
    card.style.top = (ev.clientY - r.top + 14) + 'px';
  });
  pre.addEventListener('mouseleave', () => { card.hidden = true; });
  pre.addEventListener('click', (ev) => { const n = nodeAt(ev); if (n) { card.hidden = true; onOpen(n.sys); } });

  // routes between parts: a breadth-first walk over the links
  function route(from, to) {
    from = top(from); to = top(to);
    if (from === to) return [];
    const prev = new Map([[from, null]]), q = [from];
    while (q.length) { const a = q.shift(); if (a === to) break; L.edges.forEach((e, i) => { const b = e.a === a ? e.b : e.b === a ? e.a : null; if (b && !prev.has(b)) { prev.set(b, [a, i]); q.push(b); } }); }
    if (!prev.has(to)) return [];
    const hops = []; for (let n = to; prev.get(n); n = prev.get(n)[0]) hops.unshift({ edge: prev.get(n)[1], fwd: L.edges[prev.get(n)[1]].b === n });
    return hops;
  }

  // the packet walks the points of each hop at a steady speed
  let anim = 0;
  function play(hops, done, instant) {
    cancelAnimationFrame(anim);
    const pts = [];
    for (const h of hops) { const e = L.edges[h.edge]; for (const p of h.fwd ? e.pts : [...e.pts].reverse()) pts.push(p); }
    lit = new Set(hops.map(h => h.edge)); draw();
    if (pts.length < 2 || instant) { pkt.hidden = true; done?.(); return; }
    let len = 0; const acc = [0]; for (let i = 1; i < pts.length; i++) { len += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]) * 2; acc.push(len); }
    const t0 = performance.now(), dur = Math.min(1800, 400 + len * 18);
    pkt.hidden = false;
    const frame = (now) => {
      const u = Math.min(1, (now - t0) / dur), d = u * len, ox = parseFloat(pre.style.marginLeft) || 0, oy = parseFloat(pre.style.marginTop) || 0;
      let i = 1; while (i < acc.length - 1 && acc[i] < d) i++;
      const k = (d - acc[i - 1]) / Math.max(1e-6, acc[i] - acc[i - 1]), x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k;
      pkt.style.transform = 'translate(' + (ox + x * cw) + 'px,' + (oy + y * lh) + 'px)';
      if (u < 1) anim = requestAnimationFrame(frame); else { pkt.hidden = true; done?.(); }
    };
    anim = requestAnimationFrame(frame);
  }

  let cur = null;
  return {
    el, fit, draw,
    get tall() { return L === TALL; },
    show(on) { el.hidden = !on; if (!on) { cancelAnimationFrame(anim); card.hidden = true; } },
    // light the part a step runs in, moving the packet there from the last part
    step(flow, i, instant) {
      let last = null, at = null;
      for (let k = 0; k <= i; k++) { last = at; at = stepNode(flow.steps[k], at); }
      litNode = at; cur = { flow, i };
      play(last && top(last) !== top(at) ? route(last, at) : [], null, instant);
      return byId.get(at);
    },
    nodeName(id) { const n = byId.get(id); return n ? (n.inner ? INNER.find(x => x.id === id).short : n.title) : ''; },
    clear() { litNode = null; lit = new Set(); cur = null; pkt.hidden = true; cancelAnimationFrame(anim); draw(); },
  };
}
