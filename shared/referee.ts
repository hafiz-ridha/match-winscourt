import { courtNow, nextAppearance } from './engine.ts';
import type { Match, Player, Session } from './types.ts';

export interface RefereeCandidate {
  player: Player;
  /** Main lagi berapa ronde lagi; null = belum ada jadwal main. */
  inRounds: number | null;
  /** Sudah jadi wasit match lain yang belum selesai di LAPANGAN LAIN (tidak bisa dipilih: wasit tiap lapangan harus berbeda). */
  busyRef?: Match;
}

/**
 * Calon wasit untuk match `m`: pemain hadir yang tidak main di match itu dan tidak sedang di lapangan.
 * Urutan: antrian main paling jauh dulu (belum ada jadwal = paling jauh), lalu yang paling jarang jadi wasit.
 */
export function refereeCandidates(s: Session, m: Match): RefereeCandidate[] {
  const onCourt = new Set<string>();
  for (let c = 0; c < s.courts; c++) {
    const now = courtNow(s, c);
    if (now && now.match !== m && (now.match.status === 'live' || now.match.events.length)) for (const id of [...now.match.a, ...now.match.b]) onCourt.add(id);
  }
  const all = s.rounds.flatMap((r) => r.matches);
  const duties = (id: string) => all.filter((x) => x.referee === id).length;
  return s.players
    .filter((p) => (p.status === 'active' || p.status === 'rest' || p.status === 'late') && !m.a.includes(p.id) && !m.b.includes(p.id) && !onCourt.has(p.id))
    .map((p) => ({
      player: p,
      inRounds: nextAppearance(s, p.id)?.inRounds ?? null,
      busyRef: all.find((x) => x.court !== m.court && x.referee === p.id && x.status !== 'done'),
    }))
    .sort(
      (x, y) =>
        Number(!!x.busyRef) - Number(!!y.busyRef) ||
        (y.inRounds ?? Infinity) - (x.inRounds ?? Infinity) ||
        duties(x.player.id) - duties(y.player.id) ||
        x.player.name.localeCompare(y.player.name),
    );
}

/** Match yang belum selesai dengan wasit pemain ini. */
export const refereeDuties = (s: Session, playerId: string | null | undefined): Match[] =>
  playerId ? s.rounds.flatMap((r) => r.matches).filter((m) => m.referee === playerId && m.status !== 'done') : [];
