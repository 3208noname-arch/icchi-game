import { parseRoomCode } from './logic.js';
import { openRoom } from './room.js';
import { button, field, form, h, toast } from './ui.js';
import { createTable } from './view-table.js';

const NAME_KEY = 'icchi.name';

export function mountRoom(ctx, root, rawId) {
  const roomId = parseRoomCode(rawId);
  if (!roomId) {
    showMissing();
    return undefined;
  }
  let mode = 'loading';
  let table;
  let leaving = false;
  root.append(h('p', { class: 'loading' }, '部屋を開いています'));

  const room = openRoom(ctx.store, ctx.topicGroups, roomId, (s) => {
    if (leaving) return;
    const next = s.meta === null ? 'missing' : s.players?.[s.uid] ? 'table' : 'join';
    if (next !== mode) {
      if (mode === 'table' && next === 'join') toast('ホストの操作で部屋から外れました。名前を入れると入り直せます。');
      mode = next;
      table?.destroy();
      table = undefined;
      if (mode === 'missing') showMissing();
      if (mode === 'join') showJoin();
      if (mode === 'table') {
        table = createTable(ctx, room, leave);
        root.replaceChildren(table.el);
      }
    }
    if (mode === 'table') table.update(s);
  });

  async function leave() {
    if (!confirm('部屋を出ますか？ 同じ URL からまた入れます。')) return;
    leaving = true;
    await room.leave();
    ctx.go();
  }

  function showJoin() {
    const name = field('あなたの名前', { maxlength: 12, value: localStorage.getItem(NAME_KEY) ?? '' }, {
      hint: '12文字まで。みんなの画面に出ます。',
    });
    root.replaceChildren(
      h('section', { class: 'page join' },
        h('p', { class: 'logo' }, '一致ゲーム'),
        h('h1', {}, '名前を入れて部屋に入る'),
        form({}, '部屋に入る', async () => {
          const text = name.input.value.trim();
          if (!text) {
            name.fail('名前が空です。1〜12文字で入れてください。');
            return;
          }
          localStorage.setItem(NAME_KEY, text);
          await room.join(text);
        }, name.el)),
    );
    name.input.focus();
  }

  function showMissing() {
    root.replaceChildren(
      h('section', { class: 'page' },
        h('h1', {}, '部屋が見つかりませんでした'),
        h('p', {}, 'コードが違うようです。URL を送ってくれた人に、もう一度確かめてください。'),
        button('トップに戻る', () => ctx.go(), { class: 'btn btn-main' })),
    );
  }

  return () => {
    table?.destroy();
    if (!leaving) room.close().catch((error) => console.warn(error));
  };
}
