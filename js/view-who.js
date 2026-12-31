import { hasSubmitted } from './room.js';
import { h } from './ui.js';

// 「3人中2人が提出しました」の1行。押すと、だれが出したかを見られる
export function createWho() {
  const line = h('span', { 'aria-live': 'polite' });
  const list = h('ul');
  const el = h('details', { class: 'who' }, h('summary', {}, line), list);
  let key;
  return {
    el,
    update(s) {
      const players = Object.entries(s.players)
        .sort(([, a], [, b]) => a.joinedAt - b.joinedAt)
        .map(([uid, { name }]) => [name, hasSubmitted(s, uid)]);
      const next = JSON.stringify(players);
      if (next === key) return;
      key = next;
      line.textContent = `${players.length}人中${players.filter(([, done]) => done).length}人が提出しました`;
      list.replaceChildren(...players.map(([name, done]) =>
        h('li', { class: done && 'is-done' }, h('span', {}, name), h('span', {}, done ? '提出済み' : '記入中'))));
    },
  };
}
