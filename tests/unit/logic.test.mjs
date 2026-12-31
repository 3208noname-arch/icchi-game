import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { buildPools, computeStats, goalLeft, makeRoomId, parseGoal, parseRoomCode, parseTopicLines, pickTopic, sortedHistory, topicId } from '../../js/logic.js';
import { cleanPassphrase, deckIdOf } from '../../js/deck.js';

const groups = [
  { id: 'big', label: '多い', topics: Array.from({ length: 98 }, (_, i) => `多い${i}といえば？`) },
  { id: 'small', label: '少ない', topics: ['少ないAといえば？', '少ないBといえば？'] },
];

test('クリアまでの回数は1〜50の整数だけを読み取る', () => {
  for (const [text, goal] of [['1', 1], [' 50 ', 50], ['７', 7], ['0', null], ['51', null], ['1.5', null], ['-3', null], ['3回', null], ['', null], ['1e1', null]]) {
    assert.equal(parseGoal(text), goal, text);
  }
});

test('クリアまでの残りは、もう届いていても次の1回を待つ', () => {
  assert.equal(goalLeft(3, null), 3);
  assert.equal(goalLeft(3, { success: 1 }), 2);
  assert.equal(goalLeft(3, { success: 5 }), 1);
});

test('部屋コードは紛らわしい文字を含まない6文字', () => {
  for (let i = 0; i < 500; i += 1) assert.match(makeRoomId(), /^[A-HJKMNP-Z2-9]{6}$/);
});

test('部屋コードは小文字・全角・URL でも読める', () => {
  assert.equal(parseRoomCode(' abc234 '), 'ABC234');
  assert.equal(parseRoomCode('ＡＢＣ２３４'), 'ABC234');
  assert.equal(parseRoomCode('https://x.github.io/icchi/?room=ABC234'), 'ABC234');
  assert.equal(parseRoomCode('abc'), null);
  assert.equal(parseRoomCode('../decks'), null);
});

test('お題の ID は表記の揺れに左右されず、DB のキーに使える', () => {
  assert.equal(topicId('りんご？'), topicId(' りんご? '));
  assert.notEqual(topicId('りんごといえば？'), topicId('みかんといえば？'));
  assert.match(topicId('🍎.#$/[]'), /^t[0-9a-z]+$/);
});

test('使ったお題と、選んでいない種類は候補に入らない', () => {
  const used = { [topicId('少ないAといえば？')]: true };
  assert.deepEqual(
    buildPools(groups, { small: true }, null, used).map((g) => g.topics.map((t) => t.text)),
    [['少ないBといえば？']],
  );
  assert.deepEqual(buildPools(groups, null, null, null), []);
  const deck = buildPools(groups, { deck: true }, { a: { text: '自作' } }, null);
  assert.equal(deck[0].topics[0].source, 'deck');
  assert.equal(pickTopic([]), null);
});

test('種類は中のお題数に関係なく等確率で選ばれる', () => {
  const pools = buildPools(groups, { big: true, small: true }, null, null);
  let small = 0;
  for (let i = 0; i < 4000; i += 1) if (pickTopic(pools).source === 'small') small += 1;
  assert.ok(small > 1800 && small < 2200, String(small));
});

test('stats は履歴から数え、途中を消しても合う', () => {
  const r = (result) => ({ text: 'x', result });
  const history = { 1: r('success'), 2: r('success'), 4: r('fail'), 10: r('success') };
  assert.deepEqual(computeStats(history), { success: 3, fail: 1, streak: 1, best: 2 });
  assert.deepEqual(computeStats({ ...history, 10: null }), { success: 2, fail: 1, streak: 0, best: 2 });
  assert.deepEqual(computeStats(null), { success: 0, fail: 0, streak: 0, best: 0 });
  assert.deepEqual(sortedHistory([null, r('fail')]).map(([n]) => n), ['1']);
});

test('まとめて追加は、空行・重複・長すぎる行を分ける', () => {
  const result = parseTopicLines(`猫といえば？\r\n\n 猫といえば? \n犬といえば？\n${'あ'.repeat(81)}`, ['犬といえば']);
  assert.deepEqual(result, { topics: ['猫といえば？'], duplicated: 2, tooLong: 1 });
});

test('合言葉は NFKC と trim のあとの SHA-256', async () => {
  assert.equal(cleanPassphrase(' ａｂｃ１ '), 'abc1');
  assert.equal(await deckIdOf(' ａｂｃ１ '), await deckIdOf('abc1'));
  assert.equal(await deckIdOf('test'), '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08');
});

const real = new URL('../../data/topics.js', import.meta.url);
const missing = await access(real).then(() => false, () => 'data/topics.js がまだ無い');
test('data/topics.js が契約どおり', { skip: missing }, async () => {
  const { TOPIC_GROUPS } = await import(real);
  const ids = TOPIC_GROUPS.map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length);
  const all = TOPIC_GROUPS.flatMap((g) => {
    assert.match(g.id, /^[A-Za-z0-9_-]{1,40}$/);
    assert.notEqual(g.id, 'deck');
    assert.ok(g.label);
    return g.topics;
  });
  assert.ok(all.length >= 1000, String(all.length));
  assert.deepEqual(all.filter((t) => t.length < 1 || t.length > 80), []);
  const seen = new Map();
  for (const text of all) {
    const id = topicId(text);
    assert.ok(!seen.has(id), `重複: ${seen.get(id)} / ${text}`);
    seen.set(id, text);
  }
});
