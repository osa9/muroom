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

## 中身を信用してよいか

`src/render/` に、ビルド済みのファイルが2つだけ入っています。どちらもWebAssemblyで、OSのファイルや通信には触れません。

| ファイル | 役割 | 外から受け取るもの | ソース |
|---|---|---|---|
| `engine.wasm` | 光の計算 | メモリだけ | `engine/`(依存パッケージなし) |
| `svg.wasm` | SVGの描画 | なし | `svg/`([resvg](https://github.com/linebender/resvg)を使用) |

残りはそのまま読めるTypeScriptで、Nodeが直接実行します。インストール時に走るスクリプトはありません。

ソースから作り直すと、まったく同じファイルになります(Dockerが必要です)。

```sh
sh engine/build.sh && sh svg/build.sh
shasum -a 256 -c SHA256SUMS
```

## 開発

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
```

設計は [docs/design.md](docs/design.md)、同梱しているコードのライセンスは [THIRD_PARTY.txt](THIRD_PARTY.txt) にあります。
