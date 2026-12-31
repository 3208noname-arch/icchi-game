import { INK_MAX, addPoint, cropOf, decodeInk, encodeInk, fitView, growSheet, inkLength, strokePath, thin } from './ink.js';
import { h } from './ui.js';

const SVG = 'http://www.w3.org/2000/svg';
const DRIFT = 0.45; // 点を減らす時に許す、画面上のずれ（px）

function createSvg() {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'ink');
  return svg;
}

function setViewBox(svg, { x, y, width, height }) {
  svg.setAttribute('viewBox', [x, y, width, height].join(' '));
}

function drawStrokes(svg, strokes) {
  svg.replaceChildren(...strokes.map((points) => {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', strokePath(points));
    return path;
  }));
}

// 保存された手書きを、線のある範囲だけ切り出して見せる。壊れていたら null
export function inkPicture(ink, label) {
  const drawing = decodeInk(ink);
  if (!drawing) return null;
  const svg = createSvg();
  setViewBox(svg, cropOf(drawing));
  drawStrokes(svg, drawing.strokes);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  return svg;
}

// フリップの答えの欄に、文字か手書きを出す。owner は「けんさん」のような持ち主
export function showAnswer(el, value, owner) {
  const isInk = typeof value === 'object' && value !== null;
  const picture = isInk && inkPicture(value.ink, `${owner}の手書きの回答`);
  const text = picture ? '' : isInk ? '表示できません' : (value ?? '無回答');
  el.replaceChildren(picture || text);
  el.classList.toggle('is-ink', Boolean(picture));
  el.classList.toggle('is-blank', !picture && typeof value !== 'string');
  el.classList.toggle('is-mid', text.length > 5 && text.length <= 12);
  el.classList.toggle('is-long', text.length > 12);
}

// 指・ペン・マウスで書く面。画面いっぱいに広げて使う。
// 書いている間は onDrawing(true) を呼び、上に重ねたボタンを止めてもらう
export function createInkPad(onDrawing) {
  let strokes = [];
  let sheet = null; // 線がすべて入る面。画面の大きさが変わっても、これが全部見えるように出す
  let view = null; // いまの見え方
  let raw = null; // いま書いている線の、減らす前の点
  let pointer = null; // いま書いている指。2本目からは無視する
  const svg = createSvg();
  svg.setAttribute('aria-hidden', 'true');
  const guide = h('span', { class: 'pad-guide', 'aria-hidden': 'true' }, 'ここに書く');
  const el = h('div', { class: 'pad', role: 'img', 'aria-label': '手書きの欄。指、ペン、マウスで書きます。' }, svg, guide);
  const note = h('p', { class: 'pad-note', role: 'alert' });

  function load(nextStrokes, nextSheet) {
    const isSame = nextSheet === sheet && nextStrokes.length > 0;
    stop();
    strokes = nextStrokes;
    sheet = nextSheet;
    note.textContent = '';
    drawStrokes(svg, strokes);
    guide.hidden = strokes.length > 0;
    if (!isSame) look(); // 1つ戻しただけの時は、残りの線を動かさない
  }

  function look() {
    const { width, height } = svg.getBoundingClientRect();
    if (!width || !height) return; // 閉じている間
    if (!strokes.length) sheet = { x: 0, y: 0, width, height };
    view = fitView(sheet, width, height);
    setViewBox(svg, { ...view, width: width / view.scale, height: height / view.scale });
  }
  new ResizeObserver(look).observe(svg);

  function add(event, start) {
    const box = svg.getBoundingClientRect();
    const point = [
      view.x + Math.min(box.width, Math.max(0, event.clientX - box.left)) / view.scale,
      view.y + Math.min(box.height, Math.max(0, event.clientY - box.top)) / view.scale,
    ];
    const near = Math.max(2, Math.max(box.width, box.height) / 400) / view.scale;
    const put = () => addPoint(strokes, point, start, near);
    // 長い線の途中で上限に当たったら、そこまでの点を減らして続ける
    if (put() || (!start && shrink() && put())) {
      if (start) raw = [];
      if (strokes.at(-1).at(-1) === point) raw.push(point);
      sheet = growSheet(sheet, point);
      return true;
    }
    stop();
    note.textContent = '線が多く、これ以上は書けません。このまま提出するか、「1つ戻す」で減らしてください。';
    return false;
  }

  // いま書いている線の点を減らす。続きを書ける余裕ができたら true
  function shrink() {
    strokes[strokes.length - 1] = thin(raw, DRIFT / view.scale);
    return INK_MAX - inkLength(strokes) > 100;
  }

  function stop() {
    if (raw) {
      shrink();
      raw = null;
      svg.lastChild.setAttribute('d', strokePath(strokes.at(-1)));
    }
    pointer = null;
    onDrawing(false);
  }

  el.addEventListener('pointerdown', (event) => {
    if (pointer !== null || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    if (!add(event, true)) return;
    drawStrokes(svg, strokes);
    pointer = event.pointerId;
    el.setPointerCapture(pointer);
    onDrawing(true);
    guide.hidden = true;
  });
  el.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointer) return;
    // 1回の通知にまとめられた途中の点も拾い、速く書いても角ばらないようにする
    const events = event.getCoalescedEvents?.() ?? [];
    (events.length ? events : [event]).every((each) => add(each, false));
    svg.lastChild.setAttribute('d', strokePath(strokes.at(-1)));
  });
  for (const type of ['pointerup', 'pointercancel']) {
    el.addEventListener(type, (event) => {
      if (event.pointerId === pointer) stop();
    });
  }

  return {
    el,
    note,
    undo: () => load(strokes.slice(0, -1), sheet),
    clear: () => load([], null),
    isEmpty: () => strokes.length === 0,
    value: () => encodeInk(sheet, strokes),
    restore(ink) {
      const drawing = decodeInk(ink);
      if (drawing) load(drawing.strokes, drawing.sheet);
    },
  };
}
