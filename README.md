# 一致ゲーム

1つのお題にみんなで回答し、ホストが「成功」か「失敗」を選ぶゲームです。

## Firebase の設定

最初の1回だけ必要です。料金プランは無料の Spark のままで使えます。

1. [Firebase コンソール](https://console.firebase.google.com/) に Google アカウントで入り、新しいプロジェクトを作る。
2. 「Databases & Storage」の「Realtime Database」を開き、データベースを作る。最初のルールはロックモードを選ぶ。
3. 同じ画面の「ルール」タブに `database.rules.json` の中身を全部貼り付けて公開する。
4. 「Security」の「Authentication」を開き、「Sign-in method」タブで「匿名」を有効にする。
5. プロジェクトの概要でウェブアプリ（`</>`）を追加し、表示された `firebaseConfig` を `firebase-config.js` に貼り付ける。

`databaseURL` が入っていない時は、Realtime Database の画面に出ている URL を自分で足してください。

`firebaseConfig` の API キーは公開しても構いません（[Firebase の説明](https://firebase.google.com/docs/projects/api-keys)）。データは `database.rules.json` のルールで守っているので、手順3は飛ばさないでください。

## GitHub Pages で公開する

無料プランでは公開リポジトリが必要です。

1. このフォルダの中身をリポジトリの一番上に置いて push する。
2. リポジトリの「Settings」→「Pages」で「Deploy from a branch」を選び、`main` と `/ (root)` を指定して保存する。

## お題を増やす

- 遊ぶ人が足す時は、画面の「お題帳」を使います。合言葉が同じなら、別の日や別の端末でも同じお題が出ます。
- 最初から入っているお題は `data/topics.js` にあります。行を足すと増えます。
