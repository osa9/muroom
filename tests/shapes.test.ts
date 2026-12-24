// Rooms that are not rectangles, and what is left out while it is in the way.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inspect } from '../src/check.ts'
import { compileRoom, hidden, leanAt, wallFrames, within, type Part } from '../src/core/compile.ts'
import { BUILTIN_OBJECTS } from '../src/core/objects.ts'
import { roomDoc, type Bundle } from '../src/core/schema.ts'
import { shaped, SHAPE_NAMES, views } from '../src/shapes.ts'

const bundle = (doc: object) => ({ room: roomDoc.parse(doc), objects: Object.fromEntries(Object.entries(BUILTIN_OBJECTS).map(([k, v]) => ['builtin:' + k, v])), materials: {}, textures: {} }) as unknown as Bundle
/** From where to where some parts reach along one axis. */
const span = (p: Part[], k: number) => { let lo = Infinity, hi = -Infinity; for (const q of p) for (let i = 0; i < q.geo.position.length; i += 3) { const e = q.world.elements, [x, y, z] = q.geo.position.subarray(i, i + 3), v = e[k] * x + e[k + 4] * y + e[k + 8] * z + e[k + 12]; lo = Math.min(lo, v); hi = Math.max(hi, v) } return [lo, hi].map(x => Math.round(x * 1000) / 1000 + 0) }

test('every shape makes a closed room whose walls all face the floor', () => {
  for (const name of SHAPE_NAMES) {
    const layout = shaped(name.split(' ')[0])!, b = bundle({ layout, cameras: views(layout) }), c = compileRoom(b), floor = b.room.layout.floor.points!, [out, inside] = b.room.cameras
    assert.equal(layout.walls.length, floor.length); for (const f of wallFrames(b.room.layout)) assert.ok(within(floor, (f.left[0] + f.right[0]) / 2 + f.normal[0] * 0.05, (f.left[1] + f.right[1]) / 2 + f.normal[2] * 0.05), `${name}: ${f.wall.id} faces the room`)
    assert.ok(within(floor, inside.position[0], inside.position[2]), `${name}: one can stand there`); for (const cut of Object.keys(c.cuts)) assert.ok(!hidden(c, cut, ...inside.position), `${name}: ${cut} is there from inside`); const gone = Object.keys(c.cuts).filter(cut => hidden(c, cut, ...out.position)); assert.ok(gone.includes('ceiling') && gone.length > 1 && gone.length < Object.keys(c.cuts).length, `${name}: some walls are left out from outside`)
    for (const p of c.parts) { assert.ok(p.geo.position.every(Number.isFinite) && p.geo.normal.every(Number.isFinite), `${name}: ${p.layer}`); if (p.lift) assert.equal(p.lift.length, p.geo.position.length / 3) }
  }
})
test('outer faces meet at outer and inner corners', () => {
  const c = compileRoom(bundle({ layout: shaped('L', [6, 6]) })), of = (id: string) => c.parts.filter(p => p.layer === `wall_${id}_outer`)
  assert.deepEqual(span(of('north'), 0), [-3.12, 3.12]); assert.deepEqual(span(of('south'), 0), [0.12, 3.12], 'shorter at the corner that points into the room'); assert.deepEqual(span(of('east-2'), 2), [0.12, 3.12])
})
test('leaning walls close a tunnel, and their neighbours are cut to fit', () => {
  const b = bundle({ layout: shaped('tunnel', [3, 6], 2.4) }), c = compileRoom(b), of = (l: string) => c.parts.filter(p => p.layer === l), [west] = wallFrames(b.room.layout).filter(f => f.wall.id === 'west'); assert.equal(of('ceiling').length, 0, 'no room for a flat ceiling')
  assert.deepEqual(span(of('wall_west'), 0), [-1.5, 0]); assert.deepEqual(span(of('wall_east'), 0), [0, 1.5]); assert.deepEqual(span(of('wall_west'), 1), [-0.15, 2.4]); assert.equal(leanAt(west, 0), 0); assert.ok(Math.abs(leanAt(west, 2.4) - 1.5) < 1e-6)
  const p = of('wall_north')[0].geo.position; for (let i = 0; i < p.length; i += 3) { const [x, y] = [p[i] - 1.5, p[i + 1]]; if (y > 0) assert.ok((x / 1.5) ** 2 + (y / 2.4) ** 2 < 1.001, 'the end wall stays in the tunnel') }
  const attic = compileRoom(bundle({ layout: shaped('attic') })); assert.ok(attic.parts.some(p => p.layer === 'ceiling')); assert.throws(() => bundle({ layout: { walls: [{ id: 'a', edge: 9 }] } }), /numbered from 0/)
})
test('furniture in front is left out from outside only, if its Muse wants that', () => {
  const shelf = (more = {}) => bundle({ layout: { ...shaped('rectangle')!, walls: shaped('rectangle')!.walls }, placements: [{ id: 'tall', object: 'builtin:bookshelf', position: [0, 0, 2.2], rotation: 180, ...more }] }), c = compileRoom(shelf({ cutaway: true })), cut = c.parts.find(p => p.owner === 'tall')!.cut
  assert.ok(hidden(c, cut, 5, 5, 8)); assert.ok(!hidden(c, cut, 5, 5, -8), 'behind the room it is not in the way'); assert.ok(!hidden(c, cut, 0, 1.4, -1), 'from inside it is there'); assert.ok(!hidden(c, cut, 0, 12, 0.1), 'nor from above')
  assert.ok(c.parts.filter(p => p.owner === 'tall').every(p => !p.shadow)); assert.ok(compileRoom(shelf({ cutaway: true, shadow: true })).parts.some(p => p.owner === 'tall' && p.shadow)); assert.match(inspect(shelf()).hints.join(), /tall stands in front.*cutaway/); assert.deepEqual(inspect(shelf({ cutaway: true })).hints, []); assert.deepEqual(inspect(shelf()).problems, [])
})
