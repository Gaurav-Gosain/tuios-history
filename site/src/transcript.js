// The full story as plain HTML, for screen readers, no-JS and search engines.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function transcriptHTML(core) {
  return core.chapters.map((c, i) => '<section><h2>Chapter ' + (i + 1) + ': ' + esc(c.title) + '</h2><p>' + esc(c.from) + ' to ' + esc(c.to || 'today') + '</p>' +
    c.plain.map(p => '<p>' + esc(p) + '</p>').join('') + '<h3>Details</h3><p>' + esc(c.deep || '') + '</p>' +
    ((c.refs || []).length ? '<ul>' + c.refs.map(r => '<li><a href="' + esc(r.url) + '">' + esc(r.label) + '</a></li>').join('') + '</ul>' : '') + '</section>').join('');
}
