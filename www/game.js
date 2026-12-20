import init, { World } from './pkg/sim.js';

const SEA = '#0d1920';
const FIXED = { DEU:'#6e7277', GBR:'#b56f7d', FRA:'#4668a0', RUS:'#a63f39', ITA:'#4e8e55', USA:'#4c82a6', JPN:'#d1a149', POL:'#a8648a', CHN:'#9a8949', ESP:'#b69a3c', TUR:'#9a4f44', MAN:'#7d6a8f' };
const $ = (s) => document.querySelector(s);
const cv = $('#map'), ctx = cv.getContext('2d');
const dpr = window.devicePixelRatio || 1;

let M, ring, world, pOwner, ok, cache, capProv, ownHSL, cities;
let tags = [], tagIdx = {}, pathOf = [], box = [], bseg = [];
let mode = 'political', sel = -1;
const cam = { x: 0, y: 0, k: 1 };
let kMin = 0.1, kMax = 8, queued = false;

function toHSL(t) {
  const hex = FIXED[t];
  if (!hex) { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) % 360; return [h, 26, 40]; }
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  let h = 0;
  if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}
function colorOf(i) {
  const [h, s, l] = ownHSL[pOwner[i]];
  if (mode === 'supply' && !ok[i]) return `hsl(${h} ${s * 0.35}% ${l * 0.5}%)`;
  const j = ((i * 2654435761) >>> 0) % 7 - 3;
  return `hsl(${h} ${s}% ${l + j}%)`;
}

// Build Path2D, bounding box and country-border segments for every province.
function parse() {
  const n = ring[0]; let p = 1; const seen = new Map();
  for (let i = 0; i < n; i++) {
    const P = new Path2D(); let b = null; const nr = ring[p++];
    for (let r = 0; r < nr; r++) {
      const np = ring[p++], start = p;
      for (let k = 0; k < np; k++, p += 2) {
        const x = ring[p], y = ring[p + 1];
        if (k) P.lineTo(x, y); else P.moveTo(x, y);
        if (!b) b = [x, y, x, y]; else { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
      }
      P.closePath();
      for (let k = 0; k < np; k++) {
        const j = start + 2 * k, m = start + 2 * ((k + 1) % np);
        const a = ring[j] * 4200 + ring[j + 1], c = ring[m] * 4200 + ring[m + 1];
        const key = a < c ? a * 4e7 + c : c * 4e7 + a;
        const o = seen.get(key);
        if (o === undefined) seen.set(key, i);
        else if (o !== i && pOwner[o] !== pOwner[i]) {
          const B = bseg[i] || (bseg[i] = new Path2D());
          B.moveTo(ring[j], ring[j + 1]); B.lineTo(ring[m], ring[m + 1]);
        }
      }
    }
    pathOf.push(P); box.push(b);
  }
}

function paint(c, k, view) {
  const vis = (i) => !view || (box[i][2] >= view[0] && box[i][0] <= view[2] && box[i][3] >= view[1] && box[i][1] <= view[3]);
  const n = pathOf.length;
  for (let i = 0; i < n; i++) if (vis(i)) { c.fillStyle = colorOf(i); c.fill(pathOf[i], 'evenodd'); }
  c.lineJoin = 'round'; c.strokeStyle = 'rgba(7,13,17,.38)'; c.lineWidth = 0.7 / k;
  for (let i = 0; i < n; i++) if (vis(i)) c.stroke(pathOf[i]);
  c.strokeStyle = '#05090c'; c.lineWidth = 1.9 / k;
  for (let i = 0; i < n; i++) if (bseg[i] && vis(i)) c.stroke(bseg[i]);
}
function buildCache() {
  cache = cache || document.createElement('canvas');
  cache.width = M.w / 2; cache.height = M.h / 2;
  const c = cache.getContext('2d');
  c.fillStyle = SEA; c.fillRect(0, 0, cache.width, cache.height);
  c.setTransform(0.5, 0, 0, 0.5, 0, 0);
  paint(c, 0.5, null);
}

function draw() {
  queued = false;
  const k = cam.k;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = SEA; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(k, 0, 0, k, -cam.x * k, -cam.y * k);
  if (k < 0.42) ctx.drawImage(cache, 0, 0, M.w, M.h);
  else paint(ctx, k, [cam.x, cam.y, cam.x + cv.width / k, cam.y + cv.height / k]);
  if (sel >= 0) {
    ctx.fillStyle = 'rgba(240,214,150,.22)'; ctx.fill(pathOf[sel], 'evenodd');
    ctx.strokeStyle = '#e8c978'; ctx.lineWidth = 2.4 / k; ctx.stroke(pathOf[sel]);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawLabels(k);
}
const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };

// City labels never overlap: highest priority first, skip anything that collides.
function drawLabels(k) {
  if (k < 0.3) return;
  const fs = 12 * dpr, placed = [];
  ctx.font = `${fs}px Roboto, sans-serif`; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const [name, x, y, pop, cap] of cities) {
    if (!(cap || pop >= 4e6) && k < 0.9) continue;
    const sx = (x - cam.x) * k, sy = (y - cam.y) * k;
    if (sx < 0 || sy < 0 || sx > cv.width || sy > cv.height) continue;
    const w = ctx.measureText(name).width, r = [sx + 6 * dpr, sy - fs * 0.6, w + 4 * dpr, fs * 1.2];
    if (placed.some((q) => r[0] < q[0] + q[2] && r[0] + r[2] > q[0] && r[1] < q[1] + q[3] && r[1] + r[3] > q[1])) continue;
    placed.push(r);
    ctx.fillStyle = cap ? '#f3e2b3' : '#e6eaec';
    const d = (cap ? 3.2 : 2.2) * dpr;
    if (cap) ctx.fillRect(sx - d, sy - d, d * 2, d * 2); else { ctx.beginPath(); ctx.arc(sx, sy, d, 0, 6.3); ctx.fill(); }
    ctx.strokeStyle = 'rgba(8,14,18,.85)'; ctx.lineWidth = 3 * dpr; ctx.strokeText(name, r[0], sy);
    ctx.fillText(name, r[0], sy);
  }
}

function clamp() {
  const vw = cv.width / cam.k, vh = cv.height / cam.k;
  cam.x = Math.max(-vw * 0.2, Math.min(M.w - vw * 0.8, cam.x));
  cam.y = Math.max(-vh * 0.2, Math.min(M.h - vh * 0.8, cam.y));
}
function zoomAt(sx, sy, nk) {
  nk = Math.max(kMin, Math.min(kMax, nk));
  const wx = cam.x + sx / cam.k, wy = cam.y + sy / cam.k;
  cam.k = nk; cam.x = wx - sx / nk; cam.y = wy - sy / nk;
}

const ptrs = new Map(); let tap = null, pinch = null;
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, [e.clientX * dpr, e.clientY * dpr]); pinch = null;
  tap = ptrs.size === 1 ? { x: e.clientX * dpr, y: e.clientY * dpr, t: performance.now() } : null;
});
cv.addEventListener('pointermove', (e) => {
  const o = ptrs.get(e.pointerId); if (!o) return;
  const n = [e.clientX * dpr, e.clientY * dpr]; ptrs.set(e.pointerId, n);
  if (ptrs.size === 1) { cam.x -= (n[0] - o[0]) / cam.k; cam.y -= (n[1] - o[1]) / cam.k; }
  else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if (pinch) { zoomAt(mx, my, cam.k * d / pinch.d); cam.x -= (mx - pinch.mx) / cam.k; cam.y -= (my - pinch.my) / cam.k; }
    pinch = { d, mx, my };
  }
  clamp(); redraw();
});
const up = (e) => {
  const o = ptrs.get(e.pointerId); ptrs.delete(e.pointerId); pinch = null;
  if (tap && o && Math.hypot(o[0] - tap.x, o[1] - tap.y) < 9 * dpr && performance.now() - tap.t < 450) select(o[0], o[1]);
  tap = null;
};
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX * dpr, e.clientY * dpr, cam.k * Math.exp(-e.deltaY * 0.0015)); clamp(); redraw(); }, { passive: false });

function select(sx, sy) {
  const p = world.pick(Math.round(cam.x + sx / cam.k), Math.round(cam.y + sy / cam.k));
  sel = p; showSheet(); redraw();
}
function showSheet() {
  const sheet = $('#sheet');
  if (sel < 0) { sheet.hidden = true; return; }
  const p = M.provs[sel], o = M.owners[p.o], [h, s, l] = ownHSL[pOwner[sel]];
  $('#pname').textContent = p.n; $('#oname').textContent = o ? o.name : p.o;
  $('#sw').style.background = `hsl(${h} ${s}% ${l}%)`;
  $('#ptype').textContent = p.t || 'Province';
  $('#pdeg').textContent = world.degree(sel);
  $('#psup').textContent = !o || !o.cap ? 'No capital' : ok[sel] ? 'Connected to capital' : 'Not connected to capital by land';
  sheet.hidden = false;
}
$('#close').onclick = () => { sel = -1; showSheet(); redraw(); };
document.querySelectorAll('#modes button').forEach((b) => b.onclick = () => {
  mode = b.dataset.m; document.querySelectorAll('#modes button').forEach((x) => x.classList.toggle('on', x === b));
  buildCache(); redraw();
});

function resize() { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; if (M) { kMin = cv.width / M.w; clamp(); redraw(); } }
addEventListener('resize', resize);

async function boot() {
  const [meta, bin] = await Promise.all([fetch('data/meta.json').then((r) => r.json()), fetch('data/rings.bin').then((r) => r.arrayBuffer()), init()]);
  M = meta; ring = new Int32Array(bin);
  $('#status').textContent = `Rasterising ${M.provs.length.toLocaleString()} provinces`;
  await new Promise((r) => setTimeout(r, 40));
  world = new World(M.w, M.h, ring);
  for (const p of M.provs) if (!(p.o in tagIdx)) { tagIdx[p.o] = tags.length; tags.push(p.o); }
  ownHSL = tags.map(toHSL); pOwner = Uint16Array.from(M.provs, (p) => tagIdx[p.o]);
  capProv = tags.map((t) => { const c = M.owners[t] && M.owners[t].cap; if (!c) return -1; const p = world.pick(c[0], c[1]); return p >= 0 && pOwner[p] === tagIdx[t] ? p : -1; });
  ok = world.supply(pOwner, Int32Array.from(capProv));
  cities = M.cities.slice().sort((a, b) => b[4] - a[4] || b[3] - a[3]);
  parse(); buildCache(); resize();
  kMin = cv.width / M.w; kMax = cv.width / (M.w * 0.012);
  cam.k = cv.width / (M.w * 0.14);
  const lat = 50, my = (la) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-56, Math.min(80, la)) * Math.PI / 180) / 2));
  const wx = (14 + 180) / 360 * M.w, wy = (my(80) - my(lat)) / (my(80) - my(-56)) * M.h;
  cam.x = wx - cv.width / cam.k / 2; cam.y = wy - cv.height / cam.k / 2; clamp();
  $('#boot').classList.add('gone'); redraw();
}
resize();
boot().catch((e) => { $('#status').textContent = 'Failed to load: ' + e.message; });
