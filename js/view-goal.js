import { GOAL_MAX, parseGoal } from './logic.js';
import { h, toast } from './ui.js';

const PRESETS = [3, 5, 10];
const label = (goal) => (goal ? `${goal}回` : '決めない');

// 「クリアまでの一致回数」の欄の中身。ホストは選べて、参加者は選んだ内容を見る
export function createGoal(room) {
  let isCustom = false; // 「自分で入力」を選んでいる。まだ数を入れていないこともある
  let goal;
  const save = (next) => room.setGoal(next).catch(() => {
    toast('回数を変えられませんでした。もう一度選んでください。');
    show();
  });

  const radios = new Map();
  const option = (key, text, onPick) => {
    const input = h('input', { type: 'radio', name: 'goal', onchange: onPick });
    radios.set(key, input);
    return h('label', { class: 'kind' }, input, h('span', {}, text));
  };
  const error = h('p', { id: 'goal-error', class: 'field-error', role: 'alert' });
  const number = h('input', {
    class: 'goal-number', inputmode: 'numeric', maxlength: 3, autocomplete: 'off',
    'aria-label': `クリアまでの一致回数（1〜${GOAL_MAX}）`, 'aria-describedby': 'goal-error',
  });
  const custom = h('div', { class: 'goal-custom' }, number, h('span', {}, `回（1〜${GOAL_MAX}）`));
  const pick = (next) => () => {
    isCustom = false;
    fail('');
    custom.hidden = true;
    save(next); // 選んだ印は、保存した値が届いた時に show がそろえる
  };
  const controls = h('div', { class: 'goal' },
    h('p', { class: 'hint' }, '合計で何回一致したらクリアにするかを選びます。続けて一致しなくても数えます。'),
    h('div', { class: 'kinds', role: 'radiogroup', 'aria-label': 'クリアまでの一致回数' },
      option('none', '決めない', pick(null)),
      PRESETS.map((count) => option(count, label(count), pick(count))),
      option('custom', '自分で入力', () => {
        isCustom = true;
        show();
        number.focus();
      })),
    custom, error);
  const seen = h('p');

  number.addEventListener('change', () => {
    const next = parseGoal(number.value);
    fail(next ? '' : `1〜${GOAL_MAX}の整数で入れてください。`);
    if (next) save(next);
  });
  number.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) number.blur();
  });

  function fail(message) {
    error.textContent = message;
    number.toggleAttribute('aria-invalid', Boolean(message));
  }

  function show() {
    const isOther = isCustom || Boolean(goal && !PRESETS.includes(goal));
    radios.get(isOther ? 'custom' : (goal || 'none')).checked = true;
    if (custom.hidden === isOther) fail('');
    custom.hidden = !isOther;
  }

  return {
    el: h('div', {}, controls, seen),
    title: () => `クリアまでの一致回数：${label(goal)}`,
    update(s, isHost) {
      const next = s.meta.goal ?? null;
      if (goal !== next) {
        goal = next;
        if (document.activeElement !== number) number.value = goal ?? '';
      }
      controls.hidden = !isHost;
      seen.hidden = isHost;
      seen.textContent = goal
        ? `合計で${goal}回一致するとクリアです。ホストが変えられます。`
        : '終わりの回数は決めていません。ホストが変えられます。';
      show();
    },
  };
}
