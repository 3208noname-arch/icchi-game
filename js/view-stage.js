import { fitText } from './fit-text.js';
import { goalLeft } from './logic.js';
import { splitPhrases } from './phrases.js';
import { h, toast } from './ui.js';
import { createAnswer } from './view-answer.js';

// お題と、自分の回答と、判定の印。回答中はお題を画面いっぱいに出す
export function createStage(ctx, room, onSubmitted) {
  const el = h('section', { class: 'stage' });
  const goalLine = h('p', { class: 'goal-line', hidden: true });
  let key;
  let title;
  let answer;
  let stopFit;

  // view は画面の種類。round の phase に、クリアの画面 'clear' が加わる
  function update(s, url, view) {
    const { n, result, text } = s.round ?? {};
    const nextKey = [n, view, result].join();
    if (nextKey !== key) {
      const hadFocus = el.contains(document.activeElement);
      const wasWriting = answer?.screen.isOpen();
      key = nextKey;
      reset();
      if (view === 'lobby') showLobby(s, url);
      else if (view === 'answer') showTopic(s.round);
      else if (view === 'clear') showClear();
      else showResult(text, view, result);
      if (hadFocus) title.focus();
      if (wasWriting) {
        toast(view === 'answer'
          ? 'お題が変わったので、回答の画面を閉じました。'
          : '回答が公開されたので、回答の画面を閉じました。');
      }
    }
    answer?.update(s.mine);
    if (view === 'judged') updateScore(s.stats);
    if (view === 'clear') updateClear(s.stats);
    updateGoal(s, view);
  }

  function reset() {
    answer?.destroy();
    answer = null;
    stopFit?.();
    stopFit = null;
  }

  function showLobby(s, url) {
    title = h('h1', { tabindex: -1 }, '部屋コード ', h('span', { class: 'code' }, s.roomId));
    el.replaceChildren(
      title,
      h('p', {}, '遊ぶ人にこの URL を送ってください。'),
      h('p', { class: 'share-url' }, url),
    );
  }

  function showTopic(round) {
    title = h('h1', { class: 'topic topic-big', tabindex: -1 },
      splitPhrases(round.text).flatMap((phrase) => [h('wbr'), phrase]));
    const box = h('div', { class: 'topic-box' }, title);
    answer = createAnswer(ctx, room, round, onSubmitted);
    el.replaceChildren(goalLine, box, answer.receipt, answer.screen.el);
    stopFit = fitText(box, title);
  }

  function showResult(text, phase, result) {
    title = h('h1', { class: `topic ${text.length > 34 ? 'topic-long' : ''}`, tabindex: -1 }, text);
    el.replaceChildren(goalLine, title);
    if (phase === 'judged') el.append(mark(result), h('dl', { class: 'score' }));
  }

  function updateScore(stats) {
    if (!stats) return;
    showScore([
      ['連続成功', `${stats.streak}回`],
      ['最高連続', `${stats.best}回`],
      ['成功率', rate(stats)],
    ]);
  }

  function showClear() {
    title = h('h1', { class: 'clear-title', tabindex: -1 }, 'クリア！');
    el.replaceChildren(title, h('p', { class: 'clear-count' }), h('dl', { class: 'score' }));
  }

  function updateClear(stats) {
    if (!stats) return;
    el.querySelector('.clear-count').textContent = `${stats.success}回一致しました。`;
    showScore([
      ['かかった問題数', `${stats.success + stats.fail}問`],
      ['成功率', rate(stats)],
      ['最高連続', `${stats.best}回`],
    ]);
  }

  function updateGoal(s, view) {
    const { goal } = s.meta;
    goalLine.hidden = !goal || s.stats === undefined || s.round?.clear === true || view === 'lobby';
    if (goalLine.hidden) return;
    const done = s.stats?.success ?? 0;
    goalLine.textContent = `あと${goalLeft(goal, s.stats)}回でクリア${done < goal ? `（${goal}回中${done}回）` : ''}`;
  }

  function showScore(items) {
    el.querySelector('.score').replaceChildren(
      ...items.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))),
    );
  }

  return { el, update, destroy: reset, heading: () => title, openAnswer: () => answer?.open() };
}

function rate({ success, fail }) {
  const total = success + fail;
  return `${Math.round((success / total) * 100)}%（${total}問中${success}問）`;
}

const SVG = 'http://www.w3.org/2000/svg';
function mark(result) {
  const ok = result === 'success';
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ok ? 'M50 12a38 38 0 1 0 .1 0z' : 'M16 16 84 84M84 16 16 84');
  svg.append(path);
  return h('p', { class: `mark ${ok ? 'mark-ok' : 'mark-ng'}` }, svg, ok ? '成功' : '失敗');
}
