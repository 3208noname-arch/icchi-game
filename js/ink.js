// 手書きの線の持ち方と計算だけを置く。画面には依存しない
//
// 線は [[x, y], …] の点の並びで、手書きはその配列。縦と横の1目盛りは同じ長さなので、
// 縦横比の違う画面に出してもゆがまない。
//
// 保存する形: 「描いた面の幅3文字＋高さ3文字」-「線」-「線」…（すべて36進）
// 長い方の辺を 7775 とし、1点は x × 7776 + y を5文字で書く（36の5乗 = 7776の2乗）。

const LONG = 7775;
const POINT = 5;
const HEADER = 6;
export const INK_MAX = 20000; // database.rules.json の上限とそろえる

const code = (value, length) => value.toString(36).padStart(length, '0');

// sheet は描いた面 { x, y, width, height }。線はすべてこの中にある
export function encodeInk(sheet, strokes) {
  const scale = LONG / Math.max(sheet.width, sheet.height);
  const size = (value) => Math.max(1, Math.round(value * scale));
  const width = size(sheet.width);
  const height = size(sheet.height);
  const point = ([x, y]) => {
    const column = clamp(Math.round((x - sheet.x) * scale), width);
    return code(column * (LONG + 1) + clamp(Math.round((y - sheet.y) * scale), height), POINT);
  };
  return [code(width, 3) + code(height, 3), ...strokes.map((points) => points.map(point).join(''))].join('-');
}

// 他の端末から届く値なので、形と範囲を確かめる。壊れていたら null
export function decodeInk(ink) {
  if (typeof ink !== 'string' || ink.length > INK_MAX || !/^[0-9a-z]{6}(?:-[0-9a-z]+)+$/.test(ink)) return null;
  const [header, ...lines] = ink.split('-');
  const width = parseInt(header.slice(0, 3), 36);
  const height = parseInt(header.slice(3), 36);
  if (width < 1 || height < 1 || width > LONG || height > LONG) return null;
  const strokes = [];
  for (const line of lines) {
    if (line.length % POINT !== 0) return null;
    const points = [];
    for (let i = 0; i < line.length; i += POINT) {
      const value = parseInt(line.slice(i, i + POINT), 36);
      const x = Math.floor(value / (LONG + 1));
      const y = value % (LONG + 1);
      if (x > width || y > height) return null;
      points.push([x, y]);
    }
    strokes.push(points);
  }
  return { sheet: { x: 0, y: 0, width, height }, strokes };
}

// 保存した時の文字数
export function inkLength(strokes) {
  return strokes.reduce((sum, points) => sum + 1 + points.length * POINT, HEADER);
}

// 点を1つ足す。start なら新しい線を始め、続きなら near より近い点を間引く。
// 保存できる長さを超える時は足さずに false を返す
export function addPoint(strokes, point, start, near = 0) {
  const current = strokes.at(-1);
  if (!start) {
    const last = current.at(-1);
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) < near) return true;
  }
  if (inkLength(strokes) + POINT + (start ? 1 : 0) > INK_MAX) return false;
  if (start) strokes.push([point]);
  else current.push(point);
  return true;
}

// 書き終えた線の点を減らす。strokePath でつないだ曲線が、元の曲線から tolerance より離れない所まで抜く。
// 点は曲線の上ではなく曲線を引っぱる位置にあるので、点の並びではなく、描いた曲線どうしを比べる
export function thin(points, tolerance) {
  const step = tolerance * 4;
  const original = []; // 元の曲線。i 番目の点が引っぱる部分は starts[i] から starts[i + 1] まで
  const starts = [0];
  for (let i = 0; i < points.length; i += 1) {
    addCurve(original, (j) => points[j], points.length, i, step);
    starts.push(original.length);
  }
  const kept = points.map((_, i) => i);
  const needed = new Set(); // 抜けないと分かった点。近くの点が抜けたら調べ直す
  let removed = true;
  while (removed) {
    removed = false;
    for (let k = 1; k < kept.length - 1; k += 1) {
      if (needed.has(kept[k])) continue;
      const at = (j) => points[kept[j < k ? j : j + 1]];
      const count = kept.length - 1;
      const next = [];
      addCurve(next, at, count, k - 1, step);
      addCurve(next, at, count, k, step);
      if (count === 2) next.push(at(0), at(1));
      const part = (from, to) => original.slice(starts[kept[Math.max(0, from)]], starts[kept[Math.min(count, to)] + 1]);
      if (isNear(next, part(k - 2, k + 2), tolerance) && isNear(part(k - 1, k + 1), next, tolerance)) {
        for (const i of kept.slice(Math.max(0, k - 2), k + 3)) needed.delete(i);
        kept.splice(k, 1); // 次の点は飛ばし、まんべんなく抜く
        removed = true;
      } else {
        needed.add(kept[k]);
      }
    }
  }
  return kept.map((i) => points[i]);
}

// strokePath の曲線のうち、i 番目の点が引っぱる部分を、短い間隔の点にして curve に足す
function addCurve(curve, at, count, i, step) {
  if (i < 1 || i > count - 2) return;
  const [x, y] = at(i);
  const [beforeX, beforeY] = at(i - 1);
  const [afterX, afterY] = at(i + 1);
  const [fromX, fromY] = i === 1 ? [beforeX, beforeY] : [(beforeX + x) / 2, (beforeY + y) / 2];
  const [toX, toY] = [(x + afterX) / 2, (y + afterY) / 2];
  const length = Math.hypot(x - fromX, y - fromY) + Math.hypot(toX - x, toY - y);
  const parts = Math.min(64, Math.max(2, Math.ceil(length / step)));
  for (let n = 0; n <= parts; n += 1) {
    const t = n / parts;
    const [a, b, c] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
    curve.push([a * fromX + b * x + c * toX, a * fromY + b * y + c * toY]);
  }
  if (i === count - 2) curve.push([afterX, afterY]);
}

// points を順にたどる間、いつも折れ線 line から limit 以内にいられるか。line の上は戻らずに進む
function isNear(points, line, limit) {
  let i = 1;
  for (const [x, y] of points) {
    for (; i < line.length; i += 1) {
      const [ax, ay] = line[i - 1];
      const dx = line[i][0] - ax;
      const dy = line[i][1] - ay;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if ((ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2 <= limit * limit) break;
    }
    if (i === line.length) return false;
  }
  return true;
}

function clamp(value, max) {
  return Math.min(max, Math.max(0, value));
}

// 面を、点が入る所まで広げる
export function growSheet({ x, y, width, height }, [px, py]) {
  const left = Math.min(x, px);
  const top = Math.min(y, py);
  return { x: left, y: top, width: Math.max(x + width, px) - left, height: Math.max(y + height, py) - top };
}

// 面の全体が、幅 width 高さ height の画面の真ん中に収まる見え方。x と y は画面の左上にあたる座標
export function fitView(sheet, width, height) {
  const scale = Math.min(width / sheet.width, height / sheet.height);
  return {
    scale,
    x: sheet.x - (width / scale - sheet.width) / 2,
    y: sheet.y - (height / scale - sheet.height) / 2,
  };
}

// フリップに出す時に切り出す範囲。線のある所に余白を付け、小さい絵は拡大しすぎないようにする
export function cropOf({ sheet, strokes }) {
  const [first, ...rest] = strokes.flat();
  const box = rest.reduce(growSheet, { x: first[0], y: first[1], width: 0, height: 0 });
  const least = Math.max(sheet.width, sheet.height) * 0.12;
  const margin = Math.max(box.width, box.height, least) * 0.07;
  const width = Math.max(box.width, least) + margin * 2;
  const height = Math.max(box.height, least * 0.7) + margin * 2; // 板と同じ 10:7。横に長い字まで小さくしない
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}

// 点の間をなめらかにつないだ path。数値だけから組み立てる
export function strokePath(points) {
  const [first, ...rest] = points.map((point) => point.map((value) => Math.round(value * 100) / 100));
  let d = `M${first[0]} ${first[1]}`;
  if (rest.length === 0) return `${d}l.01 0`; // 点だけの線も丸く出す
  for (let i = 0; i < rest.length - 1; i += 1) {
    const [x, y] = rest[i];
    const [nextX, nextY] = rest[i + 1];
    d += `Q${x} ${y} ${(x + nextX) / 2} ${(y + nextY) / 2}`;
  }
  const [x, y] = rest.at(-1);
  return `${d}L${x} ${y}`;
}
