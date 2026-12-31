import { addTopicsForm, deckPicker } from './deck-form.js';
import { DECK_GROUP, sortedHistory } from './logic.js';
import { hasLeft } from './presence.js';
import { phaseOf } from './room.js';
import { createGoal } from './view-goal.js';
import { button, h, toast } from './ui.js';

// 参加者、クリアまでの回数、お題の種類（ホストだけ）、お題の追加、履歴。開閉できる欄として並べる
export function createPanels(ctx, room) {
  const panels = [playersPanel(room), goalPanel(room), kindsPanel(ctx, room), addPanel(ctx), historyPanel()];
  let started;
  return {
    el: h('div', { class: 'panels' }, panels.map((p) => p.el)),
    update(s, isHost) {
      for (const panel of panels) panel.update(s, isHost);
      // 始まる前は設定を開いておき、始まったら畳んでお題に場所を譲る
      const isStarted = phaseOf(s) !== 'lobby';
      if (started !== isStarted) {
        started = isStarted;
        for (const { el } of panels.slice(0, 3)) el.open = !started;
      }
    },
  };
}

function panel(title, ...children) {
  const summary = h('summary', {}, title);
  return { el: h('details', { class: 'panel' }, summary, h('div', { class: 'panel-body' }, ...children)), summary };
}

function playersPanel(room) {
  const list = h('ul', { class: 'players' });
  const { el, summary } = panel('参加者', list);
  let key;
  return {
    el,
    update(s, isHost) {
      const next = JSON.stringify([s.players, s.present, s.meta.hostUid, isHost]);
      if (next === key) return;
      key = next;
      const { hostUid } = s.meta;
      const host = s.players[hostUid];
      // 切れているホストは、人数に入れずに一覧にだけ残す
      const isHostAway = Boolean(host) && !hasLeft(host) && !s.present.includes(hostUid);
      summary.textContent = `参加者（${s.present.length}人）`;
      list.replaceChildren(...(isHostAway ? [hostUid, ...s.present] : s.present).map((uid) => {
        const player = s.players[uid];
        const notes = [uid === hostUid && 'ホスト', uid === s.uid && 'あなた', isHostAway && uid === hostUid && '切断中'].filter(Boolean);
        const remove = async () => {
          if (confirm(`${player.name}さんを部屋から外しますか？`)) await room.removePlayer(uid);
        };
        return h('li', {},
          h('span', {}, player.name, notes.length > 0 && h('span', { class: 'hint' }, `（${notes.join('、')}）`)),
          isHost && uid !== s.uid && button('外す', remove, { class: 'btn-text', 'aria-label': `${player.name}さんを部屋から外す` }));
      }));
    },
  };
}

function goalPanel(room) {
  const goal = createGoal(room);
  const { el, summary } = panel('', goal.el);
  return {
    el,
    update(s, isHost) {
      goal.update(s, isHost);
      const title = goal.title();
      if (summary.textContent !== title) summary.textContent = title;
    },
  };
}

function kindsPanel({ store, topicGroups }, room) {
  const count = h('p', { class: 'hint' });
  const boxes = new Map();
  const list = h('div', { class: 'kinds' });
  const addBox = (id, label) => {
    const input = h('input', { type: 'checkbox' });
    const text = h('span', {}, label);
    input.addEventListener('change', () => {
      room.setGroup(id, input.checked).catch(() => toast('種類を変えられませんでした。もう一度押してください。'));
    });
    boxes.set(id, { input, text, el: h('label', { class: 'kind' }, input, text) });
    list.append(boxes.get(id).el);
  };
  for (const group of topicGroups) addBox(group.id, group.label);
  addBox(DECK_GROUP, 'お題帳');

  const deckNote = h('p');
  const { el } = panel('お題の種類',
    count,
    h('div', { class: 'row' },
      button('すべて選ぶ', () => room.setGroups(Object.fromEntries([...boxes].filter(([, b]) => !b.el.hidden).map(([id]) => [id, true]))), { class: 'btn-text' }),
      button('すべて外す', () => room.setGroups(null), { class: 'btn-text' })),
    list,
    h('h2', {}, 'お題帳を使う'),
    deckNote,
    deckPicker(store, async (deck) => {
      await room.useDeck(deck);
      toast(`「${deck.name}」をこの部屋で使います。`);
    }));

  return {
    el,
    update(s, isHost) {
      el.hidden = !isHost;
      const { groups, deckId, deckName } = s.meta;
      boxes.get(DECK_GROUP).el.hidden = !deckId;
      boxes.get(DECK_GROUP).text.textContent = `お題帳「${deckName}」`;
      deckNote.textContent = deckId
        ? `今は「${deckName}」を使っています。別のお題帳に替えることもできます。`
        : '自分たちのお題を混ぜられます。部屋にいる全員が追加できるようになります。';
      for (const [id, { input }] of boxes) input.checked = Boolean(groups?.[id]);
      let total = Object.keys((groups?.[DECK_GROUP] && s.deckTopics) || {}).length;
      for (const group of topicGroups) if (groups?.[group.id]) total += group.topics.length;
      count.textContent = `選んだ種類のお題は、合わせて${total.toLocaleString()}個です。`;
    },
  };
}

function addPanel({ store }) {
  let state;
  const note = h('p');
  const add = addTopicsForm(store, () => state.meta.deckId, () => state.players[state.uid].name);
  const { el } = panel('お題を追加', note, add);
  return {
    el,
    update(s, isHost) {
      state = s;
      const { deckId, deckName } = s.meta;
      add.hidden = !deckId;
      const total = Object.keys(s.deckTopics ?? {}).length;
      if (deckId) note.textContent = `お題帳「${deckName}」に入ります。今は${total}個あります。`;
      else if (isHost) note.textContent = '先に「お題の種類」の下で、お題帳を開いてください。';
      else note.textContent = 'ホストがお題帳を開くと、ここから追加できます。';
    },
  };
}

function historyPanel() {
  const list = h('ol', { class: 'history' });
  const empty = h('p', {}, 'まだありません。判定が終わったお題がここに並びます。');
  const { el } = panel('出たお題と結果', empty, list);
  let key;
  return {
    el,
    update(s) {
      const next = JSON.stringify(s.history);
      if (next === key) return;
      key = next;
      const items = sortedHistory(s.history).reverse();
      empty.hidden = items.length > 0;
      list.replaceChildren(...items.map(([, { text, result }]) =>
        h('li', {}, h('span', { class: `result result-${result}` }, result === 'success' ? '◯ 成功' : '✕ 失敗'), h('span', {}, text))));
    },
  };
}
