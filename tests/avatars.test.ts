import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction } from '../server/actions.ts';
import { AVATAR_COUNT, AVATARS, avatarOf, avatarsFor } from '../shared/avatars.ts';
import { defaultRules, defaultSettings } from '../shared/formats.ts';
import type { Session } from '../shared/types.ts';

const session = (): Session => ({
  id: 's1', slug: 's1', refKey: 'k', hostId: 'h', hostName: 'H', sport: 'badminton', format: 'rotation', name: 'Tes', bookingId: 'b',
  start: new Date().toISOString(), end: new Date().toISOString(), courts: 1, courtNames: [], teamSize: 2,
  rules: defaultRules('badminton'), maxPlayers: null, settings: defaultSettings(), rounds: [], status: 'draft', createdAt: 0, version: 0,
  players: ['a', 'b'].map((id) => ({ id, name: id.toUpperCase(), gender: 'M', level: 1, status: 'active', joinedAt: 0 })),
});

test('avatar bawaan stabil dan selalu dalam rentang; pilihan sendiri didahulukan', () => {
  for (const id of ['x1', 'abcdefgh', '']) {
    const v = avatarOf({ id });
    assert.ok(v >= 0 && v < AVATAR_COUNT);
    assert.equal(avatarOf({ id }), v);
  }
  assert.equal(avatarsFor('M').length, 16);
  assert.equal(avatarsFor('F').length, 16);
  const m = avatarsFor('M')[3], f = avatarsFor('F')[3];
  assert.equal(avatarOf({ id: 'x1', gender: 'M', avatar: m }), m);
  assert.equal(avatarOf({ id: 'x1', avatar: 999 }), avatarOf({ id: 'x1' }));
  // Avatar putri yang tersimpan di pemain putra tidak pernah dipakai, begitu juga sebaliknya.
  assert.equal(AVATARS[avatarOf({ id: 'x1', gender: 'M', avatar: f })].gender, 'M');
  assert.equal(AVATARS[avatarOf({ id: 'x1', gender: 'F', avatar: m })].gender, 'F');
  for (let i = 0; i < 200; i++) {
    assert.equal(AVATARS[avatarOf({ id: `p${i}`, gender: 'M' })].gender, 'M');
    assert.equal(AVATARS[avatarOf({ id: `p${i}`, gender: 'F' })].gender, 'F');
  }
});

test('setAvatar: pemain hanya untuk dirinya, host untuk siapa pun, nilai divalidasi', () => {
  const s = session();
  const [m1, m2] = avatarsFor('M'), f1 = avatarsFor('F')[0];
  applyAction(s, { type: 'setAvatar', id: 'a', avatar: m1 }, { host: false, referee: false, playerId: 'a' });
  assert.equal(s.players[0].avatar, m1);
  assert.throws(() => applyAction(s, { type: 'setAvatar', id: 'a', avatar: f1 }, { host: false, referee: false, playerId: 'a' }), /putra/);
  assert.throws(() => applyAction(s, { type: 'setAvatar', id: 'b', avatar: 2 }, { host: false, referee: false, playerId: 'a' }));
  assert.throws(() => applyAction(s, { type: 'setAvatar', id: 'a', avatar: AVATAR_COUNT }, { host: false, referee: false, playerId: 'a' }));
  assert.throws(() => applyAction(s, { type: 'setAvatar', id: 'a', avatar: 1 }, { host: false, referee: false }));
  applyAction(s, { type: 'setAvatar', id: 'b', avatar: m2 }, { host: true, referee: false });
  assert.equal(s.players[1].avatar, m2);
  // Host mengubah gender: avatar putra dilepas, pemain memakai avatar bawaan putri.
  applyAction(s, { type: 'updatePlayer', id: 'b', patch: { gender: 'F' } }, { host: true, referee: false });
  assert.equal(s.players[1].avatar, undefined);
  assert.equal(AVATARS[avatarOf(s.players[1])].gender, 'F');
});
