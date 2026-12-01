/**
 * Cek VAR — tayangan ulang momen smes ala siaran TV, disisipkan ke video ekspor:
 *  1. Gerak lambat yang melambat sampai berhenti tepat saat raket kena kok/bola, kotak "TARGET TERKUNCI".
 *  2. Frame beku + lapangan 3D: posisi semua pemain, lintasan pukulan, titik jatuh, panel angka.
 *  3. Pukulan dilepas dalam gerak lambat, lalu video kembali normal.
 * Dua gaya: "var" (panel siaran) & "cinema" (letterbox + zoom dramatis). Angka = perkiraan AI.
 */
import { calibMaps, camApply, COURTS, courtLines, RALLY_GAP, smoothCourt, type Hit, type Pt } from './core.ts';
import { bouncesOf, drawExportFrame, frameAt, lastVideoRect, PLAYER_COLORS, speedsOf, type Result } from './render.ts';

export const VAR_FPS = 30;
const LIME = '#C6FF3D';
const MINT = '#2BC58A';
const INK = '#0B1210';

export interface VarFrame {
  phase: 'slow' | 'freeze' | 'release';
  /** Waktu video sumber yang ditampilkan. */
  t: number;
  /** Kemajuan fase (0–1). */
  p: number;
}

export interface VarData {
  hit: Hit;
  hitter: string;
  players: { slot: number; name: string; court: Pt | null; color: string }[];
  from: Pt | null;
  landing: Pt | null;
  /** Titik jatuh dari pantulan terdeteksi (lebih pasti) atau dari posisi penerima (perkiraan kasar). */
  landingFrom: 'bounce' | 'receiver' | null;
  kmh: number | null;
  seconds: number | null;
  netDist: number | null;
  result: string;
}

export interface VarPlan {
  hit: Hit;
  /** Waktu sumber tempat sisipan dimasukkan (sesudah smes). */
  tInsert: number;
  frames: VarFrame[];
  data: VarData;
}

const T: Record<'id' | 'en', Record<string, string>> = {
  id: {
    var: 'CEK VAR',
    replay: 'REPLAY',
    slow: 'GERAK LAMBAT',
    lock: 'TARGET TERKUNCI',
    analysis: 'ANALISIS',
    speed: 'Kecepatan awal',
    net: 'Jarak dari net',
    time: 'Waktu tempuh',
    result: 'Hasil',
    land: 'Titik jatuh',
    est: 'perkiraan AI',
    returned: 'Dikembalikan',
    down: 'Jatuh di lapangan',
    unreturned: 'Tidak terbalas',
    smash: 'SMES',
    shot: 'PUKULAN',
  },
  en: {
    var: 'VAR CHECK',
    replay: 'REPLAY',
    slow: 'SLOW MOTION',
    lock: 'TARGET LOCKED',
    analysis: 'ANALYSIS',
    speed: 'Initial speed',
    net: 'Distance from net',
    time: 'Flight time',
    result: 'Result',
    land: 'Landing point',
    est: 'AI estimate',
    returned: 'Returned by',
    down: 'Landed in court',
    unreturned: 'Unreturned',
    smash: 'SMASH',
    shot: 'SHOT',
  },
};

/** Pukulan yang disorot: pilihan pengguna, atau smes tercepat (atau pukulan tercepat bila tidak ada smes). */
export function pickVarHit(r: Result): Hit | null {
  const want = r.style?.varHit;
  if (want) {
    const h = r.hits.find((x) => x.id === want);
    if (h) return h;
  }
  const sp = speedsOf(r);
  const smashes = r.hits.filter((h) => h.type === 'smash');
  const pool = smashes.length ? smashes : r.hits;
  return [...pool].sort((a, b) => (sp.get(b.id)?.kmh ?? 0) - (sp.get(a.id)?.kmh ?? 0) || a.t - b.t)[0] ?? null;
}

export function varData(r: Result, h: Hit): VarData {
  const spec = COURTS[r.sport];
  const { toCourt } = calibMaps(r.cal);
  const sm = r.tracks.map((t) => smoothCourt(t));
  const at = (slot: number, fi: number): Pt | null => {
    for (let k = 0; k <= 8; k++) {
      const p = sm[slot]?.[fi - k] ?? sm[slot]?.[fi + k];
      if (p) return p;
    }
    return null;
  };
  const players = r.tracks.map((_, slot) => ({ slot, name: r.names[slot] ?? `P${slot + 1}`, court: at(slot, h.frame), color: PLAYER_COLORS[slot % 4] }));
  const near = (slot: number) => slot < r.teamSize;
  const sorted = [...r.hits].sort((a, b) => a.frame - b.frame);
  const i = sorted.findIndex((x) => x.id === h.id);
  const gap = RALLY_GAP[r.sport];
  const next = sorted[i + 1] && sorted[i + 1].t - h.t <= gap && near(sorted[i + 1].player) !== near(h.player) ? sorted[i + 1] : null;
  const b = bouncesOf(r).find((x) => x.frame > h.frame && (!next || x.frame < next.frame));
  let landing: Pt | null = null;
  let landingFrom: VarData['landingFrom'] = null;
  if (b) {
    const p = toCourt(camApply(r.frames[b.frame]?.cam, b.p, r.cal.aspect));
    if (Number.isFinite(p.x) && p.x > -1 && p.x < spec.W + 1 && p.y > -1 && p.y < spec.L + 1) {
      landing = p;
      landingFrom = 'bounce';
    }
  }
  if (!landing && next) {
    landing = at(next.player, next.frame);
    landingFrom = landing ? 'receiver' : null;
  }
  const sp = speedsOf(r).get(h.id);
  const L = T[r.style?.lang === 'en' ? 'en' : 'id'];
  return {
    hit: h,
    hitter: r.names[h.player] ?? '',
    players,
    from: at(h.player, h.frame),
    landing,
    landingFrom,
    kmh: sp ? Math.round(sp.kmh) : null,
    seconds: sp ? sp.seconds : next ? next.t - h.t : null,
    netDist: landing ? Math.abs(landing.y - spec.L / 2) : null,
    result: next ? `${L.returned} ${r.names[next.player] ?? ''}`.trim() : b ? L.down : L.unreturned,
  };
}

/** Urutan frame sisipan (30 fps): ±1,8 dtk melambat → 3,2 dtk beku + analisis → 1,6 dtk dilepas. */
export function varPlan(r: Result, end: number): VarPlan | null {
  if (!r.style?.var || r.style.var === 'off' || !r.hits.length) return null;
  const hit = pickVarHit(r);
  if (!hit) return null;
  const t0 = r.start;
  const a = Math.max(t0, hit.t - 0.9);
  const rel = Math.min(end - 0.02, hit.t + 0.8);
  const frames: VarFrame[] = [];
  const nSlow = Math.round(1.8 * VAR_FPS);
  for (let k = 0; k < nSlow; k++) {
    const u = k / nSlow;
    frames.push({ phase: 'slow', t: a + (hit.t - a) * (1 - (1 - u) * (1 - u)), p: u });
  }
  const nFreeze = Math.round(3.2 * VAR_FPS);
  for (let k = 0; k < nFreeze; k++) frames.push({ phase: 'freeze', t: hit.t, p: k / (nFreeze - 1) });
  const nRel = Math.round(1.6 * VAR_FPS);
  for (let k = 0; k < nRel; k++) frames.push({ phase: 'release', t: hit.t + (rel - hit.t) * (k / nRel), p: k / nRel });
  return { hit, tInsert: Math.max(hit.t, rel), frames, data: varData(r, hit) };
}

/* ---------------- gambar ---------------- */

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3));
const seg = (p: number, a: number, b: number) => ease((p - a) / (b - a));
const FONT = (w: number, s: number) => `${w} ${s}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function chip(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, bg: string, fg: string, size: number, right = false) {
  ctx.font = FONT(800, size);
  const w = ctx.measureText(text).width + size * 1.4;
  const h = size * 1.9;
  const left = right ? x - w : x;
  ctx.fillStyle = bg;
  rr(ctx, left, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + w / 2, y + h / 2 + 1);
  return w;
}

let offscreen: HTMLCanvasElement | null = null;

/** Gambar satu frame sisipan Cek VAR. */
export function drawVarFrame(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, r: Result, f: VarFrame, plan: VarPlan, layout: 'portrait' | 'landscape', showKcal: boolean) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const cinema = r.style?.var === 'cinema';
  const L = T[r.style?.lang === 'en' ? 'en' : 'id'];
  const u = Math.max(12, Math.min(W, H) / 30);
  const fi = frameAt(r, f.t);

  // Dasar: frame video + overlay biasa, digambar ke kanvas bantu lalu di-zoom ke pemukul.
  if (!offscreen || offscreen.width !== W || offscreen.height !== H) {
    offscreen = document.createElement('canvas');
    offscreen.width = W;
    offscreen.height = H;
  }
  const off = offscreen.getContext('2d')!;
  drawExportFrame(off, video, r, fi, layout, showKcal, f.t);
  const vr = lastVideoRect();
  const box = r.tracks[plan.hit.player]?.frames[fi]?.box ?? r.tracks[plan.hit.player]?.frames[plan.hit.frame]?.box;
  const focus = box ? { x: vr.x + (box.x + box.w / 2) * vr.w, y: vr.y + (box.y + box.h / 2) * vr.h } : { x: W / 2, y: H / 2 };
  const zMax = cinema ? 1.32 : 1.14;
  const zoom = f.phase === 'slow' ? 1 + (zMax - 1) * ease(f.p) : f.phase === 'freeze' ? zMax : 1 + (zMax - 1) * (1 - ease(f.p));
  ctx.save();
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);
  ctx.translate(focus.x, focus.y);
  ctx.scale(zoom, zoom);
  ctx.translate(-focus.x, -focus.y);
  ctx.drawImage(offscreen, 0, 0);
  ctx.restore();
  const Z = (p: { x: number; y: number }) => ({ x: focus.x + (p.x - focus.x) * zoom, y: focus.y + (p.y - focus.y) * zoom });

  // Gaya sinematik: letterbox + vinyet.
  if (cinema) {
    const bars = H * 0.085 * (f.phase === 'release' ? 1 - seg(f.p, 0.6, 1) : seg(f.p, 0, 0.3) + (f.phase === 'freeze' ? 1 : 0));
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, Math.min(H * 0.085, bars));
    ctx.fillRect(0, H - Math.min(H * 0.085, bars), W, Math.min(H * 0.085, bars));
  }

  // Lencana atas & keterangan gerak lambat.
  const top = cinema ? H * 0.1 : u * 1.2;
  chip(ctx, W - u, top, cinema ? L.replay : L.var, cinema ? '#fff' : LIME, INK, u * 0.95, true);
  if (f.phase !== 'freeze') chip(ctx, u, top, `◉ ${L.slow}`, 'rgba(11,18,16,0.82)', LIME, u * 0.85);

  // Kotak target terkunci di pemukul (melambat → menyempit & mengunci).
  const lockA = f.phase === 'slow' ? seg(f.p, 0.45, 0.9) : f.phase === 'freeze' ? 1 - seg(f.p, 0, 0.12) : 1 - seg(f.p, 0, 0.35);
  if (box && lockA > 0.01) {
    const p1 = Z({ x: vr.x + box.x * vr.w, y: vr.y + box.y * vr.h });
    const p2 = Z({ x: vr.x + (box.x + box.w) * vr.w, y: vr.y + (box.y + box.h) * vr.h });
    const grow = f.phase === 'slow' ? 1 + 0.6 * (1 - seg(f.p, 0.45, 0.85)) : 1;
    const cx = (p1.x + p2.x) / 2;
    const cy = (p1.y + p2.y) / 2;
    const hw = (((p2.x - p1.x) / 2) * 1.25 + u * 0.4) * grow;
    const hh = (((p2.y - p1.y) / 2) * 1.1 + u * 0.4) * grow;
    const c = u * 1.3;
    ctx.save();
    ctx.globalAlpha = lockA;
    ctx.strokeStyle = LIME;
    ctx.lineWidth = u * 0.22;
    ctx.shadowColor = LIME;
    ctx.shadowBlur = u * 0.8;
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const x = cx + sx * hw;
      const y = cy + sy * hh;
      ctx.beginPath();
      ctx.moveTo(x, y - sy * c);
      ctx.lineTo(x, y);
      ctx.lineTo(x - sx * c, y);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    const label = `${L.lock} · ${plan.data.hitter.toUpperCase()}`;
    ctx.font = FONT(800, u * 0.72);
    const lw = ctx.measureText(label).width + u * 1.2;
    const ly = Math.min(H - u * 3, cy + hh + u * 0.5);
    ctx.fillStyle = LIME;
    rr(ctx, cx - lw / 2, ly, lw, u * 1.45, u * 0.35);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, ly + u * 0.75);
    ctx.restore();
  }

  if (f.phase === 'freeze') drawAnalysis(ctx, r, plan, f.p, W, H, u, cinema, L);
}

/** Lapangan 3D + lintasan + panel angka di atas frame beku. */
function drawAnalysis(ctx: CanvasRenderingContext2D, r: Result, plan: VarPlan, p: number, W: number, H: number, u: number, cinema: boolean, L: Record<string, string>) {
  const d = plan.data;
  const spec = COURTS[r.sport];
  const portrait = H > W;
  const fadeIn = seg(p, 0, 0.12);
  const fadeOut = 1 - seg(p, 0.9, 1);
  const a = fadeIn * fadeOut;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(6,10,9,0.8)';
  ctx.fillRect(0, 0, W, H);

  // Area lapangan & panel angka.
  const area = portrait ? { x: W * 0.06, y: H * 0.16, w: W * 0.88, h: H * 0.5 } : { x: W * 0.04, y: H * 0.14, w: W * 0.56, h: H * 0.76 };
  const pane = portrait ? { x: W * 0.06, y: H * 0.69, w: W * 0.88, h: H * 0.19 } : { x: W * 0.63, y: H * 0.24, w: W * 0.33, h: H * 0.56 };

  // Kamera: dari atas (2D) bergerak miring (3D) di awal fase.
  const k = seg(p, 0.04, 0.3);
  const camY = 0.5 + 13.5 * k;
  const camZ = 34 - 22 * k;
  const proj = makeProjection(spec.W, spec.L, camY, camZ, area);
  const P = (x: number, y: number, z = 0) => proj(x, y, z);

  // Permukaan lapangan.
  const corners = [P(0, 0), P(spec.W, 0), P(spec.W, spec.L), P(0, spec.L)];
  ctx.beginPath();
  corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
  ctx.closePath();
  const g = ctx.createLinearGradient(0, corners[0].y, 0, corners[2].y);
  g.addColorStop(0, r.sport === 'padel' ? 'rgba(37,99,235,0.35)' : 'rgba(31,143,100,0.35)');
  g.addColorStop(1, r.sport === 'padel' ? 'rgba(37,99,235,0.6)' : 'rgba(31,143,100,0.6)');
  ctx.fillStyle = g;
  ctx.fill();
  // Garis lapangan bercahaya.
  ctx.strokeStyle = rgba(LIME, 0.85);
  ctx.lineWidth = Math.max(1.5, u * 0.12);
  ctx.shadowColor = LIME;
  ctx.shadowBlur = u * 0.5;
  for (const [s1, s2] of courtLines(spec)) {
    const A = P(s1.x, s1.y);
    const B = P(s2.x, s2.y);
    ctx.beginPath();
    ctx.moveTo(A.x, A.y);
    ctx.lineTo(B.x, B.y);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  // Net.
  const netH = r.sport === 'padel' ? 0.88 : 1.55;
  const n1 = P(-0.3, spec.L / 2);
  const n2 = P(spec.W + 0.3, spec.L / 2);
  const n3 = P(spec.W + 0.3, spec.L / 2, netH);
  const n4 = P(-0.3, spec.L / 2, netH);
  // Jaring: bidang tipis bermotif kotak, tiang di kedua sisi, pita putih di atas.
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.moveTo(n1.x, n1.y);
  ctx.lineTo(n2.x, n2.y);
  ctx.lineTo(n3.x, n3.y);
  ctx.lineTo(n4.x, n4.y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  for (let k = 1; k < 24; k++) {
    const x = -0.3 + ((spec.W + 0.6) * k) / 24;
    const a1 = P(x, spec.L / 2);
    const a2 = P(x, spec.L / 2, netH);
    ctx.beginPath();
    ctx.moveTo(a1.x, a1.y);
    ctx.lineTo(a2.x, a2.y);
    ctx.stroke();
  }
  for (let k = 1; k < 4; k++) {
    const a1 = P(-0.3, spec.L / 2, (netH * k) / 4);
    const a2 = P(spec.W + 0.3, spec.L / 2, (netH * k) / 4);
    ctx.beginPath();
    ctx.moveTo(a1.x, a1.y);
    ctx.lineTo(a2.x, a2.y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = Math.max(2, u * 0.18);
  ctx.beginPath();
  ctx.moveTo(n4.x, n4.y);
  ctx.lineTo(n3.x, n3.y);
  ctx.stroke();
  ctx.lineWidth = Math.max(2.5, u * 0.2);
  for (const [b, t] of [
    [n1, n4],
    [n2, n3],
  ]) {
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
  }

  // Pemain.
  const appear = seg(p, 0.12, 0.3);
  const order = [...d.players].filter((x) => x.court).sort((x, y) => x.court!.y - y.court!.y);
  for (const pl of order) {
    const c = pl.court!;
    const foot = P(c.x, c.y);
    const head = P(c.x, c.y, 1.75);
    const hitter = pl.slot === d.hit.player;
    const col = hitter ? LIME : pl.color;
    const s = Math.max(0.35, (head.y - foot.y) / -(u * 4));
    ctx.save();
    ctx.globalAlpha = a * appear;
    ctx.fillStyle = rgba(col, 0.3);
    ctx.beginPath();
    ctx.ellipse(foot.x, foot.y, u * 1.1 * s, u * 0.45 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2, u * 0.18 * s);
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(head.x, head.y);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(head.x, head.y, u * 0.42 * s + 2, 0, Math.PI * 2);
    ctx.fill();
    if (hitter) {
      ctx.strokeStyle = LIME;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(foot.x, foot.y, u * (1.2 + 0.4 * Math.sin(p * 18)) * s, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Label nama.
    const name = pl.name.toUpperCase();
    ctx.font = FONT(800, Math.max(11, u * 0.62 * Math.min(1.2, s)));
    const tw = ctx.measureText(name).width + u * 0.8;
    const th = u * 1.1 * Math.min(1.2, s);
    ctx.fillStyle = hitter ? LIME : 'rgba(11,18,16,0.88)';
    rr(ctx, head.x - tw / 2, head.y - th - u * 0.55, tw, th, th / 2);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = hitter ? INK : '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, head.x, head.y - th / 2 - u * 0.55 + 1);
    ctx.restore();
  }

  // Lintasan pukulan: dari tangan pemukul (±2,4 m) menukik ke titik jatuh.
  if (d.from && d.landing) {
    const q = seg(p, 0.3, 0.62);
    const steps = 40;
    ctx.save();
    ctx.strokeStyle = LIME;
    ctx.lineWidth = Math.max(2.5, u * 0.22);
    ctx.shadowColor = LIME;
    ctx.shadowBlur = u * 0.9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    let last = P(d.from.x, d.from.y, 2.4);
    ctx.moveTo(last.x, last.y);
    for (let i = 1; i <= steps * q; i++) {
      const t = i / steps;
      const x = d.from.x + (d.landing.x - d.from.x) * t;
      const y = d.from.y + (d.landing.y - d.from.y) * t;
      const z = 2.4 * Math.pow(1 - t, 1.15) + 0.5 * Math.sin(Math.PI * t) * (d.hit.type === 'smash' ? 0.2 : 1);
      last = P(x, y, z);
      ctx.lineTo(last.x, last.y);
    }
    ctx.stroke();
    ctx.restore();
    // Titik jatuh berdenyut.
    if (p > 0.62) {
      const lp = P(d.landing.x, d.landing.y);
      const pulse = (p - 0.62) * 6;
      ctx.save();
      for (let k = 0; k < 2; k++) {
        const rr2 = ((pulse + k * 0.5) % 1) * u * 2.4;
        ctx.strokeStyle = rgba(LIME, 1 - ((pulse + k * 0.5) % 1));
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(lp.x, lp.y, rr2, rr2 * 0.45, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      const xx = u * 0.5;
      ctx.beginPath();
      ctx.moveTo(lp.x - xx, lp.y - xx * 0.5);
      ctx.lineTo(lp.x + xx, lp.y + xx * 0.5);
      ctx.moveTo(lp.x + xx, lp.y - xx * 0.5);
      ctx.lineTo(lp.x - xx, lp.y + xx * 0.5);
      ctx.stroke();
      const tag = `${L.land}${d.landingFrom === 'receiver' ? ` · ${L.est}` : ''}`;
      chip(ctx, lp.x + u * 0.8, lp.y - u * 0.9, tag, 'rgba(11,18,16,0.9)', LIME, u * 0.55);
      ctx.restore();
    }
  }

  // Judul analisis.
  const kind = d.hit.type === 'smash' ? L.smash : L.shot;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = FONT(800, u * 0.8);
  ctx.fillStyle = LIME;
  ctx.fillText(`${L.analysis} ${kind} · ${d.hitter.toUpperCase()}`, area.x, area.y - u * 0.6);

  // Panel angka (geser masuk).
  const pin = seg(p, 0.45, 0.65);
  if (pin > 0) {
    const ox = portrait ? 0 : (1 - pin) * u * 4;
    const oy = portrait ? (1 - pin) * u * 4 : 0;
    ctx.save();
    ctx.globalAlpha = a * pin;
    ctx.translate(ox, oy);
    ctx.fillStyle = cinema ? 'rgba(0,0,0,0.6)' : 'rgba(11,18,16,0.92)';
    rr(ctx, pane.x, pane.y, pane.w, pane.h, u * 0.8);
    ctx.fill();
    ctx.strokeStyle = rgba(LIME, cinema ? 0.25 : 0.6);
    ctx.lineWidth = 2;
    ctx.stroke();
    const cells: [string, string][] = [
      [L.speed, d.kmh != null ? `${d.kmh} km/j` : '–'],
      [L.net, d.netDist != null ? `${d.netDist.toFixed(1).replace('.', r.style?.lang === 'en' ? '.' : ',')} m` : '–'],
      [L.time, d.seconds != null ? `${d.seconds.toFixed(2).replace('.', r.style?.lang === 'en' ? '.' : ',')} ${r.style?.lang === 'en' ? 's' : 'dtk'}` : '–'],
      [L.result, d.result],
    ];
    const cols = 2;
    const rows = 2;
    const cw = pane.w / cols;
    const chh = (pane.h - u * 1.4) / rows;
    cells.forEach(([label, value], i) => {
      const cx = pane.x + (i % cols) * cw + u * 0.9;
      const cy = pane.y + u * 0.9 + Math.floor(i / cols) * chh;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = FONT(700, u * 0.6);
      ctx.fillText(label.toUpperCase(), cx, cy);
      ctx.fillStyle = i === 0 ? LIME : '#fff';
      const big = i === 3 ? u * 0.95 : u * 1.55;
      ctx.font = FONT(800, big);
      let v = value;
      while (v.length > 3 && ctx.measureText(v).width > cw - u * 1.6) v = v.slice(0, -2) + '…';
      ctx.fillText(v, cx, cy + u * 0.95);
    });
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.font = FONT(600, u * 0.5);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillText(L.est, pane.x + pane.w - u * 0.7, pane.y + pane.h - u * 0.45);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Proyeksi perspektif lapangan (meter) ke area layar: kamera di belakang baseline dekat, tinggi camZ,
 * mundur camY dari baseline, menatap tengah lapangan. Hasil dipaskan ke kotak `area`.
 */
function makeProjection(cw: number, cl: number, camY: number, camZ: number, area: { x: number; y: number; w: number; h: number }) {
  const C = { x: 0, y: cl / 2 + camY, z: camZ }; // ruang dunia: X kanan, Y ke arah kamera, Z atas (titik pusat lapangan = 0,0,0)
  const f = norm({ x: 0, y: -C.y, z: -C.z });
  const right = { x: 1, y: 0, z: 0 };
  const up = cross(f, right); // menghadap ke atas (z positif)
  const raw = (x: number, y: number, z: number) => {
    const v = { x: x - cw / 2 - C.x, y: y - cl / 2 - C.y, z: z - C.z };
    const zc = dot(v, f);
    return { x: dot(v, right) / zc, y: -dot(v, up) / zc };
  };
  // Pas ke area: pakai 4 sudut + tinggi net sebagai batas.
  const pts = [raw(-0.5, -0.5, 0), raw(cw + 0.5, -0.5, 0), raw(cw + 0.5, cl + 0.5, 0), raw(-0.5, cl + 0.5, 0), raw(cw / 2, -0.5, 2.6)];
  const minX = Math.min(...pts.map((p) => p.x));
  const maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxY = Math.max(...pts.map((p) => p.y));
  const s = Math.min(area.w / (maxX - minX), area.h / (maxY - minY));
  const ox = area.x + (area.w - (maxX - minX) * s) / 2 - minX * s;
  const oy = area.y + (area.h - (maxY - minY) * s) / 2 - minY * s;
  return (x: number, y: number, z: number) => {
    const p = raw(x, y, z);
    return { x: ox + p.x * s, y: oy + p.y * s };
  };
}
type V3 = { x: number; y: number; z: number };
const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm = (a: V3): V3 => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
