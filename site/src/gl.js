import { glyphChar } from './glyphs.js';

// Builds a 16x16 glyph atlas. Blocks and box lines are drawn by hand so they
// join without seams; the rest comes from the font.
export function buildAtlas(cw, ch, font) {
  const c = document.createElement('canvas');
  c.width = cw * 16; c.height = ch * 16;
  const g = c.getContext('2d', { willReadFrequently: false });
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  g.textBaseline = 'middle'; g.textAlign = 'center';
  g.font = font;
  const lw = Math.max(1, Math.round(ch / 16));
  for (let i = 32; i < 256; i++) {
    const x = (i % 16) * cw, y = Math.floor(i / 16) * ch;
    const ch2 = glyphChar(i);
    g.save(); g.beginPath(); g.rect(x, y, cw, ch); g.clip();
    const mx = x + Math.floor(cw / 2) - Math.floor(lw / 2), my = y + Math.floor(ch / 2) - Math.floor(lw / 2);
    switch (ch2) {
      case '▀': g.fillRect(x, y, cw, Math.round(ch / 2)); break;
      case '▄': g.fillRect(x, y + Math.round(ch / 2), cw, ch - Math.round(ch / 2)); break;
      case '█': g.fillRect(x, y, cw, ch); break;
      case '▌': g.fillRect(x, y, Math.round(cw / 2), ch); break;
      case '▐': g.fillRect(x + Math.round(cw / 2), y, cw - Math.round(cw / 2), ch); break;
      case '─': g.fillRect(x, my, cw, lw); break;
      case '│': g.fillRect(mx, y, lw, ch); break;
      case '┬': g.fillRect(x, my, cw, lw); g.fillRect(mx, my, lw, ch - (my - y)); break;
      case '╭': case '╮': case '╰': case '╯': {
        const r = Math.min(cw, ch) / 2;
        const cx = mx + lw / 2, cy = my + lw / 2;
        g.lineWidth = lw; g.beginPath();
        if (ch2 === '╭') { g.moveTo(cx, y + ch); g.lineTo(cx, cy + r); g.arcTo(cx, cy, cx + r, cy, r); g.lineTo(x + cw, cy); }
        if (ch2 === '╮') { g.moveTo(cx, y + ch); g.lineTo(cx, cy + r); g.arcTo(cx, cy, cx - r, cy, r); g.lineTo(x, cy); }
        if (ch2 === '╰') { g.moveTo(cx, y); g.lineTo(cx, cy - r); g.arcTo(cx, cy, cx + r, cy, r); g.lineTo(x + cw, cy); }
        if (ch2 === '╯') { g.moveTo(cx, y); g.lineTo(cx, cy - r); g.arcTo(cx, cy, cx - r, cy, r); g.lineTo(x, cy); }
        g.stroke(); break;
      }
      case '░': case '▒': case '▓': {
        // ordered dither at cell scale so it reads as texture, not moire
        const k = ch2 === '░' ? 0.25 : ch2 === '▒' ? 0.5 : 0.75;
        const s = Math.max(1, Math.round(ch / 8));
        for (let yy = 0; yy < ch; yy += s) for (let xx = 0; xx < cw; xx += s) {
          const bx = (xx / s) & 1, by = (yy / s) & 1;
          const v = [0, 0.5, 0.75, 0.25][(by << 1) | bx];
          if (v < k) g.fillRect(x + xx, y + yy, s, s);
        }
        break;
      }
      default: if (ch2 !== ' ') g.fillText(ch2, x + cw / 2, y + ch / 2 + ch * 0.04);
    }
    g.restore();
  }
  return c;
}

const VS = '#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';
const FS = '#version 300 es\nprecision highp float; precision highp int;\n' +
  'uniform highp usampler2D A; uniform highp usampler2D B; uniform sampler2D T;\n' +
  'uniform vec2 cell; uniform float H; out vec4 o;\n' +
  'void main(){ vec2 p = vec2(gl_FragCoord.x, H - gl_FragCoord.y);\n' +
  ' ivec2 c = ivec2(floor(p / cell)); ivec2 f = ivec2(p - vec2(c) * cell);\n' +
  ' uvec4 a = texelFetch(A, c, 0); uvec4 b = texelFetch(B, c, 0);\n' +
  ' int g = int(a.a); ivec2 ap = ivec2(g % 16, g / 16) * ivec2(cell) + f;\n' +
  ' float m = texelFetch(T, ap, 0).r;\n' +
  ' o = vec4(mix(vec3(b.rgb), vec3(a.rgb), m) / 255., 1.); }';

export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pr); gl.useProgram(pr);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = (unit) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
  const tA = tex(0), tB = tex(1), tT = tex(2);
  gl.uniform1i(gl.getUniformLocation(pr, 'A'), 0); gl.uniform1i(gl.getUniformLocation(pr, 'B'), 1); gl.uniform1i(gl.getUniformLocation(pr, 'T'), 2);
  const uCell = gl.getUniformLocation(pr, 'cell'), uH = gl.getUniformLocation(pr, 'H');
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  let cols = 0, rows = 0;
  return {
    setAtlas(c, cw, ch) {
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.uniform2f(uCell, cw, ch);
    },
    resize(c, r, w, h) {
      cols = c; rows = r; canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); gl.uniform1f(uH, h);
      for (const [u, t] of [[0, tA], [1, tB]]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8UI, c, r, 0, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, null); }
    },
    draw(a, b) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tA);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, a);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tB);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, b);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
