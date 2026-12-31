// お題を、行を分けてよい所で区切る。「テーマパ／ークと」のように言葉の途中で折らないため
const CUE = 'と(?:いえば|言えば|いったら|言ったら|聞いて|きいて)'; // 「といえば」の前では必ず区切る
const BEFORE_CUE = new RegExp(`(?=${CUE})`);
const AT_CUE = new RegExp(`^${CUE}`);
const TAIL = /^(?:[ぁ-ん]$|[\p{P}\p{S}ーっゃゅょ々\s])/u; // 助詞、記号、行の頭に置けない字は前の言葉に付ける
// 開きかっこは次の言葉に付けるので、TAIL から外す
const OPEN = /^[「『（(<]/;
const HEAD = /(?:^\p{Script=Han}|[「『（(])$/u; // 「元タレント」の元のような1文字と開きかっこは、次の言葉に付ける

export function splitPhrases(text) {
  if (!Intl.Segmenter) return [text];
  const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
  return text.split(BEFORE_CUE).flatMap((part) => {
    const cue = part.match(AT_CUE)?.[0];
    const phrases = cue ? [cue] : [];
    for (const { segment } of segmenter.segment(part.slice(cue?.length ?? 0))) {
      const last = phrases.at(-1);
      if (last && ((TAIL.test(segment) && !OPEN.test(segment)) || HEAD.test(last))) phrases[phrases.length - 1] += segment;
      else phrases.push(segment);
    }
    return phrases;
  });
}
