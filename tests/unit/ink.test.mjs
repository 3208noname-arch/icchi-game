import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { INK_MAX, addPoint, cropOf, decodeInk, encodeInk, fitView, growSheet, inkLength, strokePath, thin } from '../../js/ink.js';
import { DISNEY, KANA, distance, smooth, tracePath } from '../ink-sample.mjs';

const PHONE = { x: 0, y: 0, width: 375, height: 812 };
const PC = { x: 0, y: 0, width: 1280, height: 800 };
const near = (actual, expected, gap) => assert.ok(Math.abs(actual - expected) <= gap, `${actual} と ${expected}`);

test('線は符号化して戻すと同じ座標になる', () => {
  const sheet = { x: 0, y: 0, width: 7775, height: 100 };
  const strokes = [[[1, 2], [7775, 100], [35, 36]], [[500, 1]]];
  assert.equal(encodeInk(sheet, [[[1, 2]]]), '5zz02s-00602');
  assert.deepEqual(decodeInk(encodeInk(sheet, strokes)), { sheet, strokes });
});

test('縦長でも横長でも、縦横の比と位置が変わらない', () => {
  for (const sheet of [PHONE, PC, { x: -40, y: 25.5, width: 500, height: 333 }]) {
    const square = [[0.2, 0.2], [0.2, 0.4]].map(([x, y]) => [sheet.x + x * sheet.width, sheet.y + y * sheet.width]);
    const corner = [sheet.x + sheet.width, sheet.y + sheet.height];
    const { sheet: saved, strokes } = decodeInk(encodeInk(sheet, [square, [corner]]));
    const unit = Math.max(sheet.width, sheet.height) / 7775; // 保存した1目盛りの、画面での長さ
    near(saved.width / saved.height, sheet.width / sheet.height, 0.001);
    square.forEach(([x, y], i) => {
      near(strokes[0][i][0] * unit, x - sheet.x, unit);
      near(strokes[0][i][1] * unit, y - sheet.y, unit);
    });
    assert.deepEqual(strokes[1], [[saved.width, saved.height]]);
  }
});

test('壊れた入力は null になる', () => {
  const broken = [
    undefined, null, 12, {}, '', '-', '000', '5zz5zz', '5zz5zz-', '-00000', '5zz5zz-0000', '5zz5zz-000000',
    '5zz5zz--00000', '5zz5zz-00000-', '5ZZ5ZZ-00000', '5zz5zz-00 00', 'M0 0', '5zz5zz-00000\n', '<b>5zz-00000', '5zz5zz-０0000',
    '0005zz-00000', // 幅が 0
    '6005zz-00000', // 幅が 7776
    '001001-00602', // 面の外
    '001001-zzzzz',
    `5zz5zz-${'0'.repeat(INK_MAX)}`,
  ];
  for (const ink of broken) assert.equal(decodeInk(ink), null, String(ink).slice(0, 20));
});

test('近すぎる点は間引き、点を打っただけの線は残す', () => {
  const strokes = [];
  addPoint(strokes, [10, 10], true, 2);
  addPoint(strokes, [11, 11], false, 2);
  addPoint(strokes, [12, 11], false, 2);
  addPoint(strokes, [12, 11], true, 2);
  assert.deepEqual(strokes, [[[10, 10], [12, 11]], [[12, 11]]]);
});

test('上限まで書くと足せなくなり、書いた分はそのまま読める', () => {
  const sheet = { x: 0, y: 0, width: 7775, height: 7775 };
  const strokes = [];
  let added = 0;
  while (addPoint(strokes, [(added * 37) % 7776, (added * 91) % 7776], added % 50 === 0)) added += 1;
  const ink = encodeInk(sheet, strokes);
  assert.ok(ink.length <= INK_MAX && ink.length > INK_MAX - 10, String(ink.length));
  assert.equal(strokes.flat().length, added);
  assert.deepEqual(decodeInk(ink).strokes, strokes);
  // 1本戻せば、また書ける
  strokes.pop();
  assert.equal(addPoint(strokes, [1, 1], true), true);
});

test('上限はルールと同じ', async () => {
  const rules = await readFile(new URL('../../database.rules.json', import.meta.url), 'utf8');
  assert.ok(rules.includes(`length <= ${INK_MAX}`));
});

test('画面の形が変わっても、書いた面は全部入り、外に書けば面が広がる', () => {
  for (const [width, height] of [[375, 812], [812, 375], [1280, 800], [375, 400]]) {
    const view = fitView(PHONE, width, height);
    for (const [x, y] of [[0, 0], [PHONE.width, PHONE.height]]) {
      const [left, top] = [(x - view.x) * view.scale, (y - view.y) * view.scale];
      assert.ok(left >= -0.01 && left <= width + 0.01 && top >= -0.01 && top <= height + 0.01, `${width}x${height}`);
    }
  }
  assert.deepEqual(growSheet(PHONE, [-100, 900]), { x: -100, y: 0, width: 475, height: 900 });
  assert.deepEqual(growSheet(PHONE, [100, 100]), PHONE);
});

test('切り出しは線を余白つきで囲み、点1つでは拡大しすぎない', () => {
  const small = cropOf({ sheet: PC, strokes: [[[1000, 700], [1200, 780]]] });
  assert.ok(small.x < 1000 && small.y < 700 && small.x + small.width > 1200 && small.y + small.height > 780);
  assert.ok(small.width < 260);
  const dot = cropOf({ sheet: PC, strokes: [[[1279, 799]]] });
  assert.ok(dot.width > 128, String(dot.width));
  near(dot.x + dot.width / 2, 1279, 0.01);
  near(dot.y + dot.height / 2, 799, 0.01);
});

test('path には数値と命令だけが入る', () => {
  for (const points of [...DISNEY, [[5, 5]], [[-1.234567, 0.1], [3, 4]]]) assert.match(strokePath(points), /^M[-\d. MQLl]+$/);
});

// 画面での実際の動き。1px か 8px ごとに整数の位置が届き、近すぎる点は書く面と同じ基準で間引かれる
function write(points, { near: gap, every }) {
  const strokes = [];
  let since = every;
  points.forEach((to, i) => {
    const from = points[i - 1] ?? to;
    const parts = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1])));
    for (let n = 1; n <= parts; n += 1) {
      since += 1;
      if (since < every && !(i === points.length - 1 && n === parts)) continue;
      since = 0;
      const point = [0, 1].map((axis) => Math.round(from[axis] + ((to[axis] - from[axis]) * n) / parts));
      addPoint(strokes, point, !strokes.length, gap);
    }
  });
  return strokes[0];
}
const SCREENS = { 375: { near: 812 / 400, size: 70 }, 1280: { near: 1280 / 400, size: 160 } };

test('書き終えた線は、見た目が0.5pxもずれずに点が減る', (t) => {
  for (const [screen, { near: gap, size }] of Object.entries(SCREENS)) {
    const shapes = {
      円: [Array.from({ length: 200 }, (_, i) => [300 + Math.sin(i / 199 * Math.PI * 2) * size, 300 - Math.cos(i / 199 * Math.PI * 2) * size])],
      小さい円: [Array.from({ length: 60 }, (_, i) => [300 + Math.sin(i / 59 * Math.PI * 2) * 8, 300 - Math.cos(i / 59 * Math.PI * 2) * 8])],
      ジグザグ: [Array.from({ length: 12 }, (_, i) => [20 + (i * size) / 5, i % 2 ? 20 : 20 + size])],
      ひらがな: KANA.map((points) => smooth(points, 24).map((point) => point.map((value) => (value * size) / 100))),
    };
    for (const every of [1, 8]) {
      for (const [name, strokes] of Object.entries(shapes)) {
        const before = strokes.map((points) => write(points, { near: gap, every }));
        const after = before.map((points) => thin(points, 0.45));
        const drift = Math.max(...before.map((points, i) => distance(tracePath(strokePath(points)), tracePath(strokePath(after[i])))));
        const [long, short] = [inkLength(before), inkLength(after)];
        const count = (length) => Math.floor(((INK_MAX - 6) / (length - 6)) * 5);
        t.diagnostic(`${screen}px ${every}pxごと ${name}: ${long}→${short}文字、ずれ ${drift.toFixed(2)}px${name === 'ひらがな' ? `、${size}pxの字が ${count(long)}→${count(short)}字` : ''}`);
        assert.ok(drift <= 0.5, `${screen} ${name} が ${drift}px ずれた`);
        assert.ok(short <= long, name);
        if (every === 1 && name !== '小さい円') assert.ok(short < long * 0.5, `${screen} ${name} が減らない`);
        after.forEach((points, i) => {
          assert.deepEqual([points[0], points.at(-1)], [before[i][0], before[i].at(-1)]);
          assert.ok(points.every((point) => before[i].includes(point)));
        });
      }
    }
  }
});

test('点1つや2つの線、行って戻る線も、形を保って減らす', () => {
  for (const points of [[[5, 5]], [[5, 5], [9, 9]]]) assert.deepEqual(thin(points, 0.45), points);
  const there = Array.from({ length: 50 }, (_, i) => [i * 3, 0]);
  const back = there.toReversed().slice(1);
  const after = thin([...there, ...back], 0.45);
  assert.ok(after.length < 12);
  assert.ok(Math.max(...tracePath(strokePath(after)).map(([x]) => x)) > 145);
});
