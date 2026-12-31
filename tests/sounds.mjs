// 鳴った音を記録しながら、1つの部屋で一通り遊ぶ。おためしモードとエミュレータの両方で使う
import assert from 'node:assert/strict';
import { SOUNDS } from '../js/sound.js';
import { answer, answerClosed, join, openAnswer, press, see, seeMine, writeText } from './browser.mjs';

// 操作の前でも音を出せるようにして、再読み込みの直後に鳴らないことを確かめられるようにする
export const LOUD = { args: ['--autoplay-policy=no-user-gesture-required'] };

// 音は1つにつきフィルターを1つ作り、最初に最初の高さを決める。その高さで、どの音かを見分ける
function record() {
  window.heard = [];
  window.contexts = new Set();
  let waiting = false;
  const createFilter = BaseAudioContext.prototype.createBiquadFilter;
  BaseAudioContext.prototype.createBiquadFilter = function filter() {
    if (this instanceof AudioContext) {
      waiting = true;
      window.contexts.add(this);
    }
    return createFilter.call(this);
  };
  const setValue = AudioParam.prototype.setValueAtTime;
  AudioParam.prototype.setValueAtTime = function set(value, time) {
    if (waiting) window.heard.push(value);
    waiting = false;
    return setValue.call(this, value, time);
  };
  // 操作の代わり。開いてすぐ音を出せる状態にする
  addEventListener('DOMContentLoaded', () => dispatchEvent(new Event('pointerup')));
}
export const listen = (page) => page.addInitScript(record);

const NAMES = new Map(Object.entries(SOUNDS).map(([name, notes]) => [notes[0][2], name]));
assert.equal(NAMES.size, Object.keys(SOUNDS).length);

// 前に確かめてから今までに鳴った音が、ちょうど expected だけであること。
// 「ポン」と「そろった合図」は同時に頼まれ、合図の側が自分で少し遅らせるので、頼まれた順は問わない
export async function heard(page, expected, label) {
  for (let i = 0; i < 100 && (await page.evaluate(() => window.heard.length)) < expected.length; i += 1) await page.waitForTimeout(100);
  await page.waitForTimeout(600);
  const pitches = await page.evaluate(() => window.heard.splice(0));
  assert.deepEqual(pitches.map((pitch) => NAMES.get(pitch)).sort(), [...expected].sort(), label);
}

export async function playWithSounds({ host, ken, late, url }) {
  const everyone = async (expected, label) => {
    await heard(host, expected, `ホスト ${label}`);
    await heard(ken, expected, `けん ${label}`);
  };
  await everyone([], '始める前');
  await press(host, '始める');
  await everyone(['topic'], '最初のお題');
  await answer(ken, 'USJ');
  await heard(ken, ['submitted'], 'けんの提出');
  await heard(host, [], 'ほかの人の提出');
  await answer(host, 'USJ');
  await heard(host, ['submitted', 'complete'], '最後の提出');
  await heard(ken, ['complete'], 'そろった合図');
  await openAnswer(ken);
  await writeText(ken, 'ディズニー');
  await press(ken, '提出する');
  await answerClosed(ken);
  await heard(ken, ['submitted'], '書き直し');
  await heard(host, [], 'ほかの人の書き直し');

  // 再読み込みと途中参加では、済んだことの音は鳴らない
  await ken.reload();
  await seeMine(ken, 'ディズニー');
  await heard(ken, [], '全員が出した後の再読み込み');
  await press(host, '回答を公開する');
  await everyone(['reveal'], '公開');
  await ken.reload();
  await ken.locator('.boards.is-open').waitFor();
  await heard(ken, [], '公開後の再読み込み');
  await press(host, '成功');
  await everyone(['success'], '成功');
  await ken.reload();
  await ken.locator('.mark-ok').waitFor();
  await heard(ken, [], '判定後の再読み込み');
  await join(late, url, 'おそい');
  await late.locator('.mark-ok').waitFor();
  await heard(late, [], '途中参加');
  await press(host, '判定をやり直す');
  await everyone([], 'やり直し');
  await press(host, '失敗');
  for (const page of [host, ken, late]) await heard(page, ['fail'], '再判定');
  await press(host, '次のお題へ');
  for (const page of [host, ken, late]) await heard(page, ['topic'], '次のお題');
  await ken.reload();
  await see(ken, '3人中0人が提出しました');
  await heard(ken, [], '回答中の再読み込み');
}
