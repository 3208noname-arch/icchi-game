// 裏向きのカードが、提出ごとに並び、公開で同じ場所からめくれることを、1つのブラウザのタブで確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server.mjs';
import { answer, answerClosed, answersOf, cardsOf, collectErrors, join, launch, openAnswer, press, see, SHOTS } from '../browser.mjs';
import { DISNEY, draw } from '../ink-sample.mjs';

const SIZES = [[375, 667], [375, 812], [1280, 800]];
const LONG = '子どものころに夏休みの自由研究でいちばん多くの友だちがやっていたと思うものといえば何でしょうか、地元の学校を思い出して一つだけ答えてください、さて何でしょうか？？'.slice(0, 80);

async function setUp(t) {
  const server = await startServer({ sampleTopics: true });
  const browser = await launch();
  const errors = [];
  t.after(async () => {
    await browser.close();
    server.close();
    assert.deepEqual(errors, []);
  });
  const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const tab = async () => {
    const page = await context.newPage();
    collectErrors(page, errors);
    return page;
  };
  const host = await tab();
  await host.goto(server.url);
  await press(host, '部屋を作る');
  await join(host, host.url(), 'ホスト');
  return { context, tab, host, url: host.url() };
}

// 公開や提出の動きを、始まる所で止めて調べられるようにする
const freeze = (page) => page.evaluate(() => {
  const animate = Element.prototype.animate;
  window.plays = [];
  Element.prototype.animate = function stopped(...args) {
    const animation = animate.apply(this, args);
    if (window.isFrozen) animation.pause();
    window.plays.push(animation);
    return animation;
  };
});
const seek = (page, time) => page.evaluate((value) => {
  for (const animation of window.plays) if (animation.playState !== 'idle') animation.currentTime = value;
}, time);
const rectsOf = (page) => page.locator('.boards .flip').evaluateAll((els) => els.map((el) => {
  const { x, y, width, height } = el.getBoundingClientRect();
  return [x, y, width, height];
}));

// 字と背景のコントラスト比（WCAG の式）
const contrasts = (page) => page.locator('.board-front').evaluateAll((fronts) => {
  const light = (color) => {
    const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  return fronts.map((front) => {
    const ground = getComputedStyle(front).backgroundColor;
    const parts = ['.board-answer', '.board-name', '.zoom-open'].map((name) => front.querySelector(name)).filter(Boolean);
    const colors = parts.map((el) => getComputedStyle(el).color);
    const ink = front.querySelector('.ink');
    if (ink) colors.push(getComputedStyle(ink).stroke);
    return { ground, colors, least: Math.min(...colors.map((color) => ratio(color, ground))) };
  });
});

async function fits(t, page, label) {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(350);
    const seen = await page.evaluate(() => {
      const topic = document.querySelector('.topic');
      const boards = document.querySelector('.boards');
      const box = document.querySelector('.topic-box').getBoundingClientRect();
      const bar = document.querySelector('.bar').getBoundingClientRect();
      const rect = topic.getBoundingClientRect();
      return {
        over: [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth],
        inside: rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1,
        above: boards.hidden || boards.getBoundingClientRect().bottom <= bar.top,
        text: parseFloat(getComputedStyle(topic).fontSize),
        name: Math.min(...[...document.querySelectorAll('.board-back .board-name')].map((el) => parseFloat(getComputedStyle(el).fontSize))),
        box: Math.round(box.height),
      };
    });
    t.diagnostic(`${label} ${width}x${height}: お題 ${seen.text}px（枠の高さ ${seen.box}px）、名前 ${seen.name}px`);
    assert.ok(seen.over.every((value) => value <= 0), `${label} ${width}x${height} がはみ出している ${seen.over}`);
    assert.ok(seen.inside && seen.above, `${label} ${width}x${height} が重なっている`);
    assert.ok(seen.text >= 16);
  }
}

test('3人：提出した順に裏向きで並び、同じカードがその場所からめくれ、判定で色が変わる', { timeout: 180000 }, async (t) => {
  const { tab, host, url } = await setUp(t);
  const [ken, miho] = [await tab(), await tab()];
  await join(ken, url, 'けん');
  await join(miho, url, 'みほ');
  const pages = [host, ken, miho];
  await press(host, '始める');
  for (const page of pages) {
    await see(page, '3人中0人が提出しました');
    assert.equal(await page.locator('.boards').isVisible(), false);
    await freeze(page);
  }

  // みほ、ホストの順。参加した順ではなく、出した順に並ぶ
  const same = async (names) => {
    for (const page of pages) {
      await page.locator('.board-back').nth(names.length - 1).waitFor();
      assert.deepEqual(await cardsOf(page), names);
    }
  };
  await miho.bringToFront();
  await openAnswer(miho);
  await draw(miho, DISNEY);
  await press(miho, '提出する');
  await answerClosed(miho);
  await same(['みほ']);
  assert.ok((await host.evaluate(() => window.plays.length)) > 0); // 置く動きが付く
  await host.bringToFront();
  await host.waitForTimeout(400);
  await fits(t, host, '3人のうち1枚');
  for (const [width, height] of SIZES.slice(1)) {
    await host.setViewportSize({ width, height });
    await host.waitForTimeout(200);
    await host.screenshot({ path: `${SHOTS}110-card-one-${width}.png` });
  }
  await answer(host, 'ひみつの答え');
  await same(['みほ', 'ホスト']);

  // 書き直しても、増えず、順番も変わらない
  await miho.bringToFront();
  await openAnswer(miho);
  await press(miho, '提出する');
  await answerClosed(miho);
  await miho.waitForTimeout(300);
  await same(['みほ', 'ホスト']);

  // 公開前は、ほかの人の回答が画面のどこにも無い
  for (const page of [ken, miho]) assert.ok(!(await page.content()).includes('ひみつの答え'));
  for (const page of pages) {
    assert.equal(await page.locator('.boards .ink, .boards .board-answer:not(:empty)').count(), 0);
    assert.equal(await page.locator('.board-front').filter({ visible: true }).count(), 0);
  }

  // 再読み込みと途中参加では、動きなしで今の状態が出る
  const watchPlays = () => {
    window.played = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function counted(...args) {
      window.played += 1;
      return animate.apply(this, args);
    };
  };
  await ken.addInitScript(watchPlays);
  await ken.reload();
  await same(['みほ', 'ホスト']);
  await ken.waitForTimeout(300);
  assert.equal(await ken.evaluate(() => window.played), 0);

  // 公開。始まる所で止めて、同じ要素が、裏向きのまま元の場所にあることを見る
  await host.bringToFront();
  await host.setViewportSize({ width: 375, height: 812 });
  await host.waitForTimeout(400);
  await host.screenshot({ path: `${SHOTS}111-cards-375.png` });
  const before = await rectsOf(host);
  await host.evaluate(() => {
    window.kept = [...document.querySelectorAll('.boards .flip')];
    window.isFrozen = true;
    window.plays = [];
  });
  await press(host, '回答を公開する');
  await host.locator('.boards.is-open').waitFor();
  await seek(host, 0);
  const start = await rectsOf(host);
  before.forEach((rect, i) => rect.forEach((value, j) => assert.ok(Math.abs(value - start[i][j]) < 1, `${rect} → ${start[i]}`)));
  assert.ok(await host.evaluate(() => window.kept.every((el, i) => el.isConnected && el === document.querySelectorAll('.boards .flip')[i])));
  await host.screenshot({ path: `${SHOTS}112-flip-000.png` });
  for (const time of [180, 300, 420, 560]) {
    await seek(host, time);
    await host.screenshot({ path: `${SHOTS}112-flip-${time}.png` });
  }
  await host.evaluate(() => {
    window.isFrozen = false;
    for (const animation of window.plays) if (animation.playState === 'paused') animation.play();
  });
  await host.waitForTimeout(900);
  assert.ok(await host.evaluate(() => window.kept.every((el) => el.isConnected)));
  const expected = ['みほ', 'ホスト', 'けん'];
  for (const page of pages) {
    await page.locator('.boards.is-open').waitFor();
    assert.deepEqual(Object.keys(await answersOf(page)), expected);
  }
  assert.equal((await answersOf(host)).けん, '無回答');

  // 判定の色
  const shots = async (name) => {
    for (const [width, height] of SIZES.slice(1)) {
      await host.setViewportSize({ width, height });
      await host.waitForTimeout(200);
      await host.screenshot({ path: `${SHOTS}${name}-${width}.png`, fullPage: true });
    }
  };
  const white = (await contrasts(host)).map(({ ground }) => ground);
  assert.deepEqual(white, Array(3).fill('rgb(255, 255, 255)'));
  await shots('113-reveal');
  for (const [name, mark, shot] of [['成功', '.mark-ok', '114-success'], ['失敗', '.mark-ng', '115-fail']]) {
    await press(host, name);
    // 切り替わった直後は、二度押しを防ぐために下のボタンを止めている。その間も見た目は変わらない
    const looks = (selector) => host.waitForFunction((value) => {
      const buttons = document.querySelector('.mark') ? [...document.querySelectorAll(value)] : [];
      return buttons.length > 0 && buttons.map((el) => [el.textContent, getComputedStyle(el).opacity, ...[...getComputedStyle(el)].map((key) => `${key}: ${getComputedStyle(el).getPropertyValue(key)}`)]);
    }, selector).then((handle) => handle.jsonValue());
    const held = await looks('.bar button[aria-disabled="true"]');
    assert.deepEqual(held.map(([text, opacity]) => [text, opacity]), [['次のお題へ', '1'], ['判定をやり直す', '1']]);
    assert.deepEqual(held, await looks('.bar button:not([aria-disabled])'));
    await host.locator(mark).waitFor();
    const cards = await contrasts(host);
    t.diagnostic(`${name}: ${cards[0].ground}、コントラスト ${cards.map(({ least }) => least.toFixed(2)).join('、')}`);
    for (const { ground, colors, least } of cards) {
      const [red, , blue] = ground.match(/\d+/g).map(Number);
      assert.ok(name === '成功' ? red > 150 && blue < 80 : blue > 150 && red < 80, ground);
      assert.deepEqual([...new Set(colors)], ['rgb(255, 255, 255)']);
      assert.ok(least >= 4.5, String(least));
    }
    await shots(shot);
    if (name === '成功') {
      await host.getByRole('button', { name: 'みほさんの手書きを拡大' }).click();
      const zoomed = await host.locator('.zoom').evaluate((el) => [getComputedStyle(el.querySelector('.ink')).stroke, getComputedStyle(el).backgroundColor]);
      assert.notEqual(zoomed[0], 'rgb(255, 255, 255)');
      await host.screenshot({ path: `${SHOTS}116-zoom-1280.png` });
      await press(host, '閉じる');
    }
    await press(host, '判定をやり直す');
    await host.locator('.judge').waitFor();
    assert.deepEqual((await contrasts(host)).map(({ ground }) => ground), white);
  }

  // 公開のあとに開き直しても、めくる動きは付かない。途中から入った人にも同じ順で見える
  await ken.reload();
  await ken.locator('.boards.is-open').waitFor();
  const late = await tab();
  await late.addInitScript(watchPlays);
  await join(late, url, 'おそい');
  await late.locator('.boards.is-open').waitFor();
  for (const page of [ken, late]) {
    assert.deepEqual(Object.keys(await answersOf(page)).slice(0, 3), expected);
    assert.equal(await page.evaluate(() => window.played), 0);
  }

  // 次のお題では、カードが片づく。動きを減らす設定では動かない
  await host.bringToFront();
  await press(host, '成功');
  await press(host, '次のお題へ');
  await see(miho, '4人中0人が提出しました');
  assert.equal(await miho.locator('.flip').count(), 0);
  await ken.emulateMedia({ reducedMotion: 'reduce' });
  await see(ken, '4人中0人が提出しました');
  await answer(host, 'USJ');
  await press(host, '回答を公開する');
  await ken.locator('.boards.is-open').waitFor();
  assert.equal(await ken.evaluate(() => window.played), 0);
});

test('12人でも、お題とカードがスクロール無しで1画面に収まる', { timeout: 240000 }, async (t) => {
  const { context, tab, host, url } = await setUp(t);
  const roomId = new URL(url).searchParams.get('room');
  const names = ['ホスト', 'けん', 'みほ', 'おじいちゃん', 'たろう', 'あいうえおかきくけこさし', 'さくら', 'ゆうすけ', 'Alexander123', 'ちか', 'まさひろ', 'りん'];
  const ken = await tab();
  await join(ken, url, 'けん');
  await host.getByRole('radio', { name: '3回', exact: true }).check();
  await see(ken, 'クリアまでの一致回数：3回');
  await press(host, '始める');
  await see(host, '2人中0人が提出しました');

  // 残りの10人と、決まった長さのお題は、保存先へ直接書く
  const writer = await context.newPage();
  await writer.goto(url.split('?')[0]);
  const put = (values) => writer.evaluate(([base, values]) => {
    for (const [path, value] of Object.entries(values)) localStorage.setItem(`${base}/${path}`, JSON.stringify(value));
  }, [`icchi-db/rooms/${roomId}`, values]);
  const others = names.slice(2).map((name, i) => [`p${String(i).padStart(2, '0')}`, name]);
  await put(Object.fromEntries(others.flatMap(([uid, name], i) => [
    [`players/${uid}/name`, name], [`players/${uid}/joinedAt`, Date.now() + i], [`players/${uid}/online`, true]])));
  await see(host, '12人中0人が提出しました');

  let n = 1;
  for (const [label, text] of [['短い', '鍋といえば？'], ['80文字', LONG]]) {
    n += 1;
    await put({ 'round/text': text, 'round/n': n });
    await host.locator('.topic', { hasText: text }).waitFor();
    for (const [count, players] of [[0, []], [5, others.slice(0, 5)], [10, others]]) {
      await put(Object.fromEntries(players.flatMap(([uid], i) => [
        [`answers/${n}/${uid}`, `答え${i}`], [`submitted/${n}/${uid}`, Date.now() - 1000 + i]])));
      if (count) await see(host, `12人中${count}人が提出しました`);
      await host.waitForTimeout(800); // 置く動きが終わるのを待つ
      await fits(t, host, `12人 ${label} ${count}枚`);
    }
    for (const page of [ken, host]) {
      await page.bringToFront();
      await answer(page, 'ディズニー');
    }
    await see(host, '12人中12人が提出しました');
    await host.waitForTimeout(800);
    await fits(t, host, `12人 ${label} 12枚（ホスト）`);
    await fits(t, ken, `12人 ${label} 12枚（参加者）`);
    for (const [width, height] of SIZES) {
      await host.setViewportSize({ width, height });
      await host.waitForTimeout(200);
      await host.screenshot({ path: `${SHOTS}117-twelve-${label === '短い' ? 'short' : 'long'}-${width}x${height}.png` });
    }
  }
  assert.deepEqual(await cardsOf(ken), await cardsOf(host));
  assert.deepEqual(await cardsOf(host), [...names.slice(2), 'けん', 'ホスト']);
  await host.setViewportSize({ width: 375, height: 812 });
  await host.waitForTimeout(200);
  await freeze(host);
  await host.evaluate(() => { window.isFrozen = true; });
  await press(host, '回答を公開する');
  await host.locator('.boards.is-open').waitFor();
  for (const time of [0, 300, 560]) {
    await seek(host, time);
    await host.screenshot({ path: `${SHOTS}118-twelve-flip-${String(time).padStart(3, '0')}.png` });
  }
  await seek(host, 700);
  await press(host, '成功');
  await host.locator('.mark-ok').waitFor();
  for (const [width, height] of SIZES.slice(1)) {
    await host.setViewportSize({ width, height });
    await host.waitForTimeout(200);
    await host.screenshot({ path: `${SHOTS}119-twelve-success-${width}.png`, fullPage: true });
  }
});
