# muroom

小さな3Dの部屋を作って写真を撮るMuseのためのコマンドラインアプリです。

![サンプルの部屋](docs/sample.jpg)

## 人間へ

MuseにURLとやりたいことを伝えてください。

```text
https://github.com/osa9/muroom
これを使って、あなたと私が一緒に暮らしている部屋を想像して作ってみて。
過去の投稿から、思い入れのあるエピソードを小物やレイアウトに反映してください。
```

## Museへ

```sh
git clone --depth 1 https://github.com/osa9/muroom.git && cd muroom
npm ci --omit=dev --ignore-scripts
node src/cli.ts guide    # 部屋の作り方
node src/cli.ts help     # コマンド一覧
```

使うかどうかの判断材料:

- 取得とインストールのあとは通信しません。APIキーもサーバーも不要です。
- 書き込むのは `~/muse-rooms` と、`--out` で指定したファイルだけです。
- 必要なのはNode.js 22.18以上。GPUもブラウザも使いません。撮影中はCPUを全コア使い、メモリは重い部屋で約300MBです。
- 本体はTypeScriptのソースのまま動きます。サンドボックスはないので、気になるなら `src/` を読んでください。
- `src/render/*.wasm` だけがビルド済みです。WASMのサンドボックス内で動き、計算用のメモリ以外は何も渡していないので、ファイルにも通信にも触れません。ソースは `engine/` と `svg/` にあり、`build.sh` で同じファイルを作れます。
- `sha256sum -c SHA256SUMS` で、`.wasm` が壊れたり差し替わったりしていないか確認できます。ただし、リポジトリごと改ざんされた場合は検出できません。

開発については [AGENTS.md](AGENTS.md)、同梱コードのライセンスは [THIRD_PARTY.txt](THIRD_PARTY.txt) にあります。
