import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, newPlayer } from '../server/actions.ts';
import { courtNow } from '../shared/engine.ts';
import { defaultRules, defaultSettings } from '../shared/formats.ts';
import { matchScore, playerStandings } from '../shared/standings.ts';
import type { ScoreRules, Session, Sport } from '../shared/types.ts';

const host = { host: true, referee: false };

function session(sport: Sport, rules?: Partial<ScoreRules>): Session {
  const s: Session = {
    id: 's1', slug: 'slug1', refKey: 'k', hostId: 'h1', hostName: 'Rina', sport, format: sport === 'padel' ? 'americano' : 'rotation', name: 'Mabar',
    bookingId: 'MANUAL-x', start: new Date().toISOString(), end: new Date(Date.now() + 7200_000).toISOString(), courts: 1, courtNames: ['L1'], teamSize: 2,
    rules: { ...defaultRules(sport), ...rules }, maxPlayers: null, settings: defaultSettings(),
    players: ['Ayu', 'Budi', 'Cici', 'Dedi', 'Eka', 'Fajar'].map((n) => newPlayer(n)), rounds: [], status: 'draft', createdAt: Date.now(), version: 0,
  };
  applyAction(s, { type: 'start' }, host);
  return s;
}

test('selesai lebih awal: skor sementara dihitung, lapangan lanjut, lalu bisa dilanjutkan', () => {
  const s = session('badminton');
  const m = courtNow(s, 0)!.match;
  for (let i = 0; i < 7; i++) applyAction(s, { type: 'point', matchId: m.id, side: 'a' }, host);
  for (let i = 0; i < 4; i++) applyAction(s, { type: 'point', matchId: m.id, side: 'b' }, host);
  assert.throws(() => applyAction(s, { type: 'finishMatch', matchId: m.id }, { host: false, referee: true }), /aturan menang/);
  applyAction(s, { type: 'finishMatch', matchId: m.id, early: true }, { host: false, referee: true });
  assert.equal(m.status, 'done');
  assert.equal(m.paused, true);
  const sc = matchScore(s, m);
  assert.deepEqual([sc.a, sc.b, sc.winner], [7, 4, 'a']);
  assert.equal(playerStandings(s).find((x) => x.id === m.a[0])?.won, 1, 'skor sementara masuk klasemen');
  assert.notEqual(courtNow(s, 0)?.match.id, m.id, 'lapangan lanjut ke match berikutnya');

  // Lapangan sedang dipakai match lain: belum bisa dilanjutkan.
  const next = courtNow(s, 0)!.match;
  applyAction(s, { type: 'point', matchId: next.id, side: 'a' }, host);
  assert.throws(() => applyAction(s, { type: 'resumeMatch', matchId: m.id }, host), /masih dipakai/);
  applyAction(s, { type: 'undo', matchId: next.id }, host);
  next.status = 'scheduled';

  applyAction(s, { type: 'resumeMatch', matchId: m.id }, { host: false, referee: true });
  assert.equal(m.status, 'live');
  assert.equal(m.paused, undefined);
  assert.deepEqual(m.events.length, 11, 'riwayat poin tidak hilang');
  assert.equal(courtNow(s, 0)?.match.id, m.id, 'match yang dilanjutkan kembali ke lapangan');
  assert.equal(playerStandings(s).find((x) => x.id === m.a[0])?.played, 0, 'saat berjalan lagi belum dihitung');
});

test('selesai lebih awal untuk padel Game & Set', () => {
  const s = session('padel', { kind: 'sets' });
  const m = courtNow(s, 0)!.match;
  for (let i = 0; i < 9; i++) applyAction(s, { type: 'point', matchId: m.id, side: 'b' }, host); // 2 game + 15
  applyAction(s, { type: 'finishMatch', matchId: m.id, early: true }, host);
  const sc = matchScore(s, m);
  assert.equal(sc.winner, 'b');
  assert.equal(sc.statB, 2);
  assert.throws(() => applyAction(s, { type: 'resumeMatch', matchId: courtNow(s, 0)!.match.id }, host), /tidak sedang dijeda/);
});
