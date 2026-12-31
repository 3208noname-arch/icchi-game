import { PASS_MIN, addTopics, cleanPassphrase, createDeck, deckIdOf, findDeck, recentDecks, rememberDeck } from './deck.js';
import { TOPIC_MAX } from './logic.js';
import { button, field, form, h, toast } from './ui.js';

// 合言葉でお題帳を開く。無ければ名前を付けて作る。部屋の設定とお題帳の画面で共有する
export function deckPicker(store, onPick) {
  const el = h('div', { class: 'deck-picker' });
  const pick = async (deck) => {
    rememberDeck(deck);
    await onPick(deck);
  };

  function showOpen() {
    const pass = field('合言葉', { maxlength: 100 }, {
      hint: `${PASS_MIN}文字以上。短い合言葉は、知らない人と重なって同じお題帳が開くことがあります。`,
    });
    const recents = recentDecks();
    el.replaceChildren(
      recents.length
        ? h('div', { class: 'recent' },
            h('p', {}, '最近開いたお題帳'),
            h('ul', {}, recents.map((deck) => h('li', {}, button(deck.name, () => openRecent(deck), { class: 'btn btn-sub' })))))
        : '',
      form({ class: 'inline-form' }, 'お題帳を開く', async () => {
        if ([...cleanPassphrase(pass.input.value)].length < PASS_MIN) {
          pass.fail(`合言葉が短すぎます。${PASS_MIN}文字以上で入れてください。`);
          return;
        }
        pass.fail('');
        const id = await deckIdOf(pass.input.value);
        const deck = await findDeck(store, id);
        if (deck) await pick(deck);
        else showCreate(id);
      }, pass.el),
    );
  }

  async function openRecent({ id }) {
    const deck = await findDeck(store, id);
    if (deck) await pick(deck);
    else toast('お題帳が見つかりませんでした。合言葉を入れて作り直してください。');
  }

  function showCreate(id) {
    const name = field('お題帳の名前', { maxlength: 20 }, { hint: '例：いつものメンバー' });
    el.replaceChildren(
      h('p', {}, 'この合言葉のお題帳は、まだありません。名前を付けると新しく作れます。'),
      form({ class: 'inline-form' }, 'お題帳を作る', async () => {
        const text = name.input.value.trim();
        if (!text) {
          name.fail('名前が空です。1〜20文字で入れてください。');
          return;
        }
        await pick(await createDeck(store, id, text));
        showOpen();
      }, name.el),
      button('合言葉を入れ直す', showOpen, { class: 'btn-text' }),
    );
    name.input.focus();
  }

  showOpen();
  return el;
}

export function addTopicsForm(store, getDeckId, getName) {
  const lines = field('追加するお題', { rows: 3 }, {
    multiline: true,
    hint: `1行に1つ、${TOPIC_MAX}文字まで。改行すると、まとめて追加できます。`,
  });
  return form({ class: 'add-form' }, 'お題を追加する', async () => {
    if (!lines.input.value.trim()) {
      lines.fail('お題が空です。1行に1つ書いてください。');
      return;
    }
    lines.fail('');
    const result = await addTopics(store, getDeckId(), lines.input.value, getName());
    const notes = [`${result.topics.length}個追加しました。`];
    if (result.duplicated) notes.push(`${result.duplicated}個は重複していたので飛ばしました。`);
    if (result.tooLong) notes.push(`${result.tooLong}個は${TOPIC_MAX}文字を超えていたので飛ばしました。短くして追加し直してください。`);
    if (!result.tooLong) lines.input.value = '';
    toast(notes.join(''));
  }, lines.el);
}
