import { glyphChar } from './glyphs.js';

// Canvas 2D fallback for browsers without WebGL2. It draws the same cell
// grid, slower, so the app asks it for a frame only when something changed.
export function createC2D(canvas) {
  const g = canvas.getContext('2d', { alpha: false });
  let cols = 0, rows = 0, cw = 0, ch = 0, font = '';
  const hex = (r, gg, b) => '#' + ((1 << 24) | (r << 16) | (gg << 8) | b).toString(16).slice(1);
  return {
    setAtlas(_c, w, h, f) { cw = w; ch = h; font = f; },
    resize(c, r, w, h) { cols = c; rows = r; canvas.width = w; canvas.height = h; },
    draw(a, b) {
      g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = font;
      for (let r = 0; r < rows; r++) {
        let c = 0;
        while (c < cols) { // runs of equal background
          const i = (r * cols + c) * 4; const k = b[i] << 16 | b[i + 1] << 8 | b[i + 2];
          let e = c + 1;
          while (e < cols) { const j = (r * cols + e) * 4; if ((b[j] << 16 | b[j + 1] << 8 | b[j + 2]) !== k) break; e++; }
          g.fillStyle = hex(b[i], b[i + 1], b[i + 2]); g.fillRect(c * cw, r * ch, (e - c) * cw, ch); c = e;
        }
        for (c = 0; c < cols; c++) {
          const i = (r * cols + c) * 4; const gl = a[i + 3]; if (gl === 32) continue;
          g.fillStyle = hex(a[i], a[i + 1], a[i + 2]);
          if (gl === 128) g.fillRect(c * cw, r * ch, cw, ch >> 1);
          else if (gl === 129) g.fillRect(c * cw, r * ch + (ch >> 1), cw, ch - (ch >> 1));
          else if (gl === 130) g.fillRect(c * cw, r * ch, cw, ch);
          else if (gl >= 131 && gl <= 133) { g.globalAlpha = (gl - 130) * 0.25; g.fillRect(c * cw, r * ch, cw, ch); g.globalAlpha = 1; }
          else g.fillText(glyphChar(gl), c * cw + cw / 2, r * ch + ch / 2);
        }
      }
    },
  };
}
