// A real Claude Code with a made-up model, a made-up home folder and a made-up
// project. A small server plays the API: it asks for one tool call after another, and
// what comes back to it is what Claude would read. Nothing leaves this computer.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const isWindows = process.platform === 'win32'
const CLAUDE = process.env.CLAUDE_CODE_EXECPATH || 'claude'
const textOf = content => (typeof content === 'string' ? content : (content ?? []).map(c => c.text ?? '').join('\n'))

// `files`: what stands in the home folder, each a text or ({ home, work }) => text.
// `steps`: [tool, input] or [tool, ({ home, work }) => input]. `onStep(i)` runs before
// step i is asked for, with the disk as step i - 1 left it. The session is killed as soon
// as `cutWhen` says yes. The user stops the turn as soon as `stopWhen` says yes; three
// seconds later `onStop` runs, and then they write "go on". Resolves to what the model
// read: `seen[i]`, the result of step i, and `heard[i]`, what was said beside it.
export async function play({ plugin, files = {}, steps = [], prompt = 'go', home, args = [], env: more = {}, onStep, cutWhen, stopWhen, onStop, timeoutMs = 300_000 }) {
  const base = home ? undefined : fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'live trial '))).replace(/\\/g, '/')
  const H = home ?? `${base}/Home`
  const W = `${H}/My app`
  const at = { home: H, work: W }
  fs.mkdirSync(W, { recursive: true })
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(`${H}/${name}`), { recursive: true })
    // With the rights that a script and a secret have.
    fs.writeFileSync(`${H}/${name}`, typeof text === 'function' ? text(at) : text, { mode: /\.sh$/.test(name) ? 0o755 : /\/(\.env$|secrets\/)/.test(name) ? 0o600 : 0o644 })
  }
  const seen = []
  const heard = []
  let asked = 0
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', d => (body += d))
    req.on('end', async () => {
      const json = o => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o))
      if (!/\/v1\/messages(\?|$)/.test(req.url)) return json({})
      const q = JSON.parse(body)
      const usage = { input_tokens: 5, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
      const isMain = (q.tools ?? []).some(t => t.name === 'Bash')
      if (!q.stream || !isMain) return json({ id: 'm', type: 'message', role: 'assistant', model: q.model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage })
      let done = 0
      for (const m of q.messages) {
        const blocks = Array.isArray(m.content) ? m.content : [{ type: 'text', text: String(m.content) }]
        for (const b of blocks) {
          if (b.type === 'tool_result') seen[done++] = textOf(b.content)
          else if (b.type === 'text' && done > 0 && m.role !== 'assistant') heard[done - 1] = [...new Set([heard[done - 1], b.text].filter(Boolean))].join('\n')
        }
      }
      await onStep?.(done, { ...at, seen, heard })
      const step = steps[done]
      const input = typeof step?.[1] === 'function' ? step[1](at) : step?.[1]
      const n = ++asked
      const events = [
        ['message_start', { message: { id: `msg_${n}`, type: 'message', role: 'assistant', model: q.model, content: [], stop_reason: null, stop_sequence: null, usage } }],
        ['content_block_start', { index: 0, content_block: step ? { type: 'tool_use', id: `toolu_${n}_${done}`, name: step[0], input: {} } : { type: 'text', text: '' } }],
        ['content_block_delta', { index: 0, delta: step ? { type: 'input_json_delta', partial_json: JSON.stringify(input.command === undefined ? input : { description: 'x', ...input }) } : { type: 'text_delta', text: 'done' } }],
        ['content_block_stop', { index: 0 }],
        ['message_delta', { delta: { stop_reason: step ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }],
        ['message_stop', {}],
      ]
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const [event, data] of events) res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`)
      res.end()
    })
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const kept = isWindows ? ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'COMSPEC', 'PATHEXT', 'ProgramFiles', 'ProgramData', 'SystemDrive'] : ['PATH', 'TMPDIR', 'LANG']
  const env = {
    ...Object.fromEntries(kept.map(k => [k, process.env[k]])),
    HOME: H,
    ...(isWindows ? { USERPROFILE: H.replace(/\//g, '\\'), APPDATA: `${H}\\AppData\\Roaming`, LOCALAPPDATA: `${H}\\AppData\\Local` } : {}),
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`,
    ANTHROPIC_API_KEY: 'sk-ant-made-up',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    MSYS_NO_PATHCONV: '1',
    ...more,
  }
  const said = await new Promise(done => {
    const how = stopWhen ? ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'] : ['-p', prompt]
    const p = spawn(CLAUDE, [...how, '--plugin-dir', plugin, '--allowedTools', 'Bash', 'PowerShell', 'Read', 'Grep', 'Write', 'Edit', '--model', 'claude-opus-5-6', ...args], { cwd: W, env, stdio: [stopWhen ? 'pipe' : 'ignore', 'pipe', 'pipe'] })
    let out = ''
    for (const s of [p.stdout, p.stderr]) s.on('data', d => (out += d))
    if (stopWhen) {
      const say = o => p.stdin.write(`${JSON.stringify(o)}\n`)
      const write = text => say({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: '' })
      write(prompt)
      const watch = setInterval(async () => {
        if (!stopWhen(at)) return
        clearInterval(watch)
        say({ type: 'control_request', request_id: 'stop', request: { subtype: 'interrupt' } })
        await new Promise(go => setTimeout(go, 3000))
        await onStop?.(at)
        write('go on')
        p.stdin.end()
      }, 100)
    }
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs)
    const eye = cutWhen && setInterval(() => cutWhen(at) && p.kill('SIGKILL'), 100)
    p.on('close', code => (clearTimeout(timer), clearInterval(eye), done({ code, out: out.trim() })))
  })
  await onStep?.(steps.length + 1, { ...at, seen, heard })
  await new Promise(done => server.close(done))
  return { ...at, seen, heard, said, remove: () => base && fs.rmSync(base, { recursive: true, force: true, maxRetries: 9, retryDelay: 1000 }) }
}
