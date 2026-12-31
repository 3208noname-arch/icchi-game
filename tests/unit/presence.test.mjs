import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresence } from '../../js/presence.js';
import { submitOrder } from '../../js/room.js';

const player = (joinedAt, online = true) => ({ name: 'x', joinedAt, online });

test('切れた人は5秒だけ居るものとして扱い、開いた時に切れていた人は数えない', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let left = 0;
  const presence = createPresence('me', () => void (left += 1));
  const players = { b: player(2), me: player(3), a: player(1), gone: player(0, false) };
  assert.deepEqual(presence.update(players), ['a', 'b', 'me']);
  const without = (uid) => ({ ...players, [uid]: { ...players[uid], online: false } });

  // 5秒以内に戻れば、変わらない
  assert.deepEqual(presence.update(without('b')), ['a', 'b', 'me']);
  t.mock.timers.tick(4900);
  presence.update(players);
  t.mock.timers.tick(10000);
  assert.deepEqual([left, presence.update(players)], [0, ['a', 'b', 'me']]);

  // 途中でほかの更新が来ても、待つ時間は延びない
  presence.update(without('b'));
  t.mock.timers.tick(3000);
  presence.update(without('b'));
  t.mock.timers.tick(2000);
  assert.deepEqual([left, presence.update(without('b'))], [1, ['a', 'me']]);
  assert.deepEqual(presence.update(players), ['a', 'b', 'me']);

  // 部屋を出た人と、出たホスト（joinedAt が負）は待たない。自分はいつも居る
  const { a, ...rest } = players;
  assert.deepEqual(presence.update(rest), ['b', 'me']);
  assert.deepEqual(presence.update({ ...players, a: player(-1, false) }), ['b', 'me']);
  assert.deepEqual(presence.update(without('me')), ['a', 'b', 'me']);
  presence.stop();
});

test('提出した順は、時刻、参加した順、uid で決まる。前の版の提出（true）も読める', () => {
  const players = { a: player(3), b: player(-2, false), c: player(1) };
  const order = (submitted, more) => submitOrder({ uid: 'a', round: { n: 1 }, players, submitted, ...more });
  assert.deepEqual(order({ a: 10, b: 30, c: 20 }), ['a', 'c', 'b']);
  assert.deepEqual(order({ a: 1, b: 1, c: 1 }), ['c', 'b', 'a']);
  assert.deepEqual(order({ a: true, b: true, c: true, out: true }), ['c', 'b', 'a', 'out']);
  assert.deepEqual(order({ a: 10, c: 20 }, { unconfirmed: 1 }), ['c']);
  assert.deepEqual(order(null), []);
});
