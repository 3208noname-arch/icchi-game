import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const SHOTS = fileURLToPath(new URL('./shots/', import.meta.url));

// 本番の Firebase のホスト。エミュレータは 127.0.0.1 なので含まれない
export const PRODUCTION = /(^|\.)(firebaseio\.com|firebasedatabase\.app)$|^(identitytoolkit|securetoken)\.googleapis\.com$/;
const BLOCKED = ['*.firebaseio.com', '*.firebasedatabase.app', 'identitytoolkit.googleapis.com', 'securetoken.googleapis.com'];

// 本番のホストは名前を引けないようにしておく。設定を取り違えても、本番には届かずテストが落ちる
export async function launch({ args = [], ...options } = {}) {
  await mkdir(SHOTS, { recursive: true });
  return chromium.launch({
    executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: [`--host-resolver-rules=${BLOCKED.map((name) => `MAP ${name} ~NOTFOUND`).join(',')}`, ...args],
    ...options,
  });
}

// 画面で起きた例外を集める。拒否を確かめるテストの警告は含めない
export function collectErrors(page, errors) {
  page.on('pageerror', (error) => errors.push(String(error)));
}

export async function shoot(page, name) {
  const before = page.viewportSize();
  for (const [width, height] of [[375, 812], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(900); // めくる動きが終わるのを待つ
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 0) throw new Error(`${name} が ${width}px で横に ${overflow}px はみ出している`);
    await page.screenshot({ path: `${SHOTS}${name}-${width}.png` });
    await page.screenshot({ path: `${SHOTS}${name}-${width}-full.png`, fullPage: true });
  }
  await page.setViewportSize(before);
}

export async function join(page, url, name) {
  await page.goto(url);
  await page.getByLabel('あなたの名前').fill(name);
  await page.getByRole('button', { name: '部屋に入る' }).click();
  await page.getByRole('button', { name: /^(部屋を出る|メニュー)$/ }).waitFor();
}

export const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
export const see = (page, text) => page.getByText(text).filter({ visible: true }).first().waitFor({ timeout: 10000 });
export const topicOf = (page) => page.locator('.topic').textContent();
export const answersOf = (page) =>
  page.locator('.is-open .board-front').evaluateAll((els) =>
    Object.fromEntries(els.map((el) => [el.querySelector('.board-name').textContent, el.querySelector('.board-answer').textContent])));

export const openAnswer = (page) => page.getByRole('button', { name: /^回答(する|を書き直す)$/ }).click();
export const answerClosed = (page) => page.locator('.answer-screen').waitFor({ state: 'hidden' });

export async function writeText(page, text) {
  const toText = page.getByRole('button', { name: '文字で入力' });
  if (await toText.isVisible()) await toText.click();
  await page.getByLabel('あなたの回答').fill(text);
}

export async function answer(page, text) {
  await openAnswer(page);
  await writeText(page, text);
  await press(page, '提出する');
  await answerClosed(page);
  await seeMine(page, text);
}

// お題の下に出ている、裏向きのカードの名前
export const cardsOf = (page) => page.locator('.boards:not(.is-open) .board-back .board-name').allTextContents();

// 自分の回答が提出済みで、書き直す画面に中身が残っている
export async function seeMine(page, text) {
  await page.getByRole('button', { name: '回答を書き直す' }).waitFor({ timeout: 10000 });
  await page.waitForFunction((value) => document.querySelector('.typing textarea').value === value, text);
}

// 始まったあとは、部屋の情報はメニューの中にある
export async function openPanel(page, name) {
  const menu = page.getByRole('button', { name: 'メニュー', exact: true });
  if (await menu.isVisible() && !(await page.locator('.menu').isVisible())) await menu.click();
  const summary = page.locator('summary', { hasText: name });
  if (!(await summary.evaluate((el) => el.parentElement.open))) await summary.click();
}

// 回答を出さずに公開して判定する。result は '成功' か '失敗'
export async function judge(host, result) {
  await press(host, '回答を公開する');
  await press(host, result);
  await host.locator(result === '成功' ? '.mark-ok' : '.mark-ng').waitFor();
}
