import { model } from './vendor/budoux/data/models/ja.js';
import { Parser } from './vendor/budoux/parser.js';

// お題を、行を分けてよい所（文節）で区切る。区切りは js/vendor/budoux/（BudouX 0.11.0、Apache-2.0）で決める。
// 同じお題なら、どのブラウザでも同じ結果になる
const parser = new Parser(model);
const LONGEST = 10; // 軽い言葉を前に付けるのは、付けた長さがここまでの時だけ
const CUE = /と(?:いえば|言えば|いったら|言ったら|聞いて|きいて)[？?！!、。]*/g; // いつも1つのまとまりにする
const AFTER_FIRST = /一番(?=[^のにでだはがをとも、・])/g; // 「一番／外国人観光客が」
const LIGHT = /^(?:もの|こと|時|とき|所|ところ|人|ある|いる|する|なる|なった|した|できる)[はがをにのでともへ、。？]?$/;
const NO_HEAD = /^[\p{P}\p{S}ー々ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ\s]/u; // 行の頭に置けない字
const OPEN = /[「『（(<【]/;

// BudouX が途中で割ってしまう言葉
export const WHOLE = `へそくり きのこ おばあちゃん のど におい くすぐったい はたらく はさみ はずれ のせる
たこ焼き すき焼き じゃがいも さつまいも ほのおタイプ みずタイプ ちびまる子ちゃん 占い師 習い事 飼い犬 飼い猫
軽自動車 魔法使い 一人暮らし ものもらい 相合い傘 結婚式 結婚祝い 結婚相手 結婚情報サービス 取り調べ
追い詰められる てるてる坊主 見た目 ゆるキャラ お笑い番組 お笑い芸人 少なそう 危なそう
お父さんキャラ お母さんキャラ おじいちゃんキャラ 父の日 母の日 雨の日 ひみつ道具 社会現象
男の子 女の子 海の家 道の駅 鬼滅の刃 初日の出 何の肉 航空会社 子ども向け番組 おもちゃメーカー じゃがいも料理`.split(/\s+/);

export function splitPhrases(text) {
  const breaks = new Set(parser.parseBoundaries(text));
  const join = (start, end) => {
    for (let i = start + 1; i < end; i += 1) breaks.delete(i);
  };
  for (const word of WHOLE) {
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) join(at, at + word.length);
  }
  const cues = new Set();
  for (const { index, 0: cue } of text.matchAll(CUE)) {
    join(index, index + cue.length);
    for (const at of [index, index + cue.length]) if (at > 0 && at < text.length) breaks.add(at);
    cues.add(cue);
  }

  for (const { index } of text.matchAll(AFTER_FIRST)) breaks.add(index + 2);

  const phrases = [];
  let start = 0;
  for (const end of [...breaks, text.length].sort((a, b) => a - b)) {
    const phrase = text.slice(start, end);
    start = end;
    const last = phrases.at(-1);
    if (last !== undefined && !cues.has(phrase) && !cues.has(last) && isLight(phrase, last)) phrases[phrases.length - 1] += phrase;
    else if (phrase) phrases.push(phrase);
  }
  // 「・」でつないだ長い名前は、「・」のあとでも分けてよい
  return phrases.flatMap((phrase) => (phrase.length > LONGEST ? phrase.split(/(?<=・)/) : phrase));
}

function isLight(phrase, last) {
  if (NO_HEAD.test(phrase) && !OPEN.test(phrase[0])) return true;
  return (phrase.length === 1 || LIGHT.test(phrase)) && last.length + phrase.length <= LONGEST;
}
