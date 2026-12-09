/**
 * Efek kembang api layar penuh (kanvas sementara di atas halaman), dipanggil saat match selesai.
 * Tidak butuh state React: fireworks() menempelkan kanvas, menganimasikan beberapa ledakan, lalu membersihkannya.
 * Menghormati prefers-reduced-motion (efek diperkecil jadi satu ledakan pendek).
 */
const COLORS = ['#c6f432', '#5fe3b5', '#ffd166', '#ff7b9c', '#7cc4ff', '#ffffff'];

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
}

interface Rocket {
  x: number;
  y0: number;
  y: number;
  targetY: number;
  /** Waktu naik (ms). */
  rise: number;
  color: string;
  at: number;
}

let running = false;

export function fireworks(opts: { bursts?: number; duration?: number } = {}): void {
  if (typeof document === 'undefined' || running) return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const bursts = reduced ? 1 : (opts.bursts ?? 7);
  const duration = reduced ? 1200 : (opts.duration ?? 3200);

  const canvas = document.createElement('canvas');
  canvas.className = 'fireworks';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  running = true;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const resize = () => {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);

  const W = () => window.innerWidth;
  const H = () => window.innerHeight;
  const rockets: Rocket[] = Array.from({ length: bursts }, (_, i) => ({
    x: W() * (0.15 + Math.random() * 0.7),
    y0: H() + 10,
    y: H() + 10,
    targetY: H() * (0.15 + Math.random() * 0.35),
    rise: 650 + Math.random() * 250,
    color: COLORS[i % COLORS.length],
    at: reduced ? 0 : i * (duration * 0.55) / bursts,
  }));
  const lastBurst = Math.max(0, ...rockets.map((r) => r.at + r.rise));
  const endAt = Math.max(duration, lastBurst + 1600);
  const sparks: Spark[] = [];
  const explode = (x: number, y: number, color: string) => {
    const n = reduced ? 40 : 70 + Math.floor(Math.random() * 30);
    const speed = Math.min(W(), H()) * 0.012 + 2;
    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / n + Math.random() * 0.2;
      const v = speed * (0.45 + Math.random() * 0.65);
      sparks.push({
        x,
        y,
        vx: Math.cos(ang) * v,
        vy: Math.sin(ang) * v,
        life: 0,
        max: 900 + Math.random() * 600,
        color: Math.random() < 0.2 ? '#ffffff' : color,
        size: 2.2 + Math.random() * 2.2,
      });
    }
  };

  // Gerak berbasis waktu (bukan per frame): kecepatan sama di HP lambat maupun cepat.
  const t0 = performance.now();
  let last = t0;
  const frame = (now: number) => {
    const t = now - t0;
    const dt = Math.min(64, now - last);
    last = now;
    const k = dt / 16.67;
    ctx.clearRect(0, 0, W(), H());
    // Latar gelap tipis (masuk & keluar halus) agar kembang api terlihat jelas di tema terang.
    const bg = Math.min(1, t / 250, Math.max(0, (endAt - t) / 700)) * (reduced ? 0.25 : 0.45);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(12, 16, 10, ${bg})`;
    ctx.fillRect(0, 0, W(), H());
    ctx.globalCompositeOperation = 'lighter';

    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      if (t < r.at) continue;
      const q = Math.min(1, (t - r.at) / r.rise);
      const ease = 1 - (1 - q) * (1 - q);
      const prev = r.y;
      r.y = r.y0 + (r.targetY - r.y0) * ease;
      // Ekor roket: garis pendek dari posisi sebelumnya.
      const grad = ctx.createLinearGradient(r.x, r.y, r.x, r.y + 28);
      grad.addColorStop(0, r.color);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x, Math.max(prev, r.y) + 28);
      ctx.stroke();
      if (q >= 1) {
        explode(r.x, r.y, r.color);
        rockets.splice(i, 1);
      }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life += dt;
      const drag = Math.pow(0.965, k);
      p.vx *= drag;
      p.vy = p.vy * drag + 0.09 * k;
      p.x += p.vx * k;
      p.y += p.vy * k;
      const a = 1 - p.life / p.max;
      if (a <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = a;
      // Garis pendek searah gerak (efek jejak), lalu titik terang.
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.size * 0.7;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2);
      ctx.stroke();
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.6 + a * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (rockets.length || sparks.length || t < endAt) requestAnimationFrame(frame);
    else {
      window.removeEventListener('resize', resize);
      canvas.remove();
      running = false;
    }
  };
  requestAnimationFrame(frame);
}
