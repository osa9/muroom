// Developer tool: a photo from a room file exported by Muse Room (GET /api/rooms/<id>).
//   node tests/shot.ts <room.json> <out.png> [camera id or number] [width] [height] [passes] [limit s] [threads]
import { readFileSync } from 'node:fs'
import { takePhoto } from '../src/render/photo.ts'
const [file, out, camera = '0', w = '800', h = '500', passes = '24', limit = '60', threads] = process.argv.slice(2), bundle = JSON.parse(readFileSync(file, 'utf8')), cam = bundle.room.cameras.find((c: { id: string }) => c.id === camera) ?? bundle.room.cameras[Number(camera)]
console.log(JSON.stringify(await takePhoto({ bundle, shot: { ...cam, width: Number(w), height: Number(h), time: 2, maxTexture: Number(w) > 1000 ? 2048 : 1024 }, out, work: process.env.WORK ?? 'out/.work', assets: '', passes: Number(passes), limit: Number(limit), threads: threads ? Number(threads) : undefined })))
