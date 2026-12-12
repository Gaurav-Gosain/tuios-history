// Glyph table shared with engine/main.go. Index -> character. ASCII keeps its code.
export const SPECIAL = {
  128: '▀', 129: '▄', 130: '█', 131: '░', 132: '▒', 133: '▓', 134: '─', 135: '│',
  136: '╭', 137: '╮', 138: '╰', 139: '╯', 140: '·', 141: '●', 142: '✦', 143: '┬',
  144: '▌', 145: '▐',
};
export function glyphChar(i) {
  if (i >= 32 && i < 127) return String.fromCharCode(i);
  return SPECIAL[i] || ' ';
}

// encode turns a label into glyph indexes for the engine.
const REV = Object.fromEntries(Object.entries(SPECIAL).map(([k, v]) => [v, +k]));
export function encode(s) {
  const out = [];
  for (const ch of s) { const c = ch.codePointAt(0); out.push(c >= 32 && c < 127 ? c : REV[ch] || 63); }
  return Uint8Array.from(out);
}
