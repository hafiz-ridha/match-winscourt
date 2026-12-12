import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReclub, reclubCode } from '../server/reclub.ts';
import { safePhoto } from '../shared/avatars.ts';
import { applyAction, newPlayer } from '../server/actions.ts';
import { defaultRules, defaultSettings } from '../shared/formats.ts';
import type { Session } from '../shared/types.ts';

/** Ratakan objek ke format "devalue" Nuxt (semua nilai = indeks), dibungkus seperti di halaman Reclub. */
function flatten(root: unknown): unknown[] {
  const arr: unknown[] = [];
  const put = (v: unknown): number => {
    const i = arr.length;
    if (Array.isArray(v)) {
      arr.push(null);
      arr[i] = v.map(put);
    } else if (v && typeof v === 'object') {
      arr.push(null);
      arr[i] = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, put(x)]));
    } else arr.push(v);
    return i;
  };
  arr.push(['ShallowReactive', 1]);
  put(root);
  return arr;
}

/** Halaman meet Reclub kecil dengan data fiktif. */
function page(code: string) {
  const data = {
    data: {
      [`meet-${code}`]: {
        meet: {
          name: 'Mabar Rabu',
          startDatetime: 1797386400,
          participants: [
            { referenceId: 101, status: 1, isHost: true },
            { referenceId: 202, status: 2, isHost: false },
            { referenceId: 303, status: 1, isHost: false },
            { referenceId: 101, status: 1, isHost: false },
          ],
        },
        usersMap: {
          '101': { name: 'Ayu  Lestari', gender: 'F', imageUrl: 'https://assets.reclub.co/user-avatars/101.webp?updatedAt=1' },
          '202': { name: 'Budi', gender: 'M', imageUrl: 'https://evil.example/x.png' },
          '303': { name: 'Cici', gender: null, imageUrl: null },
        },
      },
    },
  };
  return `<html><body><script type="application/json" data-nuxt-data="nuxt-app" id="__NUXT_DATA__">${JSON.stringify(flatten(data))}</script></body></html>`;
}

test('reclub: kode dari link / kode langsung', () => {
  assert.equal(reclubCode('https://reclub.co/m/NKVROU'), 'NKVROU');
  assert.equal(reclubCode('reclub.co/m/NKVROU?ref=wa'), 'NKVROU');
  assert.equal(reclubCode('NKVROU'), 'NKVROU');
  assert.equal(reclubCode('https://evil.example/m/NKVROU'), null);
  assert.equal(reclubCode('https://reclub.co/../etc'), null);
});

test('reclub: peserta = nama, gender, foto (hanya CDN Reclub), status ikut / daftar tunggu', () => {
  const m = parseReclub(page('ABC123'), 'ABC123');
  assert.equal(m.name, 'Mabar Rabu');
  assert.deepEqual(
    m.players.map((p) => [p.rid, p.name, p.gender, !!p.photo, p.status, p.host]),
    [
      [101, 'Ayu Lestari', 'F', true, 'joined', true],
      [202, 'Budi', 'M', false, 'waitlist', false],
      [303, 'Cici', undefined, false, 'joined', false],
    ],
  );
  assert.equal(safePhoto('https://assets.reclub.co/user-avatars/1.webp?updatedAt=2'), 'https://assets.reclub.co/user-avatars/1.webp?updatedAt=2');
  assert.equal(safePhoto('javascript:alert(1)'), undefined);
  assert.equal(safePhoto('https://assets.reclub.co.evil.com/a.png'), undefined);
  assert.throws(() => parseReclub('<html></html>', 'X'), /tidak ditemukan/);
});

test('reclub: tambah pemain dengan foto; import ulang tidak dobel', () => {
  const s: Session = {
    id: 's1', slug: 'x', refKey: 'k', hostId: 'h', hostName: 'H', sport: 'padel', format: 'americano', name: 'M',
    bookingId: 'MANUAL-x', start: new Date().toISOString(), end: new Date(Date.now() + 3600_000).toISOString(), courts: 1,
    courtNames: ['Padel'], teamSize: 2, rules: defaultRules('padel'), maxPlayers: null, settings: defaultSettings(),
    players: [newPlayer('Budi')], rounds: [], status: 'draft', createdAt: Date.now(), version: 0,
  };
  const host = { host: true, referee: false };
  const players = [
    { name: 'Ayu Lestari', gender: 'F', photo: 'https://assets.reclub.co/user-avatars/101.webp', reclub: 101 },
    { name: 'budi', gender: 'M', photo: 'https://assets.reclub.co/user-avatars/202.webp', reclub: 202 },
    { name: 'Hacker', gender: 'M', photo: 'https://evil.example/x.png', reclub: 999 },
  ];
  applyAction(s, { type: 'addPlayers', names: [], level: 2, players }, host);
  assert.deepEqual(s.players.map((p) => p.name), ['Budi', 'Ayu Lestari', 'Hacker']);
  const ayu = s.players[1];
  assert.equal(ayu.gender, 'F');
  assert.equal(ayu.photo, 'https://assets.reclub.co/user-avatars/101.webp');
  assert.equal(ayu.reclub, 101);
  assert.equal(ayu.level, 2);
  assert.equal(s.players[0].photo, 'https://assets.reclub.co/user-avatars/202.webp', 'nama sama: foto ditambahkan ke pemain yang ada');
  assert.equal(s.players[2].photo, undefined, 'URL di luar CDN Reclub ditolak');
  // Import ulang (nama di Reclub berganti) tetap tidak dobel karena id Reclub sama.
  applyAction(s, { type: 'addPlayers', names: [], players: [{ name: 'Ayu L', reclub: 101 }] }, host);
  assert.equal(s.players.length, 3);
  // Pilih avatar chibi = foto dilepas.
  applyAction(s, { type: 'updatePlayer', id: ayu.id, patch: { avatar: ayu.gender === 'F' ? 20 : 0 } }, host);
  assert.ok(ayu.photo === undefined || ayu.avatar === undefined);
});
