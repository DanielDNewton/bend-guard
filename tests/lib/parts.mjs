// Runs `node <file> <first> <last>` for the numbers from 1 to `count`, in four processes at
// once, and gives back what those have printed that end with an error.
import { spawn } from 'node:child_process'

export async function inParts(file, count, parts = 4) {
  const part = i => new Promise(done => {
    let text = ''
    const p = spawn(process.execPath, [file, `${Math.floor((i * count) / parts) + 1}`, `${Math.floor(((i + 1) * count) / parts)}`])
    for (const out of [p.stdout, p.stderr]) out.on('data', x => void (text += x))
    p.on('close', code => done(code === 0 ? '' : `${text}\nit ended with ${code}\n`))
  })
  return (await Promise.all(Array.from({ length: parts }, (_, i) => part(i)))).join('')
}
