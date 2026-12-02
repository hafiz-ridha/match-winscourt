import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, newPlayer } from '../server/actions.ts';
import { courtNow } from '../shared/engine.ts';
import { defaultRules, defaultSettings } from '../shared/formats.ts';
import { refereeCandidates } from '../shared/referee.ts';
import type { Session } from '../shared/types.ts';

const host = { host: true, referee: false };
const names = ['Ayu', 'Budi', 'Cici', 'Dedi', 'Eka', 'Fajar', 'Gita', 'Hadi', 'Indra', 'Joko', 'Kiki', 'Lina'];

function session(courts: number): Session {
  const s: Session = {
    id: 's1', slug: 'slug1', refKey: 'k', hostId: 'h1', hostName: 'Rina', sport: 'badminton', format: 'rotation', name: 'Mabar',
    bookingId: 'MANUAL-x', start: new Date().toISOString(), end: new Date(Date.now() + 7200_000).toISOString(), courts,
    courtNames: Array.from({ length: courts }, (_, i) => `Line ${i + 1}`), teamSize: 2, rules: defaultRules('badminton'),
    maxPlayers: null, settings: defaultSettings(), players: names.map((n) => newPlayer(n)), rounds: [], status: 'draft', createdAt: Date.now(), version: 0,
  };
  applyAction(s, { type: 'start' }, host);
  return s;
}

test('jadikan wasit: calon = pemain tidak main, antrian paling jauh dulu; wasit bisa mencatat skor', () => {
  const s = session(1);
  const m = courtNow(s, 0)!.match;
  const list = refereeCandidates(s, m);
  assert.ok(list.length > 0);
  assert.ok(list.every((c) => !m.a.includes(c.player.id) && !m.b.includes(c.player.id)), 'pemain di match ini tidak bisa jadi wasit');
  const far = (x: number | null) => (x === null ? Infinity : x);
  for (let i = 1; i < list.length; i++) assert.ok(far(list[i - 1].inRounds) >= far(list[i].inRounds), 'urut dari antrian paling jauh');

  const ref = list[0].player;
  const asRef = { host: false, referee: false, playerId: ref.id };
  assert.throws(() => applyAction(s, { type: 'point', matchId: m.id, side: 'a' }, asRef), /wasit/);
  applyAction(s, { type: 'setReferee', matchId: m.id, playerId: ref.id }, host);
  applyAction(s, { type: 'point', matchId: m.id, side: 'a' }, asRef);
  assert.deepEqual(m.events, ['a']);
  assert.throws(() => applyAction(s, { type: 'setReferee', matchId: m.id, playerId: m.a[0] }, host), /main di match ini/);
  assert.throws(() => applyAction(s, { type: 'setReferee', matchId: m.id, playerId: ref.id }, asRef), /host/);
  // Pemain lain tetap tidak bisa mencatat skor.
  const other = list[1].player;
  assert.throws(() => applyAction(s, { type: 'point', matchId: m.id, side: 'b' }, { host: false, referee: false, playerId: other.id }));

  // Selesai: wasit lanjut ke match berikutnya di lapangan yang sama (bila dia tidak main di sana).
  for (let i = 0; i < 20; i++) applyAction(s, { type: 'point', matchId: m.id, side: 'a' }, asRef);
  if (m.status !== 'done') applyAction(s, { type: 'finishMatch', matchId: m.id }, asRef);
  const next = courtNow(s, 0)!.match;
  if (!next.a.includes(ref.id) && !next.b.includes(ref.id)) assert.equal(next.referee, ref.id);
});

test('wasit tiap lapangan harus berbeda', () => {
  const s = session(2);
  const m1 = courtNow(s, 0)!.match;
  const m2 = courtNow(s, 1)!.match;
  const ref = refereeCandidates(s, m1)[0].player;
  applyAction(s, { type: 'setReferee', matchId: m1.id, playerId: ref.id }, host);
  assert.throws(() => applyAction(s, { type: 'setReferee', matchId: m2.id, playerId: ref.id }, host), /berbeda/);
  const c2 = refereeCandidates(s, m2);
  const same = c2.find((c) => c.player.id === ref.id);
  if (same) assert.ok(same.busyRef, 'di daftar lapangan 2 ditandai sedang mewasiti lapangan 1');
  assert.notEqual(c2[0].player.id, ref.id);
  applyAction(s, { type: 'setReferee', matchId: m2.id, playerId: c2[0].player.id }, host);
  assert.notEqual(m1.referee, m2.referee);
});

test('outlist melepas tugas wasit', () => {
  const s = session(1);
  const m = courtNow(s, 0)!.match;
  const ref = refereeCandidates(s, m)[0].player;
  applyAction(s, { type: 'setReferee', matchId: m.id, playerId: ref.id }, host);
  applyAction(s, { type: 'updatePlayer', id: ref.id, patch: { status: 'out' } }, host);
  assert.ok(!s.rounds.flatMap((r) => r.matches).some((x) => x.referee === ref.id && x.status !== 'done'));
});
