import { hasSubmitted } from './room.js';
import { button, h, layer } from './ui.js';
import { inkPicture, showAnswer } from './view-ink.js';

// 全員分のフリップ。回答中は出さず、公開で裏向きに並べて一斉にめくる
export function createBoards(ctx) {
  const list = h('ul', { class: 'boards', 'aria-label': 'みんなの回答' });
  const boards = new Map();
  const zoom = createZoom(ctx);
  let round;

  // view は画面の種類。クリアの画面とロビーでは出さない
  function update(s, view) {
    const { n, phase } = s.round ?? {};
    list.hidden = view !== 'reveal' && view !== 'judged';
    if (list.hidden) zoom.close();
    if (!n) return;
    if (round !== n) {
      round = n;
      zoom.close();
      boards.clear();
      list.replaceChildren();
      list.classList.remove('is-open');
    }
    // 回答がそろって届いてからめくる
    const open = phase !== 'answer' && s.answers !== undefined;
    const uids = Object.entries(s.players)
      .sort(([, a], [, b]) => a.joinedAt - b.joinedAt)
      .map(([uid]) => uid);
    for (const uid of Object.keys(s.submitted ?? {})) if (!s.players[uid]) uids.push(uid);

    for (const [uid, board] of boards) {
      if (uids.includes(uid)) continue;
      board.el.remove();
      boards.delete(uid);
    }
    for (const uid of uids) {
      if (!boards.has(uid)) {
        boards.set(uid, createBoard(zoom.open));
        list.append(boards.get(uid).el);
      }
      boards.get(uid).update({
        name: s.players[uid]?.name ?? '退出した人',
        owner: s.players[uid] ? `${s.players[uid].name}さん` : '退出した人',
        submitted: hasSubmitted(s, uid),
        answer: open ? s.answers?.[uid] : undefined,
        open,
      });
    }
    // 人数が少ないほど1枚を大きくする
    list.style.setProperty('--cols', uids.length <= 2 ? 1 : 2);
    list.style.setProperty('--cols-wide', [1, 2, 4].includes(uids.length) ? 2 : 3);
    list.getBoundingClientRect(); // 裏向きの状態を一度描かせてからめくる
    list.classList.toggle('is-open', open);
  }

  return { el: list, zoom: zoom.el, update, destroy: zoom.close };
}

// 手書きを画面いっぱいに見せる
function createZoom(ctx) {
  const title = h('h2');
  const area = h('div', { class: 'zoom-area' });
  const screen = layer(ctx, { class: 'zoom', 'aria-label': '手書きの拡大' },
    h('div', { class: 'zoom-body' },
      h('div', { class: 'menu-head' }, title, button('閉じる', () => screen.close(), { class: 'btn btn-sub' })),
      area));
  return {
    el: screen.el,
    close: screen.close,
    open(ink, owner) {
      title.textContent = `${owner}の回答`;
      area.replaceChildren(inkPicture(ink, `${owner}の手書きの回答の拡大`));
      screen.open();
    },
  };
}

function createBoard(openZoom) {
  const status = h('span', { class: 'board-status' });
  const answer = h('span', { class: 'board-answer' });
  const names = [h('span', { class: 'board-name' }), h('span', { class: 'board-name' })];
  const back = h('div', { class: 'board board-back' }, status, names[0]);
  const front = h('div', { class: 'board board-front' }, answer, names[1]);
  const el = h('li', { class: 'flip' }, h('div', { class: 'flip-inner' }, back, front));
  let last;
  return {
    el,
    update(view) {
      const key = JSON.stringify(view);
      if (key === last) return;
      last = key;
      for (const name of names) name.textContent = view.name;
      status.textContent = view.submitted ? '提出済み' : '記入中';
      back.classList.toggle('is-done', view.submitted);
      if (view.open) showAnswer(answer, view.answer, view.owner);
      else answer.replaceChildren();
      front.querySelector('.zoom-open')?.remove();
      if (view.open && answer.classList.contains('is-ink')) {
        // フリップ全体を押せるようにかぶせる
        front.append(button('拡大', () => openZoom(view.answer.ink, view.owner), {
          class: 'zoom-open',
          'aria-label': `${view.owner}の手書きを拡大`,
        }));
      }
      back.setAttribute('aria-hidden', String(view.open));
      front.setAttribute('aria-hidden', String(!view.open));
    },
  };
}
