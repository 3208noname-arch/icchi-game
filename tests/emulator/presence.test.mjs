// 部屋にいる人の数え方。1つのコンテキストが1台の端末にあたる
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server.mjs';
import { answer, answersOf, cardsOf, collectErrors, join, launch, openPanel, press, see } from '../browser.mjs';
import { heard, listen, LOUD } from '../sounds.mjs';

let browser;
let server;
const errors = [];
before(async () => {
  server = await startServer({ sampleTopics: true });
  browser = await launch(LOUD);
});
after(async () => {
  await browser?.close();
  server?.close();
  assert.deepEqual(errors, []);
});

async function newTab(context) {
  const page = await context.newPage();
  collectErrors(page, errors);
  page.on('dialog', (dialog) => dialog.accept());
  await listen(page);
  return page;
}
const device = async () => newTab(await browser.newContext({ viewport: { width: 375, height: 812 } }));

async function threePlayers() {
  const [host, ken, miho] = [await device(), await device(), await device()];
  await host.goto(`${server.url}?emulator=1`);
  await press(host, '部屋を作る');
  await host.getByLabel('あなたの名前').waitFor();
  const url = host.url();
  await join(host, url, 'ホスト');
  await join(ken, url, 'けん');
  await join(miho, url, 'みほ');
  for (const page of [host, ken, miho]) await see(page, '参加者（3人）');
  return { host, ken, miho, url };
}

// 人数の表示が変わるたびに記録する
const watchCounts = (page) => page.evaluate(() => {
  const read = () => [...document.querySelectorAll('.panels summary, .who summary')].map((el) => el.textContent).filter((text) => /[0-9]人/.test(text)).join();
  window.counts = [read()];
  new MutationObserver(() => {
    if (read() !== window.counts.at(-1)) window.counts.push(read());
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
});
const countsOf = (page) => page.evaluate(() => window.counts);

// 切れてから全員の画面で text になるまでの秒数が、5秒ほどであること
async function leavesIn(t, pages, action, text) {
  const start = performance.now();
  await action();
  const times = await Promise.all(pages.map(async (page) => {
    await see(page, text);
    return (performance.now() - start) / 1000;
  }));
  t.diagnostic(`${text}：${times.map((time) => time.toFixed(1)).join('、')}秒`);
  assert.ok(times.every((time) => time > 4.5 && time < 8), times.join());
}

test('ロビー：タブを閉じると5秒ほどで減り、戻ると名前を入れずに数に戻る。再読み込みではちらつかない', { timeout: 90000 }, async (t) => {
  const { host, ken, miho, url } = await threePlayers();
  const context = ken.context();
  await leavesIn(t, [host, miho], () => ken.close(), '参加者（2人）');
  await see(host, '2人が部屋にいます。');
  for (const page of [host, miho]) assert.equal(await page.locator('.players li', { hasText: 'けん' }).count(), 0);

  const back = await newTab(context);
  await back.goto(url);
  for (const page of [host, back, miho]) await see(page, '参加者（3人）');

  for (const page of [host, miho]) await watchCounts(page);
  await back.reload();
  await see(back, '参加者（3人）');
  await watchCounts(back);
  await host.waitForTimeout(7000);
  for (const page of [host, back, miho]) assert.deepEqual(await countsOf(page), ['参加者（3人）']);

  // 開いた時にもう切れている人は、待たずに数えない
  await leavesIn(t, [host, miho], () => back.close(), '参加者（2人）');
  await miho.reload();
  await miho.locator('.panels').waitFor();
  assert.match(await miho.locator('.panels').textContent(), /参加者（2人）/);
});

test('回答中：切れた人を除いて全員提出になり、公開のカードは、出した人のぶんは残る', { timeout: 120000 }, async (t) => {
  const { host, ken, miho, url } = await threePlayers();
  const context = ken.context();
  await press(host, '始める');
  await answer(host, 'USJ');
  await answer(miho, 'USJ');
  await see(host, '3人中2人が提出しました');
  for (const page of [host, miho]) await heard(page, ['topic', 'submitted'], 'そろう前');
  await leavesIn(t, [host, miho], () => ken.close(), '2人中2人が提出しました');
  for (const page of [host, miho]) await heard(page, ['complete'], '残りの全員が提出済み');

  // まだ出していない人が切れていたら、カードは出ない
  await press(host, '回答を公開する');
  for (const page of [host, miho]) {
    await page.locator('.boards.is-open').waitFor();
    assert.deepEqual(await answersOf(page), { ホスト: 'USJ', みほ: 'USJ' });
  }
  await press(host, '成功');
  await press(host, '次のお題へ');

  // 戻って回答し、そのあとで切れる。数には入らないが、回答は出る
  const back = await newTab(context);
  await back.goto(url);
  for (const page of [host, back, miho]) await see(page, '3人中0人が提出しました');
  await watchCounts(host);
  await back.reload();
  await see(back, '3人中0人が提出しました');
  await host.waitForTimeout(6000);
  assert.equal((await countsOf(host)).length, 1);
  await answer(back, '富士急');
  await see(host, '3人中1人が提出しました');
  await leavesIn(t, [host, miho], () => back.close(), '2人中0人が提出しました');
  await answer(host, 'USJ');
  await see(miho, '2人中1人が提出しました');
  await press(host, '回答を公開する');
  for (const page of [host, miho]) {
    await page.locator('.boards.is-open').waitFor();
    assert.deepEqual(await answersOf(page), { ホスト: 'USJ', けん: '富士急', みほ: '無回答' });
  }
});

test('「部屋を出る」はすぐ減る。ホストは、閉じても、出ても、引き継げる', { timeout: 120000 }, async () => {
  const { host, ken, miho, url } = await threePlayers();
  await press(ken, '部屋を出る');
  for (const page of [host, miho]) await page.getByText('参加者（2人）').waitFor({ timeout: 2000 });

  // ホストが出た時も、一覧と人数からすぐ消える
  const hostContext = host.context();
  await press(host, '部屋を出る');
  await miho.getByText('参加者（1人）').waitFor({ timeout: 2000 });
  assert.equal(await miho.locator('.players li', { hasText: 'ホスト' }).count(), 0);
  await miho.getByRole('button', { name: 'ホストを引き継ぐ' }).waitFor();

  // 戻ると、名前を入れずにホストのまま数に戻る。そのあとで閉じると、5秒待ってから減り、引き継げる
  const back = await newTab(hostContext);
  await back.goto(url);
  await back.getByRole('button', { name: '始める' }).waitFor();
  await see(miho, '参加者（2人）');
  await miho.getByRole('button', { name: 'ホストを引き継ぐ' }).waitFor({ state: 'detached' });
  await miho.waitForTimeout(500);
  await back.close();
  await miho.waitForTimeout(3000);
  await see(miho, '参加者（2人）');
  await see(miho, '参加者（1人）');
  assert.match(await miho.locator('.players').textContent(), /切断中/);
  await press(miho, 'ホストを引き継ぐ');
  await press(miho, '始める');
  await see(miho, '1人中0人が提出しました');
  await openPanel(miho, '参加者');
  assert.equal(await miho.locator('.players li').count(), 1);
});

test('裏向きのカードは、端末の時計がずれていても、全員の画面で出した順に並ぶ', { timeout: 90000 }, async () => {
  const { host, ken, miho } = await threePlayers();
  for (const [page, shift] of [[ken, 3600000], [miho, -3600000]]) {
    await page.addInitScript((value) => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + value;
    }, shift);
    await page.reload();
    await see(page, '参加者（3人）');
  }
  await press(host, '始める');
  const same = async (names) => {
    for (const page of [host, ken, miho]) {
      await page.locator('.boards .flip').nth(names.length - 1).waitFor();
      assert.deepEqual(await cardsOf(page), names);
    }
  };
  await answer(ken, '一番');
  await same(['けん']);
  await answer(miho, '二番');
  await same(['けん', 'みほ']);
  await answer(ken, '書き直し');
  await answer(host, '三番');
  await same(['けん', 'みほ', 'ホスト']);
  for (const page of [host, miho]) assert.ok(!(await page.locator('.boards').innerHTML()).includes('書き直し'));
  await ken.reload();
  await same(['けん', 'みほ', 'ホスト']);
  await press(host, '回答を公開する');
  for (const page of [host, ken, miho]) {
    await page.locator('.boards.is-open').waitFor();
    assert.deepEqual(Object.entries(await answersOf(page)), [['けん', '書き直し'], ['みほ', '二番'], ['ホスト', '三番']]);
  }
});

test('前の版の画面から出した回答（時刻の無い印）が混ざっても、カードと公開が動く', { timeout: 60000 }, async () => {
  const { host, ken, miho, url } = await threePlayers();
  await press(host, '始める');
  await answer(host, 'USJ');
  // 前の版と同じ書き方。印は true だけで、書き直しでも毎回書く
  await ken.evaluate(async (roomId) => {
    const sdk = 'https://www.gstatic.com/firebasejs/13.5.1';
    const { getApp } = await import(`${sdk}/firebase-app.js`);
    const { getAuth } = await import(`${sdk}/firebase-auth.js`);
    const { getDatabase, ref, update } = await import(`${sdk}/firebase-database.js`);
    const { uid } = getAuth(getApp()).currentUser;
    await update(ref(getDatabase(getApp())), { [`rooms/${roomId}/answers/1/${uid}`]: '前の版', [`rooms/${roomId}/submitted/1/${uid}`]: true });
  }, new URL(url).searchParams.get('room'));
  await miho.reload();
  for (const page of [host, ken, miho]) {
    await see(page, '3人中2人が提出しました');
    assert.deepEqual(await cardsOf(page), ['けん', 'ホスト']);
  }
  await press(host, '回答を公開する');
  for (const page of [host, ken, miho]) {
    await page.locator('.boards.is-open').waitFor();
    assert.deepEqual(Object.entries(await answersOf(page)), [['けん', '前の版'], ['ホスト', 'USJ'], ['みほ', '無回答']]);
  }
});

test('提出してから部屋を出ると、人数と提出数は減り、カードはそのお題の間だけ残る', { timeout: 60000 }, async () => {
  const { host, ken, miho } = await threePlayers();
  await press(host, '始める');
  await answer(ken, '富士急');
  await answer(host, 'USJ');
  await see(miho, '3人中2人が提出しました');
  await press(ken, 'メニュー');
  await press(ken, '部屋を出る');
  for (const page of [host, miho]) {
    await page.getByText('2人中1人が提出しました').waitFor({ timeout: 2000 });
    assert.deepEqual(await cardsOf(page), ['退出した人', 'ホスト']);
  }

  // 公開と判定でも残る
  await press(host, '回答を公開する');
  for (const page of [host, miho]) {
    await page.locator('.boards.is-open').waitFor();
    assert.deepEqual(Object.entries(await answersOf(page)), [['退出した人', '富士急'], ['ホスト', 'USJ'], ['みほ', '無回答']]);
  }
  await press(host, '成功');
  await miho.locator('.mark-ok').waitFor();
  assert.equal(await miho.locator('.flip').count(), 3);

  // 次のお題では出ない
  await press(host, '次のお題へ');
  await answer(host, 'USJ');
  for (const page of [host, miho]) {
    await see(page, '2人中1人が提出しました');
    assert.deepEqual(await cardsOf(page), ['ホスト']);
  }
  await press(host, '回答を公開する');
  await miho.locator('.boards.is-open').waitFor();
  assert.deepEqual(await answersOf(miho), { ホスト: 'USJ', みほ: '無回答' });
});
