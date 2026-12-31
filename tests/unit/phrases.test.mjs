import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPIC_GROUPS } from '../../data/topics.js';
import { breakLines } from '../../js/line-break.js';
import { WHOLE, splitPhrases } from '../../js/phrases.js';

const TOPICS = [...new Set(TOPIC_GROUPS.flatMap(({ topics }) => topics))];
// お題の画面の、お題の枠のおよその大きさ
const BOXES = {
  375: [{ width: 343, height: 410 }, 168],
  1280: [{ width: 1120, height: 550 }, 168],
  2000: [{ width: 1600, height: 770 }, 260],
};
const linesAt = (text, [box, most]) => breakLines(splitPhrases(text), box, { least: 24, most, lineHeight: 1.25 }).lines;

test('お題は文節で分かれ、つなぐと元に戻る', () => {
  const expected = [
    ['社会現象になった', 'おもちゃ', 'といえば？'],
    ['おにぎりの具', 'といえば？'],
    ['元タレントの', '政治家', 'といえば？'],
    ['銭湯の', '風呂上がりに', '飲むものの', '定番', 'といえば？'],
    ['日本で', '一番', '外国人観光客が', '多そうな', '場所', 'といえば？'],
    ['テーマパーク', 'といえば？'],
    ['鍋', 'といえば？'],
    ['「肉」', 'といえば', '何の肉？'],
    ['ユニバーサル・', 'スタジオ・', 'ジャパンの', '呼び方', 'といえば？'],
  ];
  for (const phrases of expected) assert.deepEqual(splitPhrases(phrases.join('')), phrases);
  for (const text of [...TOPICS, 'といえば', '「好きな人」は？', '<b>太字</b>といえば？', 'ABC def', 'あ', '。。。', '😀😀といえば？']) {
    const phrases = splitPhrases(text);
    assert.equal(phrases.join(''), text);
    assert.ok(phrases.every(Boolean));
    for (const phrase of phrases.slice(1)) assert.doesNotMatch(phrase, /^[ー？。、」っゃゅょ]/);
  }
});

test('全部のお題で、言葉の途中では分けず、短すぎる行も作らない', () => {
  for (const [name, box] of Object.entries(BOXES)) {
    for (const text of TOPICS) {
      const lines = linesAt(text, box);
      const label = `${name}: ${lines.join('／')}`;
      assert.equal(lines.join(''), text);
      assert.ok(lines.length === 1 || lines.every((line) => line.length > 2), label);
      // 行の切れ目が、割らない言葉と「といえば？」の途中に来ない
      let cut = 0;
      for (const line of lines.slice(0, -1)) {
        cut += line.length;
        for (const word of [...WHOLE, 'といえば？']) {
          for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) assert.ok(cut <= at || cut >= at + word.length, label);
        }
      }
      // 行の切れ目は、いつも文節の間にある
      const ends = splitPhrases(text).map(((sum) => (phrase) => (sum += phrase.length))(0));
      cut = 0;
      for (const line of lines) assert.ok(ends.includes((cut += line.length)), label);
    }
  }
});

test('行の分け方は、大きさ、「といえば？」の行、行数、長さの順に決まる', () => {
  assert.deepEqual(linesAt('社会現象になったおもちゃといえば？', BOXES[2000]), ['社会現象になった', 'おもちゃ', 'といえば？']);
  assert.deepEqual(linesAt('おにぎりの具といえば？', BOXES[375]), ['おにぎりの具', 'といえば？']);
  assert.deepEqual(linesAt('鍋といえば？', BOXES[375]), ['鍋といえば？']);
  // 入らないほど長い文節だけは、途中で切る
  const long = linesAt('スーパーウルトラハイパーミラクルロマンチックといえば？', BOXES[375]);
  assert.ok(long.length > 2 && long.every((line) => line.length <= 15), long.join('／'));
  assert.equal(linesAt('a'.repeat(80), BOXES[375]).join(''), 'a'.repeat(80));
});

test('続いた絵文字や記号も、枠に入る長さに切る。つながった絵文字と、行の頭に置けない字の前では切らない', () => {
  for (const [char, count] of [['🍣', 30], ['👍🏽', 20], ['👨‍👩‍👧‍👦', 7], ['🇯🇵', 20], ['❤️', 40], ['★', 60]]) {
    const lines = linesAt(char.repeat(count), BOXES[375]);
    assert.equal(lines.join(''), char.repeat(count));
    for (const line of lines) {
      const found = line.length / char.length;
      assert.ok(Number.isInteger(found) && line === char.repeat(found) && found <= 17, `${char}: ${lines.join('／')}`);
    }
  }
  for (const line of linesAt('ファイナルファイナルファイナルファイナルッファイナルー、ファイナル', BOXES[375]).slice(1)) assert.doesNotMatch(line, /^[ァッー、]/);
  assert.ok(linesAt(`え${'ー'.repeat(60)}`, BOXES[375]).every((line) => line.length <= 17));
});
