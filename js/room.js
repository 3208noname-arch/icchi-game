import { DECK_GROUP, buildPools, computeStats, makeRoomId, pickTopic, sortedHistory } from './logic.js';
import { createPresence, joinedAt } from './presence.js';

export async function createRoom(store, topicGroups) {
  const groups = Object.fromEntries(topicGroups.map((g) => [g.id, true]));
  for (let attempt = 0; ; attempt += 1) {
    const roomId = makeRoomId();
    try {
      await store.set(`rooms/${roomId}/meta`, { hostUid: store.uid, createdAt: store.timestamp, groups });
      return roomId;
    } catch (error) {
      if (attempt === 2) throw error; // コードが他の部屋と重なった時だけ、作り直せば通る
    }
  }
}

// 自分の書き込みは受理前にも手元の値へ反映されるので、受理されるまでは提出済みに数えない
export function hasSubmitted(s, uid) {
  return Boolean(s.submitted?.[uid]) && !(uid === s.uid && s.unconfirmed === s.round?.n);
}

// 提出した人の uid を、出した順に返す。どの端末でも同じ順になる。
// 出したあとで切れた人も、部屋を出た人も、そのお題の間は残す
// 時刻の無い提出（前の版の画面から出したもの）や同じ時刻の時は、参加した順
export function submitOrder(s) {
  const joined = (uid) => joinedAt(s.players[uid]);
  return Object.entries(s.submitted ?? {})
    .filter(([uid]) => hasSubmitted(s, uid))
    .sort(([a, at], [b, bt]) => at - bt || joined(a) - joined(b) || (a < b ? -1 : 1))
    .map(([uid]) => uid);
}

// 'lobby' | 'answer' | 'reveal' | 'judged'。「もう一度遊ぶ」で戻った時は、番号を続けるために round が残っている
export function phaseOf(s) {
  return s.round?.phase ?? 'lobby';
}

// 部屋の状態を1つのオブジェクトにまとめて見張る。
// 値は undefined が「まだ届いていない」、null が「空」。
// submitted は { uid: 提出した時刻 }、present は部屋にいる人の uid の並び。
export function openRoom(store, topicGroups, roomId, onChange) {
  const base = `rooms/${roomId}`;
  const myPath = `${base}/players/${store.uid}`;
  const s = { roomId, uid: store.uid };
  const watching = new Map();
  let queued = false;
  let closed = false;
  let connected = false;
  let connection = 0; // 切れるたびに増える番号
  let armed = false;
  let arming = false;
  const presence = createPresence(store.uid, () => changed());

  function watch(field, path, listen = store.onValue) {
    const current = watching.get(field);
    if (current?.path === path) return;
    current?.stop();
    watching.delete(field);
    s[field] = undefined;
    if (!path) return;
    const entry = { path };
    watching.set(field, entry);
    entry.stop = listen.call(store,
      path,
      (value) => {
        if (watching.get(field) !== entry) return;
        s[field] = value;
        changed();
      },
      (error) => {
        console.warn('読み取れませんでした', path, error);
        // 見張りは拒否されると止まる。次の変化で張り直せるように外しておく
        if (watching.get(field) === entry) watching.delete(field);
      },
    );
  }

  function changed() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (closed) return;
      const { n, phase } = s.round ?? {};
      watch('submitted', n && `${base}/submitted/${n}`, store.onStamps);
      watch('mine', n && `${base}/answers/${n}/${store.uid}`);
      watch('answers', n && phase !== 'answer' && `${base}/answers/${n}`);
      watch('deckTopics', s.meta?.deckId && `decks/${s.meta.deckId}/topics`);
      keepOnline();
      if (s.players !== undefined) s.present = presence.update(s.players ?? {});
      const ready = ['meta', 'players', 'round'].every((field) => s[field] !== undefined);
      if (ready) onChange(s);
    });
  }

  // 参加中は online を true に保つ。別タブを閉じて false になった時もここで戻る
  async function keepOnline() {
    const me = s.players?.[store.uid];
    if (!connected || !me || arming || (armed && me.online)) return;
    arming = true;
    const started = connection;
    try {
      await store.setOnDisconnect(`${myPath}/online`, false);
      if (!closed) {
        await store.update({
          [`${myPath}/online`]: true,
          ...(me.joinedAt < 0 ? { [`${myPath}/joinedAt`]: joinedAt(me) } : {}), // 出たホストが戻った
        });
      }
      armed = started === connection; // 途中で切れていたら、予約はもう使い切られている
    } catch (error) {
      console.warn('接続状態を書けませんでした', error);
    } finally {
      arming = false;
    }
    if (started !== connection) changed(); // つながり直していれば、予約を取り直す
  }

  const stopConnection = store.onConnection((value) => {
    connected = value;
    if (!value) {
      armed = false;
      connection += 1;
    }
    changed();
  });
  for (const field of ['meta', 'players', 'round', 'used', 'stats', 'history']) watch(field, `${base}/${field}`);

  const updateRoom = (values) =>
    store.update(Object.fromEntries(Object.entries(values).map(([path, value]) => [`${base}/${path}`, value])));

  function stop() {
    closed = true;
    stopConnection();
    presence.stop();
    for (const entry of watching.values()) entry.stop();
    watching.clear();
  }

  return {
    join: (name) => store.set(myPath, { name, joinedAt: store.timestamp, online: true }),

    // 画面を離れるだけ。参加者としては残る
    async close() {
      const joined = Boolean(s.players?.[store.uid]);
      stop();
      if (!joined) return;
      await store.cancelOnDisconnect(`${myPath}/online`);
      await store.set(`${myPath}/online`, false);
    },
    async leave() {
      const isHost = s.meta.hostUid === store.uid;
      const me = s.players[store.uid];
      stop();
      await store.cancelOnDisconnect(`${myPath}/online`);
      // ホストは切断中として残す。消すと、残った人が引き継げなくなる
      if (isHost) await store.update({ [`${myPath}/online`]: false, [`${myPath}/joinedAt`]: -joinedAt(me) });
      else await store.remove(myPath);
    },
    removePlayer: (uid) => store.remove(`${base}/players/${uid}`),
    takeOver: () => store.set(`${base}/meta/hostUid`, store.uid),

    setGroups: (groups) => store.set(`${base}/meta/groups`, groups),
    setGroup: (id, on) => store.set(`${base}/meta/groups/${id}`, on || null),
    setGoal: (goal) => store.set(`${base}/meta/goal`, goal), // null は「決めない」
    useDeck: (deck) =>
      updateRoom({ 'meta/deckId': deck.id, 'meta/deckName': deck.name, [`meta/groups/${DECK_GROUP}`]: true }),

    // 'ok' | 'loading' | 'empty'（種類が選ばれていない）| 'exhausted'（使い切った）
    async draw({ reset = false } = {}) {
      const { groups } = s.meta;
      if (s.used === undefined || (groups?.[DECK_GROUP] && s.deckTopics === undefined)) return 'loading';
      const pools = (used) => buildPools(topicGroups, groups, s.deckTopics, used);
      let candidates = pools(reset ? { [s.round?.topicId]: true } : s.used);
      if (reset && !candidates.length) candidates = pools(null); // 今のお題しか候補が無い
      const topic = pickTopic(candidates);
      if (!topic) return pools(null).length ? 'exhausted' : 'empty';
      await updateRoom({
        round: { ...topic, n: (s.round?.n ?? 0) + 1, phase: 'answer' },
        ...(s.round?.clear ? { 'meta/goal': null } : {}), // クリアのあとに続ける時は、終わりを決めない
        ...(reset ? { used: { [topic.topicId]: true } } : { [`used/${topic.topicId}`]: true }),
      });
      return 'ok';
    },
    async answer(n, value) {
      const isFirst = !hasSubmitted(s, store.uid);
      if (isFirst) s.unconfirmed = n;
      try {
        await updateRoom({
          [`answers/${n}/${store.uid}`]: value,
          // 書き直しでは、最初に出した時刻を残す
          ...(isFirst ? { [`submitted/${n}/${store.uid}`]: store.stamped } : {}),
        });
      } finally {
        if (s.unconfirmed === n) s.unconfirmed = undefined;
        changed();
      }
    },
    reveal: () => store.set(`${base}/round/phase`, 'reveal'),
    judge(result) {
      const { n, text } = s.round;
      const stats = computeStats({ ...s.history, [n]: { text, result } });
      const isClear = result === 'success' && Boolean(s.meta.goal) && stats.success >= s.meta.goal;
      return updateRoom({
        'round/phase': 'judged',
        'round/result': result,
        'round/clear': isClear || null,
        [`history/${n}`]: { text, result },
        stats,
      });
    },
    undoJudge() {
      const { n } = s.round;
      return updateRoom({
        'round/phase': 'reveal',
        'round/result': null,
        'round/clear': null,
        [`history/${n}`]: null,
        stats: computeStats({ ...s.history, [n]: null }),
      });
    },
    // もう一度遊ぶ。成績を消してロビーに戻る。出したお題（used）は残す
    restart: () =>
      updateRoom({
        'round/phase': 'lobby',
        'round/result': null,
        'round/clear': null,
        ...Object.fromEntries(sortedHistory(s.history).map(([n]) => [`history/${n}`, null])),
        stats: null,
      }),
  };
}
