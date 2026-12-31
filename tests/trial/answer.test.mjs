// 全画面で書く画面、フリップでの見え方、拡大、文字の入力とボタンの並び
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server.mjs';
import { answerClosed, collectErrors, join, launch, openAnswer, press, see, seeMine, SHOTS, shoot } from '../browser.mjs';
import { DISNEY, KANA, distance, draw, linesOf, smooth, tracePath } from '../ink-sample.mjs';

const PHONE = { width: 375, height: 812 };
const PC = { width: 1280, height: 800 };

// スマホのキーボードの代わり。ページの高さは変わらず、見えている範囲だけが縮む
function fakeKeyboard() {
  const fake = Object.assign(new EventTarget(), { height: 0, offsetTop: 0, scale: 1 });
  Object.defineProperty(window, 'visualViewport', { value: fake });
  window.showKeyboard = (height) => {
    fake.height = innerHeight - height;
    fake.dispatchEvent(new Event('resize'));
  };
  addEventListener('resize', () => window.showKeyboard(0));
  fake.height = innerHeight;
}

async function setUp(t) {
  const server = await startServer({ sampleTopics: true });
  const browser = await launch();
  const errors = [];
  t.after(async () => {
    await browser.close();
    server.close();
    assert.deepEqual(errors, []);
  });
  const context = await browser.newContext({ viewport: PC });
  const host = await context.newPage();
  collectErrors(host, errors);
  await host.goto(server.url);
  await press(host, '部屋を作る');
  await join(host, host.url(), 'ホスト');
  const ken = await context.newPage();
  await ken.addInitScript(fakeKeyboard);
  collectErrors(ken, errors);
  await ken.setViewportSize(PHONE);
  await join(ken, host.url(), 'けん');
  await press(host, '始める');
  await ken.locator('.topic').waitFor();
  return { host, ken };
}

// 線の画面での外枠（線の太さは含まない）
const boxesOf = (scope) => scope.locator('.ink path').evaluateAll((els) => els.map((el) => {
  const { x, y, width, height } = el.getBBox();
  const matrix = el.getScreenCTM();
  const from = new DOMPoint(x, y).matrixTransform(matrix);
  const to = new DOMPoint(x + width, y + height).matrixTransform(matrix);
  return { left: from.x, top: from.y, right: to.x, bottom: to.y, width: to.x - from.x, height: to.y - from.y };
}));

const isRound = ({ width, height }, label) =>
  assert.ok(Math.abs(width / height - 1) < 0.03, `${label} の円が ${width}x${height}`);

async function stroke(page, points) {
  await page.mouse.move(...points[0]);
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...point, { steps: 4 });
  await page.mouse.up();
}

// 四隅を結ぶ2本と、真ん中の円。円は最初の線にする
async function drawFull(page) {
  const { width, height } = page.viewportSize();
  const radius = Math.min(width, height) * 0.4;
  await stroke(page, Array.from({ length: 41 }, (_, i) => {
    const angle = (i / 40) * Math.PI * 2;
    return [width / 2 + Math.sin(angle) * radius, height / 2 - Math.cos(angle) * radius];
  }));
  await stroke(page, [[1, 1], [width - 1, height - 1]]);
  await stroke(page, [[width - 1, 120], [width - 1, 1], [width - 60, 1]]);
  await stroke(page, [[1, height - 120], [1, height - 1], [width - 1, height - 1]]);
}

test('画面の隅まで書け、形の違う画面でもゆがまず、フリップを大きく見られる', { timeout: 180000 }, async (t) => {
  const { host, ken } = await setUp(t);
  const pad = ken.locator('.pad');

  // 面は画面の端から端まで。ボタンの上から始めない限り、どこでも線になり、ボタンの下を通っても押されない
  await openAnswer(ken);
  assert.deepEqual(await pad.boundingBox(), { x: 0, y: 0, ...PHONE });
  await drawFull(ken);
  assert.equal((await linesOf(pad)).length, 4);
  assert.equal(await ken.locator('.pad-guide').isVisible(), false);
  const all = await boxesOf(pad);
  isRound(all[0], '書いた時');
  assert.ok(Math.min(...all.map((b) => b.left)) <= 2 && Math.min(...all.map((b) => b.top)) <= 2);
  assert.ok(Math.max(...all.map((b) => b.right)) >= 373 && Math.max(...all.map((b) => b.bottom)) >= 810);

  // 「提出する」や「全部消す」の上で指を離しても押されず、書いている間は反応しない
  for (const name of ['提出する', '全部消す', '1つ戻す', '文字で入力', 'お題を見る']) {
    const box = await ken.getByRole('button', { name, exact: true }).boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const before = (await linesOf(pad)).length;
    await ken.mouse.move(x, y < 400 ? 200 : 600);
    await ken.mouse.down();
    await ken.mouse.move(x, y, { steps: 6 });
    assert.equal(await ken.evaluate(([px, py]) => Boolean(document.elementFromPoint(px, py).closest('button')), [x, y]), false, name);
    await ken.mouse.up();
    assert.equal((await linesOf(pad)).length, before + 1, name);
    assert.equal(await ken.getByRole('button', { name: '文字で入力' }).isVisible(), true);
    await press(ken, '1つ戻す');
  }
  assert.equal(await ken.evaluate(() => getComputedStyle(document.querySelector('.pad .ink')).strokeWidth), '4px');

  // 書いている途中で画面の大きさが変わっても、線は残り、続きも書ける
  await ken.mouse.move(100, 300);
  await ken.mouse.down();
  await ken.mouse.move(200, 300, { steps: 5 });
  await ken.setViewportSize({ width: 812, height: 375 });
  await ken.waitForTimeout(200);
  await ken.mouse.move(400, 200, { steps: 5 });
  await ken.mouse.move(800, 20, { steps: 5 });
  await ken.mouse.up();
  for (const size of [{ width: 812, height: 375 }, PC, { width: 375, height: 400 }, PHONE]) {
    await ken.setViewportSize(size);
    await ken.waitForTimeout(200);
    const boxes = await boxesOf(pad);
    const label = `${size.width}x${size.height}`;
    assert.equal(boxes.length, 5, label);
    isRound(boxes[0], label);
    for (const box of boxes) {
      assert.ok(box.left >= -1 && box.top >= -1 && box.right <= size.width + 1 && box.bottom <= size.height + 1,
        `${label} で線が画面の外 ${JSON.stringify(box)}`);
    }
  }
  await press(ken, '全部消す');
  await drawFull(ken);
  await shoot(ken, '50-write-full-phone');
  await press(ken, '提出する');
  await answerClosed(ken);
  await shoot(ken, '51-submitted-full-phone');

  // PC では隅に小さく書く
  await host.bringToFront();
  await openAnswer(host);
  await draw(host, DISNEY, { x: 1090, y: 600, width: 180, height: 126 });
  await shoot(host, '50-write-small-pc');
  await press(host, '提出する');
  await answerClosed(host);
  await shoot(host, '51-submitted-small-pc');

  await press(host, '回答を公開する');
  const check = async (page, name, isFull) => {
    const front = page.locator('.board-front', { has: page.getByRole('img', { name: `${name}さんの手書きの回答` }) });
    await front.waitFor();
    for (const size of [PHONE, PC]) {
      await page.setViewportSize(size);
      await page.waitForTimeout(900);
      const board = await front.boundingBox();
      const boxes = await boxesOf(front);
      const left = Math.min(...boxes.map((b) => b.left));
      const right = Math.max(...boxes.map((b) => b.right));
      const top = Math.min(...boxes.map((b) => b.top));
      const bottom = Math.max(...boxes.map((b) => b.bottom));
      const label = `${name} ${size.width}`;
      assert.ok(left > board.x && right < board.x + board.width && top > board.y && bottom < board.y + board.height, `${label} が板の外`);
      assert.ok((right - left) / board.width > 0.7 || (bottom - top) / board.height > 0.6, `${label} が小さい`);
      if (isFull) isRound(boxes[0], label);
      const width = parseFloat(await front.locator('.ink').evaluate((el) => getComputedStyle(el).strokeWidth));
      assert.ok(width >= 2.5 && width <= 3, String(width));
    }
  };
  for (const page of [host, ken]) {
    await page.bringToFront();
    await check(page, 'けん', true);
    await check(page, 'ホスト', false);
  }
  await host.bringToFront();
  await shoot(host, '52-reveal');

  // 拡大。押す、キーボード、「閉じる」、端末の「戻る」、Esc
  await ken.bringToFront();
  await ken.setViewportSize(PHONE);
  const url = ken.url();
  const zoom = ken.locator('.zoom');
  const open = ken.getByRole('button', { name: 'ホストさんの手書きを拡大' });
  const ways = [
    [() => open.click(), () => press(ken, '閉じる')],
    [() => open.press('Enter'), () => ken.goBack()],
    [() => open.press('Space'), () => ken.keyboard.press('Escape')],
  ];
  for (const [show, hide] of ways) {
    await show();
    await zoom.waitFor();
    await ken.getByRole('img', { name: 'ホストさんの手書きの回答の拡大' }).waitFor();
    await hide();
    await zoom.waitFor({ state: 'hidden' });
    assert.equal(ken.url(), url);
  }
  await open.click();
  await shoot(ken, '53-zoom-small');
  await press(ken, '閉じる');
  await ken.getByRole('button', { name: 'けんさんの手書きを拡大' }).click();
  await shoot(ken, '53-zoom-full');
  isRound((await boxesOf(zoom))[0], '拡大');

  // 拡大したまま判定されても閉じず、次のお題では閉じる
  await press(host, '成功');
  await host.locator('.mark-ok').waitFor();
  assert.equal(await zoom.isVisible(), true);
  await press(host, '次のお題へ');
  await zoom.waitFor({ state: 'hidden' });

  // 反対向き。PC で画面いっぱい、スマホで隅に小さく書く
  await ken.bringToFront();
  await ken.setViewportSize(PHONE);
  await openAnswer(ken);
  await draw(ken, DISNEY, { x: 10, y: 640, width: 120, height: 84 });
  await shoot(ken, '54-write-small-phone');
  await press(ken, '提出する');
  await answerClosed(ken);
  await host.setViewportSize(PC);
  await host.bringToFront();
  await openAnswer(host);
  await drawFull(host);
  await shoot(host, '54-write-full-pc');
  await press(host, '提出する');
  await answerClosed(host);
  await press(host, '回答を公開する');
  for (const page of [host, ken]) {
    await page.bringToFront();
    await check(page, 'けん', false);
    await check(page, 'ホスト', true);
  }
  await shoot(ken, '55-reveal');
});

test('書き始めても、途中でも、書き終えても、お題とボタンの見た目は変わらない', { timeout: 60000 }, async (t) => {
  const { ken } = await setUp(t);
  await openAnswer(ken);
  // お題、「お題を見る」、4つのボタンと、それを包む要素の、計算後の見た目すべてと位置。反応を止める指定だけは除く
  const looks = () => ken.locator('.answer').evaluate((form) => {
    const parts = [form, ...form.querySelectorAll('.answer-head, .answer-head *, .answer-tools, .answer-tools *')];
    return parts.flatMap((el, i) => {
      const label = `${i} ${el.tagName} ${el.textContent}`;
      const style = getComputedStyle(el);
      const { x, y, width, height } = el.getBoundingClientRect();
      const values = [...style].filter((name) => name !== 'pointer-events').map((name) => `${label} ${name}: ${style.getPropertyValue(name)}`);
      return [`${label} ${[x, y, width, height]}`, ...values];
    });
  });
  const pictures = async () => {
    const shots = [];
    for (const part of ['.answer-head', '.answer-tools']) {
      shots.push((await ken.screenshot({ clip: await ken.locator(part).boundingBox() })).toString('base64'));
    }
    return shots;
  };
  for (const viewport of [PHONE, PC]) {
    await ken.setViewportSize(viewport);
    const middle = [viewport.width / 2, viewport.height / 2];
    await ken.mouse.move(...middle);
    await ken.waitForTimeout(200);
    const look = await looks();
    let picture = await pictures();
    assert.ok(look.length > 1000);
    const same = async (when, withPicture) => {
      const now = await looks();
      assert.deepEqual(now.filter((line, i) => line !== look[i]), [], `${viewport.width} ${when}`);
      assert.equal(now.length, look.length);
      if (withPicture) assert.ok((await pictures()).every((shot, i) => shot === picture[i]), `${viewport.width} ${when} の画像が違う`);
    };

    // ボタンから離れた所に書く。画像としても1画素も変わらない
    await ken.mouse.down();
    await same('書き始め', true);
    await ken.mouse.move(middle[0] + 60, middle[1] + 40, { steps: 5 });
    await same('途中', true);
    await ken.mouse.up();
    await same('書き終わり', true);

    // 線がボタンの下を通り、その上で書き終えても変わらない
    for (const name of ['1つ戻す', '全部消す', '文字で入力', '提出する', 'お題を見る']) {
      const box = await ken.getByRole('button', { name, exact: true }).boundingBox();
      await ken.mouse.move(...middle);
      await ken.mouse.down();
      await ken.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
      await same(`${name}の下を通る途中`);
      await ken.mouse.up();
      await same(`${name}の上で書き終わり`);
    }

    // ボタンを押した直後に書き始めても変わらない
    await press(ken, '全部消す');
    await same('押した直後');
    picture = await pictures();
    await ken.mouse.move(...middle);
    await ken.mouse.down();
    await same('押した後の書き始め', true);
    await ken.mouse.up();
    await same('押した後の書き終わり', true);
    await press(ken, '全部消す');
  }
});

test('書き終えた時に線は動いて見えず、点だけが減る', { timeout: 120000 }, async (t) => {
  const { ken } = await setUp(t);
  const pad = ken.locator('.pad');
  await openAnswer(ken);
  const size = (lines) => lines.reduce((sum, d) => sum + d.match(/[MQL]/g).length, 0);
  for (const viewport of [PHONE, PC]) {
    await ken.setViewportSize(viewport);
    await ken.waitForTimeout(150);
    const scale = viewport.width / 520;
    const top = viewport.height / 2 - 50 * scale;
    const live = [];
    for (const [i, points] of KANA.entries()) {
      const path = smooth(points, 8).map(([x, y]) => [Math.round(10 * scale + x * scale), Math.round(top + y * scale)]);
      await ken.mouse.move(...path[0]);
      await ken.mouse.down();
      for (const point of path.slice(1)) await ken.mouse.move(...point, { steps: 3 });
      live.push((await linesOf(pad)).at(-1));
      if (i === 2) await ken.screenshot({ path: `${SHOTS}81-kana-writing-${viewport.width}.png` });
      await ken.mouse.up();
      if (i === 2) await ken.screenshot({ path: `${SHOTS}81-kana-written-${viewport.width}.png` });
    }
    const done = await linesOf(pad);
    assert.equal(done.length, KANA.length);
    const drift = Math.max(...done.map((d, i) => distance(tracePath(live[i]), tracePath(d))));
    t.diagnostic(`${viewport.width}px: ${size(live)}→${size(done)}点、ずれ ${drift.toFixed(2)}px`);
    assert.ok(drift <= 0.5, String(drift));
    assert.ok(size(done) < size(live) * 0.7);
    await ken.screenshot({ path: `${SHOTS}82-kana-${viewport.width}.png` });
    await press(ken, '全部消す');
  }
});

test('文字の入力は真ん中に収まり、切り替えてもボタンの位置が動かない', { timeout: 120000 }, async (t) => {
  const { ken } = await setUp(t);
  const texts = { empty: '', short: 'うどん', long: '子どものころに家族みんなで出かけた富士山のふもとにある大きなゆうえんちのジェット'.slice(0, 40) };
  assert.equal(texts.long.length, 40);
  await openAnswer(ken);

  const layout = () => ken.locator('.answer').evaluate((form) => {
    const rect = (el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    return Object.fromEntries([...form.querySelectorAll('button')].filter((el) => el.checkVisibility({ visibilityProperty: true }))
      .map((el) => [el.classList.contains('answer-mode') ? 'mode' : el.classList.contains('answer-topic') ? 'topic' : el.getAttribute('aria-label') ?? el.textContent, rect(el)]));
  });

  const sizes = [[375, 812], [1280, 800], [375, 400], [360, 640], [320, 568]];
  for (const [width, height] of sizes) {
    await ken.setViewportSize({ width, height });
    const seen = {};
    for (const mode of ['ink', 'text']) {
      if (mode === 'text') await press(ken, '文字で入力');
      await ken.waitForTimeout(150);
      seen[mode] = await layout();
      const rects = Object.entries(seen[mode]);
      for (const [name, a] of rects) {
        const label = `${width}x${height} ${mode} ${name}`;
        assert.ok(a.right - a.left >= 44 && a.bottom - a.top >= 44, `${label} が 44px 未満 ${JSON.stringify(a)}`);
        assert.ok(a.left >= 0 && a.top >= 0 && a.right <= width && a.bottom <= height, `${label} が画面の外`);
        for (const [other, b] of rects) {
          if (other === name) continue;
          assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `${label} と ${other} が重なる`);
        }
      }
    }
    assert.deepEqual(Object.keys(seen.ink).sort(), ['1つ戻す', 'お題を見る', 'mode', '全部消す', '提出する', 'topic'].sort());
    assert.ok(!('1つ戻す' in seen.text));
    for (const name of ['提出する', 'mode']) assert.deepEqual(seen.text[name], seen.ink[name], `${width}x${height} ${name}`);

    // 「提出する」はほかの3つよりはっきり大きく、高さはそろえる。表示の語は読み上げ名に入っている
    const submit = seen.ink['提出する'];
    const submitWidth = submit.right - submit.left;
    const fontSize = await ken.getByRole('button', { name: '提出する' }).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    t.diagnostic(`${width}x${height} 提出する: ${submitWidth}x${submit.bottom - submit.top}px、文字 ${fontSize}px`);
    assert.ok(submitWidth >= 152 && fontSize >= 20, `${width} の提出するが小さい`);
    for (const name of ['1つ戻す', '全部消す', 'mode', '提出する']) {
      const rect = seen.ink[name];
      assert.equal(rect.bottom - rect.top, 56, `${width} ${name} の高さ`);
      if (name !== '提出する') assert.ok(submitWidth >= (rect.right - rect.left) * 1.5, `${width} ${name} との差が小さい`);
    }
    for (const el of await ken.locator('.answer-tools button').all()) {
      if (!(await el.isVisible())) continue;
      const [shown, name] = [await el.innerText(), await el.getAttribute('aria-label')];
      assert.ok((name ?? shown).includes(shown) && shown.length > 0, `${name} と ${shown}`);
      assert.equal(name !== null && shown !== name, name !== null && width < 560, `${width} の表示が ${shown}`);
      assert.ok(await el.evaluate((button) => button.scrollWidth <= button.clientWidth), `${width} ${shown} がボタンからはみ出している`);
    }
    if (width === 320) {
      assert.equal(submitWidth, 296);
      assert.ok(submit.top > seen.ink.mode.bottom && seen.ink['1つ戻す'].top === seen.ink.mode.top);
    }

    // 下のボタンは、どの幅でも同じ間隔で隣り合う1つのまとまり。広い画面では真ん中に置く
    if (width >= 360) {
      for (const [mode, names] of [['ink', ['1つ戻す', '全部消す', 'mode', '提出する']], ['text', ['全部消す', 'mode', '提出する']]]) {
        const row = names.map((name) => seen[mode][name]);
        row.slice(1).forEach((rect, i) => {
          assert.ok(Math.abs(rect.left - row[i].right - 6) < 0.6 && rect.top === row[i].top, `${width}x${height} ${mode} の ${names[i]} の右が離れている`);
        });
        if (mode === 'ink') assert.ok(Math.abs((row[0].left + row.at(-1).right - width) / 2) < 1, `${width}x${height} が真ん中にない`);
      }
    }

    for (const [name, text] of Object.entries(texts)) {
      const input = ken.getByLabel('あなたの回答');
      await input.fill(text);
      const box = await input.evaluate((el) => {
        const { top, bottom, left, right } = el.getBoundingClientRect();
        const area = document.querySelector('.answer-area').getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          top, bottom, left, right, areaTop: area.top, areaBottom: area.bottom,
          hidden: el.scrollHeight - el.clientHeight, size: parseFloat(style.fontSize),
          lines: el.clientHeight / parseFloat(style.lineHeight), frame: [style.borderTopWidth, style.outlineStyle],
        };
      });
      const label = `${width}x${height} ${name}`;
      t.diagnostic(`${label}: ${box.size}px ${box.lines.toFixed(1)}行`);
      assert.ok(box.hidden <= 1, `${label} の字が切れている ${box.hidden}`);
      assert.ok(box.top >= box.areaTop - 1 && box.bottom <= box.areaBottom + 1, `${label} がはみ出している`);
      assert.ok(Math.abs((box.top + box.bottom) / 2 - height / 2) < (width === 320 ? 40 : 30), `${label} が真ん中にない ${(box.top + box.bottom) / 2}`);
      assert.ok(Math.abs((box.left + box.right) / 2 - width / 2) < 2, label);
      assert.ok(box.size >= 18, label);
      assert.deepEqual(box.frame, ['0px', 'none']);
      if (name === 'short' && height > 400) await ken.screenshot({ path: `${SHOTS}90-submit-text-${width}.png` });
      if (width === 375 || width === 1280) await ken.screenshot({ path: `${SHOTS}60-text-${name}-${width}x${height}.png` });
    }
    await press(ken, '全部消す');
    assert.equal(await ken.getByLabel('あなたの回答').inputValue(), '');
    await press(ken, '手書きで書く');
    if (height > 400) await ken.screenshot({ path: `${SHOTS}90-submit-ink-${width}.png` });
    if (width === 375 || width === 1280) await ken.screenshot({ path: `${SHOTS}61-ink-${width}x${height}.png` });
  }

  // どこを押しても入力が始まり、Enter で提出できる。変換の確定では提出しない
  await ken.setViewportSize(PHONE);
  await press(ken, '文字で入力');
  const input = ken.getByLabel('あなたの回答');
  const focused = () => input.evaluate((el) => document.activeElement === el);
  assert.equal(await focused(), true);
  for (const [x, y] of [[20, 150], [350, 700], [187, 730]]) {
    await input.evaluate((el) => el.blur());
    assert.equal(await focused(), false);
    await ken.mouse.click(x, y);
    assert.equal(await focused(), true, `${x},${y}`);
  }

  // 閉じて開き直しても文字のままで、すぐ入力できる
  await press(ken, 'お題を見る');
  await answerClosed(ken);
  await press(ken, '回答する');
  assert.equal(await focused(), true);

  // キーボードが出ている間は、残った範囲の真ん中に入力が入り、下のボタンも見える
  for (const [name, text] of Object.entries(texts)) {
    await input.fill(text);
    await ken.evaluate(() => window.showKeyboard(412));
    await ken.waitForTimeout(150);
    const low = await layout();
    assert.ok(Object.values(low).every((rect) => rect.bottom <= 400), JSON.stringify(low));
    const box = await input.boundingBox();
    assert.ok(Math.abs(box.y + box.height / 2 - 200) < 30, JSON.stringify(box));
    await ken.screenshot({ path: `${SHOTS}62-keyboard-${name}-375.png` });
  }
  await press(ken, '手書きで書く');
  assert.equal((await ken.locator('.pad').boundingBox()).height, 812);
  await press(ken, '文字で入力');
  await ken.evaluate(() => window.showKeyboard(0));

  await input.fill('うどん');
  await input.evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
  assert.equal(await ken.locator('.answer-screen').isVisible(), true);
  await input.press('Enter');
  await answerClosed(ken);
  await seeMine(ken, 'うどん');
});
