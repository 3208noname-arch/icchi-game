import { breakLines } from './line-break.js';
import { splitPhrases } from './phrases.js';
import { h } from './ui.js';

const LEAST = 16; // お題の文字の大きさ（px）
const LINE_HEIGHT = 1.25;

// お題を文節ごとに包む。行は文節の間でだけ折り返す
export const topicPhrases = (text) => splitPhrases(text).map((phrase) => h('span', { class: 'phrase' }, phrase));

// box に収まる最大の大きさで、読みやすく行を分けてお題を出す。box の大きさが変わるたびに決め直す
export function fitTopic(box, el, text) {
  const phrases = splitPhrases(text);
  let shown;
  el.style.lineHeight = LINE_HEIGHT;

  function fit() {
    const { clientWidth: width, clientHeight: height } = box;
    if (!width || !height) return;
    const most = Math.max(168, Math.round(innerWidth * 0.13));
    const { lines } = breakLines(phrases, { width, height }, { least: 24, most, lineHeight: LINE_HEIGHT });
    if (shown !== lines.join('\n')) {
      shown = lines.join('\n');
      el.replaceChildren(...lines.map((line) => h('span', { class: 'topic-line' }, line)));
    }
    // 行分けは目安の幅で決め、大きさは本当の幅を測って決める
    let low = LEAST;
    let high = most + 1;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      el.style.fontSize = `${middle}px`;
      if (el.scrollWidth <= width && el.offsetHeight <= height) low = middle;
      else high = middle;
    }
    el.style.fontSize = `${low}px`;
  }
  const observer = new ResizeObserver(fit);
  observer.observe(box);
  document.fonts.addEventListener('loadingdone', fit);
  fit();
  return () => {
    observer.disconnect();
    document.fonts.removeEventListener('loadingdone', fit);
  };
}
