import { announce, busy, button, explain, h, layer, toast } from './ui.js';
import { createInkPad, showAnswer } from './view-ink.js';
import { createTyping } from './view-typing.js';

// 狭い画面では短い表示にする。読み上げ名はいつも長い方
const labels = (long, short) => [h('span', { class: 'label-long' }, long), h('span', { class: 'label-short' }, short)];

// 1つのお題に対する自分の回答。全画面で書く画面と、お題の画面に出す提出済みの控えを持つ。
// 画面を閉じても、手書きと文字の書きかけは両方残る。
// 出す値は、文字なら文字列、手書きなら { ink: 文字列 }
export function createAnswer(ctx, room, { n, text: topic }, onSubmitted) {
  const pad = createInkPad((drawing) => form.classList.toggle('is-drawing', drawing));
  const typing = createTyping();
  const status = h('p', { id: 'answer-status', class: 'answer-status', role: 'status' });
  const submit = h('button', { type: 'submit', class: 'btn btn-main' }, '提出する');
  const modeButton = button('', () => {
    setMode(mode === 'ink' ? 'text' : 'ink');
    if (mode === 'text') typing.focus();
  }, { class: 'btn btn-sub answer-mode' });
  const undo = button(labels('1つ戻す', '戻す'), () => pad.undo(), { class: 'btn btn-sub answer-undo', 'aria-label': '1つ戻す' });
  const clear = button(labels('全部消す', '消す'), () => {
    if (mode === 'ink') {
      pad.clear();
    } else {
      typing.set('');
      typing.focus();
    }
  }, { class: 'btn btn-sub', 'aria-label': '全部消す' });
  const close = () => screen.close();
  const form = h('form', { class: 'answer', novalidate: true },
    pad.el,
    h('div', { class: 'answer-head' },
      h('button', { type: 'button', class: 'answer-topic', onclick: close }, h('span', {}, topic)),
      button('お題を見る', close, { class: 'btn-text' })),
    h('div', { class: 'answer-area' }, typing.el),
    pad.note, status,
    h('div', { class: 'answer-tools' }, undo, clear, modeButton, submit));
  const screen = layer(ctx, { class: 'answer-screen', 'aria-label': '回答を書く' }, form);

  const mine = h('span', { class: 'board-answer' });
  const receipt = h('div', { class: 'mine', hidden: true },
    h('div', { class: 'board' }, mine),
    h('p', {}, '提出しました。公開されるまで書き直せます。'));

  let mode;
  let saved;
  let sending = false;

  function setMode(next) {
    mode = next;
    const isInk = mode === 'ink';
    const [long, short] = isInk ? ['文字で入力', '文字'] : ['手書きで書く', '手書き'];
    modeButton.replaceChildren(...labels(long, short));
    modeButton.setAttribute('aria-label', long);
    form.classList.toggle('is-ink', isInk);
    for (const el of [pad.el, pad.note]) el.hidden = !isInk;
    typing.el.hidden = isInk;
    status.textContent = '';
    followKeyboard();
  }

  // スマホのキーボードが出ている間は、残った範囲に画面を縮める
  function followKeyboard() {
    const visible = window.visualViewport;
    const shrink = visible && screen.isOpen() && mode === 'text' && Math.abs(visible.scale - 1) < 0.01;
    form.style.height = shrink ? `${visible.height}px` : '';
    form.style.marginTop = shrink ? `${visible.offsetTop}px` : '';
  }
  window.visualViewport?.addEventListener('resize', followKeyboard);
  window.visualViewport?.addEventListener('scroll', followKeyboard);
  setMode('ink');

  // 文字の画面では、ボタン以外のどこを押しても入力を始められる
  form.addEventListener('click', (event) => {
    if (mode === 'text' && !event.target.closest('button')) typing.focus();
  });

  function showSaved(value) {
    saved = JSON.stringify(value);
    showAnswer(mine, value, 'あなた');
    receipt.hidden = false;
  }

  async function send(value) {
    sending = true;
    status.textContent = '送信中です。';
    try {
      await room.answer(n, value);
      status.textContent = '';
      showSaved(value);
      screen.close();
      announce('提出しました。');
      onSubmitted();
    } finally {
      sending = false;
    }
  }

  // 書いた回答。空なら null
  function current() {
    if (mode === 'text') return typing.value() || null;
    return pad.isEmpty() ? null : { ink: pad.value() };
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = current();
    if (value === null) {
      status.textContent = mode === 'text'
        ? '回答が空です。1〜40文字で書いてください。'
        : '回答が空です。白い画面に書いてから提出してください。';
      if (mode === 'text') typing.focus();
      return;
    }
    busy(submit, () => send(value), (error) => {
      // 送っている間に公開されると拒否され、その時はもう書く画面が無い
      const message = form.isConnected
        ? explain(error)
        : '回答は届きませんでした。先に公開されたか、お題が変わったためです。次のお題で回答してください。';
      status.textContent = message;
      toast(message);
    });
  });

  // 再読み込みした時に、出した回答を戻す。書きかけがあれば触らない
  function restore(value) {
    if (!typing.isEmpty() || !pad.isEmpty()) return;
    if (typeof value === 'string') typing.set(value);
    else pad.restore(value.ink);
    setMode(typeof value === 'string' ? 'text' : 'ink');
  }

  return {
    screen,
    receipt,
    open() {
      screen.open();
      followKeyboard();
      if (mode === 'text') typing.focus();
    },
    destroy() {
      screen.close();
      window.visualViewport?.removeEventListener('resize', followKeyboard);
      window.visualViewport?.removeEventListener('scroll', followKeyboard);
    },
    update(value) {
      // 送信中に届く値は、まだサーバーが受理していない自分の書き込み
      if (sending || !value || JSON.stringify(value) === saved) return;
      restore(value);
      showSaved(value);
    },
  };
}
