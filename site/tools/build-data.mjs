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
  const deepOf = (s) => s.deep || (m.deep && m.deep[s.id]) || yamlDeep[s.id];
  fs.rmSync(path.join(out, 'deep'), { recursive: true, force: true });
  for (const s of m.systems) {
    const d = deepOf(s);
    if (!d) continue;
    fs.mkdirSync(path.join(out, 'deep'), { recursive: true });
    fs.writeFileSync(path.join(out, 'deep', s.id + '.json'), JSON.stringify(d));
  }
  const slim = {
    source: m.source,
    systems: m.systems.map(s => ({ ...pick(s, ['id', 'name', 'group', 'plain', 'tech', 'runs', 'dataflow', 'lib', 'since', 'docs', 'size']), paths: (s.paths || []).slice(0, 8), keyFiles: (s.keyFiles || []).slice(0, 8).map(code), ...(deepOf(s) ? { deep: true } : {}) })),
    edges: m.edges.map(e => pick(e, ['from', 'to', 'kind', 'weight', 'label'])),
    features: m.features.map(f => ({ ...pick(f, ['id', 'name', 'kind', 'system', 'via', 'usage', 'plain', 'tech', 'keys', 'flags', 'type', 'default', 'related']), ...(f.since ? { since: typeof f.since === 'string' ? f.since : f.since.release || f.since.date } : {}), ...(f.docs ? { docs: f.docs.replace('https://tuios.dev/docs/', '') } : {}), code: (f.code || []).slice(0, 3).map(code) })),
    flows: (m.flows || []).map(fl => ({ ...pick(fl, ['id', 'title', 'plain', 'tech']), steps: fl.steps.map(st => ({ ...pick(st, ['system', 'feature', 'plain', 'tech']), ...(st.code ? { code: code(st.code) } : {}) })) })),
  };
  fs.writeFileSync(path.join(out, 'internals.json'), JSON.stringify(slim));
}
for (const f of ['people.json', 'features.json', 'growth.json']) fs.rmSync(path.join(out, f), { force: true });
console.log('weeks', W, 'releases', core.releases.length, 'chapters', core.chapters.length, 'max day', Math.max(...days));
