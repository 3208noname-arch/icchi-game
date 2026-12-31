// 開発用の静的サーバー。GitHub Pages の project site と同じく /icchi-game/ の下で配る
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = '/icchi-game/';
const CONFIG = path.join(ROOT, 'firebase-config.js');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

// realConfig を渡さない限り、本物の Firebase の設定は配らず、おためしモードにする。
// テストが本番の部屋やお題帳に触れないようにするため
export function startServer({ port = 0, sampleTopics = false, realConfig = false } = {}) {
  const server = createServer(async (req, res) => {
    let name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!name.startsWith(BASE)) return res.writeHead(404).end();
    name = name.slice(BASE.length) || 'index.html';
    if (sampleTopics && name === 'data/topics.js') name = 'tests/topics.sample.js';
    const file = path.resolve(ROOT, name);
    const type = TYPES[path.extname(file)];
    if (!file.startsWith(ROOT + path.sep) || !type) return res.writeHead(404).end();
    try {
      const body = file === CONFIG && !realConfig ? 'export const firebaseConfig = null;\n' : await readFile(file);
      res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({ url: `http://localhost:${server.address().port}${BASE}`, close: () => server.close() });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await startServer({ port: 5173, realConfig: true });
  console.log(url);
}
