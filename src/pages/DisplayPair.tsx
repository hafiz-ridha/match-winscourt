import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.ts';
import { Tv } from '../components/Icons.tsx';
import { Brand } from '../components/ui.tsx';

/**
 * Layar Tayang — halaman di tablet / TV / laptop: ketik 6 angka dari HP pengelola (atau buka lewat
 * QR yang sudah membawa kodenya), lalu langsung berpindah ke papan skor layar besar.
 */
export function DisplayPair() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [code, setCode] = useState((params.get('c') ?? '').replace(/\D/g, '').slice(0, 6));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const go = async (c: string) => {
    setError(null);
    setBusy(true);
    try {
      const r = await api.resolveDisplay(c);
      nav(`/s/${r.slug}/tv${r.court === null ? '' : `?court=${r.court}`}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      input.current?.focus();
    }
  };
  useEffect(() => {
    if (code.length === 6 && params.get('c')) go(code);
    else input.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === 6) go(code);
  };

  return (
    <div className="app stack-lg pair">
      <div className="topbar">
        <Brand sub="Layar Tayang" />
      </div>
      <form className="card stack center pair-card" onSubmit={submit}>
        <span className="pair-icon">
          <Tv size={30} />
        </span>
        <h1>Layar Tayang</h1>
        <p className="mute">Jadikan tablet, TV, atau laptop ini papan skor. Ketik 6 angka yang tampil di HP pengelola (menu Atur → Layar Tayang).</p>
        <input
          ref={input}
          className="input pair-input num"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          placeholder="••••••"
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 6);
            setCode(v);
            if (v.length === 6) go(v);
          }}
          aria-label="Kode 6 angka"
        />
        {error && <div className="banner banner-danger small">{error}</div>}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy || code.length !== 6}>
          {busy ? 'Menyambungkan…' : 'Tampilkan papan skor'}
        </button>
        <p className="tiny mute">Kode berlaku 10 menit. Papan skor ikut berubah otomatis saat skor dihitung di HP.</p>
      </form>
    </div>
  );
}
