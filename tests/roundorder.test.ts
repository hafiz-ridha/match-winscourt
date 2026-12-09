import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, newPlayer } from '../server/actions.ts';
import { courtNow } from '../shared/engine.ts';
import { defaultRules, defaultSettings } from '../shared/formats.ts';
import type { Session } from '../shared/types.ts';

const host = { host: true, referee: false };

function session(courts: number): Session {
  const s: Session = {
    id: 's1', slug: 'slug1', refKey: 'k', hostId: 'h1', hostName: 'Rina', sport: 'badminton', format: 'rotation', name: 'Mabar',
    bookingId: 'MANUAL-x', start: new Date().toISOString(), end: new Date(Date.now() + 7200_000).toISOString(), courts,
    courtNames: Array.from({ length: courts }, (_, i) => `L${i + 1}`), teamSize: 2, rules: defaultRules('badminton'), maxPlayers: null,
    settings: defaultSettings(), players: ['Ayu', 'Budi', 'Cici', 'Dedi', 'Eka', 'Fajar', 'Gita', 'Hadi', 'Indra', 'Joko'].map((n) => newPlayer(n)),
    rounds: [], status: 'draft', createdAt: Date.now(), version: 0,
  };
  applyAction(s, { type: 'start' }, host);
  return s;
}

test('pilih ronde manual: ronde terakhir dimainkan sekarang', () => {
  const s = session(1);
  assert.ok(s.rounds.length >= 4);
  const last = s.rounds[s.rounds.length - 1];
  const ids = last.matches.map((m) => m.id);
  applyAction(s, { type: 'playRoundNow', n: last.n }, host);
  assert.equal(s.rounds[0], last, 'ronde terakhir jadi ronde pertama');
  assert.equal(last.n, 1);
  assert.deepEqual(s.rounds.map((r) => r.n), s.rounds.map((_, i) => i + 1));
  assert.equal(courtNow(s, 0)!.match.id, ids[0], 'lapangan langsung memainkan ronde pilihan');
  assert.throws(() => applyAction(s, { type: 'playRoundNow', n: 1 }, { host: false, referee: true }), /host/);
});

test('pilih ronde tengah tidak mengganggu ronde yang sedang berjalan', () => {
  const s = session(2);
  const cur = courtNow(s, 0)!;
  applyAction(s, { type: 'point', matchId: cur.match.id, side: 'a' }, host); // lapangan 1 sedang main
  const mid = s.rounds[2];
  applyAction(s, { type: 'playRoundNow', n: mid.n }, host);
  assert.equal(courtNow(s, 0)!.match.id, cur.match.id, 'match yang sedang main tetap di lapangannya');
  assert.equal(s.rounds.indexOf(mid), s.rounds.indexOf(cur.round) + 1, 'ronde pilihan tepat setelah ronde berjalan');
  assert.throws(() => applyAction(s, { type: 'playRoundNow', n: cur.round.n }, host), /sudah berjalan/);
});
