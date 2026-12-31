import { isSoundOn, setSoundOn } from './sound.js';
import { button, h } from './ui.js';

const SVG = 'http://www.w3.org/2000/svg';

// 効果音の切り替え。部屋の上に置く小さいボタンと、メニューの中のボタン
export function createSoundButtons() {
  const toggle = () => {
    setSoundOn(!isSoundOn());
    show();
  };
  const wave = document.createElementNS(SVG, 'path');
  const icon = document.createElementNS(SVG, 'svg');
  const speaker = document.createElementNS(SVG, 'path');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  speaker.setAttribute('d', 'M4 9.5v5h3.5l4.5 4v-13l-4.5 4z');
  speaker.setAttribute('class', 'speaker');
  icon.append(speaker, wave);

  const small = button(icon, toggle, { class: 'btn btn-sub btn-sound', 'aria-label': '効果音' });
  const label = h('span');
  const large = button(label, toggle, { class: 'btn btn-sub' });

  function show() {
    const on = isSoundOn();
    wave.setAttribute('d', on ? 'M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11' : 'M16 9.5l5 5M21 9.5l-5 5');
    small.setAttribute('aria-pressed', String(on));
    small.title = on ? '効果音を消す' : '効果音を出す';
    label.textContent = on ? '効果音を消す' : '効果音を出す';
  }
  show();
  return { small, large };
}
