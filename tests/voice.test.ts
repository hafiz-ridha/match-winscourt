import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVoice } from '../shared/voice.ts';

const t = { a: ['Chu_chan', 'Fero'], b: ['Juni Zadatha', 'Mita'], left: 'a' as const };

test('suara: "poin <nama>" ke tim yang benar, tahan salah dengar', () => {
  assert.deepEqual(parseVoice('Poin Fero!', t), { type: 'point', side: 'a', by: 'Fero' });
  assert.equal(parseVoice('poin ferro', t)?.type, 'point');
  assert.equal((parseVoice('point Mita', t) as { side: string }).side, 'b');
  assert.equal((parseVoice('poin untuk juni', t) as { side: string }).side, 'b');
  assert.equal((parseVoice('poin Juni Zadatha', t) as { side: string }).side, 'b');
  assert.equal((parseVoice('poin kanan', t) as { side: string }).side, 'b');
  assert.equal((parseVoice('poin kiri', { ...t, left: 'b' }) as { side: string }).side, 'b');
  assert.equal((parseVoice('point team B', t) as { side: string }).side, 'b');
  assert.equal(parseVoice('poin', t), null); // tanpa nama: tidak menebak
  assert.equal(parseVoice('poin budi', t), null); // nama tidak ada di match
});

test('suara: batal, selesai, tukar sisi, servis, skor', () => {
  assert.deepEqual(parseVoice('Batal', t), { type: 'undo' });
  assert.deepEqual(parseVoice('cancel', t), { type: 'undo' });
  assert.deepEqual(parseVoice('Selesai!', t), { type: 'finish' });
  assert.deepEqual(parseVoice('game over', t), { type: 'finish' });
  assert.deepEqual(parseVoice('tukar sisi', t), { type: 'swap' });
  assert.equal((parseVoice('servis Mita', t) as { side: string }).side, 'b');
  assert.deepEqual(parseVoice('skor', t), { type: 'score' });
  assert.equal(parseVoice('halo apa kabar', t), null);
});

test('suara: pengumuman skor gaya wasit', async () => {
  const { announce } = await import('../shared/voice.ts');
  const { computeScore } = await import('../shared/scoring.ts');
  const { defaultRules } = await import('../shared/formats.ts');
  const r = defaultRules('badminton');
  const mk = (a: number, b: number) => computeScore({ id: 'm', court: 0, a: ['x'], b: ['y'], events: [...'a'.repeat(a), ...'b'.repeat(b)] as ('a' | 'b')[], status: 'live' }, r);
  const names = { a: 'Chu_chan & Fero', b: 'Juni & Mita' };
  assert.equal(announce(mk(13, 12), mk(14, 12), r, 'a', names, 'id'), '14, game point, 12.');
  assert.equal(announce(mk(13, 14), mk(14, 14), r, 'b', names, 'id'), '14 sama, deuce.');
  assert.equal(announce(mk(5, 3), mk(5, 4), r, 'b', names, 'id'), '4, 5.');
  assert.equal(announce(mk(14, 13), mk(15, 13), r, 'a', names, 'id'), 'Game. Chu chan dan Fero menang, 15, 13.');
  assert.equal(announce(mk(0, 0), mk(1, 0), r, 'a', names, 'en'), '1, love.');
});
