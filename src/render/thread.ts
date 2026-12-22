// One of the renderer's threads. It has the same memory as the others and does
// nothing but take pieces of the current job until none are left.
import { parentPort, workerData } from 'node:worker_threads'
const { module, memory, stack, tls } = workerData as { module: WebAssembly.Module; memory: WebAssembly.Memory; stack: number; tls: number }
const x = new WebAssembly.Instance(module, { env: { memory } }).exports as unknown as { __stack_pointer: WebAssembly.Global; __wasm_init_tls(p: number): void; work(): number }
x.__stack_pointer.value = stack; x.__wasm_init_tls(tls)
parentPort!.on('message', () => { try { x.work(); parentPort!.postMessage(null) } catch (e) { parentPort!.postMessage(String(e)) } })
parentPort!.postMessage(null)
