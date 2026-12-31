import test from 'node:test';
import assert from 'node:assert/strict';
import { SOUNDS } from '../../js/sound.js';
import { startServer } from '../server.mjs';
import { answer, collectErrors, join, launch, press, see, shoot } from '../browser.mjs';
import { heard, listen, LOUD, playWithSounds } from '../sounds.mjs';

async function setUp(t, options) {
  const server = await startServer({ sampleTopics: true });
  const browser = await launch(options);
  const errors = [];
  t.after(async () => {
    await browser.close();
    server.close();
    assert.deepEqual(errors, []);
  });
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const tab = async () => {
    const page = await context.newPage();
    collectErrors(page, errors);
    return page;
  };
  const makeRoom = async (page) => {
    await page.goto(server.url);
    await press(page, '部屋を作る');
    await join(page, page.url(), 'ホスト');
    return page.url();
  };
  return { server, tab, makeRoom };
}

test('出来事ごとに正しい音が1回だけ鳴り、過去の音は鳴らない', { timeout: 120000 }, async (t) => {
  const { tab, makeRoom } = await setUp(t, LOUD);
  const [host, ken, late] = [await tab(), await tab(), await tab()];
  for (const page of [host, ken, late]) await listen(page);
  const url = await makeRoom(host);
  await join(ken, url, 'けん');
  await playWithSounds({ host, ken, late, url });
});

test('音はオフにでき、再読み込みしても覚えている', { timeout: 120000 }, async (t) => {
  const { tab, makeRoom } = await setUp(t, LOUD);
  const host = await tab();
  await listen(host);
  await makeRoom(host);
  const small = host.getByRole('button', { name: '効果音', exact: true });
  const pressed = () => small.getAttribute('aria-pressed');
  assert.equal(await pressed(), 'true');
  const box = await small.boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44);
  await shoot(host, '70-sound-on-lobby');
  await small.click();
  assert.equal(await pressed(), 'false');
  await press(host, '始める');
  await host.locator('.topic').waitFor();
  await answer(host, 'USJ');
  await heard(host, [], 'オフ');
  await shoot(host, '71-sound-off');
  await host.reload();
  await host.locator('.topic').waitFor();
  assert.equal(await pressed(), 'false');
  await press(host, '回答を公開する');
  await host.locator('.boards.is-open').waitFor();
  await heard(host, [], '再読み込み後もオフ');

  // メニューの中のボタンとそろって切り替わる
  await press(host, 'メニュー');
  await shoot(host, '72-sound-menu');
  await press(host, '効果音を出す');
  await host.getByRole('button', { name: '効果音を消す', exact: true }).waitFor();
  await press(host, '閉じる');
  assert.equal(await pressed(), 'true');
  await press(host, '成功');
  await heard(host, ['success'], 'オンに戻した');
});

test('操作の前は音を出さず、止まった後も次の操作で戻る。鳴らせない端末でも遊べる', { timeout: 120000 }, async (t) => {
  const { tab, makeRoom } = await setUp(t);
  const host = await tab();
  await listen(host);
  await makeRoom(host);
  await press(host, '始める');
  await heard(host, ['topic'], '普通のブラウザ');
  const state = () => host.evaluate(() => [...window.contexts].map((context) => context.state));
  assert.deepEqual(await state(), ['running']);

  // 別のアプリに移って止められた後も、次の操作で鳴る。止まっていた間の音はたまらない
  await host.evaluate(() => [...window.contexts][0].suspend());
  assert.deepEqual(await state(), ['suspended']);
  await answer(host, 'USJ');
  await heard(host, ['submitted', 'complete'], '止まった後');
  assert.deepEqual(await state(), ['running']);

  for (const broken of ['delete window.AudioContext', 'window.AudioContext = class { constructor() { throw new Error("no audio"); } }']) {
    const page = await tab();
    await page.addInitScript(broken);
    await makeRoom(page);
    await press(page, '始める');
    await page.locator('.topic').waitFor();
    await answer(page, 'USJ');
    await press(page, '回答を公開する');
    await press(page, '成功');
    await see(page, '100%（1問中1問）');
  }
});

test('どの音も無音でなく、音割れせず、2秒以内に終わる', { timeout: 60000 }, async (t) => {
  const { server, tab } = await setUp(t);
  const page = await tab();
  await page.goto(server.url);
  for (const name of Object.keys(SOUNDS)) {
    const { peak, end, last } = await page.evaluate(async (name) => {
      const { schedule } = await import('./js/sound.js');
      const audio = new OfflineAudioContext(1, 44100 * 3, 44100);
      schedule(audio, audio.destination, name);
      const wave = (await audio.startRendering()).getChannelData(0);
      const peak = wave.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
      const end = wave.findLastIndex((value) => Math.abs(value) > 0.0005) / 44100;
      return { peak, end, last: Math.abs(wave.at(-1)) };
    }, name);
    t.diagnostic(`${name}: 最大 ${peak.toFixed(2)}、${end.toFixed(2)}秒`);
    assert.ok(peak > 0.1 && peak < 1, `${name} の最大が ${peak}`);
    assert.ok(end > 0.1 && end <= 2 && last < 0.0005, `${name} の長さが ${end}`);
  }
});
