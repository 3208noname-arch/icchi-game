// Firebase の設定を貼り付けるファイルです。
//
// null のままだと「おためしモード」になり、同じ端末のタブ同士だけで遊べます。
// 離れた人と遊ぶには、Firebase コンソールの
//   プロジェクトの設定 → 全般 → マイアプリ → SDK の設定と構成 →「構成」
// に出る { ... } を、下の null と置き換えてください。
//
// 貼ったあとの形（値は自分のものになります）:
//   export const firebaseConfig = {
//     apiKey: "AIza...",
//     authDomain: "xxxx.firebaseapp.com",
//     databaseURL: "https://xxxx-default-rtdb.asia-southeast1.firebasedatabase.app",
//     projectId: "xxxx",
//     appId: "1:123:web:abc"
//   };
//
// - 行の先頭の「export」は消さないでください
// - databaseURL が無い時は、先に Realtime Database を作ってからコピーし直してください
// - この値は公開されても問題ありません。データは database.rules.json のルールで守ります
export const firebaseConfig = {
  apiKey: 'AIzaSyB77bQjRPAIEwHHcD68SBW43AWCcqnnWmA',
  authDomain: 'zeninicchi.firebaseapp.com',
  databaseURL: 'https://zeninicchi-default-rtdb.firebaseio.com',
  projectId: 'zeninicchi',
  storageBucket: 'zeninicchi.firebasestorage.app',
  messagingSenderId: '873230131871',
  appId: '1:873230131871:web:44c54a9f102764f60d78aa',
};
