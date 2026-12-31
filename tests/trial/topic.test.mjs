// お題の行分けを、本物の画面で確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server.mjs';
import { answer, collectErrors, join, launch, openAnswer, press, see, SHOTS } from '../browser.mjs';
import { splitPhrases } from '../../js/phrases.js';

const LONG = '子どものころに夏休みの自由研究でいちばん多くの友だちがやっていたと思うものといえば何でしょうか、地元の学校を思い出して一つだけ答えてください、さて何でしょうか？？'.slice(0, 80);
const TOPICS = {
  emoji: '🍣'.repeat(30), // 文節が無いので、途中で切ってよい
  toy: '社会現象になったおもちゃといえば？',
  onigiri: 'おにぎりの具といえば？',
  politician: '元タレントの政治家といえば？',
  long: LONG,
};
const SIZES = [[375, 812], [1280, 800], [2000, 1020]];

test('お題は文節の間でだけ分かれ、広い画面では幅を広く使う', { timeout: 120000 }, async (t) => {
  const server = await startServer({ sampleTopics: true });
  const browser = await launch();
  const errors = [];
  t.after(async () => {
    await browser.close();
    server.close();
    assert.deepEqual(errors, []);
  });
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const host = await context.newPage();
  collectErrors(host, errors);
  await host.goto(server.url);
  await press(host, '部屋を作る');
  await join(host, host.url(), 'ホスト');
  const base = `icchi-db/rooms/${new URL(host.url()).searchParams.get('room')}`;
  await press(host, '始める');
  await host.locator('.topic').waitFor();
  const writer = await context.newPage();
  await writer.goto(server.url);

  // 行の切れ目が、どれも文節の間にある
  const check = (text, lines, label) => {
    assert.equal(lines.join(''), text, label);
    let at = 0;
    const ends = splitPhrases(text).map((phrase) => (at += phrase.length));
    at = 0;
    for (const line of lines) assert.ok(ends.includes((at += line.length)), `${label}: ${lines.join('／')}`);
  };
  // 画面に出た位置から、文節の並びを行にまとめる
  const rowsOf = (selector) => host.locator(selector).evaluateAll((els) => {
    const rows = new Map();
    for (const el of els) {
      const { top, height } = el.getBoundingClientRect();
      if (height > parseFloat(getComputedStyle(el).lineHeight) * 1.5) throw new Error(`${el.textContent} が途中で折れている`);
      rows.set(Math.round(top), (rows.get(Math.round(top)) ?? '') + el.textContent);
    }
    return [...rows.values()];
  });

  let n = 1;
  for (const [name, text] of Object.entries(TOPICS)) {
    n += 1;
    await writer.evaluate(([base, n, text]) => {
      localStorage.setItem(`${base}/round/text`, JSON.stringify(text));
      localStorage.setItem(`${base}/round/n`, JSON.stringify(n));
    }, [base, n, text]);
    await host.locator('.topic', { hasText: text }).waitFor();
    for (const [width, height] of SIZES) {
      await host.setViewportSize({ width, height });
      await host.evaluate(() => document.fonts.ready);
      await host.waitForTimeout(200);
      const seen = await host.evaluate(() => {
        const box = document.querySelector('.topic-box').getBoundingClientRect();
        const topic = document.querySelector('.topic');
        const rect = topic.getBoundingClientRect();
        return {
          lines: [...topic.querySelectorAll('.topic-line')].map((el) => el.textContent),
          size: parseFloat(getComputedStyle(topic).fontSize),
          box: [box.width, box.height].map(Math.round),
          fits: topic.scrollWidth <= box.width && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1,
          over: [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth],
        };
      });
      const label = `${name} ${width}x${height}`;
      t.diagnostic(`${label}: ${seen.lines.join(' ／ ')} ${seen.size}px（枠 ${seen.box.join('x')}）`);
      if (name !== 'emoji') check(text, seen.lines, label);
      assert.ok(seen.fits && seen.over.every((value) => value <= 0), label);
      if (width === 2000) assert.ok(seen.box[0] >= 1590 && seen.box[0] <= 1800, String(seen.box));
      await host.screenshot({ path: `${SHOTS}120-topic-${name}-${width}.png` });
    }
    if (name === 'emoji') continue;
    // 回答の画面の上と、公開・判定の画面
    await host.setViewportSize({ width: 375, height: 812 });
    await openAnswer(host);
    const head = await rowsOf('.answer-topic .phrase');
    check(text, head, `回答 ${name}`);
    t.diagnostic(`回答 ${name}: ${head.join(' ／ ')}`);
    assert.ok(head.length <= Math.ceil(text.length / 12), `${name} の行が多すぎる`);
    assert.ok((await host.locator('.answer-topic').boundingBox()).height < 60); // 2行までで、あとは「…」になる
    if (name === 'toy' || name === 'long') await host.screenshot({ path: `${SHOTS}121-answer-${name}-375.png` });
    await press(host, 'お題を見る');
  }
  await answer(host, 'USJ');
  await press(host, '回答を公開する');
  await host.locator('.boards.is-open').waitFor();
  for (const [width, height] of SIZES) {
    await host.setViewportSize({ width, height });
    check(LONG, await rowsOf('.topic .phrase'), `公開 ${width}`);
  }
  await host.setViewportSize({ width: 375, height: 812 });
  await host.waitForTimeout(800);
  await host.screenshot({ path: `${SHOTS}122-reveal-long-375.png` });
  await press(host, '成功');
  await see(host, '100%（1問中1問）');
  check(LONG, await rowsOf('.topic .phrase'), '判定');
});
