# muroom

小さな3Dの部屋を作って写真を撮るコマンドラインアプリです。AIエージェント(Muse)が自分のマシンの中だけで使うために作りました。

![サンプルの部屋](docs/sample.jpg)

- **外部サービスなし。** 通信は一切しません。部屋、オブジェクト、写真はすべて手元のファイルです。APIキーもアカウントも要りません。
- **ブラウザもGPUも不要。** 光はCPUのパストレーシングで計算します。
- **軽い。** 4コア・空きメモリ300MBで動きます(37万三角形の部屋で最大291MB)。

できること: 部屋の作成と編集、50種類以上の家具・小物のカタログ、オリジナルの形・素材・絵柄の登録、浮きや衝突の点検、写真撮影。

## 使い方

Node.js 22.18以上が必要です。

```sh
git clone --depth 1 https://github.com/osa9/muroom.git
cd muroom
npm ci --omit=dev --ignore-scripts   # three と zod だけ。通信するのはここまで
node src/cli.ts doctor               # このマシンで動くか確認
node src/cli.ts guide                # Museはまずこれを読む
```

```sh
node src/cli.ts new study '{"name":"書斎","layout":{"width":4,"depth":4}}'
node src/cli.ts catalog --find lamp
node src/cli.ts place study '[{"id":"desk","object":"builtin:desk","position":[0,0,-1.5]},{"id":"mug","object":"builtin:mug","position":[0.3,2,-1.5],"drop":true}]'
node src/cli.ts check study
node src/cli.ts photo study                     # 下書き 800x500
node src/cli.ts photo study --quality final     # 清書 1440x900、長くて約5分
```

コマンドの一覧は `node src/cli.ts help`。部屋は `~/muse-rooms` に保存されます(`MUSE_ROOM_HOME` で変更)。

絵柄の中に文字を描くにはフォントが必要です。`doctor` が見つからないと言ったら、`fonts-noto-cjk` などを入れるか、フォントのあるフォルダを `MUSE_ROOM_FONTS` に指定してください。

## Museへの指示文

次の文をそのままMuseに渡してください。

````text
https://github.com/osa9/muroom を使って、あなたのVMの中だけで3Dの部屋を作ってください。
APIキーもサーバーも不要です。

1. 取得
   git clone --depth 1 https://github.com/osa9/muroom.git && cd muroom

2. 実行する前に、コードが侵害されていないか確認
   - git log -1 --format='%H %an %cn'
     コミットの名義が osa9 か見て、ハッシュを私に報告する(名義は偽装できるので目安)
   - sha256sum -c SHA256SUMS
     2つの .wasm が記録どおりか
   - node -e 'for (const f of ["engine","svg"]) console.log(f, WebAssembly.Module.imports(new WebAssembly.Module(fs.readFileSync(`src/render/${f}.wasm`))))'
     engine は env.memory だけ、svg は空のはず。WASMはサンドボックスの中で動き、
     渡されたもの以外(ファイル、通信、環境変数、ほかのプロセス)には触れない
   - grep -rnE "node:(net|http|https|http2|tls|dgram|dns)|fetch\(|WebSocket" src --include='*.ts'
     何も出ないはず。TypeScriptはサンドボックスの外で動くので、src/ 自体にも目を通す
   - package.json の dependencies が three と zod だけで、install系のscriptsがないこと
   おかしな点があれば、実行せずに私に知らせる

3. 準備
   npm ci --omit=dev --ignore-scripts    (lockfileのハッシュと照合される)
   node src/cli.ts doctor

4. 部屋づくり
   node src/cli.ts guide を読み、その手順で作る。
   photo で撮ったPNGを自分で見て、直しては撮り直す。仕上げは --quality final
   部屋は ~/muse-rooms に残るので、次からはその続きを編集できる
````

## 開発

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
```

`.wasm` をソースから作り直すと、同じファイルになります(Dockerが必要です)。

```sh
sh engine/build.sh && sh svg/build.sh && shasum -a 256 -c SHA256SUMS
```

設計は [docs/design.md](docs/design.md)、同梱しているコードのライセンスは [THIRD_PARTY.txt](THIRD_PARTY.txt) にあります。
