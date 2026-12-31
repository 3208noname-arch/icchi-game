import { hasSubmitted, phaseOf } from './room.js';
import { createRoomSounds } from './room-sounds.js';
import { playSound } from './sound.js';
import { createBoards } from './view-boards.js';
import { createPanels } from './view-panels.js';
import { createSoundButtons } from './view-sound.js';
import { createStage } from './view-stage.js';
import { createWho } from './view-who.js';
import { announce, button, h, layer, toast } from './ui.js';

const SETTLE = 600; // 二度押しで、入れ替わった次のボタンまで押さないようにする
const CLEAR_DELAY = 1800; // 成功の◯と音が終わってから、クリアの画面に替える
const AWAY_DELAY = 3000; // ホストの再読み込み程度では引き継ぎを出さない

// 部屋に入ったあとの画面。上から お題（stage）、フリップ（boards）、操作（bar）。
// 始まったあとは、部屋の情報（side）をメニューの中に移す
export function createTable(ctx, room, leave) {
  const stage = createStage(ctx, room, () => {
    settle();
    playSound('submitted');
  });
  const boards = createBoards(ctx);
  const panels = createPanels(ctx, room);
  const notice = h('div', { class: 'notice', hidden: true });
  const bar = h('div', { class: 'bar' });
  const progress = h('p', { class: 'progress', 'aria-live': 'polite' });
  const who = createWho();
  const sounds = createRoomSounds(playSound);
  const soundButtons = createSoundButtons();
  let state;
  let barKey;
  let stageKey;
  let drawProblem = null;
  let away = false;
  let awayTimer;
  let settledAt = 0;
  let clearShown = false;
  let clearTimer;

  const side = h('aside', { class: 'room-side', 'aria-label': '部屋の情報' }, panels.el,
    button('部屋を出る', leave, { class: 'btn-text' }));
  const menuBody = h('div', { class: 'menu-body' },
    h('div', { class: 'menu-head' },
      h('h2', {}, 'メニュー'),
      button('閉じる', () => menu.close(), { class: 'btn btn-sub' })),
    h('div', { class: 'row' }, button('URLをコピー', copyUrl, { class: 'btn btn-sub' }), soundButtons.large));
  const menu = layer(ctx, { class: 'menu', 'aria-label': 'メニュー' }, menuBody);
  const copyButton = button('URLをコピー', copyUrl, { class: 'btn btn-sub' });
  const menuButton = button('メニュー', () => menu.open(), { class: 'btn btn-sub', hidden: true });

  const cols = h('div', { class: 'room-cols' }, h('div', { class: 'room-main' }, notice, stage.el, boards.el), side);
  const el = h('div', { class: 'room' },
    h('header', { class: 'top' },
      button('一致ゲーム', () => ctx.go(), { class: 'logo' }),
      h('div', { class: 'top-tools' }, soundButtons.small, copyButton, menuButton)),
    cols,
    bar,
    menu.el,
    boards.zoom);

  async function copyUrl() {
    const url = ctx.urlFor({ room: state.roomId });
    try {
      await navigator.clipboard.writeText(url);
      toast('URLをコピーしました。遊ぶ人に送ってください。');
    } catch {
      prompt('コピーできませんでした。この URL を選んでコピーしてください。', url);
    }
  }

  async function draw(options) {
    const result = await room.draw(options);
    if (result === 'loading') toast('お題を読み込んでいます。少し待って、もう一度押してください。');
    drawProblem = result === 'exhausted' || result === 'empty' ? result : null;
    update(state);
  }

  // 画面の種類。クリアした時は、先に成功の画面を見せてから 'clear' に替える。
  // 開いた時にもうクリアしていれば、すぐに出して音は鳴らさない
  function viewOf(s) {
    if (!s.round?.clear) {
      clearTimeout(clearTimer);
      clearTimer = undefined;
      clearShown = false;
      return phaseOf(s);
    }
    if (!state) clearShown = true;
    if (clearShown) return 'clear';
    clearTimer ??= setTimeout(() => {
      clearShown = true;
      playSound('clear');
      update(state);
    }, CLEAR_DELAY);
    return 'judged';
  }

  function update(s) {
    boards.measure();
    const phase = viewOf(s);
    state = s;
    const isHost = s.meta.hostUid === s.uid;
    const inLobby = phase === 'lobby';
    el.dataset.phase = phase;
    if (inLobby !== menuButton.hidden) {
      if (inLobby) menu.close();
      copyButton.hidden = !inLobby;
      menuButton.hidden = inLobby;
      (inLobby ? cols : menuBody).append(side);
    }
    stage.update(s, ctx.urlFor({ room: s.roomId }), phase);
    boards.update(s, phase);
    panels.update(s, isHost);
    updateNotice(s, isHost);
    sounds(s);
    if (phase === 'answer') who.update(s);
    else updateProgress(s, phase, isHost);

    const nextStage = [s.round?.n, phase, s.round?.result].join();
    const moved = stageKey !== undefined && stageKey !== nextStage;
    if (moved) {
      drawProblem = null;
      announceStage(s, phase);
    }
    stageKey = nextStage;

    const answered = hasSubmitted(s, s.uid);
    const nextBar = [nextStage, isHost, answered, drawProblem].join();
    if (barKey !== nextBar) {
      const hadFocus = bar.contains(document.activeElement);
      barKey = nextBar;
      bar.replaceChildren(
        ...(phase === 'answer' ? [who.el, answerButton(isHost, answered)] : [progress]),
        ...(isHost ? hostControls(phase, answered) : []),
      );
      if (moved) settle();
      else holdButtons();
      if (hadFocus) (bar.querySelector('button') ?? stage.heading()).focus();
    }
  }

  function settle() {
    settledAt = performance.now() + SETTLE;
    holdButtons();
  }

  function holdButtons() {
    const rest = settledAt - performance.now();
    if (rest <= 0) return;
    for (const el of bar.querySelectorAll('button')) {
      el.setAttribute('aria-disabled', 'true');
      setTimeout(() => el.removeAttribute('aria-disabled'), rest);
    }
  }

  // 提出したあとのホストは「回答を公開する」が主役になるので、こちらを控えめにする
  function answerButton(isHost, answered) {
    return button(answered ? '回答を書き直す' : '回答する', () => stage.openAnswer(), {
      class: isHost && answered ? 'btn btn-sub btn-big' : 'btn btn-main btn-big',
    });
  }

  function announceStage(s, phase) {
    if (phase === 'answer') announce(`新しいお題です。${s.round.text}`);
    if (phase === 'reveal') announce('回答が公開されました。');
    if (phase === 'judged') announce(s.round.result === 'success' ? '判定は成功です。' : '判定は失敗です。');
    if (phase === 'clear') announce('クリアです。');
  }

  function hostControls(phase, answered) {
    if (phase === 'lobby') return drawControls('始める', 'btn btn-main btn-big');
    if (phase === 'answer') {
      return [
        button('回答を公開する', () => room.reveal(), { class: answered ? 'btn btn-main btn-big' : 'btn btn-sub btn-big' }),
        ...drawControls('お題を変える', 'btn-text'),
      ];
    }
    if (phase === 'reveal') {
      return [h('div', { class: 'judge' },
        button('成功', () => room.judge('success'), { class: 'btn btn-success btn-big' }),
        button('失敗', () => room.judge('fail'), { class: 'btn btn-main btn-big' }))];
    }
    if (phase === 'clear') {
      return [
        button('もう一度遊ぶ', () => room.restart(), { class: 'btn btn-main btn-big' }),
        ...drawControls('このまま続ける', 'btn btn-sub btn-big'),
        button('判定をやり直す', () => room.undoJudge(), { class: 'btn-text' }),
      ];
    }
    if (state.round.clear) return []; // まもなくクリアの画面に替わる
    return [
      ...drawControls('次のお題へ', 'btn btn-main btn-big'),
      button('判定をやり直す', () => room.undoJudge(), { class: 'btn-text' }),
    ];
  }

  // お題を出すボタン。出せなかった時は、理由と次の手に差し替える
  function drawControls(label, style) {
    const inLobby = phaseOf(state) === 'lobby';
    if (drawProblem === 'empty') {
      const where = inLobby ? '「お題の種類」' : 'メニューの「お題の種類」';
      return [h('p', { role: 'alert' }, `選ばれている種類に、お題がありません。${where}を1つ以上選んでください。`),
        button('お題を出す', () => draw(), { class: 'btn btn-main' })];
    }
    if (drawProblem === 'exhausted') {
      return [h('p', { role: 'alert' }, `選んだ種類のお題を、すべて出し終えました。${inLobby ? '' : 'メニューで'}種類を増やすか、最初から出し直してください。`),
        button('最初から出し直す', () => draw({ reset: true }), { class: 'btn btn-main' }),
        button('増やした種類で続ける', () => draw(), { class: 'btn btn-sub' })];
    }
    return [button(label, () => draw(), { class: style })];
  }

  function updateProgress(s, phase, isHost) {
    const count = s.present.length;
    const wait = { lobby: 'ホストが始めるのを待っています。', reveal: 'ホストが判定します。', judged: 'ホストが次のお題を出します。', clear: 'ホストが選んでいます。' };
    let text = isHost ? '' : wait[phase];
    if (phase === 'judged' && s.round.clear) text = 'クリアまでの回数に届きました。';
    if (phase === 'lobby' && isHost) text = `${count}人が部屋にいます。`;
    if (phase === 'reveal' && isHost) text = '全員の答えが合っていれば「成功」を押します。';
    if (progress.textContent !== text) progress.textContent = text;
  }

  function updateNotice(s, isHost) {
    const host = s.players[s.meta.hostUid]; // まだ名前を入れていないホストは居ない
    const hostAway = !isHost && Boolean(host) && !host.online;
    if (!hostAway) {
      clearTimeout(awayTimer);
      awayTimer = undefined;
      away = false;
    } else if (!awayTimer) {
      awayTimer = setTimeout(() => {
        away = true;
        updateNotice(state, state.meta.hostUid === state.uid);
      }, AWAY_DELAY);
    }
    if (away === !notice.hidden) return;
    notice.hidden = !away;
    notice.replaceChildren(...(away
      ? [h('p', { role: 'status' }, 'ホストの接続が切れています。引き継ぐと、あなたが公開と判定をできます。'),
        button('ホストを引き継ぐ', () => room.takeOver(), { class: 'btn btn-main' })]
      : []));
  }

  function destroy() {
    clearTimeout(awayTimer);
    clearTimeout(clearTimer);
    stage.destroy();
    boards.destroy();
    menu.close();
  }

  return { el, update, destroy };
}
