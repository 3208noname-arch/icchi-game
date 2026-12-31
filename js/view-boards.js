import { submitOrder } from './room.js';
import { button, h, layer } from './ui.js';
import { inkPicture, showAnswer } from './view-ink.js';

const MOVE = { duration: 700, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' };
const FLIP = { duration: 700, easing: 'cubic-bezier(0.3, 0, 0.2, 1.2)' };
const PUT = { duration: 260, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' };

// 全員分のフリップ。提出した人から裏向きで並び、公開で同じカードがその場所から動きながらめくれる
export function createBoards(ctx) {
  const list = h('ul', { class: 'boards' });
  const boards = new Map();
  const zoom = createZoom(ctx);
  let round;
  let before; // 画面を替える前の、カードの場所
  let isLive = false; // このお題の裏向きのカードを、もう見せている。開いた直後は false で、動きを付けない
  let isOpen = false;

  function measure() {
    before = new Map([...boards].map(([uid, { el }]) => [uid, el.getBoundingClientRect()]));
  }

  // view は画面の種類。クリアの画面とロビーでは出さない
  function update(s, view) {
    const { n, phase, result } = s.round ?? {};
    if (round !== n) {
      round = n;
      zoom.close();
      boards.clear();
      list.replaceChildren();
      isLive = false;
      isOpen = false;
    }
    const isAnswering = view === 'answer';
    // 回答がそろって届いてからめくる。それまでは、並んでいた場所で待たせる
    const open = Boolean(n) && phase !== 'answer' && s.answers !== undefined;
    const isFlipping = isLive && open && !isOpen;
    const isWaiting = !isAnswering && !open;
    const uids = submitOrder(s);
    if (!isAnswering) uids.push(...s.present.filter((uid) => !uids.includes(uid)));
    const isShown = isAnswering || view === 'reveal' || view === 'judged';
    list.hidden = !isShown || !uids.length || (isWaiting && !isLive);
    if (list.hidden || isAnswering) zoom.close();

    for (const [uid, board] of boards) {
      if (uids.includes(uid)) continue;
      board.el.remove();
      boards.delete(uid);
    }
    const added = uids.filter((uid) => !boards.has(uid));
    for (const [i, uid] of uids.entries()) {
      if (!boards.has(uid)) boards.set(uid, createBoard(zoom.open));
      const board = boards.get(uid);
      if (list.children[i] !== board.el) list.insertBefore(board.el, list.children[i] ?? null);
      board.update({
        name: s.players[uid]?.name ?? '退出した人',
        owner: s.players[uid] ? `${s.players[uid].name}さん` : '退出した人',
        answer: open ? s.answers?.[uid] : undefined,
        open,
      });
    }
    list.setAttribute('aria-label', open ? 'みんなの回答' : '提出した人');
    list.classList.toggle('is-open', open);
    list.classList.toggle('is-success', view === 'judged' && result === 'success');
    list.classList.toggle('is-fail', view === 'judged' && result === 'fail');
    // 人数が少ないほど1枚を大きくする。裏向きの間は、これから出す人の分も数えて大きさを変えない
    const count = isAnswering ? Math.max(uids.length, s.present.length) : uids.length;
    list.style.setProperty('--cols', count <= 2 ? 1 : 2);
    list.style.setProperty('--cols-wide', [1, 2, 4].includes(count) ? 2 : 3);
    list.style.setProperty('--cols-small', count <= 3 ? 3 : 4);
    list.classList.toggle('is-many', count > 4);

    if (isLive && !list.hidden && (isAnswering || isWaiting || isFlipping)) {
      for (const [uid, board] of boards) {
        if (added.includes(uid)) board.put(isFlipping);
        else board.moveFrom(before.get(uid), isWaiting);
        if (isFlipping) board.flip();
      }
    }
    if (isAnswering && s.submitted !== undefined) isLive = true;
    isOpen = open;
  }

  return { el: list, zoom: zoom.el, measure, update, destroy: zoom.close };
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
  const answer = h('span', { class: 'board-answer' });
  const names = [h('span', { class: 'board-name' }), h('span', { class: 'board-name' })];
  const back = h('div', { class: 'board board-back' }, names[0]);
  const front = h('div', { class: 'board board-front' }, answer, names[1]);
  const inner = h('div', { class: 'flip-inner' }, back, front);
  const el = h('li', { class: 'flip' }, inner);
  let last;
  let moving = [];

  function update(view) {
    const key = JSON.stringify(view);
    if (key === last) return;
    last = key;
    for (const name of names) name.textContent = view.name;
    front.hidden = !view.open;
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
  }

  // from にあったカードを、今の場所と大きさまで動かす。isHeld の間は from に置いたまま待つ
  function moveFrom(from, isHeld) {
    for (const each of moving) each?.cancel();
    moving = [];
    const to = el.getBoundingClientRect();
    if (['left', 'top', 'width', 'height'].every((key) => Math.abs(from[key] - to[key]) < 0.5)) return;
    const [x, y] = [from.width / to.width, from.height / to.height];
    const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${x}, ${y})`;
    moving = [
      play(el, [{ transform: start }, { transform: 'none' }], MOVE),
      play(names[0], [{ transform: `scale(1, ${x / y})` }, { transform: 'none' }], MOVE), // 縦横の比が変わっても、裏の名前はつぶさない
    ];
    if (isHeld) for (const each of moving) each?.pause();
  }

  return {
    el,
    update,
    moveFrom,
    // 上から1枚置く。公開で加わるカードは、めくれながら現れる
    put(isFlipping) {
      const from = { opacity: 0, transform: isFlipping ? 'none' : 'translateY(-28px) rotate(-4deg)' };
      play(el, [from, { opacity: 1, transform: 'none' }], isFlipping ? FLIP : PUT);
    },
    flip: () => play(inner, [{ transform: 'none' }, { transform: 'rotateY(180deg)' }], FLIP),
  };
}

// 動きを減らす設定では動かさない
function play(el, frames, timing) {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? undefined : el.animate(frames, timing);
}
