import { useState } from 'react';
import { isManualBooking } from '../../../shared/formats.ts';
import { followsBooking, isFreeSchedule } from '../../../shared/schedule.ts';
import type { Session } from '../../../shared/types.ts';
import { Seg, Sheet, useRun } from '../../components/ui.tsx';

const wibDate = (plusDays = 0, base = Date.now()) => new Date(base + 7 * 3600_000 + plusDays * 86_400_000).toISOString().slice(0, 10);
const wibHM = (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(11, 16);

/**
 * Atur jadwal main sesi: lanjut di hari lain (tanggal & jam baru) atau jadwal bebas tanpa jam.
 * Setelah diatur, jam main tidak lagi diambil dari booking Wins Court.
 */
export function ScheduleSheet({ s, act, open, onClose }: { s: Session; act: (b: Record<string, unknown>) => Promise<Session>; open: boolean; onClose: () => void }) {
  const { run, busy } = useRun();
  const dur = Math.max(30, Math.min(8 * 60, Math.round((Date.parse(s.end) - Date.parse(s.start)) / 60_000) || 120));
  const [mode, setMode] = useState<'date' | 'free'>(isFreeSchedule(s) ? 'free' : 'date');
  // Bawaan: besok, jam & durasi sama seperti jadwal sekarang.
  const [date, setDate] = useState(() => (Date.parse(s.end) < Date.now() ? wibDate(1) : wibDate(0, Date.parse(s.start))));
  const [start, setStart] = useState(() => wibHM(s.start));
  const [end, setEnd] = useState(() => wibHM(new Date(Date.parse(s.start) + dur * 60_000).toISOString()));
  const finished = s.status === 'finished';
  const save = () =>
    run(async () => {
      await act(mode === 'free' ? { type: 'reschedule', free: true, reopen: finished } : { type: 'reschedule', date, start, end, reopen: finished });
      onClose();
    }, finished ? 'Sesi dilanjutkan' : 'Jadwal main diubah');
  return (
    <Sheet open={open} onClose={onClose} title={finished ? 'Lanjutkan sesi' : 'Jadwal main'}>
      <p className="small mute">
        Pemain, skor, ronde, dan klasemen tetap. Hanya jam main yang berubah, jadi sesi bisa dilanjutkan di hari lain.
      </p>
      <Seg
        value={mode}
        onChange={setMode}
        options={[
          { v: 'date', label: 'Tanggal & jam' },
          { v: 'free', label: 'Bebas (tanpa jam)' },
        ]}
      />
      {mode === 'date' ? (
        <>
          <label className="field">
            <span className="label">Tanggal main</span>
            <input className="input" type="date" value={date} min={wibDate(0)} max={wibDate(60)} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <div className="row">
            <label className="field grow">
              <span className="label">Jam mulai</span>
              <input className="input" type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} required />
            </label>
            <label className="field grow">
              <span className="label">Jam selesai</span>
              <input className="input" type="time" step={900} value={end} onChange={(e) => setEnd(e.target.value)} required />
            </label>
          </div>
        </>
      ) : (
        <p className="hint">Tanpa hitung mundur dan peringatan jam main. Sesi bisa dimulai dan dilanjutkan kapan saja.</p>
      )}
      {followsBooking(s) && (
        <p className="tiny mute">Jam main sekarang diambil dari booking Wins Court {s.bookingId}. Setelah diubah, jadwal tidak lagi mengikuti booking itu.</p>
      )}
      {isManualBooking(s.bookingId) && <p className="tiny mute">Masa simpan data dihitung ulang dari jadwal baru.</p>}
      {finished && <p className="tiny mute">Sesi akan dibuka lagi dan antrian main disusun dari pemain aktif.</p>}
      <button className="btn btn-primary btn-block" disabled={busy || (mode === 'date' && (!date || !start || !end))} onClick={save}>
        {finished ? 'Lanjutkan sesi' : 'Simpan jadwal'}
      </button>
    </Sheet>
  );
}
