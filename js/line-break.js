const NEAR = 0.9; // 文字の大きさの差がここまでなら、読みやすい分け方の方を選ぶ
const SHORT = 2; // この字数以下だけの行は作らない
const CUE = /^と(?:いえば|言えば|いったら|言ったら|聞いて|きいて)/;
const NARROW = /^[ -~｡-ﾟ]$/; // 半角の英数字、記号、カナ
// 見た目の1文字。つながった絵文字、旗、結合文字をひとまとまりにする
const LETTER = /\p{RI}\p{RI}|.(?:[\p{M}\p{EMod}]|\u{200d}.)*/gsu;
// 行の頭に置けない字。句読点、閉じかっこ、長音、小書き
const NO_HEAD = /^[、。，．・：；？！…‥,.:;?!」』）】〕］｝〉》”’)}\]ー〜々ゝゞヽヾぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ｡､｣･ｰﾞﾟｧ-ｯ]/;

// 文字の幅の目安（全角を1とする）。フォントを測らないので、どのブラウザでも同じ行分けになる
const lettersOf = (text) => text.match(LETTER) ?? [];
const widthOf = (text) => lettersOf(text).reduce((sum, letter) => sum + (NARROW.test(letter) ? 0.6 : 1), 0);

// 文節の間だけで分ける組み合わせから、box に一番大きく入り、長さのそろうものを選ぶ。
// size は文字の大きさの目安（px）。least より小さくしないと入らない長い文節だけは、途中で切る
export function breakLines(phrases, box, { least, most, lineHeight }) {
  const parts = phrases.flatMap((phrase) => chop(phrase, box.width / least));
  const widths = parts.map(widthOf);
  const cue = parts.findIndex((part) => CUE.test(part));
  const choices = [];
  for (let count = 1; count <= parts.length; count += 1) {
    const tall = Math.min(most, box.height / (count * lineHeight));
    for (const head of cue > 0 && count > 1 ? [cue, -1] : [-1]) {
      const widest = split(parts, widths, count, head, (width, worst) => Math.max(width, worst));
      if (!widest) continue;
      const size = Math.min(tall, box.width / widest.cost);
      // 大きさを保ったまま、長さをそろえる
      const even = split(parts, widths, count, head, (width, sum) => (width * size > box.width + 0.01 ? Infinity : width ** 2 + sum));
      choices.push({ size, lines: even.lines, hasHead: even.lines.some((line) => CUE.test(line)), cost: even.cost });
    }
  }
  const best = Math.max(...choices.map(({ size }) => size));
  const [{ size, lines }] = choices
    .filter((choice) => choice.size >= best * NEAR)
    .sort((a, b) => b.hasHead - a.hasHead || a.lines.length - b.lines.length || a.cost - b.cost);
  return { size, lines };
}

// parts を count 行に分ける。cost(行の幅, 残りの行の値) が一番小さい分け方を返す。
// head 番目があれば、必ずそこから行を始める。短すぎる行ができる分け方しか無ければ null
function split(parts, widths, count, head, cost) {
  const memo = new Map();
  function from(start, rest) {
    if (start === parts.length || rest === 0) return start === parts.length && rest === 0 ? { cost: 0, lines: [] } : null;
    const key = start * 100 + rest;
    if (memo.has(key)) return memo.get(key);
    let best = null;
    let line = '';
    let width = 0;
    for (let end = start + 1; end <= parts.length - rest + 1; end += 1) {
      if (end - 1 === head && end - 1 > start) break;
      line += parts[end - 1];
      width += widths[end - 1];
      if (count > 1 && lettersOf(line).length <= SHORT) continue;
      const tail = from(end, rest - 1);
      if (!tail) continue;
      const total = cost(width, tail.cost);
      if (total < Infinity && (!best || total < best.cost)) best = { cost: total, lines: [line, ...tail.lines] };
    }
    memo.set(key, best);
    return best;
  }
  return from(0, count);
}

// 幅 limit に入らない文節を、入る長さに切る。行の頭に置けない字は前の行に付けるが、続きすぎる時は切る
function chop(phrase, limit) {
  if (widthOf(phrase) <= limit) return [phrase];
  const pieces = [''];
  for (const letter of lettersOf(phrase)) {
    const width = widthOf(pieces.at(-1) + letter);
    if (pieces.at(-1) && width > (NO_HEAD.test(letter) ? limit + 2 : limit - 1)) pieces.push('');
    pieces[pieces.length - 1] += letter;
  }
  return pieces;
}
