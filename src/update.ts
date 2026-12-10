/**
 * Cek versi baru setelah deploy. Halaman yang lama terbuka (mis. papan wasit di HP) tetap menjalankan kode lama
 * sampai dimuat ulang. Di sini index.html dicek berkala: jika berkas utama (/assets/index-xxxx.js) berubah,
 * halaman dimuat ulang saat aplikasi dibuka lagi, atau lewat tombol "Muat ulang" saat sedang dipakai.
 * Skor wasit yang belum terkirim aman: antreannya disimpan di HP dan dikirim lagi setelah dimuat ulang.
 */
const entryOf = (html: string) => html.match(/\/assets\/index-[\w-]+\.js/)?.[0] ?? null;

export function startUpdateCheck(): void {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute('src');
  if (!mine) return; // mode dev (Vite) tidak perlu
  const current = entryOf(mine);
  let outdated = false;
  let last = 0;

  const reload = () => {
    const u = new URL(location.href);
    u.searchParams.set('_r', String(Date.now()));
    location.replace(u.toString());
  };
  const banner = () => {
    if (document.getElementById('update-banner')) return;
    const b = document.createElement('button');
    b.id = 'update-banner';
    b.className = 'update-banner';
    b.type = 'button';
    b.textContent = 'Versi baru tersedia · Muat ulang';
    b.onclick = reload;
    document.body.appendChild(b);
  };
  const check = async () => {
    if (outdated || Date.now() - last < 30_000) return;
    last = Date.now();
    try {
      const r = await fetch('/', { cache: 'no-store', headers: { accept: 'text/html' } });
      if (!r.ok) return;
      const latest = entryOf(await r.text());
      if (latest && current && latest !== current) {
        outdated = true;
        if (document.visibilityState === 'hidden') return; // dimuat ulang saat dibuka lagi
        banner();
      }
    } catch {
      /* offline: coba lagi nanti */
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (outdated) reload();
    else check();
  });
  window.addEventListener('focus', () => void check());
  setInterval(check, 2 * 60_000);
  setTimeout(check, 10_000);
}
