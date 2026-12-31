import { hasSubmitted } from './room.js';

// 部屋の状態の変わり目を見て、鳴らす音を決める。
// 開いた時にすでに起きていたことは鳴らさない
export function createRoomSounds(play) {
  let last; // 前に見た round
  let flipping = false; // 公開されたが、回答がまだ届いていない
  let counted; // 提出の数を見始めたお題の番号
  let rung = 0; // 全員そろった合図を鳴らした時の、提出の数

  return function update(s) {
    const { n, phase, result } = s.round ?? {};
    if (last) {
      const isNew = n !== last.n;
      if (phase === 'answer' && isNew) play('topic');
      if (phase === 'reveal' && (isNew || last.phase === 'answer')) flipping = true;
      if (phase === 'judged' && result && (isNew || last.result !== result)) play(result);
    }
    last = { n, phase, result };

    if (phase !== 'reveal') flipping = false;
    if (flipping && s.answers !== undefined) {
      flipping = false;
      play('reveal');
    }

    if (phase !== 'answer' || s.submitted === undefined) return;
    const players = Object.keys(s.players);
    const count = players.filter((uid) => hasSubmitted(s, uid)).length;
    const isComplete = players.length > 0 && count === players.length;
    if (counted !== n) {
      counted = n;
      rung = isComplete ? count : 0;
    } else if (isComplete && count > rung) {
      rung = count;
      play('complete');
    }
  };
}
