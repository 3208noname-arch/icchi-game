// 要素を作る。文字列は必ずテキストノードになるので、入力がタグとして解釈されることはない
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'value' || key === 'checked') el[key] = value;
    else el.setAttribute(key === 'class' ? 'class' : key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

// 全画面で重ねる画面。端末の「戻る」や Esc でも閉じる
export function layer(ctx, props, ...children) {
  const el = h('dialog', { autofocus: true, tabindex: -1, ...props }, ...children);
  let shown = false;
  el.addEventListener('cancel', (event) => {
    event.preventDefault();
    ctx.closeLayer();
  });
  // ブラウザが cancel を通さずに閉じた時も、履歴とそろえる
  el.addEventListener('close', () => {
    if (shown && !el.open) ctx.closeLayer();
  });
  return {
    el,
    isOpen: () => shown,
    open() {
      if (shown) return;
      shown = true;
      el.showModal();
      ctx.openLayer(() => {
        shown = false;
        el.close();
      });
    },
    close() {
      if (shown) ctx.closeLayer();
    },
  };
}

// 重ねた画面が開いている間は、その中に置かないと隠れてしまう
function live(el) {
  (document.querySelector('dialog[open]') ?? document.body).append(el);
  return el;
}

const toastEl = document.getElementById('toast');
const announceEl = document.getElementById('announce');
let toastTimer;
export function toast(message) {
  const el = live(toastEl);
  el.textContent = message;
  el.classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-shown');
    el.textContent = '';
  }, 5000);
}

export function announce(message) {
  live(announceEl).textContent = message;
}

export function explain(error) {
  console.error(error);
  const code = String(error?.code ?? error?.message ?? '');
  if (/operation-not-allowed|admin-restricted|configuration-not-found/.test(code)) {
    return '匿名ログインが使えません。Firebase の Authentication で「匿名」を有効にしてください。';
  }
  if (/permission.denied/i.test(code)) {
    return '保存できませんでした。部屋の状態が変わった可能性があります。画面を確かめて、もう一度押してください。';
  }
  if (/quota/i.test(code)) return '端末の保存領域がいっぱいです。ブラウザのデータを減らしてから、もう一度試してください。';
  return '通信に失敗しました。接続を確かめて、もう一度試してください。';
}

// 押している間は二度押しを防ぎ、失敗したら理由を出す
export function button(label, action, props = {}) {
  const el = h('button', { type: 'button', class: 'btn', ...props }, label);
  el.addEventListener('click', () => busy(el, action));
  return el;
}

export async function busy(el, action, onError = (error) => toast(explain(error))) {
  if (el.getAttribute('aria-disabled') === 'true') return;
  el.setAttribute('aria-disabled', 'true');
  try {
    await action();
  } catch (error) {
    onError(error);
  } finally {
    el.removeAttribute('aria-disabled');
  }
}

let fieldCount = 0;
// ラベル、入力欄、エラー文をひとまとめにする
export function field(label, props, { hint, multiline } = {}) {
  const id = `field-${(fieldCount += 1)}`;
  const input = h(multiline ? 'textarea' : 'input', {
    id,
    autocomplete: 'off',
    'aria-describedby': `${id}-hint ${id}-error`,
    ...props,
  });
  const error = h('p', { id: `${id}-error`, class: 'field-error', role: 'alert' });
  const el = h(
    'div',
    { class: 'field' },
    h('label', { for: id }, label),
    hint && h('p', { id: `${id}-hint`, class: 'hint' }, hint),
    input,
    error,
  );
  const fail = (message) => {
    error.textContent = message;
    input.toggleAttribute('aria-invalid', Boolean(message));
    if (message) input.focus();
  };
  return { el, input, fail };
}

export function form(props, submitLabel, onSubmit, ...children) {
  const submit = h('button', { type: 'submit', class: 'btn btn-main' }, submitLabel);
  const el = h('form', { novalidate: true, ...props }, ...children, submit);
  el.addEventListener('submit', (event) => {
    event.preventDefault();
    busy(submit, onSubmit);
  });
  return el;
}

export function download(filename, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  h('a', { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
