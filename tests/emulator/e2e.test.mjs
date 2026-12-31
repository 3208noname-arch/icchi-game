import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startServer } from '../server.mjs';
import {
  answer, answerClosed, answersOf, collectErrors, join, judge, launch, openAnswer, openPanel, press, see, seeMine, shoot, topicOf, writeText,
} from '../browser.mjs';
import { DISNEY, draw, linesOf } from '../ink-sample.mjs';
import { heard, listen, LOUD, playWithSounds } from '../sounds.mjs';

let browser;
let server;
const errors = [];
const contexts = [];

before(async () => {
  server = await startServer({ sampleTopics: true });
  browser = await launch(LOUD);
});
after(async () => {
  await browser?.close();
  server?.close();
});

// 1つのコンテキストが1台の端末にあたる
async function device() {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, acceptDownloads: true });
  contexts.push(context);
  const page = await context.newPage();
  collectErrors(page, errors);
  page.on('dialog', (dialog) => dialog.accept());
  return page;
}
const top = () => `${server.url}?emulator=1`;

async function openRoom(name) {
  const page = await device();
  await page.goto(top());
  await press(page, '部屋を作る');
  await page.getByLabel('あなたの名前').fill(name);
  await press(page, '部屋に入る');
  await page.getByRole('button', { name: '始める' }).waitFor();
  return { page, url: page.url(), roomId: new URL(page.url()).searchParams.get('room') };
}

// 画面と同じ接続を使い、SDK で直接読み書きする。拒否されたら 'PERMISSION_DENIED' を返す
const direct = (page, action, path, value) =>
  page.evaluate(async ([action, path, value]) => {
    const sdk = 'https://www.gstatic.com/firebasejs/13.5.1';
    const { getApp } = await import(`${sdk}/firebase-app.js`);
    const { getAuth } = await import(`${sdk}/firebase-auth.js`);
    const D = await import(`${sdk}/firebase-database.js`);
    if (action === 'uid') return getAuth(getApp()).currentUser.uid;
    const target = D.ref(D.getDatabase(getApp()), path);
    try {
      if (action === 'get') return (await D.get(target)).val();
      await D.set(target, value);
      return 'ok';
    } catch (error) {
      if (/permission.denied/i.test(String(error.code ?? error.message))) return 'PERMISSION_DENIED';
      throw error;
    }
  }, [action, path, value]);

test('3人で参加→回答→公開→判定→次のお題。再読み込み、引き継ぎ、やり直しも通る', { timeout: 240000 }, async () => {
  const first = await device();
  await first.goto(top());
  await see(first, '部屋を作る');
  await shoot(first, '01-home');

  const { page: host, url, roomId } = await openRoom('ホスト');
  assert.match(roomId, /^[A-HJKMNP-Z2-9]{6}$/);
  const ken = await device();
  const miho = await device();
  await ken.goto(url);
  await ken.getByLabel('あなたの名前').waitFor();
  await shoot(ken, '02-join');
  await join(ken, url, 'けん');
  await join(miho, url, 'みほ');
  for (const page of [host, ken, miho]) await see(page, '参加者（3人）');
  assert.equal(await ken.getByRole('button', { name: '始める' }).count(), 0);
  await shoot(host, '03-lobby-host');
  await shoot(ken, '04-lobby-guest');

  const path = `rooms/${roomId}`;
  const [hostUid, kenUid] = await Promise.all([host, ken].map((page) => direct(page, 'uid')));

  await press(host, '始める');
  for (const page of [ken, miho]) await page.locator('.topic').waitFor();
  const firstTopic = await topicOf(host);
  assert.equal(await topicOf(ken), firstTopic);
  await shoot(ken, '05-topic-guest');
  await shoot(host, '05-topic-host');

  await answer(host, 'ディズニー');
  await answer(ken, 'まちがい');
  await answer(ken, 'USJ');
  await see(host, '3人中2人が提出しました');
  await shoot(host, '06-submitted-host');
  await shoot(ken, '06-submitted-guest');
  // 1行を押すと、だれがまだかが分かる
  await host.locator('.who summary').click();
  assert.deepEqual(await host.locator('.who li').allInnerTexts().then((rows) => rows.map((row) => row.split(/\s+/).join(' '))),
    ['ホスト 提出済み', 'けん 提出済み', 'みほ 記入中']);
  await shoot(host, '06-who');

  // 公開前は中身が見えない。ホストの SDK からの直接読み取りも拒否
  assert.ok(!(await host.content()).includes('USJ'));
  assert.equal(await direct(host, 'get', `${path}/answers/1/${kenUid}`), 'PERMISSION_DENIED');
  assert.equal(await direct(host, 'get', `${path}/answers/1`), 'PERMISSION_DENIED');
  assert.equal(await direct(miho, 'get', `${path}/answers/1`), 'PERMISSION_DENIED');
  // 参加者は round / stats を書けず、オンラインのホストは乗っ取れない
  assert.equal(await direct(ken, 'set', `${path}/round/phase`, 'reveal'), 'PERMISSION_DENIED');
  assert.equal(await direct(ken, 'set', `${path}/stats`, { success: 9, fail: 0, streak: 9, best: 9 }), 'PERMISSION_DENIED');
  assert.equal(await direct(ken, 'set', `${path}/meta/hostUid`, kenUid), 'PERMISSION_DENIED');
  assert.equal(await ken.getByRole('button', { name: 'ホストを引き継ぐ' }).count(), 0);

  // 回答中の再読み込み
  await ken.reload();
  await seeMine(ken, 'USJ');
  assert.equal(await topicOf(ken), firstTopic);
  await openAnswer(ken);
  assert.equal(await ken.getByLabel('あなたの回答').inputValue(), 'USJ');
  await press(ken, 'お題を見る');

  await press(host, '回答を公開する');
  const expected = { ホスト: 'ディズニー', けん: 'USJ', みほ: '無回答' };
  for (const page of [host, ken, miho]) {
    await page.locator('.boards.is-open').waitFor();
    assert.deepEqual(await answersOf(page), expected);
  }
  await shoot(host, '07-reveal-host');
  await shoot(ken, '08-reveal-guest');

  await press(host, '成功');
  for (const page of [host, ken, miho]) await page.locator('.mark-ok').waitFor();
  await see(ken, '100%（1問中1問）');
  await shoot(host, '09-judged-success');

  // 押し間違いの取り消し
  await press(host, '判定をやり直す');
  await press(host, '失敗');
  for (const page of [host, ken, miho]) await page.locator('.mark-ng').waitFor();
  assert.deepEqual(await direct(host, 'get', `${path}/stats`), { success: 0, fail: 1, streak: 0, best: 0 });
  await shoot(ken, '10-judged-fail');
  await press(host, '判定をやり直す');
  await press(host, '成功');
  await ken.locator('.mark-ok').waitFor();
  assert.deepEqual(await direct(host, 'get', `${path}/stats`), { success: 1, fail: 0, streak: 1, best: 1 });

  // 判定後の再読み込み
  await miho.reload();
  await miho.locator('.mark-ok').waitFor();
  assert.deepEqual(await answersOf(miho), expected);

  // 二度押ししても、同じ場所に出る「回答を公開する」までは押されない
  await host.getByRole('button', { name: '次のお題へ' }).dblclick();
  await see(ken, '3人中0人が提出しました');
  assert.equal(await direct(host, 'get', `${path}/round/phase`), 'answer');
  const secondTopic = await topicOf(ken);
  assert.notEqual(secondTopic, firstTopic);
  await openPanel(ken, '出たお題と結果');
  await see(ken, firstTopic);
  await shoot(ken, '17-menu');
  await press(ken, '閉じる');

  // ホストが切れると引き継げる
  const hostContext = host.context();
  await host.close();
  await ken.getByRole('button', { name: 'ホストを引き継ぐ' }).waitFor({ timeout: 15000 });
  await shoot(ken, '11-takeover');
  await press(ken, 'ホストを引き継ぐ');
  await ken.getByRole('button', { name: '回答を公開する' }).waitFor();
  await answer(ken, '京都');
  await press(ken, '回答を公開する');
  await press(ken, '失敗');
  await miho.locator('.mark-ng').waitFor();
  assert.deepEqual(await direct(ken, 'get', `${path}/stats`), { success: 1, fail: 1, streak: 0, best: 1 });

  // 前のホストは参加者として同じ画面に戻る
  const returned = await hostContext.newPage();
  collectErrors(returned, errors);
  await returned.goto(url);
  await returned.locator('.mark-ng').waitFor();
  assert.equal(await direct(returned, 'uid'), hostUid);
  assert.equal(await returned.getByRole('button', { name: '次のお題へ' }).count(), 0);
  assert.equal(await topicOf(returned), secondTopic);
  assert.equal(await direct(returned, 'set', `${path}/meta/hostUid`, hostUid), 'PERMISSION_DENIED');
});

test('お題帳は、部屋を離れて別の端末から合言葉で開いても残っている', { timeout: 120000 }, async () => {
  const pass = `身内の合言葉${Date.now()}`;
  const { page: host, url } = await openRoom('ホスト');
  const ken = await device();
  await join(ken, url, 'けん');

  await host.getByLabel('合言葉').fill('みじか');
  await press(host, 'お題帳を開く');
  await see(host, '合言葉が短すぎます');
  await host.getByLabel('合言葉').fill(pass);
  await press(host, 'お題帳を開く');
  await host.getByLabel('お題帳の名前').fill('いつもの');
  await press(host, 'お題帳を作る');
  await see(host, '今は「いつもの」を使っています');

  // ホスト以外の参加者も部屋の中から追加できる
  await openPanel(ken, 'お題を追加');
  await ken.getByLabel('追加するお題').fill('じいちゃんの口ぐせといえば？\n<b>太字</b>といえば？\nじいちゃんの口ぐせといえば?');
  await press(ken, 'お題を追加する');
  await see(ken, '2個追加しました。1個は重複していたので飛ばしました。');
  await openPanel(host, 'お題を追加');
  await see(host, '今は2個あります');
  await shoot(host, '12-lobby-deck');

  // お題帳だけを選ぶと、お題帳からだけ出る
  await press(host, 'すべて外す');
  await see(host, '合わせて0個です');
  await press(host, '始める');
  await see(host, '選ばれている種類に、お題がありません');
  await host.getByLabel('お題帳「いつもの」').check();
  await see(host, '合わせて2個です');
  await press(host, 'お題を出す');
  await host.locator('.topic').waitFor();
  assert.match(await topicOf(host), /^(じいちゃんの口ぐせ|<b>太字<\/b>)といえば？$/);
  assert.equal(await host.locator('.topic b').count(), 0);

  for (const page of [host, ken]) {
    await press(page, 'メニュー');
    await press(page, '部屋を出る');
  }
  await see(ken, '部屋を作る');

  const other = await device();
  await other.goto(top());
  await press(other, 'お題帳を開く');
  await other.getByLabel('合言葉').waitFor();
  await shoot(other, '13-deck-open');
  await other.getByLabel('合言葉').fill(`  ${pass} `);
  await press(other, 'お題帳を開く');
  await other.getByRole('heading', { name: 'いつもの' }).waitFor();
  await see(other, '2個のお題が入っています');
  await see(other, '<b>太字</b>といえば？');
  await shoot(other, '14-deck');

  const saveAs = async (name) => {
    const [file] = await Promise.all([other.waitForEvent('download'), press(other, name)]);
    return [file.suggestedFilename(), await readFile(await file.path(), 'utf8')];
  };
  const [textName, text] = await saveAs('テキストで書き出す');
  assert.equal(textName, 'いつもの.txt');
  assert.equal(text.split('\n').length, 2);
  assert.equal(JSON.parse((await saveAs('JSON で書き出す'))[1]).topics[0].by, 'けん');

  await press(other, '「<b>太字</b>といえば？」を削除');
  await see(other, '1個のお題が入っています');

  // 次に来た時は1回で開ける
  await other.goto(top());
  await press(other, 'お題帳を開く');
  await press(other, 'いつもの');
  await see(other, 'じいちゃんの口ぐせといえば？');
});

test('使ったお題は出ず、種類の選択が効き、使い切ると出し直せる', { timeout: 120000 }, async () => {
  const { page: host } = await openRoom('ひとり');
  await press(host, 'すべて外す');
  await host.getByLabel('食べ物').check();
  await host.getByLabel('場所').check();
  await see(host, '合わせて4個です');
  await press(host, '始める');

  const seen = [];
  for (let i = 0; i < 4; i += 1) {
    await host.waitForFunction((last) => {
      const now = document.querySelector('.topic')?.textContent;
      return now && now !== last;
    }, seen.at(-1));
    seen.push(await topicOf(host));
    await press(host, 'お題を変える');
  }
  assert.deepEqual([...seen].sort(), ['おにぎりの具といえば？', 'テーマパークといえば？', '修学旅行の行き先といえば？', '鍋といえば？'].sort());

  await see(host, 'すべて出し終えました');
  // お題を変えられなくても、今のお題はそのまま続けられる
  await host.getByRole('button', { name: '回答を公開する' }).waitFor();
  await shoot(host, '15-exhausted');
  // 種類を足せば続けられる
  await openPanel(host, 'お題の種類');
  await host.getByLabel('年代').check();
  await press(host, '閉じる');
  await press(host, '増やした種類で続ける');
  await see(host, '元タレントの政治家といえば？');
  await press(host, 'お題を変える');
  await press(host, '最初から出し直す');
  await host.getByRole('button', { name: '回答を公開する' }).waitFor();
});

test('存在しない部屋と、外された参加者', { timeout: 60000 }, async () => {
  const lost = await device();
  await lost.goto(`${top()}&room=ZZZZZZ`);
  await see(lost, '部屋が見つかりませんでした');
  await shoot(lost, '16-missing');

  const { page: host, url } = await openRoom('ホスト');
  const ken = await device();
  await join(ken, url, 'けん');
  await press(host, 'けんさんを部屋から外す');
  await see(ken, '名前を入れて部屋に入る');
  await see(host, '参加者（1人）');
  await press(ken, '部屋に入る');
  await see(host, '参加者（2人）');
});

// ブラウザから DB への通信だけを止めておけるようにする。届く側は止めない
async function holdable(page) {
  let send;
  let held = null;
  await page.routeWebSocket(/127\.0\.0\.1:9000/, (socket) => {
    const upstream = socket.connectToServer();
    send = (message) => upstream.send(message);
    socket.onMessage((message) => (held ? held.push(message) : send(message)));
  });
  return {
    hold: () => void (held = []),
    release() {
      const messages = held;
      held = null;
      messages.forEach((message) => send(message));
    },
  };
}

test('回答は受理されてから「提出しました」になり、間に合わなければ知らせる', { timeout: 60000 }, async () => {
  const { page: host, url } = await openRoom('ホスト');
  const ken = await device();
  const wire = await holdable(ken);
  await join(ken, url, 'けん');
  await press(host, '始める');
  await openAnswer(ken);
  await writeText(ken, 'ひとつめ');

  wire.hold();
  await press(ken, '提出する');
  await see(ken, '送信中です');
  await ken.waitForTimeout(300);
  assert.equal(await ken.locator('.mine').isVisible(), false);
  assert.equal(await ken.getByText('提出済み').count(), 0);
  assert.equal(await ken.locator('.who summary').textContent(), '2人中0人が提出しました');
  assert.equal(await ken.locator('.answer-screen').isVisible(), true);
  wire.release();
  await answerClosed(ken);
  await seeMine(ken, 'ひとつめ');
  await see(ken, '2人中1人が提出しました');

  // 書き直しが公開に間に合わなかった時は、回答欄が消えたあとでも知らせる
  await openAnswer(ken);
  await writeText(ken, 'ふたつめ');
  wire.hold();
  await press(ken, '提出する');
  await see(ken, '送信中です');
  assert.equal(await ken.locator('.mine .board-answer').textContent(), 'ひとつめ');
  await press(host, '回答を公開する');
  await ken.getByLabel('あなたの回答').waitFor({ state: 'detached' });
  wire.release();
  await see(ken, '回答は届きませんでした');
  await ken.waitForFunction(() => document.querySelector('.is-open')?.textContent.includes('ひとつめ'));
  assert.equal((await answersOf(ken)).けん, 'ひとつめ');
});

test('引き継ぎは、名前を入れる前のホストには出ず、部屋を出たホストには出る', { timeout: 60000 }, async () => {
  const host = await device();
  await host.goto(top());
  await press(host, '部屋を作る');
  await host.getByLabel('あなたの名前').waitFor();
  const url = host.url();
  const ken = await device();
  await join(ken, url, 'けん');
  await ken.waitForTimeout(4000);
  assert.equal(await ken.getByRole('button', { name: 'ホストを引き継ぐ' }).count(), 0);

  await join(host, url, 'ホスト');
  await press(host, '部屋を出る');
  await see(host, '部屋を作る');
  await press(ken, 'ホストを引き継ぐ');
  await ken.getByRole('button', { name: '始める' }).waitFor();
});

test('手書きと文字が混ざった3人の回答が、公開と判定まで通る', { timeout: 120000 }, async () => {
  const { page: host, url, roomId } = await openRoom('ホスト');
  const ken = await device();
  const miho = await device();
  await join(ken, url, 'けん');
  await join(miho, url, 'みほ');
  await press(host, '始める');
  await answer(host, 'ディズニー');
  await answer(miho, 'USJ');

  // 手書きが既定。切り替えても、どちらの書きかけも消えない
  const pad = ken.locator('.pad');
  await openAnswer(ken);
  await shoot(ken, '40-answer-empty');
  await press(ken, '提出する');
  await see(ken, '回答が空です。白い画面に書いてから提出してください。');
  await draw(ken, DISNEY.slice(0, 8));
  await writeText(ken, 'ふじきゅう');
  await shoot(ken, '41-answer-text');
  await press(ken, '手書きで書く');
  assert.equal((await linesOf(pad)).length, 8);
  await press(ken, '文字で入力');
  assert.equal(await ken.getByLabel('あなたの回答').inputValue(), 'ふじきゅう');
  await press(ken, '提出する');
  await seeMine(ken, 'ふじきゅう');

  // 文字で出したあと、手書きで出し直す。最後に出した方だけが残る
  await openAnswer(ken);
  await press(ken, '手書きで書く');
  await draw(ken, DISNEY.slice(8));
  await shoot(ken, '42-answer-ink');
  await press(ken, '提出する');
  const mine = ken.getByRole('img', { name: 'あなたの手書きの回答' });
  await mine.waitFor();
  await see(host, '3人中3人が提出しました');
  const lines = await linesOf(ken.locator('.mine'));
  assert.equal(lines.length, DISNEY.length);
  await shoot(ken, '43-ink-submitted');

  const kenUid = await direct(ken, 'uid');
  const path = `rooms/${roomId}/answers/1`;
  for (const target of [path, `${path}/${kenUid}`, `${path}/${kenUid}/ink`]) {
    assert.equal(await direct(host, 'get', target), 'PERMISSION_DENIED');
  }

  // 再読み込みで線が戻り、続きから書き直せる
  await ken.reload();
  await mine.waitFor();
  assert.deepEqual(await linesOf(ken.locator('.mine')), lines);
  await openAnswer(ken);
  assert.deepEqual(await linesOf(pad), lines);
  await draw(ken, [[[100, 600], [900, 600]]]);
  await press(ken, '1つ戻す');
  assert.deepEqual(await linesOf(pad), lines);
  await draw(ken, [[[60, 580], [940, 570]]]);
  await press(ken, '提出する');
  await answerClosed(ken);
  const rewritten = await linesOf(ken.locator('.mine'));
  assert.equal(rewritten.length, lines.length + 1);

  await press(host, '回答を公開する');
  for (const page of [host, ken, miho]) {
    await page.locator('.is-open').getByRole('img', { name: 'けんさんの手書きの回答' }).waitFor();
    assert.deepEqual(await linesOf(page.locator('.board-front')), rewritten);
    assert.deepEqual(await answersOf(page), { ホスト: 'ディズニー', けん: '', みほ: 'USJ' });
  }
  await shoot(host, '44-ink-reveal');
  await press(host, '成功');
  await miho.locator('.mark-ok').waitFor();
  await shoot(miho, '45-ink-judged');
  await miho.reload();
  await miho.getByRole('img', { name: 'けんさんの手書きの回答' }).waitFor();

  // 途中から入った人にも見える
  const late = await device();
  await join(late, url, 'おそい');
  await late.getByRole('img', { name: 'けんさんの手書きの回答' }).waitFor();

  // 次のお題では、文字で出した人も手書きから始まり、板は空に戻る
  await press(host, '次のお題へ');
  await openAnswer(miho);
  assert.equal(await miho.locator('.pad').isVisible(), true);
  await openAnswer(ken);
  assert.deepEqual(await linesOf(pad), []);

  // 「全部消す」と、壊れた手書き
  await draw(ken, DISNEY.slice(0, 2));
  await press(ken, '全部消す');
  assert.deepEqual(await linesOf(pad), []);
  await draw(ken, DISNEY.slice(0, 2));
  await press(ken, '提出する');
  await mine.waitFor();
  assert.equal(await direct(ken, 'set', `rooms/${roomId}/answers/2/${kenUid}`, { ink: '001001-zzzzz' }), 'ok');
  await press(host, '回答を公開する');
  await see(host, '表示できません');
});

test('お題の画面に戻っても書きかけが残り、公開とお題変更では画面が閉じる', { timeout: 60000 }, async () => {
  const { page: host, url } = await openRoom('ホスト');
  const ken = await device();
  await join(ken, url, 'けん');
  await press(host, '始める');
  const pad = ken.locator('.pad');
  const topic = await topicOf(ken);

  // 「お題を見る」、上のお題、端末の「戻る」、Esc のどれで戻っても部屋に居たまま、線が残る
  await openAnswer(ken);
  await draw(ken, DISNEY.slice(0, 3));
  const lines = await linesOf(pad);
  const ways = [
    () => press(ken, 'お題を見る'),
    () => ken.locator('.answer-topic').click(),
    () => ken.goBack(),
    () => ken.keyboard.press('Escape'),
  ];
  for (const goBack of ways) {
    await goBack();
    await answerClosed(ken);
    assert.equal(ken.url(), url);
    assert.equal(await topicOf(ken), topic);
    await openAnswer(ken);
    assert.deepEqual(await linesOf(pad), lines);
  }

  await press(host, 'お題を変える');
  await see(ken, 'お題が変わったので、回答の画面を閉じました。');
  await answerClosed(ken);
  assert.notEqual(await topicOf(ken), topic);
  await shoot(ken, '46-topic-changed');
  await openAnswer(ken);
  assert.deepEqual(await linesOf(pad), []);

  await press(host, '回答を公開する');
  await see(ken, '回答が公開されたので、回答の画面を閉じました。');
  await ken.locator('.boards.is-open').waitFor();

  // メニューも「戻る」で閉じ、もう一度の「戻る」で部屋から出る
  await press(ken, 'メニュー');
  await ken.goBack();
  await ken.locator('.menu').waitFor({ state: 'hidden' });
  assert.equal(ken.url(), url);
});

test('決めた回数だけ一致するとクリアになり、やり直しと「もう一度遊ぶ」も全員にそろう', { timeout: 180000 }, async () => {
  const { page: host, url, roomId } = await openRoom('ホスト');
  const [ken, late] = [await device(), await device()];
  for (const page of [host, ken, late]) await listen(page);
  await host.reload();
  await join(ken, url, 'けん');
  const path = `rooms/${roomId}`;
  const everyone = async (selector, text) => {
    for (const page of [host, ken]) await page.locator(selector, { hasText: text }).waitFor();
  };

  // ロビーで決める。参加者には内容だけが見え、直接も変えられない
  await see(ken, 'クリアまでの一致回数：決めない');
  await host.getByRole('radio', { name: '3回', exact: true }).check();
  await see(ken, 'クリアまでの一致回数：3回');
  await see(ken, '合計で3回一致するとクリアです。ホストが変えられます。');
  assert.equal(await ken.getByRole('radio').count(), 0);
  await shoot(host, '100-goal-lobby-host');
  await shoot(ken, '100-goal-lobby-guest');
  assert.equal(await direct(ken, 'set', `${path}/meta/goal`, 5), 'PERMISSION_DENIED');
  for (const goal of [0, 51, 1.5, '3']) assert.equal(await direct(host, 'set', `${path}/meta/goal`, goal), 'PERMISSION_DENIED');

  // 成功、失敗、成功、成功でクリア
  const topics = [];
  const next = async (button) => {
    await press(host, button);
    await host.locator('.topic-big').waitFor();
    topics.push(await topicOf(host));
  };
  await next('始める');
  await everyone('.goal-line', 'あと3回でクリア（3回中0回）');
  await judge(host, '成功');
  await everyone('.goal-line', 'あと2回でクリア（3回中1回）');
  await shoot(host, '102-goal-judged-host');
  await shoot(ken, '102-goal-judged-guest');
  await next('次のお題へ');
  await everyone('.goal-line', 'あと2回でクリア');
  await shoot(host, '101-goal-topic-host');
  await shoot(ken, '101-goal-topic-guest');
  await judge(host, '失敗');
  await everyone('.goal-line', 'あと2回でクリア');
  await next('次のお題へ');
  await judge(host, '成功');
  await everyone('.goal-line', 'あと1回でクリア');
  await next('次のお題へ');
  await press(host, '回答を公開する');
  await ken.locator('.boards.is-open').waitFor();
  for (const page of [host, ken]) await heard(page, [], '').catch(() => {}); // ここまでの音は別のテストで確かめている
  await press(host, '成功');
  await host.locator('.mark-ok').waitFor(); // 先に成功の◯が出る
  assert.equal(await host.getByRole('button', { name: '次のお題へ' }).count(), 0);
  await everyone('.clear-title', 'クリア！');
  for (const page of [host, ken]) {
    await see(page, '3回一致しました。');
    assert.deepEqual(await page.locator('.score div').allInnerTexts().then((all) => all.map((text) => text.split(/\s+/).join(' '))),
      ['かかった問題数 4問', '成功率 75%（4問中3問）', '最高連続 2回']);
    await heard(page, ['success', 'clear'], 'クリア');
  }
  await see(ken, 'ホストが選んでいます。');
  await shoot(host, '103-clear-host');
  await shoot(ken, '103-clear-guest');

  // 再読み込みと途中参加では、すぐ同じ画面が出て、音は鳴らない
  await ken.reload();
  await host.reload();
  await join(late, url, 'おそい');
  for (const page of [host, ken, late]) {
    await page.locator('.clear-title').waitFor();
    await heard(page, [], '開き直し');
  }

  // やり直しで失敗に変えると取り消され、成功に戻すとまたクリアになる
  await press(host, '判定をやり直す');
  await ken.locator('.clear-title').waitFor({ state: 'detached' });
  await press(host, '失敗');
  await everyone('.goal-line', 'あと1回でクリア（3回中2回）');
  await host.waitForTimeout(2200);
  assert.equal(await ken.locator('.clear-title').count(), 0);
  await heard(ken, ['fail'], '失敗に変えた');
  await press(host, '判定をやり直す');
  await press(host, '成功');
  await everyone('.clear-title', 'クリア！');
  await heard(ken, ['success', 'clear'], 'もう一度クリア');

  // ホストが替わっても同じ画面で、選べる
  await host.close();
  await press(ken, 'ホストを引き継ぐ');
  await ken.getByRole('button', { name: 'このまま続ける' }).waitFor();
  await press(ken, 'もう一度遊ぶ');
  for (const page of [ken, late]) {
    await see(page, roomId);
    await see(page, 'クリアまでの一致回数：3回');
    await page.getByRole('button', { name: 'URLをコピー' }).waitFor();
  }
  await shoot(ken, '104-lobby-again');
  assert.equal(await direct(ken, 'get', `${path}/stats`), null);
  assert.equal(await direct(ken, 'get', `${path}/history`), null);

  // 出たお題は出ない。5個のうち残りの1個が出て、成績は0から
  assert.equal(new Set(topics).size, 4);
  await press(ken, '始める');
  await late.locator('.topic-big').waitFor();
  assert.ok(!topics.includes(await topicOf(late)));
  await see(late, 'あと3回でクリア（3回中0回）');
  await late.reload();
  await see(late, 'あと3回でクリア（3回中0回）');
  await judge(ken, '成功');
  await see(late, '100%（1問中1問）');
  await press(ken, '次のお題へ');
  await see(ken, '選んだ種類のお題を、すべて出し終えました。');
});

test('エミュレータでも、出来事ごとに正しい音が1回だけ鳴る', { timeout: 120000 }, async () => {
  const { page: host, url } = await openRoom('ホスト');
  const [ken, late] = [await device(), await device()];
  for (const page of [host, ken, late]) await listen(page);
  await host.reload();
  await join(ken, url, 'けん');
  await playWithSounds({ host, ken, late, url });
});

test('画面で例外が出ていない', () => assert.deepEqual(errors, []));
