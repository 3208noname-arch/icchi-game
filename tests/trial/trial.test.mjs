// firebase-config.js が null のままの「おためしモード」。エミュレータは使わない
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server.mjs';
import { answer, answerClosed, answersOf, collectErrors, join, launch, openAnswer, press, see, seeMine, SHOTS, shoot, topicOf } from '../browser.mjs';
import { INK_MAX, encodeInk } from '../../js/ink.js';
import { DISNEY, draw, linesOf } from '../ink-sample.mjs';

test('同じコンテキストの2タブで、本物のお題を使って遊べる', { timeout: 120000 }, async (t) => {
  const server = await startServer();
  const browser = await launch();
  t.after(async () => {
    await browser.close();
    server.close();
  });
  const errors = [];
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const tab = async () => {
    const page = await context.newPage();
    collectErrors(page, errors);
    return page;
  };

  const host = await tab();
  await host.goto(server.url);
  await see(host, 'おためしモード：この端末のタブ同士だけで遊べます');
  await shoot(host, '20-trial-home');
  await press(host, '部屋を作る');
  await host.getByLabel('あなたの名前').fill('タブ1');
  await press(host, '部屋に入る');
  await host.getByRole('button', { name: '始める' }).waitFor();
  await shoot(host, '21-trial-lobby');
  const url = host.url();
  const guest = await tab();
  await join(guest, url, 'タブ2');
  await see(host, '参加者（2人）');

  await press(host, '始める');
  await guest.locator('.topic').waitFor();
  const topic = await topicOf(host);
  assert.equal(await topicOf(guest), topic);
  await answer(host, 'A');
  await answer(guest, 'A');
  await see(host, '2人中2人が提出しました');
  await guest.reload();
  await seeMine(guest, 'A');

  await press(host, '回答を公開する');
  await guest.locator('.boards.is-open').waitFor();
  assert.deepEqual(await answersOf(guest), { タブ1: 'A', タブ2: 'A' });
  await press(host, '成功');
  await guest.locator('.mark-ok').waitFor();
  await see(guest, '100%（1問中1問）');
  await press(host, '次のお題へ');
  await see(guest, '2人中0人が提出しました');
  assert.notEqual(await topicOf(guest), topic);

  await host.close();
  await guest.getByRole('button', { name: 'ホストを引き継ぐ' }).click();
  await guest.getByRole('button', { name: '回答を公開する' }).waitFor();
  assert.deepEqual(errors, []);
});

test('外された人がタブを閉じても、名前の無い参加者は戻らない', { timeout: 60000 }, async (t) => {
  const server = await startServer({ sampleTopics: true });
  const browser = await launch();
  t.after(async () => {
    await browser.close();
    server.close();
  });
  const context = await browser.newContext();
  const host = await context.newPage();
  host.on('dialog', (dialog) => dialog.accept());
  await host.goto(server.url);
  await press(host, '部屋を作る');
  await join(host, host.url(), 'タブ1');
  const guest = await context.newPage();
  await join(guest, host.url(), 'タブ2');
  await press(host, 'タブ2さんを部屋から外す');
  await see(guest, '名前を入れて部屋に入る');
  await guest.close();
  await host.waitForTimeout(300);
  await see(host, '参加者（1人）');
  const players = await host.evaluate(() => Object.keys(localStorage).filter((key) => /\/players\/.*\/online$/.test(key)).length);
  assert.equal(players, 1);
});

test('おためしモードの手書き。タッチで書いている間は画面が動かない', { timeout: 180000 }, async (t) => {
  const server = await startServer({ sampleTopics: true });
  const browser = await launch();
  t.after(async () => {
    await browser.close();
    server.close();
  });
  const context = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
  const errors = [];
  const host = await context.newPage();
  collectErrors(host, errors);
  await host.goto(server.url);
  await press(host, '部屋を作る');
  await join(host, host.url(), 'タブ1');
  const guest = await context.newPage();
  collectErrors(guest, errors);
  await join(guest, host.url(), 'タブ2');
  await press(host, '始める');
  await answer(host, 'ディズニー');

  await guest.bringToFront();
  await openAnswer(guest);
  const pad = guest.locator('.pad');
  const cdp = await context.newCDPSession(guest);
  const touch = (type, ...points) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(({ x, y }, id) => ({ x, y, id })) });
  const swipe = async (from, to) => {
    await touch('touchStart', from);
    for (let i = 1; i <= 12; i += 1) {
      await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 });
      await guest.waitForTimeout(16);
    }
    await touch('touchEnd');
    await guest.waitForTimeout(300);
  };
  const scrolls = () => guest.evaluate(() => [scrollY, document.querySelector('.answer-screen').scrollTop]);

  // 画面が動ける状態にしても、書く面の上では動かず線になる
  const scrollable = await guest.addStyleTag({ content: '.answer { height: 150% !important; }' });
  assert.ok(await guest.locator('.answer-screen').evaluate((el) => el.scrollHeight > el.clientHeight));
  await swipe({ x: 180, y: 500 }, { x: 180, y: 200 });
  await swipe({ x: 120, y: 200 }, { x: 120, y: 500 });
  assert.deepEqual(await scrolls(), [0, 0]);
  assert.equal((await linesOf(pad)).length, 2);

  // 2本目の指は無視し、1本目の線だけが続く
  await touch('touchStart', { x: 80, y: 200 });
  await touch('touchStart', { x: 80, y: 200 }, { x: 300, y: 200 });
  await touch('touchMove', { x: 80, y: 400 }, { x: 300, y: 400 });
  await touch('touchEnd');
  assert.equal((await linesOf(pad)).length, 3);
  const third = await pad.locator('path').last().boundingBox();
  assert.ok(third.x + third.width < 100 && third.height > 150, JSON.stringify(third));
  assert.deepEqual(await scrolls(), [0, 0]);

  // 同じ動きが、指を受け止める指定（touch-action）を外すと画面を動かす（上の確認が空振りでないこと）
  const loose = await guest.addStyleTag({ content: '.pad { touch-action: auto !important; }' });
  await swipe({ x: 180, y: 500 }, { x: 180, y: 200 });
  assert.ok((await scrolls())[1] > 0);
  for (const style of [loose, scrollable]) await style.evaluate((el) => el.remove());

  await press(guest, '全部消す');

  // 上限の近くまで書いてある回答を開き、続きに渦を書く。長い線は途中で点を減らして続き、
  // 上限に当たったら、消さずに知らせる。減らせばまた書ける
  const nearlyFull = encodeInk({ x: 0, y: 0, width: 375, height: 667 },
    Array.from({ length: 39 }, (_, row) => Array.from({ length: 100 }, (_, i) => [20 + i * 3, 90 + row * 4 + (i % 2)])));
  const room = INK_MAX - nearlyFull.length;
  assert.ok(room > 400 && room < 500, String(room));
  await guest.evaluate((ink) => {
    const uid = sessionStorage.getItem('icchi.uid');
    const base = `icchi-db/rooms/${new URLSearchParams(location.search).get('room')}`;
    localStorage.setItem(`${base}/answers/1/${uid}/ink`, JSON.stringify(ink));
    localStorage.setItem(`${base}/submitted/1/${uid}`, 'true');
  }, nearlyFull);
  await guest.reload();
  await openAnswer(guest);
  assert.equal((await linesOf(pad)).length, 39);
  const note = guest.getByText('線が多く、これ以上は書けません');
  await guest.mouse.move(187, 430);
  await guest.mouse.down();
  let moves = 0;
  while (!(await note.count()) && moves < 1500) {
    moves += 1;
    const angle = moves / 8;
    const radius = 25 + (moves % 300) / 4;
    await guest.mouse.move(187 + Math.sin(angle) * radius, 430 - Math.cos(angle) * radius);
  }
  await guest.mouse.up();
  t.diagnostic(`残り ${room} 文字（減らさなければ ${Math.floor(room / 5)} 点）に、${moves} 点の線が書けた`);
  assert.ok(await note.count());
  assert.ok(moves > (room / 5) * 1.5, String(moves));
  assert.equal((await linesOf(pad)).length, 40);
  await press(guest, '提出する');
  await answerClosed(guest);
  const saved = await guest.evaluate(() => Object.entries(localStorage).find(([key]) => key.endsWith(`/${sessionStorage.getItem('icchi.uid')}/ink`))[1].length - 2);
  assert.ok(saved <= INK_MAX && saved > INK_MAX - 200, String(saved));
  await openAnswer(guest);
  await press(guest, '1つ戻す');
  assert.equal(await note.count(), 0);
  assert.equal((await linesOf(pad)).length, 39);

  await press(guest, '全部消す');
  await draw(guest, DISNEY);
  await press(guest, '提出する');
  const mine = guest.getByRole('img', { name: 'あなたの手書きの回答' });
  await mine.waitFor();
  const written = await linesOf(guest.locator('.mine'));
  assert.equal(written.length, DISNEY.length);
  await guest.reload();
  await mine.waitFor();
  assert.deepEqual(await linesOf(guest.locator('.mine')), written);

  await host.bringToFront();
  await press(host, '回答を公開する');
  await host.getByRole('img', { name: 'タブ2さんの手書きの回答' }).waitFor();
  assert.deepEqual(await linesOf(host.locator('.board-front')), written);
  assert.deepEqual(errors, []);
});

const LONG = '子どものころに夏休みの自由研究でいちばん多くの友だちがやっていたと思うものといえば何でしょうか、地元の学校を思い出して一つだけ答えてください、さて何でしょうか？？';
test('お題の画面は、短いお題も80文字のお題もスクロール無しで収まる', { timeout: 120000 }, async (t) => {
  const server = await startServer({ sampleTopics: true });
  const browser = await launch();
  t.after(async () => {
    await browser.close();
    server.close();
  });
  const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const host = await context.newPage();
  await host.goto(server.url);
  await press(host, '部屋を作る');
  await join(host, host.url(), 'ホスト');
  const roomId = new URL(host.url()).searchParams.get('room');
  const guest = await context.newPage();
  await join(guest, host.url(), 'けん');
  await host.getByRole('radio', { name: '3回', exact: true }).check(); // 「あと3回でクリア」の行がある、狭い方で確かめる
  await see(guest, 'クリアまでの一致回数：3回');
  await press(host, '始める');
  await see(guest, 'あと3回でクリア');
  await guest.locator('.topic').waitFor();

  // 別のタブから、決まった長さのお題に差し替える
  const writer = await context.newPage();
  await writer.goto(server.url);
  const topics = { short: '鍋といえば？', phrase: 'テーマパークといえば？', mid: LONG.slice(0, 40), long: LONG.slice(0, 80) };
  assert.deepEqual([topics.mid.length, topics.long.length], [40, 80]);
  let n = 1;
  for (const [name, text] of Object.entries(topics)) {
    n += 1;
    await writer.evaluate(([base, n, text]) => {
      localStorage.setItem(`${base}/text`, JSON.stringify(text));
      localStorage.setItem(`${base}/n`, JSON.stringify(n));
    }, [`icchi-db/rooms/${roomId}/round`, n, text]);
    for (const step of ['before', 'after']) {
      for (const [who, page] of [['host', host], ['guest', guest]]) {
        await page.locator('.topic', { hasText: text }).waitFor();
        if (step === 'after') await answer(page, 'ディズニー');
        for (const [width, height] of [[375, 667], [1280, 800]]) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(200);
          const seen = await page.evaluate(() => {
            const box = document.querySelector('.topic-box').getBoundingClientRect();
            const topic = document.querySelector('.topic');
            const rect = topic.getBoundingClientRect();
            return {
              scroll: [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth],
              inside: rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1 && topic.scrollWidth <= topic.clientWidth,
              size: parseFloat(getComputedStyle(topic).fontSize),
            };
          });
          const label = `${name} ${step} ${who} ${width}x${height}`;
          t.diagnostic(`${label}: ${seen.size}px`);
          assert.ok(seen.scroll.every((value) => value <= 0), `${label} がはみ出している ${seen.scroll}`);
          assert.ok(seen.inside, `${label} のお題が枠から出ている`);
          assert.ok(seen.size >= 18, `${label} のお題が小さい ${seen.size}`);
          await page.screenshot({ path: `${SHOTS}47-topic-${name}-${step}-${who}-${width}x${height}.png` });
        }
      }
    }
  }
});
