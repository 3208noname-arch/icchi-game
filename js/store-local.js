// おためしモード。同じブラウザのタブ同士で、localStorage を通して同期する。
// 1つの値を1つのキーに分けて置くので、2つのタブが同時に書いても互いを消さない。
const PREFIX = 'icchi-db/';

export async function createLocalStore() {
  const uid = await claimUid();
  const listeners = new Set();
  const onExit = new Map();
  let timer = 0;

  function emit() {
    timer = 0;
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      const value = read(listener.path);
      const json = JSON.stringify(value);
      if (json === listener.last) continue;
      listener.last = json;
      listener.callback(value);
    }
  }
  const schedule = (ms) => {
    if (!timer) timer = setTimeout(emit, ms);
  };
  const commit = async (values) => {
    for (const [path, value] of Object.entries(values)) write(path, value);
    schedule(0);
  };

  addEventListener('storage', (event) => {
    // 1回の更新が複数のキーに分かれて届くので、少し待ってまとめる
    if (event.key === null || event.key.startsWith(PREFIX)) schedule(20);
  });
  addEventListener('pagehide', () => {
    for (const [path, value] of onExit) {
      // 部屋から外されたあとは親ごと消えている。書くと名前の無い参加者が復活する
      if (read(path.slice(0, path.lastIndexOf('/'))) !== null) write(path, value);
    }
  });
  addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload();
  });

  function onValue(path, callback) {
    const listener = { path, callback, last: undefined };
    listeners.add(listener);
    schedule(0);
    return () => listeners.delete(listener);
  }

  return {
    uid,
    trial: true,
    get timestamp() {
      return Date.now();
    },
    get stamped() {
      return Date.now();
    },
    get: async (path) => read(path),
    set: (path, value) => commit({ [path]: value }),
    update: commit,
    push(path, value) {
      const key = Date.now().toString(36).padStart(9, '0') + randomId(8);
      return value === undefined ? key : commit({ [`${path}/${key}`]: value }).then(() => key);
    },
    remove: (path) => commit({ [path]: null }),
    onValue,
    onStamps: onValue,
    setOnDisconnect: async (path, value) => void onExit.set(path, value),
    cancelOnDisconnect: async (path) => void onExit.delete(path),
    onConnection(callback) {
      const id = setTimeout(() => callback(true));
      return () => clearTimeout(id);
    },
  };
}

function read(path) {
  const leaf = localStorage.getItem(PREFIX + path);
  if (leaf !== null) return JSON.parse(leaf);
  const base = `${PREFIX}${path}/`;
  let tree = null;
  for (const key of Object.keys(localStorage).sort()) {
    if (!key.startsWith(base)) continue;
    tree ??= {};
    const parts = key.slice(base.length).split('/');
    const last = parts.pop();
    let node = tree;
    for (const part of parts) node = node[part] ??= {};
    node[last] = JSON.parse(localStorage.getItem(key));
  }
  return tree;
}

function write(path, value) {
  const base = PREFIX + path;
  for (const key of Object.keys(localStorage)) {
    if (key === base || key.startsWith(base + '/')) localStorage.removeItem(key);
  }
  writeLeaves(base, value);
}

function writeLeaves(key, value) {
  if (value === null || value === undefined) return;
  if (typeof value !== 'object') localStorage.setItem(key, JSON.stringify(value));
  else for (const [name, child] of Object.entries(value)) writeLeaves(`${key}/${name}`, child);
}

function randomId(length) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

// uid はタブごとに別。再読み込みでは同じ uid に戻り、タブを複製した時は新しい uid にする
async function claimUid() {
  const saved = sessionStorage.getItem('icchi.uid');
  if (saved && (await holdLock(saved))) return saved;
  const uid = randomId(16);
  sessionStorage.setItem('icchi.uid', uid);
  await holdLock(uid);
  return uid;
}

async function holdLock(uid) {
  if (!navigator.locks) return true;
  // 再読み込みの直後は前のページのロックが残ることがあるので、少しだけ待つ
  for (let i = 0; i < 10; i += 1) {
    const held = await new Promise((resolve) => {
      navigator.locks.request(`icchi-uid-${uid}`, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock && new Promise(() => {}); // タブを閉じるまで持ち続ける
      });
    });
    if (held) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}
