// 効果音。音のファイルは使わず、Web Audio API でその場で鳴らす。
// 鳴らせない時は黙って何もしない。音が出なくても、ゲームは止めない

const KEY = 'icchi.sound';
const LATE = 500; // これより遅れて鳴らせるようになった音は、もう鳴らさない

// [始まり（秒）, 長さ（秒）, 高さ（Hz）, 音量, { to: 終わりの高さ, wave: 波の形, hold: 減らさず伸ばすか }]
const buzz = { wave: 'sawtooth', hold: true };
export const SOUNDS = {
  // 新しいお題。「ジャン」
  topic: [[0, 0.6, 523, 0.2], [0.03, 0.6, 659, 0.2], [0.06, 0.6, 784, 0.2], [0.09, 0.8, 1047, 0.2]],
  // 自分の提出が受理された。「ポン」
  submitted: [[0, 0.22, 740, 0.35, { to: 494 }]],
  // 全員が提出した。最後の1人には「ポン」に続けて聞こえるよう、少し遅らせる
  complete: [[0.28, 0.2, 988, 0.25], [0.4, 0.4, 1319, 0.25]],
  // フリップがめくれる
  reveal: [[0, 0.3, 220, 0.3, { to: 700 }], [0.32, 0.25, 880, 0.3]],
  // 成功。「ピンポンピンポン」
  success: [[0, 0.35, 1397, 0.35], [0.17, 0.4, 1109, 0.35], [0.45, 0.35, 1397, 0.35], [0.62, 0.8, 1109, 0.35]],
  // クリア。上っていく短い旋律
  clear: [[0, 0.2, 659, 0.3], [0.13, 0.2, 784, 0.3], [0.26, 0.2, 1047, 0.3], [0.4, 0.9, 1319, 0.3], [0.4, 0.9, 1047, 0.2]],
  // 失敗。「ブブー」
  fail: [[0, 0.14, 175, 0.16, buzz], [0, 0.14, 185, 0.16, buzz], [0.2, 0.55, 175, 0.16, buzz], [0.2, 0.55, 185, 0.16, buzz]],
};

let context = null;
let output = null;
let on = globalThis.localStorage?.getItem(KEY) !== 'off';

export const isSoundOn = () => on;

export function setSoundOn(next) {
  on = next;
  localStorage.setItem(KEY, on ? 'on' : 'off');
  if (output) output.gain.value = on ? 1 : 0; // 鳴っている途中の音も止める
}

// ブラウザは操作の前に音を出させない。別のアプリから戻った時も止まっているので、操作のたびに確かめる
export function watchSound() {
  for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(type, wake, true);
  document.addEventListener('visibilitychange', () => {
    if (context && !document.hidden) wake();
  });
}

function wake() {
  try {
    if (!context) {
      context = new AudioContext();
      output = context.createGain();
      output.gain.value = on ? 1 : 0;
      output.connect(context.destination);
    }
    if (context.state !== 'running') context.resume().catch(() => {});
  } catch (error) {
    console.warn('音を鳴らせません', error);
  }
}

export async function playSound(name) {
  if (!on || !context) return;
  try {
    const asked = performance.now();
    if (context.state !== 'running') await context.resume();
    // 止まっている間の音をためて、あとでまとめて鳴らすことはしない
    if (on && performance.now() - asked < LATE) schedule(context, output, name);
  } catch (error) {
    console.warn('音を鳴らせません', error);
  }
}

export function schedule(audio, destination, name) {
  const soft = audio.createBiquadFilter(); // 高い所を削り、耳に痛くない音にする
  soft.type = 'lowpass';
  soft.frequency.value = 2400;
  soft.connect(destination);
  for (const [start, length, pitch, volume, { to, wave = 'triangle', hold } = {}] of SOUNDS[name]) {
    const from = audio.currentTime + start;
    const end = from + length;
    const tone = audio.createOscillator();
    tone.type = wave;
    tone.frequency.setValueAtTime(pitch, from);
    if (to) tone.frequency.exponentialRampToValueAtTime(to, end);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0, from);
    gain.gain.linearRampToValueAtTime(volume, from + 0.01);
    if (hold) gain.gain.setValueAtTime(volume, end - 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, end);
    tone.connect(gain).connect(soft);
    tone.start(from);
    tone.stop(end);
  }
}
