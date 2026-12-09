import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, newPlayer } from '../server/actions.ts';
import { courtNow } from '../shared/engine.ts';
import { defaultRules, defaultSettings } from '../shared/formats.ts';
import type { Match, Session } from '../shared/types.ts';

const host = { host: true, referee: false };

function session(courts: number, n = 10): Session {
  const names = ['Ayu', 'Budi', 'Cici', 'Dedi', 'Eka', 'Fajar', 'Gita', 'Hadi', 'Indra', 'Joko', 'Kiki', 'Lala', 'Mira', 'Nina', 'Oki', 'Putu'].slice(0, n);
  const s: Session = {
    id: 's1', slug: 'slug1', refKey: 'k', hostId: 'h1', hostName: 'Rina', sport: 'badminton', format: 'rotation', name: 'Mabar',
    bookingId: 'MANUAL-x', start: new Date().toISOString(), end: new Date(Date.now() + 7200_000).toISOString(), courts,
    courtNames: Array.from({ length: courts }, (_, i) => `L${i + 1}`), teamSize: 2, rules: defaultRules('badminton'), maxPlayers: null,
    settings: defaultSettings(), players: names.map((x) => newPlayer(x)), rounds: [], status: 'draft', createdAt: Date.now(), version: 0,
  };
  applyAction(s, { type: 'start' }, host);
  return s;
}
const point = (s: Session, m: Match, side: 'a' | 'b' = 'a') => applyAction(s, { type: 'point', matchId: m.id, side }, host);
function win(s: Session, m: Match) {
  for (let i = 0; i < 40 && m.status !== 'done'; i++) {
    point(s, m);
    if ((m.status as string) !== 'done') {
      try {
        applyAction(s, { type: 'finishMatch', matchId: m.id }, host);
      } catch {
        /* belum tuntas */
      }
    }
  }
  assert.equal(m.status, 'done');
}
const uniqueNumbers = (s: Session) => assert.equal(new Set(s.rounds.map((r) => r.n)).size, s.rounds.length, 'nomor ronde unik');

test('2 lapangan: "Mainkan sekarang" saat semua lapangan kosong → ronde pilihan langsung di kedua lapangan', () => {
  const s = session(2, 8);
  const last = s.rounds[s.rounds.length - 1];
  const label = last.n;
  applyAction(s, { type: 'playRoundNow', n: label }, host);
  assert.equal(courtNow(s, 0)!.round, last);
  assert.equal(courtNow(s, 1)!.round, last);
  assert.equal(courtNow(s, 0)!.round.n, label, 'nomor ronde tetap');
  uniqueNumbers(s);
});

test('2 lapangan: lapangan 1 masih main, lapangan 2 kosong → lapangan 2 langsung ambil ronde pilihan', () => {
  const s = session(2);
  const r1 = courtNow(s, 0)!.round;
  const c1 = courtNow(s, 0)!.match;
  const c2 = courtNow(s, 1)!.match;
  point(s, c1); // lapangan 1 sedang main
  win(s, c2); // lapangan 2 selesai
  const pick = s.rounds[s.rounds.length - 1];
  applyAction(s, { type: 'playRoundNow', n: pick.n }, host);
  assert.equal(courtNow(s, 0)!.match, c1, 'match yang sedang main tidak terganggu');
  assert.equal(courtNow(s, 0)!.round, r1);
  const now2 = courtNow(s, 1)!;
  assert.equal(now2.round, pick, 'lapangan 2 memainkan ronde pilihan');
  assert.equal(now2.round.n, pick.n);
  // Pemain lapangan 2 tidak boleh bentrok dengan yang sedang main di lapangan 1 (ditukar bila bisa).
  if (pick.matches.some((m) => [...m.a, ...m.b].every((id) => !c1.a.includes(id) && !c1.b.includes(id))))
    assert.equal(now2.blockedBy.length, 0, 'lapangan ditukar ke match yang pemainnya bebas');
  uniqueNumbers(s);
});

test('2 lapangan: Finish (paused) lalu Resume pindah ke lapangan yang kosong', () => {
  const s = session(2, 16);
  const m1 = courtNow(s, 0)!.match;
  const m2 = courtNow(s, 1)!.match;
  point(s, m1);
  point(s, m2);
  applyAction(s, { type: 'finishMatch', matchId: m1.id, early: true }, host);
  assert.equal(m1.paused, true);
  const next1 = courtNow(s, 0)!.match;
  assert.notEqual(next1, m1, 'lapangan 1 lanjut ke match berikutnya');
  // Lapangan 1 dipakai match berikutnya, lapangan 2 masih main → belum bisa resume.
  assert.equal(courtNow(s, 0)!.blockedBy.length, 0, '16 pemain: match berikutnya pemainnya bebas');
  point(s, next1);
  assert.throws(() => applyAction(s, { type: 'resumeMatch', matchId: m1.id }, host), /Semua lapangan sedang dipakai/);
  // Lapangan 2 selesai → resume pindah ke lapangan yang kosong.
  win(s, m2);
  assert.ok(![...m1.a, ...m1.b].some((id) => [...next1.a, ...next1.b].includes(id)), 'pemain match paused tidak sedang main');
  applyAction(s, { type: 'resumeMatch', matchId: m1.id }, host);
  assert.equal(m1.status, 'live');
  assert.equal(m1.paused, undefined);
  const at = courtNow(s, m1.court)!;
  assert.equal(at.match, m1, 'match yang di-resume tampil di lapangannya');
  assert.equal(at.round.n, s.rounds.find((r) => r.matches.includes(m1))!.n, 'nomor ronde tetap');
  assert.equal(m1.court, 1, 'pindah ke lapangan 2 yang kosong');
  assert.equal(courtNow(s, 0)!.match, next1, 'lapangan 1 tetap memainkan match berikutnya');
  uniqueNumbers(s);
});

test('2 lapangan: tiap lapangan menampilkan ronde & match yang berbeda, nomor ronde tetap setelah banyak match', () => {
  const s = session(2);
  for (let k = 0; k < 6; k++) {
    const c = k % 2;
    const now = courtNow(s, c);
    if (!now || now.blockedBy.length) continue;
    win(s, now.match);
    uniqueNumbers(s);
    const a = courtNow(s, 0)?.match;
    const b = courtNow(s, 1)?.match;
    if (a && b) {
      assert.notEqual(a, b);
      const pa = [...a.a, ...a.b];
      if (a.status === 'live' && b.status === 'live') assert.ok(![...b.a, ...b.b].some((id) => pa.includes(id)), 'pemain tidak main di dua lapangan');
    }
  }
});
