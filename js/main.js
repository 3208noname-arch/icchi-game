import { watchSound } from './sound.js';
import { createStore } from './store.js';
import { explain, h } from './ui.js';
import { mountHome } from './view-home.js';
import { mountDecks } from './view-deck.js';
import { mountRoom } from './view-room.js';

const root = document.getElementById('app');
const ctx = { store: null, topicGroups: [], go, urlFor, openLayer, closeLayer };
let unmount;
let shownSearch; // いま表示している画面の URL の ? 以降

function urlFor(params) {
  const url = new URL(location.pathname, location.origin);
  const current = new URLSearchParams(location.search);
  if (current.has('emulator')) url.searchParams.set('emulator', current.get('emulator'));
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.href;
}

function go(params = {}) {
  closeLayer();
  changeHistory(() => {
    history.pushState(null, '', urlFor(params));
    route();
  });
}

// 回答の画面やメニューを開く時に履歴を1つ積み、端末の「戻る」で部屋を出ずに閉じられるようにする。
// history.back() は後から効くので、履歴の操作は1つずつ順番に行う
let layerClose = null;
let backDone = null;
let historyWork = Promise.resolve();
const changeHistory = (job) => {
  historyWork = historyWork.then(job).catch(reportError);
};

function openLayer(close) {
  layerClose = close;
  changeHistory(() => history.pushState(null, ''));
}

function takeLayer() {
  const close = layerClose;
  layerClose = null;
  close?.();
  return Boolean(close);
}

function closeLayer() {
  if (!takeLayer()) return;
  changeHistory(() => new Promise((resolve) => {
    backDone = resolve;
    history.back();
  }));
}

function onPopState() {
  if (backDone) {
    backDone();
    backDone = null;
    return;
  }
  takeLayer();
  if (location.search !== shownSearch) route();
}

function route() {
  shownSearch = location.search;
  unmount?.();
  root.replaceChildren();
  scrollTo(0, 0);
  const params = new URLSearchParams(location.search);
  if (params.has('room')) unmount = mountRoom(ctx, root, params.get('room'));
  else if (params.get('view') === 'decks') unmount = mountDecks(ctx, root);
  else unmount = mountHome(ctx, root);
}

function showFatal(message) {
  root.replaceChildren(
    h('section', { class: 'page' },
      h('h1', {}, 'ゲームを開けませんでした'),
      h('p', { role: 'alert' }, message),
      h('button', { type: 'button', class: 'btn btn-main', onclick: () => location.reload() }, '再読み込みする')),
  );
}

// つながる前と、一瞬だけ切れた時には出さない
function watchConnection(store) {
  const strip = document.getElementById('offline');
  let timer;
  store.onConnection((connected) => {
    clearTimeout(timer);
    if (connected) {
      strip.hidden = true;
      return;
    }
    timer = setTimeout(() => {
      strip.textContent = '接続が切れています。つながると自動で続きに戻ります。';
      strip.hidden = false;
    }, 3000);
  });
}

async function start() {
  try {
    ctx.topicGroups = (await import('../data/topics.js')).TOPIC_GROUPS;
  } catch (error) {
    console.error(error);
    showFatal('お題を読み込めませんでした。接続を確かめて、再読み込みしてください。');
    return;
  }
  try {
    ctx.store = await createStore();
  } catch (error) {
    showFatal(explain(error));
    return;
  }
  document.getElementById('trial').hidden = !ctx.store.trial;
  watchConnection(ctx.store);
  addEventListener('popstate', onPopState);
  route();
}

watchSound();
start();
