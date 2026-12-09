import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatInfo, formatsFor, isManualBooking, MANUAL_RETENTION_DAYS } from '../../../shared/formats.ts';
import { keepUntil, scheduleText } from '../../../shared/schedule.ts';
import type { FormatId, ScoreRules, SessionSettings } from '../../../shared/types.ts';
import { fmtDate } from '../../../shared/util.ts';
import QRCode from 'qrcode';
import { api, useNow } from '../../api.ts';
import { Download, Lock, Tv } from '../../components/Icons.tsx';
import { RulesEditor, SettingsEditor } from '../../components/RulesEditor.tsx';
import { Seg, Sheet, useRun } from '../../components/ui.tsx';
import { courtName, exportCsv, type Ctx } from './helpers.ts';
import { ScheduleSheet } from './ScheduleSheet.tsx';

export function SettingsTab({ ctx }: { ctx: Ctx }) {
  const [cast, setCast] = useState(false);
  const [sched, setSched] = useState(false);
  const { s } = ctx;
  const nav = useNavigate();
  const { run, busy } = useRun();
  const [name, setName] = useState(s.name);
  const [rules, setRules] = useState<ScoreRules>(s.rules);
  const [settings, setSettings] = useState<SessionSettings>(s.settings);
  const [maxPlayers, setMaxPlayers] = useState(s.maxPlayers ? String(s.maxPlayers) : '');
  const [format, setFormat] = useState<FormatId>(s.format);
  const [teamSize, setTeamSize] = useState<1 | 2>(s.teamSize);
  const [confirm, setConfirm] = useState<'finish' | 'delete' | null>(null);

  // Ikuti perubahan dari server HANYA bila nilainya benar-benar berubah. Sesi live mengirim objek baru
  // setiap ada poin/aksi; tanpa pembanding ini isian aturan skor yang belum disimpan ikut ter-reset.
  const rulesKey = JSON.stringify(s.rules);
  const settingsKey = JSON.stringify(s.settings);
  useEffect(() => {
    setRules(JSON.parse(rulesKey) as ScoreRules);
  }, [rulesKey]);
  useEffect(() => {
    setSettings(JSON.parse(settingsKey) as SessionSettings);
  }, [settingsKey]);

  const draft = s.status === 'draft';
  const dirty =
    name !== s.name ||
    JSON.stringify(rules) !== JSON.stringify(s.rules) ||
    JSON.stringify(settings) !== JSON.stringify(s.settings) ||
    (maxPlayers ? Number(maxPlayers) : null) !== s.maxPlayers ||
    format !== s.format ||
    teamSize !== s.teamSize;

  const save = () =>
    run(
      () =>
        ctx.act({
          type: 'settings',
          name,
          rules,
          settings,
          maxPlayers: maxPlayers ? Number(maxPlayers) : null,
          ...(draft ? { format, teamSize } : {}),
        }),
      'Pengaturan disimpan',
    );

  return (
    <div className="stack-lg wcols">
      <div className="card card-surface stack small" style={{ gap: 6 }}>
        <div className="row">
          <Lock size={14} /> <b>{s.bookingId.startsWith('MANUAL-') ? 'Sesi manual (tanpa booking Wins Court)' : s.schedule ? `Booking Wins Court ${s.bookingId} · jadwal diatur sendiri` : `Dari booking Wins Court ${s.bookingId}`}</b>
        </div>
        <span className="mute">
          {scheduleText(s)} · {s.courtNames.join(', ')}
        </span>
        <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setSched(true)}>
          {s.status === 'finished' ? 'Lanjutkan di hari lain' : 'Ubah jadwal / lanjut di hari lain'}
        </button>
        <ScheduleSheet s={s} act={ctx.act} open={sched} onClose={() => setSched(false)} />
        {isManualBooking(s.bookingId) && (
          <span className="tiny mute">
            Data pertandingan sesi ini disimpan sampai {fmtDate(keepUntil(s))} ({MANUAL_RETENTION_DAYS} hari setelah terakhir dimainkan), lalu dihapus otomatis.
          </span>
        )}
      </div>

      <div className="card stack">
        <label className="field">
          <span className="label">Nama sesi</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>
        <div className="field">
          <span className="label">Mode</span>
          {draft ? (
            <div className="choice-grid">
              {formatsFor(s.sport, s.courts).map((f) => (
                <button key={f.id} type="button" className={`choice${f.id === format ? ' on' : ''}`} onClick={() => setFormat(f.id)}>
                  <b>{f.name}</b>
                  <span>{f.desc}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="small">
              <b>{formatInfo(s.format).name}</b> <span className="mute">· tidak bisa diubah setelah sesi dimulai</span>
            </div>
          )}
        </div>
        {draft && s.sport === 'badminton' && !formatInfo(format).mixed && (
          <div className="field">
            <span className="label">Main</span>
            <Seg
              value={teamSize}
              onChange={setTeamSize}
              options={[
                { v: 2, label: 'Ganda' },
                { v: 1, label: 'Tunggal' },
              ]}
            />
          </div>
        )}
        <RulesEditor sport={s.sport} rules={rules} onChange={setRules} />
        <label className="field">
          <span className="label">Batas pemain</span>
          <input className="input" value={maxPlayers} onChange={(e) => setMaxPlayers(e.target.value.replace(/\D/g, ''))} placeholder="Tanpa batas" inputMode="numeric" />
          <span className="hint">Menurunkan batas tidak mengeluarkan pemain yang sudah terdaftar.</span>
        </label>
        <SettingsEditor format={draft ? format : s.format} settings={settings} onChange={setSettings} />
        <button className="btn btn-primary btn-block" disabled={busy || !dirty} onClick={save}>
          Simpan pengaturan
        </button>
      </div>

      <div className="card stack">
        <h3>Alat</h3>
        <button className="btn btn-primary btn-block" onClick={() => setCast(true)}>
          <Tv size={18} /> Layar Tayang: tablet / TV jadi papan skor
        </button>
        <a className="btn btn-ghost btn-block" href={`/s/${s.slug}/tv`} target="_blank" rel="noreferrer">
          <Tv size={18} /> Buka papan skor TV di perangkat ini
        </a>
        <button className="btn btn-ghost btn-block" onClick={() => exportCsv(s)}>
          <Download size={18} /> Unduh CSV
        </button>
      </div>

      <div className="card stack">
        <h3>Sesi</h3>
        {s.status === 'running' && (
          <button className="btn btn-dark btn-block" onClick={() => setConfirm('finish')}>
            Selesai sesi
          </button>
        )}
        {s.status === 'finished' && (
          <button className="btn btn-ghost btn-block" disabled={busy} onClick={() => run(() => ctx.act({ type: 'reopen' }), 'Sesi dibuka lagi')}>
            Buka lagi sesi
          </button>
        )}
        <button className="btn btn-danger btn-block" onClick={() => setConfirm('delete')}>
          Hapus sesi
        </button>
      </div>

      <Sheet open={confirm === 'finish'} onClose={() => setConfirm(null)} title="Selesaikan sesi?">
        <p className="small mute">Peringkat dan ringkasan menjadi final. Ronde yang belum dimainkan dibuang. Kamu masih bisa membuka lagi nanti.</p>
        <button
          className="btn btn-primary btn-block"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await ctx.act({ type: 'finish' });
              setConfirm(null);
            }, 'Sesi selesai')
          }
        >
          Ya, selesai
        </button>
      </Sheet>
      <Sheet open={confirm === 'delete'} onClose={() => setConfirm(null)} title="Hapus sesi?">
        <p className="small mute">Semua pemain, skor, dan peringkat sesi ini terhapus permanen. Booking di Wins Court tidak terpengaruh.</p>
        <button
          className="btn btn-danger btn-block"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api.remove(s.slug);
              nav('/', { replace: true });
            }, 'Sesi dihapus')
          }
        >
          Hapus permanen
        </button>
      </Sheet>
      <CastSheet s={ctx.s} open={cast} onClose={() => setCast(false)} />
    </div>
  );
}

/** Layar Tayang: QR + kode 6 angka untuk menjadikan tablet / TV papan skor (semua lapangan atau satu). */
export function CastSheet({ s, open, onClose, initialCourt = 0 }: { s: Ctx['s']; open: boolean; onClose: () => void; initialCourt?: number | null }) {
  const [court, setCourt] = useState<number | null>(initialCourt);
  // Dibuka dari kartu lapangan → langsung lapangan itu.
  useEffect(() => {
    if (open) setCourt(initialCourt);
  }, [open, initialCourt]);
  const [nonce, setNonce] = useState(0);
  const [data, setData] = useState<{ code: string; expiresAt: number } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(1000);
  useEffect(() => {
    if (!open) return;
    let off = false;
    setData(null);
    setQr(null);
    setError(null);
    api
      .displayCode(s.slug, court)
      .then(async (d) => {
        if (off) return;
        setData(d);
        const url = `${location.origin}/layar?c=${d.code}`;
        setQr(await QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#0E1714', light: '#FFFFFF' } }));
      })
      .catch((e) => !off && setError((e as Error).message));
    return () => {
      off = true;
    };
  }, [open, court, s.slug, nonce]);
  const left = data ? Math.max(0, data.expiresAt - now) : 0;
  const expired = !!data && left <= 0;
  return (
    <Sheet open={open} onClose={onClose} title="Layar Tayang">
      <div className="stack">
        <p className="small mute">Jadikan tablet, TV, monitor, laptop, atau proyektor sebagai papan skor. Skor dihitung di HP seperti biasa, layar ikut berubah langsung.</p>
        <div className="minichips">
          <button type="button" className={court === null ? 'on' : ''} onClick={() => setCourt(null)}>
            Semua lapangan
          </button>
          {Array.from({ length: s.courts }, (_, i) => (
            <button key={i} type="button" className={court === i ? 'on' : ''} onClick={() => setCourt(i)}>
              {courtName(s, i)}
            </button>
          ))}
        </div>
        {error && <div className="banner banner-danger small">{error}</div>}
        {!error && (
          <div className="cast-box">
            {qr && !expired ? <img src={qr} alt="QR Layar Tayang" className="cast-qr" /> : <div className="cast-qr cast-qr-empty">{expired ? 'Kode kedaluwarsa' : 'Membuat kode…'}</div>}
            <div className="stack" style={{ gap: 6 }}>
              <span className="label">Atau buka di tablet / TV</span>
              <b className="cast-url">{location.host}/layar</b>
              <span className="label">lalu ketik kode</span>
              <div className="cast-code num">{data && !expired ? `${data.code.slice(0, 3)} ${data.code.slice(3)}` : '––– –––'}</div>
              <span className="tiny mute">{data && !expired ? `Berlaku ${Math.ceil(left / 60_000)} menit lagi · bisa dipakai banyak layar` : ''}</span>
            </div>
          </div>
        )}
        {expired && (
          <button className="btn btn-ghost btn-block" onClick={() => setNonce((n) => n + 1)}>
            Buat kode baru
          </button>
        )}
        <ol className="tiny mute cast-steps">
          <li>Scan QR dengan kamera tablet, atau ketik kodenya.</li>
          <li>Ketuk layar tablet sekali untuk layar penuh, taruh di dekat kursi wasit.</li>
          <li>Hitung skor di HP seperti biasa. Deuce, match point, pemenang, sampai klasemen tampil sendiri.</li>
        </ol>
        <a className="btn btn-ghost btn-sm" href={`/s/${s.slug}/tv${court === null ? '' : `?court=${court}`}`} target="_blank" rel="noreferrer">
          Lihat tampilannya di perangkat ini
        </a>
      </div>
    </Sheet>
  );
}
