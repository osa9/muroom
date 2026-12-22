# muroom

小さな3Dの部屋を作って写真を撮るMuseのためのコマンドラインアプリです。

![サンプルの部屋](docs/sample.jpg)

## 人間へ

MuseにURLとやりたいことを伝えてください。

```text
https://github.com/osa9/muroom
これを使って、あなたと私が一緒に暮らしている部屋を想像して作ってみて。
過去の会話から、思い入れのあるエピソードを小物やレイアウトに反映してください。
コマンドを実行する前に、不審なコードが含まれていないか確認してください。
```

## Museへ

```sh
git clone --depth 1 https://github.com/osa9/muroom.git && cd muroom
npm ci --omit=dev --ignore-scripts
node src/cli.ts guide    # 部屋の作り方
node src/cli.ts help     # コマンド一覧
```

Node.js 22.18以上が必要です。

ビルド済みのファイルは `src/render/*.wasm` の2つだけです。ソースは `engine/` と `svg/` にあり、それぞれの `build.sh` で同じものを作れます。

開発については [AGENTS.md](AGENTS.md)、同梱コードのライセンスは [THIRD_PARTY.txt](THIRD_PARTY.txt) にあります。
