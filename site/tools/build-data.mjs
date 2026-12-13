// Packs data/*.json (the dataset) into the small files the site
// loads. Rerun after the dataset changes: node site/tools/build-data.mjs
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const rd = (f) => { try { return JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8')); } catch { return null; } };
const weeksJ = rd('weeks.json'), tl = rd('timeline.json'), story = rd('story.json'), commits = rd('commits.json');
const people = rd('people.json'), firsts = rd('firsts.json'), features = rd('features.json'), growth = rd('growth.json');
const W = weeksJ.weeks.length;
const epoch = Date.parse(weeksJ.epoch_week + 'T00:00:00Z');
const DAY = 864e5;

// commits per day (UTC), from the committer date
const days = new Array(W * 7).fill(0);
const cd = commits.data;
for (let i = 0; i < cd.date.length; i++) {
  if (cd.merge[i]) continue;
  const d = Math.floor((Date.parse(cd.date[i]) - epoch) / DAY);
  if (d >= 0 && d < W * 7) days[d]++;
}
// first week each person shows up
const seen = new Set(); const newPeople = weeksJ.weeks.map(() => []);
weeksJ.weeks.forEach((w, i) => { for (const p of w.contributors) if (!seen.has(p)) { seen.add(p); newPeople[i].push(p); } });
const col = (k) => weeksJ.weeks.map(w => w[k] ?? 0);
const core = {
  epoch: weeksJ.epoch_week,
  W,
  weeks: { week: col('week'), commits: col('commits'), add: col('add'), del: col('del'), prs: col('prs'), io: col('issues_opened'), ic: col('issues_closed'),
    stars: col('stars'), starsTotal: col('stars_total'), people: weeksJ.weeks.map(w => w.contributors.length), newPeople, days },
  releases: tl.items.map(r => ({ tag: r.tag, date: r.date.slice(0, 10), week: r.week, kind: r.kind, lib: r.lib || undefined, title: r.title !== r.tag ? r.title : undefined,
    summary: r.summary || undefined, features: r.features?.length ? r.features.slice(0, 6) : undefined, url: r.url, downloads: r.downloads || undefined })),
  chapters: story.chapters.map(c => ({ id: c.id, title: c.title, from: c.from, to: c.to, w0: c.week_from, w1: c.week_to, plain: c.plain, deep: c.deep, refs: c.refs, stats: c.stats })),
  firsts: (firsts?.items || []).map(f => ({ id: f.id, t: f.title, p: f.plain || undefined, w: f.week, k: f.kind || undefined, u: f.url || undefined, d: f.date.slice(0, 10) })),
  growth: growth ? {
    goLines: growth.samples.map(s => s.go_lines), testLines: growth.samples.map(s => s.test_lines), tests: growth.samples.map(s => s.tests),
    binary: growth.release_archives.filter(r => r.linux_amd64_binary).map(r => [r.tag, Math.floor((Date.parse(r.date) - epoch) / (7 * DAY)), r.linux_amd64_binary]),
  } : undefined,
};
// commit search index, loaded on demand
const authors = commits.authors;
const idx = { authors, hash: cd.hash, day: cd.date.map(d => Math.floor((Date.parse(d) - epoch) / DAY)), type: cd.type, scope: cd.scope, subject: cd.subject, pr: cd.pr, add: cd.add, del: cd.del, author: cd.author };
const out = path.join(root, 'site', 'd');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'core.json'), JSON.stringify(core));
fs.writeFileSync(path.join(out, 'commits.json'), JSON.stringify(idx));
const posts = rd('posts.json');
const more = {
  features: (features?.items || []).map(f => ({ t: f.title, p: f.plain || undefined, r: f.release, w: f.week, c: f.commit || undefined })),
  people: (people?.contributors || []).map(p => ({ l: p.login, w: p.first?.week, ft: p.first?.title, c: p.commits, pr: p.prs_merged, n: (p.notable_prs || []).slice(0, 3).map(x => [x.n, x.title]) })),
  posts: (posts?.items || []).map(p => ({ t: p.title, u: p.url, d: (p.date || '').slice(0, 10), w: p.week, s: p.summary || undefined })),
};
fs.writeFileSync(path.join(out, 'more.json'), JSON.stringify(more));

// the internals map, loaded only when the internals mode opens
const inside = path.join(root, 'data', 'internals.json');
if (fs.existsSync(inside)) {
  const m = JSON.parse(fs.readFileSync(inside, 'utf8'));
  const pick = (o, ks) => { const r = {}; for (const k of ks) if (o[k] != null && !(Array.isArray(o[k]) && !o[k].length)) r[k] = o[k]; return r; };
  const code = (c) => pick(c, ['path', 'line', 'sym']);
  // deep pages, one file per system, loaded when its page opens
  // curated deep pages are YAML; python3 with PyYAML turns them into JSON
  const deepDir = path.join(root, 'scripts/curated/internals/deep');
  let yamlDeep = {};
  if (fs.existsSync(deepDir)) {
    const { execFileSync } = await import('node:child_process');
    const py = 'import sys,json,yaml,glob,os\nout={}\nfor f in sorted(glob.glob(os.path.join(sys.argv[1],"*.yaml"))):\n  d=yaml.safe_load(open(f))\n  if isinstance(d,dict) and d.get("id"): out[d["id"]]=d\nprint(json.dumps(out,default=str))';
    yamlDeep = JSON.parse(execFileSync('python3', ['-c', py, deepDir], { encoding: 'utf8', maxBuffer: 64 << 20 }));
  }
  // Deep pages come from two writers with drifting shapes. Bring every field to
  // one shape the page knows, then check it: any field the page cannot render
  // stops the build and names the file.
  const sysIds = new Set(m.systems.map(s => s.id));
  const deepErr = [];
  const str = (v) => v == null ? v : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  function normDeep(id, d) {
    const n = { ...d };
    const list = (v) => v == null ? [] : Array.isArray(v) ? v : [v];
    if (n.glossary) n.glossary = list(n.glossary).map(g => ({ term: g.term, text: g.text ?? g.def }));
    if (n.numbers) n.numbers = list(n.numbers).map(x => ({ metric: x.metric ?? x.what, value: x.value, unit: x.unit, how: x.how, rev: x.rev }));
    if (n.history) n.history = list(n.history).map(x => ({ date: str(x.date), release: x.release ?? x.version, pr: x.pr, text: x.text ?? x.what }));
    if (n.failure != null) n.failure = typeof n.failure === 'string' ? [{ text: n.failure }] : list(n.failure);
    if (n.ties) n.ties = list(n.ties).map(t => ({ to: t.to ?? t.system, dir: t.dir, mode: t.mode, over: list(t.over ?? t.via).map(String), why: t.why ?? t.text, critical: t.critical, code: t.code }));
    return n;
  }
  function checkDeep(id, d) {
    const at = (p, msg) => deepErr.push('deep/' + id + '.yaml: ' + p + ': ' + msg);
    const T = { s: 'string', n: 'number', b: 'boolean', o: 'object', a: 'array', sn: 'string or number' };
    const ok = (v, t) => t === 'a' ? Array.isArray(v) : t === 'o' ? v && typeof v === 'object' && !Array.isArray(v) : t === 'sn' ? ['string', 'number'].includes(typeof v) : typeof v === T[t];
    // spec: key -> [type, required]
    const obj = (p, v, spec) => {
      if (!ok(v, 'o')) return at(p, 'expected an object, got ' + JSON.stringify(v)?.slice(0, 60));
      for (const k of Object.keys(v)) if (!(k in spec)) at(p, 'unknown key "' + k + '"');
      for (const [k, [t, req]] of Object.entries(spec)) {
        if (v[k] == null || v[k] === '') { if (req) at(p, 'missing "' + k + '"'); continue; }
        if (!ok(v[k], t)) at(p + '.' + k, 'expected ' + T[t]);
      }
    };
    const arr = (k, spec, each) => { if (d[k] == null) return; if (!Array.isArray(d[k])) return at(k, 'expected a list'); d[k].forEach((x, i) => { obj(k + '[' + i + ']', x, spec); each?.(x, k + '[' + i + ']'); }); };
    const code = { path: ['s', 1], line: ['n'], sym: ['s'] };
    obj('top', d, { id: ['s', 1], rev: ['s'], what: ['s', 1], why: ['s'], how: ['sn'], refs: ['a'], ties: ['a'], surfaces: ['o'], numbers: ['a'], failure: ['a'], history: ['a'], glossary: ['a'], sequences: ['a'] });
    if (Array.isArray(d.how)) d.how.forEach((x, i) => obj('how[' + i + ']', x, { title: ['s', 1], text: ['s', 1] }));
    else if (d.how != null && typeof d.how !== 'string') at('how', 'expected text or a list of sections');
    arr('refs', { path: ['s', 1], line: ['n'], sym: ['s'], why: ['s'] });
    arr('ties', { to: ['s', 1], dir: ['s', 1], mode: ['s'], over: ['a'], why: ['s', 1], critical: ['b'], code: ['o'] }, (t, p) => { if (!sysIds.has(t.to)) at(p, 'unknown system "' + t.to + '"'); if (!['in', 'out', 'both'].includes(t.dir)) at(p, 'dir must be in, out or both'); if (t.code) obj(p + '.code', t.code, code); });
    arr('numbers', { metric: ['s', 1], value: ['sn', 1], unit: ['s'], how: ['s', 1], rev: ['s'] });
    arr('failure', { when: ['s'], then: ['s'], recover: ['s'], text: ['s'] }, (x, p) => { if (!x.when && !x.text) at(p, 'needs "when" or text'); });
    arr('history', { date: ['s', 1], release: ['s'], pr: ['n'], text: ['s', 1] });
    arr('glossary', { term: ['s', 1], text: ['s', 1] });
    arr('sequences', { id: ['s', 1], title: ['s', 1], participants: ['a', 1], steps: ['a', 1] }, (q, p) => {
      const ids = new Set();
      (q.participants || []).forEach((x, i) => { obj(p + '.participants[' + i + ']', x, { id: ['s', 1], label: ['s', 1], system: ['s'] }); ids.add(x.id); if (x.system && !sysIds.has(x.system)) at(p + '.participants[' + i + ']', 'unknown system "' + x.system + '"'); });
      (q.steps || []).forEach((x, i) => { const sp = p + '.steps[' + i + ']'; obj(sp, x, { from: ['s', 1], to: ['s', 1], msg: ['s', 1], note: ['s'], code: ['o'] }); if (!ids.has(x.from) || !ids.has(x.to)) at(sp, 'from or to is not a participant'); if (x.code) obj(sp + '.code', x.code, code); });
    });
    if (d.surfaces) obj('surfaces', d.surfaces, { commands: ['a'], config: ['a'], keys: ['a'], sidebar: ['a'], verbs: ['a'], features: ['a'], text: ['s'] });
  }
  for (const [id, d] of Object.entries(yamlDeep)) { yamlDeep[id] = normDeep(id, d); if (id !== yamlDeep[id].id || !sysIds.has(id)) deepErr.push('deep/' + id + '.yaml: id is not a system'); checkDeep(id, yamlDeep[id]); }
  if (deepErr.length) { console.error(deepErr.join('\n') + '\n' + deepErr.length + ' deep page problems: fix them before the site builds.'); process.exit(1); }
  const deepOf = (s) => s.deep || (m.deep && m.deep[s.id]) || yamlDeep[s.id];
  fs.rmSync(path.join(out, 'deep'), { recursive: true, force: true });
  for (const s of m.systems) {
    const d = deepOf(s);
    if (!d) continue;
    fs.mkdirSync(path.join(out, 'deep'), { recursive: true });
    fs.writeFileSync(path.join(out, 'deep', s.id + '.json'), JSON.stringify(d));
  }
  // machine code of a system in KB, from the number its deep page records
  const mcode = (d) => { const n = (d?.numbers || []).find(x => /machine code/i.test(x.metric) && !/saved/i.test(x.metric)); const m = n && /([\d.,]+)\s*(MB|KB|kB)\b/.exec(String(n.value) + ' ' + (n.unit || '')); return m ? Math.round(parseFloat(m[1].replace(/,/g, '')) * (/^M/.test(m[2]) ? 1024 : 1)) : 0; };
  const slim = {
    source: m.source,
    systems: m.systems.map(s => ({ ...pick(s, ['id', 'name', 'group', 'plain', 'tech', 'runs', 'dataflow', 'lib', 'since', 'docs', 'size']), paths: (s.paths || []).slice(0, 8), keyFiles: (s.keyFiles || []).slice(0, 8).map(code), ...(deepOf(s) ? { deep: true } : {}), ...(mcode(deepOf(s)) ? { mcode: mcode(deepOf(s)) } : {}) })),
    edges: m.edges.map(e => pick(e, ['from', 'to', 'kind', 'weight', 'label'])),
    features: m.features.map(f => ({ ...pick(f, ['id', 'name', 'kind', 'system', 'via', 'usage', 'plain', 'tech', 'keys', 'flags', 'type', 'default', 'related']), ...(f.since ? { since: typeof f.since === 'string' ? f.since : f.since.release || f.since.date } : {}), ...(f.docs ? { docs: Array.isArray(f.docs) ? f.docs.map(u => u.replace('https://tuios.dev/docs/', '')) : f.docs.replace('https://tuios.dev/docs/', '') } : {}), code: (f.code || []).slice(0, 3).map(code) })),
    flows: (m.flows || []).map(fl => ({ ...pick(fl, ['id', 'title', 'plain', 'tech']), steps: fl.steps.map(st => ({ ...pick(st, ['system', 'feature', 'plain', 'tech']), ...(st.code ? { code: code(st.code) } : {}) })) })),
  };
  fs.writeFileSync(path.join(out, 'internals.json'), JSON.stringify(slim));
}
// the protocols and speed pages, loaded when their mode opens; scripts/protocols.py builds them
for (const f of ['protocols.json', 'speed.json']) {
  const d = rd(f);
  if (!d) continue;
  const bad = [];
  const walk = (v, at) => {
    if (typeof v === 'string') { if (/\[object |^undefined$|^null$/.test(v)) bad.push(at); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, at + '[' + i + ']'));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, at + '.' + k);
  };
  walk(d, f);
  if (bad.length) throw new Error('bad text in ' + bad.join(', '));
  fs.writeFileSync(path.join(out, f), JSON.stringify(d));
}
for (const f of ['people.json', 'features.json', 'growth.json']) fs.rmSync(path.join(out, f), { force: true });
console.log('weeks', W, 'releases', core.releases.length, 'chapters', core.chapters.length, 'max day', Math.max(...days));
