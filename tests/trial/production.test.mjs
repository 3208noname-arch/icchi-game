// テストが本番の Firebase に触れないことを確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server.mjs';
import { join, judge, launch, press, PRODUCTION, see } from '../browser.mjs';

// 本番のホストへの通信を記録する。送れたかどうかに関係なく、送ろうとした時点で残る
function watchProduction(page) {
  const calls = [];
  const check = (item) => {
    const { hostname } = new URL(item.url());
    if (PRODUCTION.test(hostname)) calls.push(hostname);
  };
  page.on('request', check);
  page.on('websocket', check);
  return calls;
}

test('テスト用のサーバーで遊んでも、本番の Firebase には通信しない', { timeout: 60000 }, async (t) => {
  const server = await startServer({ sampleTopics: true });
  const browser = await launch();
  t.after(async () => {
    await browser.close();
    server.close();
  });
  const config = await (await fetch(`${server.url}firebase-config.js`)).text();
  assert.equal(config.trim(), 'export const firebaseConfig = null;');

  const page = await browser.newPage();
  const calls = watchProduction(page);
  await page.goto(server.url);
  await see(page, 'おためしモード：この端末のタブ同士だけで遊べます');
  await press(page, '部屋を作る');
  await join(page, page.url(), 'ホスト');
  await press(page, '始める');
  await judge(page, '成功');
  await page.waitForTimeout(1000);
  assert.deepEqual(calls, []);

  // 上の確認が空振りでないこと。架空の設定を配ると、つなごうとしたことが記録に残り、名前を引けずに止まる
  const other = await browser.newPage();
  const attempts = watchProduction(other);
  const failures = [];
  other.on('requestfailed', (request) => {
    if (PRODUCTION.test(new URL(request.url()).hostname)) failures.push(request.failure().errorText);
  });
  await other.route('**/firebase-config.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: "export const firebaseConfig = { apiKey: 'demo', projectId: 'demo-none', databaseURL: 'https://demo-none-default-rtdb.firebaseio.com' };",
  }));
  await other.goto(server.url);
  await see(other, 'ゲームを開けませんでした');
  assert.ok(attempts.includes('identitytoolkit.googleapis.com'), attempts.join());
  assert.ok(failures.length > 0 && failures.every((text) => text === 'net::ERR_NAME_NOT_RESOLVED'), failures.join());
});
