// The protocols and speed pages: a side column with search and a plain or
// expert switch, and a page per item. Both are plain HTML. The 3D engine
// sleeps while they are open, as it does for internals.

const GH = 'https://github.com/Gaurav-Gosain/tuios';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const para = (t) => String(t || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => '<p>' + esc(p) + '</p>').join('');

const KINDS = {
  protocols: {
    title: 'protocols', file: 'd/protocols.json',
    intro: [
      'A terminal is a conversation in codes. Programs write codes to say "make this red" or "copy this", and the terminal answers. tuios sits in the middle. It reads what your programs say, talks to the terminal you run it in, and has protocols of its own to reach agents, scripts, phones and other computers.',
      'Every protocol here is one that tuios handles at the commit named at the bottom. Each page says what it is for, shows the real bytes, says what tuios does with it, and gives a line to paste into a tuios pane.',
    ],
  },
  speed: {
    title: 'speed', file: 'd/speed.json',
    intro: [
      'tuios should feel as if nothing sits between you and your shell, and cost nothing while you do not use it. These are the parts of tuios that do that. Each one has a number from a test or a benchmark in the tuios repository.',
    ],
  },
};

// the five protocol groups around tuios, drawn in cells; a label links to its group
const PMAP = ["                             ┌───────────────────┐","                             │   your terminal   │","                             └─────────┬─────────┘","                                       │ to your terminal","┌──────────┐   for agents    ┌─────────┴─────────┐ across machines ┌──────────────────┐","│  agents  │<───────────────>│       tuios       │<───────────────>│ other machines,  │","└──────────┘                 └───┬───────────┬───┘                 │ phones, browsers │","                                 │           │                     └──────────────────┘","                   from programs │           │ between tuios parts","                         ┌───────┴──┐ ┌──────┴─────────┐","                         │ programs │ │ clients,       │","                         │ in panes │ │ scripts, hooks │","                         └──────────┘ └────────────────┘"];
const PLABELS = [['to your terminal', 'terminal'], ['for agents', 'agents'], ['across machines', 'machines'], ['from programs', 'programs'], ['between tuios parts', 'parts']];

export function createCatalog({ kind, S, $ }) {
  const K = KINDS[kind];
  const root = $(kind === 'protocols' ? 'proto' : 'speed');
  const side = root.querySelector('.cbody'), page = root.querySelector('.cpage'), q = root.querySelector('input'), depth = root.querySelector('.depth');
  let D = null, byId = new Map(), groups = new Map(), view = { id: null }, query = '';

  const ghLink = (c) => GH + (c.dir ? '/tree/' : '/blob/') + esc(D.source.commit) + '/' + esc(c.path) + (c.line ? '#L' + c.line : '');
  const codeLinks = (cs) => (cs || []).map(c => '<a href="' + ghLink(c) + '" target="_blank" rel="noopener"><code>' + esc(c.path) + (c.line ? ':' + c.line : '') + '</code></a>' + (c.sym ? ' <span class="muted">' + esc(c.sym) + '</span>' : '')).join('<br>');
  const sinceText = (s) => {
    if (!s) return '';
    if (s.month) return 'Measured in ' + esc(s.month) + '.';    const c = '<a href="' + GH + '/commit/' + esc(s.commit) + '" target="_blank" rel="noopener"><code>' + esc(s.commit) + '</code></a>';
    if (s.start) return 'From the start. The first commit is from ' + esc(s.date) + ' (' + c + ').';
    return esc(s.date) + ', ' + c + ' <span class="muted">' + esc(s.subject) + '</span>' + (s.release ? '<br>First in ' + esc(s.release) + '.' : '');
  };
  // a speed chart: one bar per series in each row, scaled to the row or to the
  // whole chart; the highlighted series takes the group colour
  const nfmt = (v) => v >= 1000 ? Math.round(v).toLocaleString('en-US') : String(+v.toPrecision(3));
  function chartHTML(c, col) {
    if (!c) return '';
    const hi = c.hi ?? c.series.length - 1, all = Math.max(...c.rows.flatMap(r => r.v));
    let h = '<h4>' + esc(c.title) + '</h4><div class="chart" style="--c:var(--p' + col + ');--sl:' + Math.max(...c.series.map(s => s.length)) + 'ch">';
    h += '<p class="key">' + c.series.map((s, i) => '<span class="sw' + (i === hi ? '' : ' lo') + '"></span>' + esc(s)).join(' &nbsp; ') + '</p>';
    for (const r of c.rows) {
      const top = c.scale === 'row' ? Math.max(...r.v) : all;
      h += '<div class="crow"><span class="rn">' + esc(r.name) + (r.note ? '<i>' + esc(r.note) + '</i>' : '') + '</span>';
      h += r.v.map((v, i) => '<span class="bar' + (i === hi ? ' on' : '') + '"><span class="s">' + esc(c.series[i]) + '</span><span class="b"><span style="width:' + Math.max(0.5, 100 * v / top).toFixed(2) + '%"></span></span><span class="v">' + nfmt(v) + (r.u ? ' ' + esc(r.u) : '') + '</span></span>').join('');
      h += '</div>';
    }
    return h + '</div>';
  }
  const hashFor = (id) => '#' + kind + (id ? '/' + encodeURIComponent(id) : '');
  const parse = (h) => { const p = h.replace(/^#/, '').split('/').map(decodeURIComponent); return p[0] === kind ? { id: byId.has(p[1]) ? p[1] : null } : null; };
  const match = (it, s) => [it.name, it.kind, it.short, it.plain, it.tech, it.form, it.feel, it.how, it.label, it.number].join(' ').toLowerCase().includes(s);

  function sideHTML() {
    const list = query ? D.items.filter(it => match(it, query)) : D.items;
    let h = query ? '<p class="muted">' + list.length + ' of ' + D.items.length + ' match.</p>' : '<p class="muted">' + (kind === 'protocols' ? 'Every protocol tuios speaks, in both directions.' : 'Each number is measured. Click one to see how.') + '</p>';
    for (const g of D.groups) {
      const its = list.filter(it => it.group === g.id); if (!its.length) continue;
      h += '<h3><span class="sw" style="--c:var(--p' + g.col + ')"></span>' + esc(g.name) + ' <span class="muted">' + its.length + '</span></h3><ul class="clist">'
        + its.map(it => '<li><a class="lnk' + (view.id === it.id ? ' on' : '') + '" href="' + hashFor(it.id) + '">' + esc(it.name) + '</a></li>').join('') + '</ul>';
    }
    if (kind === 'speed' && !query) h += '<h3>method</h3><ul class="clist"><li><a class="lnk" href="#speed/how-we-measure">how we measure</a></li></ul>';
    return list.length ? h : '<p class="muted">Nothing matches. Try another word.</p>';
  }

  function card(it) {
    const g = groups.get(it.group);
    if (kind === 'speed') return '<a class="ccard num" href="' + hashFor(it.id) + '" style="--c:var(--p' + g.col + ')"><b class="big">' + esc(it.number) + '</b><span class="nm">' + esc(it.name) + '</span><span class="l">' + esc(it.label) + '</span></a>';
    return '<a class="ccard" href="' + hashFor(it.id) + '" style="--c:var(--p' + g.col + ')"><span class="nm">' + esc(it.name) + '</span><code class="k">' + esc(it.kind) + '</code><span class="l">' + esc(it.short) + '</span></a>';
  }

  function mapHTML() {
    return PMAP.map((l, i) => {
      let s = esc(l);
      if (i === 5) s = s.replace('tuios', '<b>tuios</b>');
      for (const [t, id] of PLABELS) { const g = groups.get(id); if (g) s = s.replace(t, '<a href="#' + kind + '-g-' + id + '" style="color:var(--p' + g.col + ')">' + t + '</a>'); }
      return s;
    }).join('\n');
  }

  function home() {
    let h = '<div class="chead"><img src="img/tilly.svg" alt="" width="48" height="48"><div>' + K.intro.map(t => '<p class="lead">' + esc(t) + '</p>').join('') + '</div></div>';
    if (kind === 'protocols') h += '<pre class="dia pmap" aria-label="tuios in the middle of five kinds of protocol">' + mapHTML() + '</pre>';
    for (const g of D.groups) {
      const its = D.items.filter(it => it.group === g.id);
      h += '<h3 id="' + kind + '-g-' + esc(g.id) + '" class="gh" style="--c:var(--p' + g.col + ')">' + esc(g.name) + ' <span class="muted">' + its.length + '</span></h3>';
      if (g.plain) h += '<p class="muted">' + esc(g.plain) + '</p>';
      h += '<div class="cgrid">' + its.map(card).join('') + '</div>';
    }
    if (D.unsupported?.length) h += '<h3 class="gh">not handled</h3><ul>' + D.unsupported.map(u => '<li><b>' + esc(u.name) + '</b>. ' + esc(u.plain) + '</li>').join('') + '</ul>';
    if (kind === 'speed') h += measureHTML();
    h += '<p class="muted src">Checked against tuios at <a href="' + GH + '/tree/' + esc(D.source.commit) + '" target="_blank" rel="noopener"><code>' + esc(D.source.commit.slice(0, 9)) + '</code></a>.</p>';
    return h;
  }

  function measureHTML() {
    let h = '<h3 id="speed-how" class="gh">how we measure</h3>', list = false;
    for (const l of String(D.measure || '').split('\n')) {
      if (/^- /.test(l)) { if (!list) { h += '<ul>'; list = true; } h += '<li>' + esc(l.slice(2)) + '</li>'; continue; }
      if (list) { h += '</ul>'; list = false; }
      if (l.trim()) h += '<p>' + esc(l) + '</p>';
    }
    return h + (list ? '</ul>' : '');
  }

  function neighbours(it) {
    const i = D.items.indexOf(it), a = D.items[i - 1], b = D.items[i + 1];
    return '<nav class="pn">' + (a ? '<a class="lnk" href="' + hashFor(a.id) + '">&larr; ' + esc(a.name) + '</a>' : '<span></span>') + (b ? '<a class="lnk" href="' + hashFor(b.id) + '">' + esc(b.name) + ' &rarr;</a>' : '<span></span>') + '</nav>';
  }

  function exchange(ex) {
    if (!ex?.length) return '';
    return '<h4>an exchange</h4><pre class="dia ex">' + ex.map(([d, t]) => (d === '>' ? '<b>──▶</b> ' : '<i>◀──</i> ') + esc(t)).join('\n') + '</pre>';
  }

  function itemHTML(it) {
    const g = groups.get(it.group);
    let h = '<nav class="crumbs"><a class="lnk" href="' + hashFor() + '">' + esc(K.title) + '</a> <span class="muted">&rsaquo;</span> <a class="lnk" href="' + hashFor() + '" data-group="' + esc(g.id) + '">' + esc(g.name) + '</a> <span class="muted">&rsaquo;</span> <b>' + esc(it.name) + '</b></nav>';
    if (kind === 'speed') {
      h += '<h2 class="sys" style="--c:var(--p' + g.col + ')">' + esc(it.name) + '</h2>';
      h += '<div class="bignum" style="--c:var(--p' + g.col + ')"><b>' + esc(it.number) + '</b><span>' + esc(it.label) + '</span></div>';
      h += chartHTML(it.chart, g.col);
      h += '<h4>what you feel</h4>' + para(it.feel) + '<h4>how it works</h4>' + para(it.how) + '<h4>how it was measured</h4>' + para(it.measured);
      h += '<h4>code</h4><p>' + codeLinks(it.code) + '</p><h4>when</h4><p>' + sinceText(it.since) + '</p>';
      return h + neighbours(it);
    }
    h += '<h2 class="sys" style="--c:var(--p' + g.col + ')">' + esc(it.name) + '</h2><p><code class="k">' + esc(it.kind) + '</code></p><p class="lead">' + esc(it.short) + '</p>';
    const plainPart = '<h4>what it is for</h4>' + para(it.plain) + '<div class="life"><b>in real life</b>' + para(it.example) + '</div>';
    const techPart = '<h4>how it works</h4>' + para(it.tech) + '<h4>the bytes</h4><pre class="dia bytes">' + esc(it.form) + '</pre>' + exchange(it.exchange);
    h += S.expert ? techPart + '<details><summary>in plain words</summary>' + plainPart + '</details>' : plainPart + '<details><summary>the technical detail</summary>' + techPart + '</details>';
    h += '<h4>what tuios does with it</h4>' + para(it.does);
    h += '<h4>try it</h4><div class="tryit"><pre>' + esc(it.try) + '</pre><button class="copy" data-copy="' + esc(it.try) + '">copy</button></div><p class="muted">Paste it into a shell in a tuios pane.</p>';
    if (it.spec) h += '<h4>specification</h4><p><a href="' + esc(it.spec) + '" target="_blank" rel="noopener">' + esc(it.spec.replace(/^https?:\/\//, '')) + '</a></p>';
    h += '<h4>code</h4><p>' + codeLinks(it.code) + '</p><h4>since</h4><p>' + sinceText(it.since) + '</p>';
    return h + neighbours(it);
  }

  function render(scroll) {
    side.innerHTML = sideHTML();
    const it = view.id && byId.get(view.id);
    page.innerHTML = it ? itemHTML(it) : home();
    root.classList.toggle('paged', !!it);
    if (scroll) { page.scrollTop = 0; root.scrollTop = 0; }
    if (view.anchor) { const a = page.querySelector('#' + CSS.escape(view.anchor)); if (a) a.scrollIntoView({ block: 'start' }); view.anchor = null; }
    document.title = (it ? it.name + ' · ' : '') + 'tuios ' + K.title;
  }
  function show(v, push = true) {
    view = v;
    const h = hashFor(v.id);
    if (push && location.hash !== h) history.pushState(null, '', h);
    else if (location.hash !== h) history.replaceState(null, '', h);
    render(true);
  }

  root.addEventListener('click', (ev) => {
    const cp = ev.target.closest('button.copy');
    if (cp) { navigator.clipboard?.writeText(cp.dataset.copy).then(() => { cp.textContent = 'copied'; setTimeout(() => { cp.textContent = 'copy'; }, 1200); }, () => {}); return; }
    const a = ev.target.closest('a[href^="#"]'); if (!a) return;
    const href = a.getAttribute('href');
    if (href === '#speed/how-we-measure') { ev.preventDefault(); view = { id: null, anchor: 'speed-how' }; history.pushState(null, '', '#speed'); render(false); return; }
    if (href.startsWith('#' + kind + '-g-')) { ev.preventDefault(); page.querySelector(href)?.scrollIntoView({ block: 'start', behavior: S.reduced ? 'auto' : 'smooth' }); return; }
    const v = parse(href); if (!v) return;
    ev.preventDefault();
    if (a.dataset.group) { view = { id: null, anchor: kind + '-g-' + a.dataset.group }; history.pushState(null, '', hashFor()); render(false); return; }
    show(v);
  });
  addEventListener('popstate', () => { if (S.mode !== kind || !D) return; const v = parse(location.hash); if (v) { view = v; render(true); } });
  q.addEventListener('input', () => { query = q.value.trim().toLowerCase(); side.innerHTML = sideHTML(); });
  depth?.addEventListener('click', () => { S.expert = !S.expert; syncDepth(); render(false); });
  function syncDepth() { if (!depth) return; depth.setAttribute('aria-pressed', S.expert); depth.textContent = S.expert ? 'expert' : 'plain'; }

  let loading = null;
  return {
    async open() {
      if (!loading) loading = fetch(K.file).then(r => r.json()).then(d => { D = d; byId = new Map(d.items.map(i => [i.id, i])); groups = new Map(d.groups.map(g => [g.id, g])); });
      await loading;
      syncDepth();
      show(parse(location.hash) || { id: null }, false);
    },
    close() { if (location.hash.startsWith('#' + kind)) history.replaceState(null, '', location.pathname + location.search); },
    key(ev) { if (ev.key === 'Escape' && view.id) { show({ id: null }); return true; } return false; },
    focusSearch() { q.focus(); },
    get ready() { return !!D; }, get ids() { return D ? D.items.map(i => i.id) : []; },
  };
}
