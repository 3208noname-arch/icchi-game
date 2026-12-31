const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';

export async function createFirebaseStore(config, emulator) {
  const [{ initializeApp }, Auth, Db] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-database.js`),
  ]);
  const app = initializeApp(config);
  const auth = Auth.getAuth(app);
  const db = Db.getDatabase(app);
  if (emulator) {
    Auth.connectAuthEmulator(auth, 'http://127.0.0.1:9098', { disableWarnings: true });
    Db.connectDatabaseEmulator(db, '127.0.0.1', 9000);
  }
  // 前に来た時の匿名ユーザーが残っていれば、それを使う
  await auth.authStateReady();
  if (!auth.currentUser) await Auth.signInAnonymously(auth);

  const at = (path) => Db.ref(db, path);
  return {
    uid: auth.currentUser.uid,
    trial: false,
    get timestamp() {
      return Db.serverTimestamp();
    },
    // 値は true のまま、時刻は優先度（priority）に持たせる。rules の「true だけ」を変えずに順番を残せる
    get stamped() {
      return { '.value': true, '.priority': Db.serverTimestamp() };
    },
    get: async (path) => (await Db.get(at(path))).val(),
    set: (path, value) => Db.set(at(path), value),
    update: (values) => Db.update(Db.ref(db), values),
    // 値を渡さない時は、書き込まずに新しいキーだけを返す
    push(path, value) {
      const child = Db.push(at(path));
      return value === undefined ? child.key : Db.set(child, value).then(() => child.key);
    },
    remove: (path) => Db.remove(at(path)),
    onValue: (path, callback, onError) => Db.onValue(at(path), (snap) => callback(snap.val()), onError),
    onStamps: (path, callback, onError) => Db.onValue(at(path), (snap) => {
      const stamps = {};
      snap.forEach((child) => void (stamps[child.key] = child.priority ?? 1));
      callback(snap.exists() ? stamps : null);
    }, onError),
    setOnDisconnect: (path, value) => Db.onDisconnect(at(path)).set(value),
    cancelOnDisconnect: (path) => Db.onDisconnect(at(path)).cancel(),
    onConnection: (callback) => Db.onValue(at('.info/connected'), (snap) => callback(snap.val() === true)),
  };
}
