import test from 'node:test';
import assert from 'node:assert/strict';
import { topicId } from '../../js/logic.js';
import { openRoom } from '../../js/room.js';

const NOW = 'いま出ているお題';

// 決まった値を返すだけの保存先。書き込みは updates に残す
async function openWith(topics) {
  const data = {
    meta: { hostUid: 'me', groups: { food: true } },
    players: { me: { name: '私', joinedAt: 1, online: true } },
    round: { n: 3, topicId: topicId(NOW), text: NOW, source: 'food', phase: 'answer' },
    used: Object.fromEntries(topics.map((text) => [topicId(text), true])),
  };
  const updates = [];
  const store = {
    uid: 'me',
    onValue(path, callback) {
      queueMicrotask(() => callback(data[path.replace('rooms/ROOMAA/', '')] ?? null));
      return () => {};
    },
    onConnection: () => () => {},
    update: async (values) => void updates.push(values),
  };
  const room = await new Promise((resolve) => {
    const opened = openRoom(store, [{ id: 'food', topics }], 'ROOMAA', (s) => s.used !== undefined && resolve(opened));
  });
  return { room, updates };
}

test('最初から出し直す時は、今出ているお題を続けて出さない', async () => {
  const { room, updates } = await openWith([NOW, '別のお題']);
  assert.equal(await room.draw(), 'exhausted');
  for (let i = 0; i < 50; i += 1) assert.equal(await room.draw({ reset: true }), 'ok');
  assert.deepEqual([...new Set(updates.map((u) => u['rooms/ROOMAA/round'].text))], ['別のお題']);
});

test('候補が今のお題だけなら、出し直しで同じお題を出す', async () => {
  const { room, updates } = await openWith([NOW]);
  assert.equal(await room.draw({ reset: true }), 'ok');
  assert.equal(updates[0]['rooms/ROOMAA/round'].text, NOW);
});
