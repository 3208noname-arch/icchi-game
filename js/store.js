import { firebaseConfig } from '../firebase-config.js';

const EMULATOR_CONFIG = {
  apiKey: 'demo',
  projectId: 'demo-icchi',
  databaseURL: 'https://demo-icchi-default-rtdb.firebaseio.com',
};

export function usesEmulator() {
  return (
    new URLSearchParams(location.search).get('emulator') === '1' &&
    ['localhost', '127.0.0.1'].includes(location.hostname)
  );
}

// どちらの実装も同じ形を返す:
//   uid, trial, timestamp, stamped, get, set, update({パス: 値}), push, remove,
//   onValue(path, cb, onError), setOnDisconnect(path, 値), cancelOnDisconnect(path), onConnection(cb)
//   stamped は「true と、保存先が付ける時刻」。それを並べた場所は onStamps(path, cb, onError) で { キー: 時刻 } として読む
export async function createStore() {
  const emulator = usesEmulator();
  if (!emulator && !firebaseConfig) {
    const { createLocalStore } = await import('./store-local.js');
    return createLocalStore();
  }
  const { createFirebaseStore } = await import('./store-firebase.js');
  return createFirebaseStore(emulator ? EMULATOR_CONFIG : firebaseConfig, emulator);
}
