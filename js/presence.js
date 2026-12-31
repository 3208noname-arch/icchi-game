const GRACE = 5000; // 再読み込みや一瞬の切断で、人数がちらつかないように待つ時間

// 部屋にいる人を数える。人数、提出の数、一覧、カードは、どれもここの結果を使う。
// update は、いる人の uid を参加した順に返す。待つ時間が過ぎて誰かが減る時は onLeave を呼ぶ
export function createPresence(self, onLeave) {
  const here = new Set();
  const timers = new Map(); // 切れてから待っている人

  function settle(uid, isHere) {
    clearTimeout(timers.get(uid));
    timers.delete(uid);
    if (isHere) here.add(uid);
    else here.delete(uid);
  }

  return {
    update(players) {
      for (const uid of here) if (!players[uid]) settle(uid, false);
      for (const [uid, player] of Object.entries(players)) {
        if (player.online || uid === self) settle(uid, true);
        else if (hasLeft(player)) settle(uid, false);
        else if (here.has(uid) && !timers.has(uid)) {
          timers.set(uid, setTimeout(() => {
            settle(uid, false);
            onLeave();
          }, GRACE));
        }
      }
      return [...here].sort((a, b) => joinedAt(players[a]) - joinedAt(players[b]));
    },
    stop() {
      for (const timer of timers.values()) clearTimeout(timer);
    },
  };
}

// 「部屋を出る」を押したホストは、引き継げるように消さずに残し、joinedAt を負の数にして切断と見分ける
export const hasLeft = (player) => !player.online && player.joinedAt < 0;
export const joinedAt = (player) => (player ? Math.abs(player.joinedAt) : Infinity);
