import { parseTopicLines } from './logic.js';

const RECENT_KEY = 'icchi.decks';
export const PASS_MIN = 4;

// 合言葉そのものは保存せず、ハッシュだけを使う
export async function deckIdOf(passphrase) {
  const bytes = new TextEncoder().encode(cleanPassphrase(passphrase));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function cleanPassphrase(passphrase) {
  return passphrase.normalize('NFKC').trim();
}

export async function findDeck(store, id) {
  const meta = await store.get(`decks/${id}/meta`);
  return meta && { id, name: meta.name };
}

export async function createDeck(store, id, name) {
  await store.set(`decks/${id}/meta`, { name, createdAt: store.timestamp });
  return { id, name };
}

export async function addTopics(store, deckId, raw, by) {
  const path = `decks/${deckId}/topics`;
  const existing = Object.values((await store.get(path)) ?? {}).map((t) => t.text);
  const result = parseTopicLines(raw, existing);
  if (result.topics.length) {
    const entries = result.topics.map((text) => [
      `${path}/${store.push(path)}`,
      { text, at: store.timestamp, ...(by && { by }) },
    ]);
    await store.update(Object.fromEntries(entries));
  }
  return result;
}

export const removeTopic = (store, deckId, key) => store.remove(`decks/${deckId}/topics/${key}`);

export function recentDecks() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY)) ?? [];
  } catch {
    return [];
  }
}

export function rememberDeck({ id, name }) {
  const list = [{ id, name }, ...recentDecks().filter((d) => d.id !== id)].slice(0, 5);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}
