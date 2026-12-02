import { isManualBooking, MANUAL_RETENTION_DAYS } from './formats.ts';
import type { Session } from './types.ts';
import { fmtDate, fmtTime } from './util.ts';

type Sched = Pick<Session, 'bookingId' | 'schedule' | 'start' | 'end'>;

/** Sesi tanpa jam main: tidak ada hitung mundur, tidak ada "lewat jam main", bisa dimulai kapan saja. */
export const isFreeSchedule = (s: Pick<Session, 'schedule'>) => s.schedule === 'free';

/** Jam main masih mengikuti booking Wins Court (disinkron dari wins-court.com). */
export const followsBooking = (s: Pick<Session, 'bookingId' | 'schedule'>) => !isManualBooking(s.bookingId) && !s.schedule;

/** "Selasa, 2 Des · 19.00–21.00", atau "Jadwal bebas". */
export const scheduleText = (s: Sched) => (isFreeSchedule(s) ? 'Jadwal bebas (tanpa jam main)' : `${fmtDate(s.start)} · ${fmtTime(s.start)}–${fmtTime(s.end)}`);

/** Waktu terakhir sesi dipakai: jam main selesai, jadwal diubah, atau match terakhir dimainkan. */
export function lastActivity(s: Session): number {
  let t = Math.max(Date.parse(s.end) || 0, s.createdAt ?? 0, s.startedAt ?? 0, s.finishedAt ?? 0, s.rescheduledAt ?? 0);
  for (const r of s.rounds ?? []) for (const m of r.matches) t = Math.max(t, m.endedAt ?? 0, m.startedAt ?? 0);
  return t;
}

/** Data sesi manual disimpan MANUAL_RETENTION_DAYS hari sejak terakhir dipakai (ISO). */
export const keepUntil = (s: Session) => new Date(lastActivity(s) + MANUAL_RETENTION_DAYS * 86_400_000).toISOString();

/**
 * Tanggal "YYYY-MM-DD" + jam "HH:MM" (WIB) → start/end ISO. Mengembalikan pesan galat bila tidak valid.
 * Durasi 30 menit–8 jam, paling lambat 60 hari ke depan.
 */
export function parseSchedule(date: unknown, from: unknown, to: unknown, now = Date.now()): { start: string; end: string } | string {
  const d = String(date ?? '');
  const a = String(from ?? '');
  const b = String(to ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}$/.test(a) || !/^\d{2}:\d{2}$/.test(b)) return 'Isi tanggal dan jam main';
  const start = `${d}T${a}:00+07:00`;
  const end = b === '24:00' ? `${d}T23:59:59+07:00` : `${d}T${b}:00+07:00`;
  const t0 = Date.parse(start);
  const t1 = Date.parse(end);
  if (Number.isNaN(t0) || Number.isNaN(t1)) return 'Tanggal atau jam tidak valid';
  const minutes = (t1 - t0) / 60_000;
  if (minutes < 30 || minutes > 8 * 60) return 'Durasi main 30 menit sampai 8 jam (jam selesai harus setelah jam mulai)';
  if (t1 < now - 12 * 3600_000 || t0 > now + 60 * 86_400_000) return 'Tanggal main maksimal 60 hari ke depan';
  return { start, end };
}
