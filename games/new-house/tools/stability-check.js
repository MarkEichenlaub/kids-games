// A check for things that flash, pop or jump around on screen. Paste into the browser console
// on the play screen (or load it from a test), then: await STAB.run('walk') / 'tilt' / '2d'.
// It walks the player on a tour of both floors with the game clock driven by hand, and counts
//   flashes  - a wall or piece of furniture that hides and shows again within half a second
//   camJumps - frames where the 3D camera moved or turned much more than the frame before
//   zfight   - pixels that change when the camera is nudged by a hair (two surfaces fighting)
//   hud      - buttons and labels that moved or flickered on and off
window.STAB = (() => {
  const W = G.W, M = G.MAP, V = G.V3;
  // the game clock, driven by hand (call STAB.hook() before the play screen opens)
  let cbs = [], ids = 0, ts = performance.now() + 1000, hooked = false;
  const hook = () => { if (hooked) return; hooked = true; window.requestAnimationFrame = f => { cbs.push([++ids, f]); return ids; }; window.cancelAnimationFrame = id => { cbs = cbs.filter(c => c[0] !== id); }; };
  const frame = () => { ts += 1000 / 60; const run = cbs; cbs = []; for (const c of run) c[1](ts); };
  const shown = m => { if (!m.visible) return false; const u = m.userData; return u.fade == null ? true : u.fade > 0.5; };
  const zfight = () => {
    const d = V._dbg(), gl = d.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const grab = () => { d.renderer.render(d.scene, d.camera); const b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    const a = grab(); d.camera.translateX(0.003); d.camera.updateMatrixWorld(); const b = grab(); d.camera.translateX(-0.003); d.camera.updateMatrixWorld();
    const ch = i => Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 90;
    let n = 0; for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = (y * w + x) * 4; if (ch(i) && ch(i - 4) && ch(i + 4) && ch(i - w * 4) && ch(i + w * 4)) n++; }
    return n;
  };
  // paint the fighting pixels red on top of the page, to see where they are
  const zmap = () => {
    const d = V._dbg(), gl = d.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const grab = () => { d.renderer.render(d.scene, d.camera); const b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    const a = grab(); d.camera.translateX(0.003); d.camera.updateMatrixWorld(); const b = grab(); d.camera.translateX(-0.003); d.camera.updateMatrixWorld();
    let cv = document.querySelector('#zmap'); if (!cv) { cv = document.createElement('canvas'); cv.id = 'zmap'; cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99;pointer-events:none'; document.body.appendChild(cv); }
    cv.width = w; cv.height = h; const c = cv.getContext('2d'), im = c.createImageData(w, h); let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, j = ((h - 1 - y) * w + x) * 4; im.data[j] = a[i]; im.data[j + 1] = a[i + 1]; im.data[j + 2] = a[i + 2]; im.data[j + 3] = 255; if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 90) { n++; im.data[j] = 255; im.data[j + 1] = 0; im.data[j + 2] = 0; } }
    c.putImageData(im, 0, 0); return n;
  };
  const go = (fl, x, y, yaw, mode = 'walk') => { for (const [c, dx] of [[W.player, 0], [W.sis, 0.8]]) { c.x = x + dx; c.y = y; c.floor = fl; c.path = null; } W.floor = fl; W.setView(mode, true); V.yawTo = V.yaw = yaw; for (let i = 0; i < 90; i++) frame(); };
  const tour = fl => M.rooms.filter(r => r.floor === fl).map(r => { const q = r.rects[0]; return M.nearestFree(fl, (q[0] + q[2]) / 2, (q[1] + q[3]) / 2, 6); }).filter(Boolean);
  async function run(mode = 'walk', opts = {}) {
    hook(); for (let i = 0; i < 5; i++) frame();
    const out = { mode, frames: 0, flashes: 0, flips: 0, worst: {}, camJumps: 0, zfight: 0, zfightWorst: 0, log: [], hudMoves: 0, hudFlicker: 0, flickered: {}, roomBlank: 0, roomFlicker: 0, touchFlicker: 0, arrowFlicker: 0, notes: [] };
    const state = new Map(), hudLast = {}, hudT = {};
    const hudEls = { pick: '#view-pick', decor: '#btn-decor', act: '#btn-act', go: '#btn-go', floor: '#floor-pill', pass: '#btn-pass', photo: '#btn-photo' };
    let lastCam = null, lastV = 0, lastYawV = 0;
    const name = m => { const u = m.userData; return u.wall ? 'wall ' + u.wall.map(v => v.toFixed(1)).join(',') : u.fx ? 'fx ' + u.fx.t : u.it ? 'item ' + u.it.t : '?'; };
    const sample = t => {
      out.frames++;
      if (V.on) {
        const d = V._dbg();
        if (d.built) for (const g of [d.built.walls, d.built.fx, d.built.items]) for (const m of g.children) {
          const s = shown(m), st = state.get(m);
          if (!st) { state.set(m, { s, t: -9 }); continue; }
          if (st.s !== s) { out.flips++; if (t - st.t < 0.5) { out.flashes++; const k = name(m); out.worst[k] = (out.worst[k] || 0) + 1; out.log.push('flash ' + k + ' @' + t.toFixed(2) + ' p=' + W.player.x.toFixed(1) + ',' + W.player.y.toFixed(1) + ' dt=' + (t - st.t).toFixed(2)); } st.s = s; st.t = t; }
        }
        const c = d.camera.position, yaw = V.yaw;
        if (lastCam) {
          const v = Math.hypot(c.x - lastCam.x, c.y - lastCam.y, c.z - lastCam.z), yv = Math.abs(yaw - lastCam.yaw);
          if (!lastCam.cut && (Math.abs(v - lastV) > 0.25 || Math.abs(yv - lastYawV) > 0.05)) { out.camJumps++; out.log.push('cam @' + t.toFixed(2) + ' p=' + W.player.x.toFixed(1) + ',' + W.player.y.toFixed(1) + ' dv=' + (v - lastV).toFixed(2) + ' dyaw=' + (yv - lastYawV).toFixed(3) + ' d=' + V.d.toFixed(2) + ' dd=' + (V.d - lastCam.d).toFixed(3) + ' dpitch=' + (V.pitch - lastCam.pitch).toFixed(3) + ' dp=' + Math.hypot(W.player.x - lastCam.px, W.player.y - lastCam.py).toFixed(3) + ' moving=' + W.player.moving); }
          lastV = v; lastYawV = yv;
        }
        lastCam = { x: c.x, y: c.y, z: c.z, yaw, cut: false, d: V.d, pitch: V.pitch, px: W.player.x, py: W.player.y };
        if (opts.z !== false && out.frames % 20 === 0) { const n = zfight(); out.zfight += n; if (n > out.zfightWorst) { out.zfightWorst = n; out.zfightAt = [W.player.floor, +W.player.x.toFixed(1), +W.player.y.toFixed(1), +V.yaw.toFixed(2)]; } }
      }
      for (const k in hudEls) {
        const el = document.querySelector(hudEls[k]); if (!el) continue;
        const hid = el.classList.contains('hidden'), r = hid ? null : el.getBoundingClientRect(), v = hid ? 'hidden' : Math.round(r.left) + ',' + Math.round(r.top);
        if (hudLast[k] != null && hudLast[k] !== v) {
          if (hid || hudLast[k] === 'hidden') { if (t - (hudT[k] || -9) < 0.5) { out.hudFlicker++; out.flickered[k] = (out.flickered[k] || 0) + 1; } hudT[k] = t; }
          else { out.hudMoves++; out.moved = out.moved || {}; out.moved[k] = (out.moved[k] || 0) + 1; out.notes.push(k + ' ' + hudLast[k] + ' -> ' + v + ' @' + t.toFixed(1) + ' ' + document.querySelector('#room-pill').textContent); }
        }
        hudLast[k] = v;
      }
      const room = document.querySelector('#room-pill').textContent, idle = document.querySelector('#btn-act').classList.contains('idle'), arrow = document.querySelector('#arrow').classList.contains('hidden');
      if (!room) out.roomBlank++;
      if (hudLast._room != null && hudLast._room !== room) { if (t - (hudT._room || -9) < 0.6) { out.roomFlicker++; out.log.push('room ' + hudLast._room + ' -> ' + room + ' @' + t.toFixed(2)); } hudT._room = t; }
      if (hudLast._idle != null && hudLast._idle !== idle) { if (t - (hudT._idle || -9) < 0.4) { out.touchFlicker++; out.log.push('touch @' + t.toFixed(2) + ' p=' + W.player.x.toFixed(1) + ',' + W.player.y.toFixed(1) + ' near=' + (W.near ? W.near.kind + ':' + (W.near.o.t || W.near.o.id || W.near.o.icon) : '-')); } hudT._idle = t; }
      if (hudLast._arrow != null && hudLast._arrow !== arrow) { if (t - (hudT._arrow || -9) < 0.4) out.arrowFlicker++; hudT._arrow = t; }
      hudLast._room = room; hudLast._idle = idle; hudLast._arrow = arrow;
      if (!V.on) { const c = W.cam, v = Math.hypot(c.x - (hudLast._cx ?? c.x), c.y - (hudLast._cy ?? c.y)); if (Math.abs(v - (hudLast._cv || 0)) > 0.12) out.camJumps++; hudLast._cx = c.x; hudLast._cy = c.y; hudLast._cv = v; }
    };
    W.setView(mode, true);
    let t = 0;
    for (const fl of [1, 2]) {
      const pts = tour(fl); if (!pts.length) continue;
      W.place(W.player, fl, pts[0][0], pts[0][1]); W.place(W.sis, fl, pts[0][0] + 1, pts[0][1]); W.floor = fl;
      for (let i = 0; i < 30; i++) frame();
      if (lastCam) lastCam.cut = true; lastV = lastYawV = 0; hudLast._cx = hudLast._cy = undefined; hudLast._cv = 0;
      for (const [x, y] of pts.slice(1).concat([pts[0]])) {
        if (!W.walkTo(x, y)) { out.notes.push('no path to ' + x.toFixed(0) + ',' + y.toFixed(0)); continue; }
        let n = 0;
        while (W.player.path && n++ < 1500) {
          frame(); t += 1 / 60; sample(t);
          if (W.mode !== 'play' || W.player.floor !== fl) { out.notes.push('left floor ' + fl); W.mode = 'play'; W.place(W.player, fl, x, y); if (lastCam) lastCam.cut = true; break; }
        }
        for (let i = 0; i < 20; i++) { frame(); t += 1 / 60; sample(t); }
      }
    }
    out.seconds = Math.round(t);
    return out;
  }
  return { run, frame, hook, zfight, zmap, go };
})();
