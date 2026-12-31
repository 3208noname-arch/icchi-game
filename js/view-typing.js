import { h } from './ui.js';

const LINES = 4; // 長い回答は、この行数に収まるまで字を小さくする
const LINE_HEIGHT = 1.3;
const SMALLEST = 18;

// 枠の無い文字の入力欄。area の真ん中に、入るだけ大きい字で出す
export function createTyping() {
  const input = h('textarea', {
    'aria-label': 'あなたの回答',
    'aria-describedby': 'answer-status',
    placeholder: 'ここに入力',
    rows: 1,
    maxlength: 40,
    autocomplete: 'off',
    enterkeyhint: 'done',
  });
  const el = h('div', { class: 'typing' }, input);

  function fit() {
    const { clientWidth: width, clientHeight: height } = el;
    if (!width || !height) return; // 閉じている間
    let size = Math.min(72, Math.max(40, Math.round(width * 0.11))) + 1;
    let needed;
    do {
      size -= 1;
      input.style.fontSize = `${size}px`;
      input.style.height = '0';
      needed = input.scrollHeight;
    } while (size > SMALLEST && needed > Math.min(height, Math.ceil(size * LINE_HEIGHT * LINES)));
    input.style.height = `${needed}px`;
  }
  new ResizeObserver(fit).observe(el);

  input.addEventListener('input', (event) => {
    // 貼り付けた改行は空白にする。変換の途中では触らない
    if (!event.isComposing && /[\r\n]/.test(input.value)) input.value = input.value.replace(/[\r\n]+/g, ' ');
    fit();
  });
  input.addEventListener('keydown', (event) => {
    // 変換を確定する Enter（Safari では keyCode が 229）では提出しない
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    input.form.requestSubmit();
  });

  return {
    el,
    focus: () => input.focus(),
    value: () => input.value.replace(/\s+/g, ' ').trim(),
    isEmpty: () => input.value === '',
    set(text) {
      input.value = text;
      fit();
    },
  };
}
