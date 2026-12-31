import { parseRoomCode } from './logic.js';
import { createRoom } from './room.js';
import { button, field, form, h } from './ui.js';

export function mountHome({ store, topicGroups, go }, root) {
  const code = field('部屋コード', { maxlength: 300, autocapitalize: 'characters', spellcheck: 'false' });
  const enter = () => {
    const roomId = parseRoomCode(code.input.value);
    if (!roomId) {
      code.fail('部屋コードの形ではありません。6文字のコードか、送られてきた URL を入れてください。');
      return;
    }
    go({ room: roomId });
  };

  root.append(
    h('div', { class: 'home' },
      h('div', { class: 'home-lead' },
        h('h1', { class: 'logo logo-big' }, '一致ゲーム'),
        h('p', { class: 'lead' }, 'ひとつのお題に、全員が同じ答えを書けたら成功です。'),
        example()),
      h('div', { class: 'home-actions' },
        button('部屋を作る', async () => go({ room: await createRoom(store, topicGroups) }), {
          class: 'btn btn-main btn-big',
        }),
        form({ class: 'inline-form' }, '部屋に入る', enter, code.el),
        h('div', {},
          button('お題帳を開く', () => go({ view: 'decks' }), { class: 'btn-text' }),
          h('p', { class: 'hint' }, '自分たちで考えたお題を、ためておけます。')))),
  );
}

function example() {
  const board = (name, answer) =>
    h('li', { class: 'board board-static' }, h('span', { class: 'board-answer' }, answer), h('span', { class: 'board-name' }, name));
  return h('figure', { class: 'example' },
    h('figcaption', {}, 'テーマパークといえば？'),
    h('ul', { class: 'boards' }, board('みほ', 'ディズニー'), board('けん', 'USJ'), board('おじさん', '富士急')));
}
