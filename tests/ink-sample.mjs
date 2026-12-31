// 「ディズニー」と読める線。1000×700 の座標で持つ
const shift = (dx, strokes) => strokes.map((points) => points.map(([x, y]) => [x + dx, y]));
const DAKUTEN = [[[140, 200], [155, 232]], [[168, 188], [183, 220]]];
export const DISNEY = [
  ...shift(30, [[[35, 240], [120, 240]], [[8, 315], [155, 310]], [[88, 315], [84, 390], [66, 440], [35, 475]], ...DAKUTEN]),
  ...shift(215, [[[125, 330], [90, 375], [35, 412]], [[86, 380], [86, 485]]]),
  ...shift(400, [[[15, 255], [128, 250], [104, 335], [62, 405], [12, 460]], [[84, 380], [146, 458]], ...DAKUTEN]),
  ...shift(600, [[[32, 285], [128, 282]], [[8, 440], [155, 436]]]),
  ...shift(790, [[[8, 362], [165, 354]]]),
];

// 「あのしるん」。1文字を 100×100 の枠に置き、通る点の間を曲線でつなぐ
export const KANA = [
  ...shift(0, [[[20, 26], [50, 27], [80, 22]], [[44, 8], [42, 40], [45, 70], [52, 88]],
    [[66, 38], [58, 60], [42, 80], [26, 86], [18, 74], [28, 56], [52, 46], [74, 50], [86, 66], [78, 84], [60, 94]]]),
  ...shift(100, [[[52, 20], [46, 50], [32, 78], [18, 74], [14, 54], [26, 30], [52, 18], [78, 28], [88, 52], [78, 76], [58, 90]]]),
  ...shift(200, [[[34, 8], [32, 40], [33, 72], [46, 88], [66, 84], [82, 66]]]),
  ...shift(300, [[[24, 14], [50, 14], [74, 11]], [[74, 11], [50, 34], [20, 62]],
    [[20, 62], [44, 46], [70, 46], [84, 64], [76, 84], [54, 92], [38, 84], [44, 72], [58, 76], [62, 90]]]),
  ...shift(400, [[[56, 8], [40, 40], [16, 90]], [[16, 90], [32, 58], [46, 50], [54, 62], [56, 82], [68, 88], [84, 70], [92, 54]]]),
];

// 通る点の間を、なめらかな曲線の細かい点にする（Catmull-Rom）
export const smooth = (points, steps) => points.flatMap((to, i) => {
  if (i === 0) return [to];
  const from = points[i - 1];
  const before = points[i - 2] ?? from;
  const after = points[i + 1] ?? to;
  return Array.from({ length: steps }, (_, n) => {
    const t = (n + 1) / steps;
    return [0, 1].map((axis) => 0.5 * (2 * from[axis] + (to[axis] - before[axis]) * t
      + (2 * before[axis] - 5 * from[axis] + 4 * to[axis] - after[axis]) * t ** 2
      + (3 * from[axis] - before[axis] - 3 * to[axis] + after[axis]) * t ** 3));
  });
});

// 1000×700 の座標を、画面の box（省くと書く面の全体）の真ん中に、ゆがませずに置く
export async function onPad(page, box) {
  const { x, y, width, height } = box ?? (await page.locator('.pad').boundingBox());
  const scale = Math.min(width / 1000, height / 700);
  return ([px, py]) => ({
    x: x + width / 2 + (px - 500) * scale,
    y: y + height / 2 + (py - 350) * scale,
  });
}

export async function draw(page, strokes, box) {
  const at = await onPad(page, box);
  for (const [first, ...rest] of strokes) {
    const start = at(first);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (const point of rest) {
      const { x, y } = at(point);
      await page.mouse.move(x, y, { steps: 8 });
    }
    await page.mouse.up();
  }
}

export const linesOf = (scope) => scope.locator('.ink path').evaluateAll((els) => els.map((el) => el.getAttribute('d')));

// path の文字列をたどった細かい点。js/ink.js の計算は使わない
export function tracePath(d) {
  const points = [];
  for (const [command] of d.matchAll(/[MQLl][^MQLl]*/g)) {
    const values = command.slice(1).trim().split(/\s+/).map(Number);
    const from = points.at(-1);
    if (command[0] === 'M') points.push(values);
    if (command[0] === 'l') points.push([from[0] + values[0], from[1] + values[1]]);
    const [pull, to] = command[0] === 'Q' ? [values.slice(0, 2), values.slice(2)] : [null, values];
    if (command[0] !== 'Q' && command[0] !== 'L') continue;
    for (let i = 1; i <= 24; i += 1) {
      const t = i / 24;
      points.push([0, 1].map((axis) => (pull
        ? (1 - t) ** 2 * from[axis] + 2 * t * (1 - t) * pull[axis] + t * t * to[axis]
        : from[axis] + (to[axis] - from[axis]) * t)));
    }
  }
  return points;
}

// 2つの曲線が、いちばん離れている所の距離
export function distance(a, b) {
  const farthest = (points, line) => Math.max(...points.map(([x, y]) => Math.min(...line.slice(1).map((to, i) => {
    const [ax, ay] = line[i];
    const [dx, dy] = [to[0] - ax, to[1] - ay];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + dx * t - x, ay + dy * t - y);
  }))));
  const some = (points) => points.filter((_, i) => i % 5 === 0);
  return Math.max(farthest(some(a), b), farthest(some(b), a));
}
