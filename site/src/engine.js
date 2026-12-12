// Loads the marmot-built engine (wasip1 wasm with exports) behind a tiny WASI shim.
export async function loadEngine(url) {
  let mem;
  const dv = () => new DataView(mem.buffer);
  const wasi = {
    fd_write(fd, iov, n, nw) {
      const d = dv(); let s = 0;
      for (let i = 0; i < n; i++) {
        const p = d.getUint32(iov + i * 8, true), l = d.getUint32(iov + i * 8 + 4, true);
        console.log(new TextDecoder().decode(new Uint8Array(mem.buffer, p, l)));
        s += l;
      }
      d.setUint32(nw, s, true); return 0;
    },
    clock_time_get(id, prec, out) { dv().setBigUint64(out, BigInt(Math.round(performance.now() * 1e6)), true); return 0; },
    proc_exit(c) { throw new ExitSignal(c); },
    args_sizes_get(a, b) { const d = dv(); d.setUint32(a, 0, true); d.setUint32(b, 0, true); return 0; },
    environ_sizes_get(a, b) { const d = dv(); d.setUint32(a, 0, true); d.setUint32(b, 0, true); return 0; },
    args_get() { return 0; }, environ_get() { return 0; },
    fd_prestat_get() { return 8; }, fd_prestat_dir_name() { return 8; },
    fd_fdstat_get() { return 0; }, fd_read() { return 0; }, fd_close() { return 0; },
    path_open() { return 8; }, poll_oneoff() { return 0; }, random_get(p, n) { crypto.getRandomValues(new Uint8Array(mem.buffer, p, n)); return 0; },
  };
  const imports = { wasi_snapshot_preview1: new Proxy(wasi, { get: (t, k) => t[k] || (() => 0) }) };
  const res = await (WebAssembly.instantiateStreaming
    ? WebAssembly.instantiateStreaming(fetch(url), imports).catch(async () => WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), imports))
    : WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), imports));
  const e = res.instance.exports;
  mem = e.memory;
  try { e._start(); } catch (err) { if (!(err instanceof ExitSignal)) throw err; }
  return {
    e,
    f32(kind, n) { const p = e.buf(kind); return new Float32Array(mem.buffer, p, n); },
    u8(kind, n) { const p = e.buf(kind); return new Uint8Array(mem.buffer, p, n); },
    u32(kind, n) { const p = e.buf(kind); return new Uint32Array(mem.buffer, p, n); },
    i32(kind, n) { const p = e.buf(kind); return new Int32Array(mem.buffer, p, n); },
  };
}
class ExitSignal extends Error { constructor(c) { super('exit ' + c); this.code = c; } }
