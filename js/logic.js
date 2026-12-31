// 画面にも保存先にも依存しない計算だけを置く

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 0 O 1 I L を除く
export const TOPIC_MAX = 80;
export const DECK_GROUP = 'deck';

export function makeRoomId(length = 6) {
  const limit = 256 - (256 % CODE_CHARS.length);
  let id = '';
  while (id.length < length) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < limit) id += CODE_CHARS[byte % CODE_CHARS.length];
  }
  return id;
}

// 部屋コードでも、部屋の URL を丸ごと貼っても読み取る
export function parseRoomCode(input) {
  const text = input.normalize('NFKC').trim();
  const fromUrl = text.match(/[?&]room=([A-Za-z0-9]+)/);
  const code = (fromUrl ? fromUrl[1] : text.replace(/[\s-]/g, '')).toUpperCase();
  return /^[A-Z0-9]{6,12}$/.test(code) ? code : null;
}

export function normalizeTopic(text) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[?!。]+$/, '');
}

// 文面から決まる ID。並び順や種類が変わっても、同じお題は同じ ID になる（cyrb53）
export function topicId(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const ch of normalizeTopic(text)) {
    const code = ch.codePointAt(0);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 't' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// 選ばれた種類ごとに、まだ使っていないお題を集める
export function buildPools(topicGroups, enabled, deckTopics, used) {
  const sources = topicGroups.map((g) => ({ id: g.id, texts: g.topics }));
  sources.push({ id: DECK_GROUP, texts: Object.values(deckTopics ?? {}).map((t) => t.text) });
  return sources
    .filter((g) => enabled?.[g.id])
    .map((g) => ({
      id: g.id,
      topics: g.texts
        .map((text) => ({ topicId: topicId(text), text, source: g.id }))
        .filter((t) => !used?.[t.topicId]),
    }))
    .filter((g) => g.topics.length > 0);
}

// 先に種類を等確率で選び、その中から1つ選ぶ
export function pickTopic(pools, random = Math.random) {
  if (pools.length === 0) return null;
  const { topics } = pools[Math.floor(random() * pools.length)];
  return topics[Math.floor(random() * topics.length)];
}

// 履歴から毎回数え直す。判定をやり直しても連続記録がずれない
export function computeStats(history) {
  const stats = { success: 0, fail: 0, streak: 0, best: 0 };
  for (const [, item] of sortedHistory(history)) {
    if (item.result === 'success') {
      stats.success += 1;
      stats.streak += 1;
      stats.best = Math.max(stats.best, stats.streak);
    } else {
      stats.fail += 1;
      stats.streak = 0;
    }
  }
  return stats;
}

export const GOAL_MAX = 50;

// 入力された「クリアまでの一致回数」。1〜50 の整数でなければ null
export function parseGoal(input) {
  const text = input.normalize('NFKC').trim();
  const goal = /^\d{1,3}$/.test(text) ? Number(text) : 0;
  return goal >= 1 && goal <= GOAL_MAX ? goal : null;
}

// クリアまであと何回か。途中で回数を減らして、もう届いている時も、次の成功を待つ
export function goalLeft(goal, stats) {
  return Math.max(1, goal - (stats?.success ?? 0));
}

// RTDB は連番のキーを配列で返すことがあるので、空きを除いて番号順にそろえる
export function sortedHistory(history) {
  return Object.entries(history ?? {})
    .filter(([, item]) => item)
    .sort(([a], [b]) => a - b);
}

export function parseTopicLines(raw, existingTexts) {
  const seen = new Set(existingTexts.map(normalizeTopic));
  const result = { topics: [], duplicated: 0, tooLong: 0 };
  for (const line of raw.split(/\r?\n/)) {
    const text = line.trim();
    const key = normalizeTopic(text);
    if (!key) continue;
    if (text.length > TOPIC_MAX) result.tooLong += 1;
    else if (seen.has(key)) result.duplicated += 1;
    else {
      seen.add(key);
      result.topics.push(text);
    }
  }
  return result;
}
