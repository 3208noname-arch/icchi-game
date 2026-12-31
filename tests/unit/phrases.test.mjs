import test from 'node:test';
import assert from 'node:assert/strict';
import { splitPhrases } from '../../js/phrases.js';

test('お題は言葉の切れ目で分かれ、つなぐと元に戻る', () => {
  assert.deepEqual(splitPhrases('テーマパークといえば？'), ['テーマパーク', 'といえば？']);
  assert.deepEqual(splitPhrases('鍋といえば？'), ['鍋', 'といえば？']);
  assert.deepEqual(splitPhrases('元タレントの政治家といえば？'), ['元タレントの', '政治家', 'といえば？']);
  for (const phrase of splitPhrases('多くの友だちがやっていたと思うもの')) assert.doesNotMatch(phrase, /^[っゃゅょー]/);
  for (const text of ['元タレントの政治家といえば？', 'といえば', '「好きな人」は？', '<b>太字</b>といえば？', 'ABC def']) {
    const phrases = splitPhrases(text);
    assert.equal(phrases.join(''), text);
    for (const phrase of phrases.slice(1)) assert.doesNotMatch(phrase, /^[ー？。、」]/);
  }
});
