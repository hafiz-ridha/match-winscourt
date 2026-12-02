import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, newPlayer } from '../server/actions.ts';
import { defaultRules, defaultSettings } from '../shared/formats.ts';
import { followsBooking, lastActivity, parseSchedule, scheduleText } from '../shared/schedule.ts';
import { playerStandings } from '../shared/standings.ts';
import type { Session } from '../shared/types.ts';

const host = { host: true, referee: false };
const day = 86_400_000;
const wib = (t: number) => new Date(t + 7 * 3600_000).toISOString().slice(0, 10);

function session(over: Partial<Session> = {}): Session {
  const start = new Date(Date.now() - 3 * day).toISOString();
  const end = new Date(Date.now() - 3 * day + 2 * 3600_000).toISOString();
  return {
    id: 's1', slug: 'slug1', refKey: 'k', hostId: 'h1', hostName: 'Rina', sport: 'badminton', format: 'rotation', name: 'Mabar',
    bookingId: 'WC-1', start, end, courts: 1, courtNames: ['Line 1'], teamSize: 2, rules: defaultRules('badminton'),
    maxPlayers: null, settings: defaultSettings(), players: ['Ayu', 'Budi', 'Cici', 'Dedi', 'Eka'].map((n) => newPlayer(n)),
    rounds: [], status: 'draft', createdAt: Date.now() - 4 * day, version: 0, ...over,
  };
}

test('parseSchedule: validasi tanggal & durasi', () => {
  const d = wib(Date.now() + day);
  assert.deepEqual(parseSchedule(d, '19:00', '21:00'), { start: `${d}T19:00:00+07:00`, end: `${d}T21:00:00+07:00` });
  assert.equal(typeof parseSchedule(d, '19:00', '19:10'), 'string');
  assert.equal(typeof parseSchedule(wib(Date.now() + 90 * day), '19:00', '21:00'), 'string');
  assert.equal(typeof parseSchedule('besok', '19:00', '21:00'), 'string');
});

test('lanjut di hari lain: jam baru, lepas dari booking Wins Court, sesi selesai dibuka lagi', () => {
  const s = session();
  applyAction(s, { type: 'start' }, host);
  applyAction(s, { type: 'finish' }, host);
  assert.equal(s.status, 'finished');
  assert.ok(followsBooking(s));
  const d = wib(Date.now() + day);
  applyAction(s, { type: 'reschedule', date: d, start: '20:00', end: '22:00', reopen: true }, host);
  assert.equal(s.start, `${d}T20:00:00+07:00`);
  assert.equal(s.schedule, 'custom');
  assert.equal(followsBooking(s), false, 'sinkron booking tidak lagi menimpa jam main');
  assert.equal(s.status, 'running');
  assert.ok(lastActivity(s) >= Date.parse(s.end));
  assert.throws(() => applyAction(s, { type: 'reschedule', date: d, start: '20:00', end: '20:05' }, host));
  assert.throws(() => applyAction(s, { type: 'reschedule', free: true }, { host: false, referee: true }));
});

test('jadwal bebas: sesi bisa dimulai kapan saja', () => {
  const s = session({ start: new Date(Date.now() + 5 * day).toISOString(), end: new Date(Date.now() + 5 * day + 7200_000).toISOString() });
  assert.throws(() => applyAction(s, { type: 'start' }, host), /15 menit/);
  applyAction(s, { type: 'reschedule', free: true }, host);
  assert.match(scheduleText(s), /bebas/);
  applyAction(s, { type: 'start' }, host);
  assert.equal(s.status, 'running');
});

test('outlist: keluar dari antrian & klasemen sementara, kembali saat dimasukkan lagi', () => {
  const s = session({ start: new Date().toISOString(), end: new Date(Date.now() + 7200_000).toISOString() });
  applyAction(s, { type: 'start' }, host);
  // Mainkan match pertama sampai selesai.
  const m = s.rounds[0].matches[0];
  for (let i = 0; i < 21; i++) applyAction(s, { type: 'point', matchId: m.id, side: 'a' }, host);
  if (m.status !== 'done') applyAction(s, { type: 'finishMatch', matchId: m.id }, host);
  assert.equal(m.status, 'done');
  const eka = s.players.find((p) => p.name === 'Eka')!;
  const ayu = s.players.find((p) => [...m.a, ...m.b].includes(p.id))!;
  assert.ok(playerStandings(s).some((x) => x.id === ayu.id));

  applyAction(s, { type: 'updatePlayer', id: ayu.id, patch: { status: 'out' } }, host);
  assert.ok(!playerStandings(s).some((x) => x.id === ayu.id), 'outlist tidak tampil di klasemen');
  const pending = s.rounds.flatMap((r) => r.matches).filter((x) => x.status === 'scheduled');
  assert.ok(pending.length > 0);
  assert.ok(pending.every((x) => !x.a.includes(ayu.id) && !x.b.includes(ayu.id)), 'outlist tidak masuk antrian main');
  assert.ok(pending.some((x) => x.a.includes(eka.id) || x.b.includes(eka.id)));

  applyAction(s, { type: 'updatePlayer', id: ayu.id, patch: { status: 'active' } }, host);
  const back = playerStandings(s).find((x) => x.id === ayu.id);
  assert.equal(back?.played, 1, 'hasil match sebelumnya kembali dihitung');
});
