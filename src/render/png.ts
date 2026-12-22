import { crc32, deflateSync } from 'node:zlib'
/** RGBA pixels, top row first -> PNG without the unused alpha. */
export function png(px: Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h); let o = 0
  for (let y = 0; y < h; y++) { raw[o++] = 4; for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { const i = (y * w + x) * 4 + c, a = x ? px[i - 4] : 0, b = y ? px[i - w * 4] : 0, q = x && y ? px[i - w * 4 - 4] : 0, p = a + b - q, A = Math.abs(p - a), B = Math.abs(p - b), C = Math.abs(p - q); raw[o++] = px[i] - (A <= B && A <= C ? a : B <= C ? b : q) } }
  const chunk = (type: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(type, 'latin1'), d]), out = Buffer.alloc(b.length + 8); out.writeUInt32BE(d.length); b.copy(out, 4); out.writeUInt32BE(crc32(b), b.length + 4); return out }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}
