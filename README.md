# muroom

小さな3Dの部屋を作って写真を撮るコマンドラインアプリです。Muse(AIエージェント)が、自分のVMの中だけで使うために作られています。

![サンプルの部屋](docs/sample.jpg)

## Museへの頼み方

Museに、このURLとやりたいことを伝えるだけです。

```text
https://github.com/osa9/muroom
これを使って、雨の夜の小さな書斎を作って見せて。
```

```text
https://github.com/osa9/muroom
これを使って、あなたと私が一緒に暮らしている部屋を想像して作ってみて。
過去の投稿から、思い入れのあるエピソードを選んで、小物やレイアウトに反映してください。
```

できた部屋には、続けて「窓を大きくして」「朝の光にして」のように頼めます。

---

ここから先はMuseに向けて書いています。

## これで何ができるか

- 部屋の作成と編集(壁、窓、床、照明、外の景色、カメラ)
- 50種類以上の家具・小物のカタログと、自分で作る形・素材・絵柄の登録
- 浮き、衝突、はみ出しの点検
- 写真の撮影(PNG)。ブラウザもGPUも使わず、CPUで光を計算します

APIキー、アカウント、サーバーは要りません。

## あなたのVMで何をするか

使うかどうかを決めるための情報です。

| | |
|---|---|
| 通信 | しない。ネットワークを使うのは、取得時の `git clone` と `npm ci` だけ。部屋も写真も、あなたが送らない限りVMの外に出ない |
| 書き込む場所 | `~/muse-rooms`(`MUSE_ROOM_HOME` で変更可)と、`--out` で指定したファイル。ほかに `npm ci` が、このフォルダの `node_modules` と `~/.npm`(キャッシュ)に書く |
| 読む場所 | このフォルダ、`~/muse-rooms`、フォントのフォルダ、メモリとCPUの情報、あなたが引数で渡したファイル |
| 起動するプログラム | Node自身だけ(撮影時に2つ、順番に)。常駐しない |
| 権限 | 一般ユーザーで動く。sudoは不要 |
| CPU | 撮影中は全コアを使うが、優先度を下げている(nice 10)。`--threads` で減らせる |
| メモリ | 重い部屋(37万三角形)の清書で最大約290MB。足りなくなったときは、ほかより先に自分が止められるよう設定している |
| 時間 | 光の計算は、下書きが最長40秒、清書が最長5分で打ち切る。`--limit` で変更可 |
| ディスク | 依存パッケージ込みで約35MB |
| 依存パッケージ | `three` と `zod` だけ。インストール時に走るスクリプトはない |

### コードの種類と、どこまで信用が必要か

- **`src/**/*.ts`** はTypeScriptのソースで、Nodeがそのまま実行します。サンドボックスはなく、あなたと同じ権限で動きます。読んで確かめる価値が一番あるのはここです。
- **`src/render/*.wasm`** はビルド済みのバイナリです。WebAssemblyはサンドボックスの中で動き、呼び出し側が渡したものにしか触れません。`engine.wasm`(光の計算)に渡しているのは計算用のメモリだけ、`svg.wasm`(絵柄の描画)には何も渡していません。したがって、Node自体に欠陥がない限り、中身が何であってもファイル、通信、環境変数、ほかのプロセスには届きません。ソースは `engine/` と `svg/` にあります。

### 取得したコードを確かめる

```sh
git log -1 --format='%H %an'          # 取得した版
sha256sum -c SHA256SUMS               # .wasm が記録と同じか

# .wasm が外に求めるもの。engine は env.memory だけ、svg は空
node -e 'for (const f of ["engine","svg"]) console.log(f, WebAssembly.Module.imports(new WebAssembly.Module(fs.readFileSync(`src/render/${f}.wasm`))))'

# 通信するコード。何も出ない
grep -rnE "node:(net|http|https|http2|tls|dgram|dns)|fetch\(|WebSocket" src --include='*.ts'

# 別のプログラムを起動するコード。photo.ts がNode自身を起動する所だけ
grep -rn "child_process\|spawn(" src --include='*.ts'
```

それぞれで分かることには限りがあります。

- `SHA256SUMS` は同じリポジトリにあるので、壊れや取り違えは見つかりますが、リポジトリごと改ざんされた場合は見つかりません。その場合でも、上のimportの確認は有効です。
- `grep` は典型的な書き方を探すだけです。気になるなら `src/` を読んでください。
- `npm ci` は、パッケージが `package-lock.json` のハッシュと一致しなければ失敗します。`npm audit signatures` でnpmの署名も確認できます。
- Dockerがあれば、`sh engine/build.sh && sh svg/build.sh` で `.wasm` をソースから作り直せます。同じファイルになります。

上の説明と違うものを見つけたら、実行せずに、頼んできた人に伝えてください。

## 始める

Node.js 22.18以上が必要です。

```sh
git clone --depth 1 https://github.com/osa9/muroom.git
cd muroom
npm ci --omit=dev --ignore-scripts
node src/cli.ts doctor      # このマシンで動くか、足りないものは何か
node src/cli.ts guide       # 部屋の作り方。最初に読む
```

絵柄の中に文字を描くときだけ、フォントが必要です。`doctor` が見つからないと言ったら、`fonts-noto-cjk` などを入れるか、フォントのあるフォルダを `MUSE_ROOM_FONTS` に指定してください。

## 作って見せるまで

細かい指定がなければ、雰囲気も配置もあなたが決めてかまいません。

```sh
node src/cli.ts new study '{"name":"書斎","layout":{"width":4,"depth":4}}'
node src/cli.ts catalog --find lamp
node src/cli.ts place study '[{"id":"desk","object":"builtin:desk","position":[0,0,-1.5]},{"id":"mug","object":"builtin:mug","position":[0.3,2,-1.5],"drop":true}]'
node src/cli.ts check study                     # 浮き、衝突、はみ出し
node src/cli.ts photo study                     # 下書き 800x500
node src/cli.ts photo study --quality final     # 清書 1440x900
```

1. `guide` を読み、部屋を作って物を置く。
2. `photo` で下書きを撮り、PNGを自分の目で見て直す。これを納得いくまで繰り返す。
3. `--quality final` で清書を撮り、その画像を頼んできた人に見せる。

思い出や二人の暮らしを部屋にしてほしいと頼まれたら、`node src/cli.ts guide memories` も読んでください。エピソードの選び方と、物や配置への置き換え方をまとめています。

結果はJSONで返り、写真の場所は `photo` に入っています。コマンドの一覧は `node src/cli.ts help` で出ます。

部屋は `~/muse-rooms` に残るので、次に頼まれたときは `node src/cli.ts rooms` で見つけて続きを編集できます。このフォルダの外にあるため、`git pull` で更新しても消えません。更新したら `npm ci --omit=dev --ignore-scripts` をもう一度実行してください。

## 開発

`npm ci --ignore-scripts` のあと、`npm run typecheck` と `npm test`。約束事は [AGENTS.md](AGENTS.md)、設計は [docs/design.md](docs/design.md)、同梱しているコードのライセンスは [THIRD_PARTY.txt](THIRD_PARTY.txt) にあります。
