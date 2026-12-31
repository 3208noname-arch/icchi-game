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
    onStamps(path, callback) {
      return this.onValue(path, callback);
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

test('切断の予約が通ったあとで切れてつながり直したら、予約を取り直す', async () => {
  const waiting = []; // 応答を待っている書き込み
  const calls = [];
  let connect;
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const request = (name) => new Promise((resolve) => {
    calls.push(name);
    waiting.push(resolve);
  });
  const store = {
    uid: 'me',
    onValue(path, callback) {
      const value = path.endsWith('/players') ? { me: { name: '私', joinedAt: 1, online: true } } : null;
      queueMicrotask(() => callback(value));
      return () => {};
    },
    onStamps: () => () => {},
    onConnection(callback) {
      connect = callback;
      return () => {};
    },
    setOnDisconnect: () => request('予約'),
    update: () => request('更新'),
  };
  openRoom(store, [], 'ROOMAA', () => {});
  await settle();
  connect(true);
  await settle();
  waiting.shift()(); // 予約が通る
  await settle();
  assert.deepEqual(calls, ['予約', '更新']);
  connect(false); // ここで切れ、予約は使い切られる
  connect(true);
  await settle();
  waiting.shift()(); // 前の接続で始めた更新の応答
  await settle();
  assert.deepEqual(calls, ['予約', '更新', '予約']);
  waiting.shift()();
  await settle();
  waiting.shift()();
  await settle();
  assert.deepEqual(calls, ['予約', '更新', '予約', '更新']); // 切れなければ、それ以上は取り直さない
});
