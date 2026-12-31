import { addTopicsForm, deckPicker } from './deck-form.js';
import { removeTopic } from './deck.js';
import { button, download, h } from './ui.js';

export function mountDecks({ store, go }, root) {
  let stop;
  const body = h('div');
  root.append(
    h('header', { class: 'top' }, button('一致ゲーム', () => go(), { class: 'logo' })),
    h('div', { class: 'page' }, body),
  );

  function showPicker() {
    stop?.();
    body.replaceChildren(
      h('h1', {}, 'お題帳を開く'),
      h('p', {}, '自分たちで考えたお題をためておく帳面です。合言葉を知っている人は、だれでも開いて追加や削除ができます。'),
      deckPicker(store, showDeck),
    );
  }

  function showDeck(deck) {
    let topics = [];
    const count = h('p', { class: 'hint' });
    const list = h('ul', { class: 'topic-list' });
    body.replaceChildren(
      h('h1', {}, deck.name),
      count,
      addTopicsForm(store, () => deck.id, () => localStorage.getItem('icchi.name')),
      list,
      h('div', { class: 'row' },
        button('テキストで書き出す', () => download(`${deck.name}.txt`, 'text/plain', topics.map(([, t]) => t.text).join('\n')), { class: 'btn btn-sub' }),
        button('JSON で書き出す', () => {
          const data = { name: deck.name, topics: topics.map(([, { text, by, at }]) => ({ text, by, at })) };
          download(`${deck.name}.json`, 'application/json', JSON.stringify(data, null, 2));
        }, { class: 'btn btn-sub' })),
      button('別のお題帳を開く', showPicker, { class: 'btn-text' }),
    );
    stop = store.onValue(`decks/${deck.id}/topics`, (value) => {
      topics = Object.entries(value ?? {}).sort(([, a], [, b]) => b.at - a.at);
      count.textContent = topics.length
        ? `${topics.length}個のお題が入っています。`
        : 'まだお題がありません。下の欄から追加してください。';
      list.replaceChildren(...topics.map(([key, topic]) => row(deck, key, topic)));
    });
  }

  function row(deck, key, { text, by }) {
    const remove = async () => {
      if (confirm(`「${text}」を削除しますか？`)) await removeTopic(store, deck.id, key);
    };
    return h('li', {},
      h('span', { class: 'topic-text' }, text, by && h('span', { class: 'hint' }, ` ${by}が追加`)),
      button('削除', remove, { class: 'btn-text', 'aria-label': `「${text}」を削除` }));
  }

  showPicker();
  return () => stop?.();
}
