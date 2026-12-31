// database.rules.json をエミュレータ上で直接たたく
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectDatabaseEmulator, get, getDatabase, goOffline, ref, serverTimestamp, set, update } from 'firebase/database';

const apps = [];
function client(uid) {
  const app = initializeApp({ projectId: 'demo-icchi', databaseURL: 'https://demo-icchi-default-rtdb.firebaseio.com' }, uid ?? 'nobody');
  const db = getDatabase(app);
  connectDatabaseEmulator(db, '127.0.0.1', 9000, uid ? { mockUserToken: { sub: uid } } : {});
  apps.push(app);
  return {
    set: (path, value) => set(ref(db, path), value),
    get: async (path) => (await get(ref(db, path))).val(),
    update: (values) => update(ref(db), values),
    db,
  };
}
const denied = (promise) => assert.rejects(promise, /permission.denied/i);

const host = client('host');
const guest = client('guest');
const other = client('other');
const nobody = client();
const room = 'rooms/RULES2';
const player = (name, online = true) => ({ name, joinedAt: 1, online });
const round = (n, phase = 'answer', extra) => ({ n, topicId: `t${n}`, text: 'お題', source: 'food', phase, ...extra });
const answer = (uid, n, text) => ({ [`${room}/answers/${n}/${uid}`]: text, [`${room}/submitted/${n}/${uid}`]: true });

before(async () => {
  await host.set(`${room}/meta`, { hostUid: 'host', createdAt: 1, groups: { food: true } });
  await host.set(`${room}/players/host`, player('ホスト'));
  await guest.set(`${room}/players/guest`, player('けん'));
});
after(async () => {
  for (const app of apps) {
    goOffline(getDatabase(app));
    await deleteApp(app);
  }
});

test('一覧と、未ログインの読み書きは拒否', async () => {
  await denied(guest.get('rooms'));
  await denied(guest.get('decks'));
  await denied(guest.get(room));
  await denied(nobody.get(`${room}/meta`));
  await denied(guest.set('elsewhere', 1));
});

test('他人の部屋は上書きできず、参加者は meta・round・stats・used・history を書けない', async () => {
  await denied(guest.set(`${room}/meta`, { hostUid: 'guest', createdAt: 1 }));
  await denied(guest.set(`${room}/meta/groups/food`, null));
  await denied(guest.set(`${room}/round`, round(1)));
  await denied(guest.set(`${room}/stats`, { success: 9, fail: 0, streak: 9, best: 9 }));
  await denied(guest.set(`${room}/used/t1`, true));
  await denied(guest.set(`${room}/history/1`, { text: 'x', result: 'success' }));
});

test('players は本人だけが書け、消せるのは本人とホスト', async () => {
  await denied(guest.set(`${room}/players/host/online`, false));
  await denied(guest.set(`${room}/players/host`, null));
  await denied(host.set(`${room}/players/guest/name`, '改名'));
  await denied(guest.set(`${room}/players/guest/name`, 'あ'.repeat(13)));
  await denied(guest.set(`${room}/players/guest/name`, ''));
  await other.set(`${room}/players/other`, player('一時'));
  await host.set(`${room}/players/other`, null);
  // 外されたあとに切断時の書き込みが届いても、半端な参加者は残らない
  await denied(other.set(`${room}/players/other/online`, false));
});

test('回答は、始まったあとの今のお題に、参加者本人だけが書ける', async () => {
  await denied(guest.update(answer('guest', 1, '早い')));
  await host.update({ [`${room}/round`]: round(1), [`${room}/used/t1`]: true });
  await denied(guest.update(answer('host', 1, 'なりすまし')));
  await denied(guest.update(answer('guest', 2, '先回り')));
  await denied(guest.update(answer('guest', 1, 'あ'.repeat(41))));
  await denied(guest.set(`${room}/submitted/1/guest`, true));
  await denied(other.update(answer('other', 1, '部外者')));
  await guest.update(answer('guest', 1, 'ディズニー'));
  await guest.update(answer('guest', 1, 'USJ'));
});

test('提出の印には、値を変えずに時刻を持たせられる。書き直しでは印に触らなくてよい', async () => {
  const path = 'rooms/ORDER2';
  await host.set(`${path}/meta`, { hostUid: 'host', createdAt: 1 });
  for (const [by, uid] of [[host, 'host'], [guest, 'guest']]) await by.set(`${path}/players/${uid}`, player(uid));
  await host.set(`${path}/round`, round(1));
  const stamp = { '.value': true, '.priority': serverTimestamp() };
  await host.update({ [`${path}/answers/1/host`]: 'A', [`${path}/submitted/1/host`]: stamp });
  const read = async () => (await get(ref(guest.db, `${path}/submitted/1/host`))).exportVal();
  const first = await read();
  assert.equal(first['.value'], true);
  assert.ok(Math.abs(first['.priority'] - Date.now()) < 60000);
  await host.set(`${path}/answers/1/host`, 'B');
  assert.deepEqual(await read(), first);
  await denied(guest.set(`${path}/answers/1/guest`, 'C')); // 初めての時は、印と一緒でなければ書けない
  await denied(guest.update({ [`${path}/answers/1/guest`]: 'C', [`${path}/submitted/1/guest`]: Date.now() }));
});

test('公開前の回答は、本人以外は読めない', async () => {
  assert.equal(await guest.get(`${room}/answers/1/guest`), 'USJ');
  assert.deepEqual(Object.keys(await host.get(`${room}/submitted`)), ['1']);
  await denied(host.get(`${room}/answers/1/guest`));
  await denied(host.get(`${room}/answers/1`));
  await denied(host.get(`${room}/answers`));
  // 判定済みに見せかけて読む抜け道もふさぐ
  await denied(host.set(`${room}/history/1`, { text: 'お題', result: 'success' }));
  await denied(host.update({ [`${room}/round/phase`]: 'judged', [`${room}/round/result`]: 'success' }));
  await denied(host.set(`${room}/round`, null));
});

test('公開後は全員が読め、書き直しも回答中への巻き戻しもできない', async () => {
  await host.set(`${room}/round/phase`, 'reveal');
  assert.deepEqual(await host.get(`${room}/answers/1`), { guest: 'USJ' });
  await denied(guest.update(answer('guest', 1, '後出し')));
  await denied(host.set(`${room}/round/phase`, 'answer'));
  await host.update({
    [`${room}/round/phase`]: 'judged',
    [`${room}/round/result`]: 'success',
    [`${room}/history/1`]: { text: 'お題', result: 'success' },
    [`${room}/stats`]: { success: 1, fail: 0, streak: 1, best: 1 },
  });
  await denied(host.set(`${room}/round`, round(3)));
  await host.set(`${room}/round`, round(2));
  assert.deepEqual(await guest.get(`${room}/answers/1`), { guest: 'USJ' });
});

test('判定せずに変えたお題の回答は、読めないまま', async () => {
  await guest.update(answer('guest', 2, 'ひみつ'));
  await host.set(`${room}/round`, round(3));
  await denied(host.get(`${room}/answers/2`));
  await denied(host.set(`${room}/round`, round(2, 'reveal')));
});

test('ホストの引き継ぎは、ホストが切断中で、参加者が自分に変える時だけ', async () => {
  await denied(guest.set(`${room}/meta/hostUid`, 'guest'));
  await host.set(`${room}/players/host/online`, false);
  await denied(other.set(`${room}/meta/hostUid`, 'other'));
  await denied(guest.set(`${room}/meta/hostUid`, 'other'));
  await guest.set(`${room}/meta/hostUid`, 'guest');
  await denied(host.set(`${room}/round/phase`, 'reveal'));
  await guest.set(`${room}/round/phase`, 'reveal');
});

test('手書きの回答も、公開まで本人以外は読めず、形と長さが守られる', async () => {
  const path = 'rooms/RULES5';
  const send = (value, uid = 'guest', by = guest) =>
    by.update({ [`${path}/answers/1/${uid}`]: value, [`${path}/submitted/1/${uid}`]: true });
  await host.set(`${path}/meta`, { hostUid: 'host', createdAt: 1 });
  await host.set(`${path}/players/host`, player('ホスト'));
  await guest.set(`${path}/players/guest`, player('けん'));
  await host.set(`${path}/round`, round(1));

  const LINE = '5zz2s0-0060200000-zzzzz';
  const ink = (length) => `5zz5zz-${'0'.repeat(length - 7)}`;
  const broken = [
    { ink: ink(20001) }, { ink: '' }, { ink: '5zz5zz' }, { ink: '5zz5zz-0000' }, { ink: '-00000-00000' }, { ink: 1234 }, { ink: true },
    { ink: '5zz5zz-00000<b>' }, { ink: '5zz5zz-00000 00000' }, { ink: '5ZZ5ZZ-00000' }, { ink: { ink: LINE } },
    { ink: LINE, more: 1 }, { line: LINE }, 1234, true,
  ];
  for (const value of broken) await denied(send(value));
  await denied(send({ ink: LINE }, 'host', guest));
  await denied(guest.set(`${path}/answers/1/guest/ink`, LINE));

  await send('文字');
  await send({ ink: ink(20000) });
  await send({ ink: LINE });
  await denied(host.get(`${path}/answers/1/guest`));
  await denied(host.get(`${path}/answers/1/guest/ink`));
  await denied(host.get(`${path}/answers/1`));
  assert.deepEqual(await guest.get(`${path}/answers/1/guest`), { ink: LINE });

  await host.set(`${path}/round/phase`, 'reveal');
  assert.deepEqual(await host.get(`${path}/answers/1`), { guest: { ink: LINE } });
  await denied(send({ ink: LINE }));
  await denied(guest.set(`${path}/answers/1/guest/ink`, LINE));
});

test('まだ名前を入れていないホストからは引き継げない', async () => {
  const fresh = 'rooms/RULES3';
  await host.set(`${fresh}/meta`, { hostUid: 'host', createdAt: 1 });
  await guest.set(`${fresh}/players/guest`, player('けん'));
  await denied(guest.set(`${fresh}/meta/hostUid`, 'guest'));
  await host.set(`${fresh}/players/host`, player('ホスト', false));
  await guest.set(`${fresh}/meta/hostUid`, 'guest');
});

test('used と groups には印の集まりだけが入り、空にはできる', async () => {
  const flags = 'rooms/RULES4';
  await host.set(`${flags}/meta`, { hostUid: 'host', createdAt: 1, groups: { food: true } });
  for (const path of [`${flags}/used`, `${flags}/meta/groups`]) {
    await denied(host.set(path, '文字列'));
    await denied(host.set(path, 1));
    await denied(host.set(path, true));
    await host.set(path, { a: true, b: true });
    await host.set(`${path}/a`, null);
    await host.set(`${path}/b`, null);
    await host.set(path, { a: true });
    await host.set(path, null);
  }
});

test('クリアの回数と状態はホストだけが変えられ、回数は1〜50の整数だけ', async () => {
  const path = 'rooms/RULES6';
  await host.set(`${path}/meta`, { hostUid: 'host', createdAt: 1 });
  await host.set(`${path}/players/host`, player('ホスト'));
  await guest.set(`${path}/players/guest`, player('けん'));
  for (const goal of [0, 51, -1, 2.5, '3', true, { a: 1 }]) await denied(host.set(`${path}/meta/goal`, goal));
  for (const goal of [1, 50, null, 3]) await host.set(`${path}/meta/goal`, goal);
  await denied(guest.set(`${path}/meta/goal`, 5));
  await denied(guest.set(`${path}/meta/goal`, null));

  // 始まる前や回答中に、クリアやロビーにはできない
  await denied(host.set(`${path}/round`, round(1, 'lobby')));
  await denied(host.set(`${path}/round`, round(1, 'answer', { clear: true })));
  await host.set(`${path}/round`, round(1));
  await denied(host.set(`${path}/round/phase`, 'lobby'));
  await host.set(`${path}/round/phase`, 'reveal');
  await denied(host.set(`${path}/round/phase`, 'lobby'));
  await denied(host.set(`${path}/round/clear`, true));
  const judged = (result, clear) => ({
    [`${path}/round/phase`]: 'judged',
    [`${path}/round/result`]: result,
    [`${path}/round/clear`]: clear,
    [`${path}/history/1`]: { text: 'お題', result },
    [`${path}/stats`]: { success: 1, fail: 0, streak: 1, best: 1 },
  });
  await denied(host.update(judged('fail', true)));
  await denied(host.update(judged('success', 'yes')));
  await denied(guest.update(judged('success', true)));
  await host.update(judged('success', true));
  await denied(guest.set(`${path}/round/clear`, null));

  // もう一度遊ぶ
  const restart = {
    [`${path}/round/phase`]: 'lobby',
    [`${path}/round/result`]: null,
    [`${path}/round/clear`]: null,
    [`${path}/history/1`]: null,
    [`${path}/stats`]: null,
  };
  await denied(guest.update(restart));
  await denied(host.set(`${path}/round/phase`, 'lobby')); // 結果を残したまま戻ることはできない
  await host.update(restart);
  for (const phase of ['answer', 'reveal']) await denied(host.set(`${path}/round/phase`, phase));
  await denied(host.update(judged('success', true)));
  await denied(host.set(`${path}/round`, round(1)));
  await denied(host.set(`${path}/round`, null));
  await host.set(`${path}/round`, round(2));
});

test('お題帳は ID を知っていれば読み書きでき、形と長さが守られる', async () => {
  const deck = `decks/${'a1'.repeat(32)}`;
  await denied(guest.set(`${deck}/topics/a`, { text: '先に', at: 1 }));
  await denied(guest.set('decks/plain-passphrase/meta', { name: 'だめ', createdAt: 1 }));
  await guest.set(`${deck}/meta`, { name: '身内', createdAt: 1 });
  await guest.set(`${deck}/topics/a`, { text: 'あ'.repeat(80), by: 'けん', at: 1 });
  await denied(guest.set(`${deck}/topics/b`, { text: 'あ'.repeat(81), at: 1 }));
  await denied(guest.set(`${deck}/topics/b`, { text: '', at: 1 }));
  assert.equal((await other.get(deck)).meta.name, '身内');
  await other.set(`${deck}/topics/a`, null);
  await denied(nobody.get(deck));
});
