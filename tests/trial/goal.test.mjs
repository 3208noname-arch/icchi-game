// クリアまでの一致回数。おためしモードで、設定の変え方と、クリアのあとの進み方を確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server.mjs';
import { collectErrors, join, judge, launch, openPanel, press, see, shoot, topicOf } from '../browser.mjs';

async function setUp(t) {
  const server = await startServer();
  const browser = await launch();
  const errors = [];
  t.after(async () => {
    await browser.close();
    server.close();
    assert.deepEqual(errors, []);
  });
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const [host, ken] = [await context.newPage(), await context.newPage()];
  for (const page of [host, ken]) collectErrors(page, errors);
  await host.goto(server.url);
  await press(host, '部屋を作る');
  await join(host, host.url(), 'ホスト');
  await join(ken, host.url(), 'けん');
  return { host, ken };
}
const CLEAR_WAIT = 2500; // クリアの画面に替わるまでの間より長く待つ
const goalLine = (page) => page.locator('.goal-line').textContent();

test('「決めない」では、何回成功しても終わらず、残りも出ない', { timeout: 60000 }, async (t) => {
  const { host, ken } = await setUp(t);
  assert.equal(await host.getByRole('radio', { name: '決めない' }).isChecked(), true);
  await press(host, '始める');
  for (let i = 0; i < 4; i += 1) {
    assert.equal(await host.locator('.goal-line').isVisible(), false);
    await judge(host, '成功');
    assert.equal(await host.locator('.goal-line').isVisible(), false);
    if (i === 3) await host.waitForTimeout(CLEAR_WAIT);
    await press(host, '次のお題へ');
  }
  assert.equal(await ken.locator('.clear-title').count(), 0);
});

test('自分で入力した回数でクリアし、「このまま続ける」で終わりなしになる', { timeout: 120000 }, async (t) => {
  const { host, ken } = await setUp(t);
  await host.getByRole('radio', { name: '自分で入力' }).check();
  const number = host.getByLabel('クリアまでの一致回数（1〜50）');
  assert.equal(await number.evaluate((el) => document.activeElement === el), true);
  for (const bad of ['0', '51', '1.5', 'たくさん']) {
    await number.fill(bad.slice(0, 3));
    await number.press('Enter');
    await see(host, '1〜50の整数で入れてください。');
    await see(ken, 'クリアまでの一致回数：決めない');
    await number.focus();
  }
  await shoot(host, '105-goal-custom');
  await number.fill('２');
  await number.press('Enter');
  await see(ken, 'クリアまでの一致回数：2回');
  assert.equal(await host.getByText('1〜50の整数で入れてください。').count(), 0);
  await host.reload();
  await host.getByRole('button', { name: '始める' }).waitFor();
  assert.equal(await host.getByRole('radio', { name: '自分で入力' }).isChecked(), true);
  assert.equal(await number.inputValue(), '2');

  await press(host, '始める');
  await judge(host, '成功');
  await press(host, '次のお題へ');
  await judge(host, '成功');
  await ken.locator('.clear-title').waitFor();
  const last = await host.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('/used/')).length);
  await press(host, 'このまま続ける');
  await ken.locator('.topic-big').waitFor();
  assert.equal(await host.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('/used/')).length), last + 1);
  assert.equal(await ken.locator('.goal-line').isVisible(), false);
  await judge(host, '成功');
  await see(ken, '100%（3問中3問）'); // 成績は続きから
  await host.waitForTimeout(CLEAR_WAIT);
  assert.equal(await ken.locator('.clear-title').count(), 0);
  await openPanel(ken, 'クリアまでの一致回数');
  await see(ken, 'クリアまでの一致回数：決めない');
});

test('途中で回数を変えられ、もう届いている数にした時は次の成功でクリアになる', { timeout: 120000 }, async (t) => {
  const { host, ken } = await setUp(t);
  await host.getByRole('radio', { name: '10回' }).check();
  await press(host, '始める');
  for (let i = 0; i < 3; i += 1) {
    await judge(host, '成功');
    if (i < 2) await press(host, '次のお題へ');
  }
  assert.equal(await goalLine(host), 'あと7回でクリア（10回中3回）');
  await openPanel(host, 'クリアまでの一致回数');
  await shoot(host, '106-goal-menu');
  await host.getByRole('radio', { name: '3回', exact: true }).check();
  await press(host, '閉じる');
  await see(ken, 'あと1回でクリア');
  await host.waitForTimeout(CLEAR_WAIT);
  assert.equal(await ken.locator('.clear-title').count(), 0);

  // 失敗ではクリアにならず、次の成功でなる
  await press(host, '次のお題へ');
  const topic = await topicOf(host);
  await judge(host, '失敗');
  await host.waitForTimeout(CLEAR_WAIT);
  assert.equal(await goalLine(host), 'あと1回でクリア');
  assert.equal(await ken.locator('.clear-title').count(), 0);
  await press(host, '次のお題へ');
  assert.notEqual(await topicOf(host), topic);
  await judge(host, '成功');
  for (const page of [host, ken]) {
    await page.locator('.clear-title').waitFor();
    await see(page, '4回一致しました。');
  }

  // クリアの直前でやり直した時も、あとからクリアの画面は出ない
  await press(host, '判定をやり直す');
  await press(host, '成功');
  await host.locator('.mark-ok').waitFor();
  await host.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.endsWith('/round/phase'));
    const base = key.slice(0, -'phase'.length);
    localStorage.setItem(key, '"reveal"');
    for (const name of ['result', 'clear']) localStorage.removeItem(base + name);
    dispatchEvent(new StorageEvent('storage', { key }));
  });
  await host.getByRole('button', { name: '失敗' }).waitFor();
  await host.waitForTimeout(CLEAR_WAIT);
  assert.equal(await host.locator('.clear-title').count(), 0);
});
