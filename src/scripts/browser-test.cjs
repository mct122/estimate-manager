// Run the committed browser checks against a new production copy and empty DB.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const net = require('node:net'),
  assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const repo = path.resolve(root, '..')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'estimate-manager-browser-'))
let child,
  output = '',
  base,
  port
async function start() {
  child = spawn(
    process.execPath,
    [
      path.join(root, 'node_modules/next/dist/bin/next'),
      'start',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    {
      cwd: temp,
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (b) => {
      output = (output + b).slice(-20000)
    })
  for (let n = 0; n < 300; n++) {
    if (child.exitCode !== null) throw new Error(`App exited: ${output}`)
    try {
      if ((await fetch(base + '/api/estimates')).ok) return
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Startup timed out: ${output}`)
}
async function stop() {
  if (child && child.exitCode === null) {
    const proc = child
    await new Promise((resolve) => {
      proc.once('exit', resolve)
      proc.kill()
    })
  }
}
;(async () => {
  if (!fs.existsSync(path.join(root, '.next/BUILD_ID')))
    throw new Error('Run npm run build first')
  // next.config.ts (and the header list it imports) is read again by next start.
  for (const entry of ['.next', 'package.json', 'next.config.ts', 'lib/security-headers.ts', 'lib/sample-slugs.ts'])
    fs.cpSync(path.join(root, entry), path.join(temp, entry), {
      recursive: true,
      filter: (p) => !p.includes(path.sep + 'cache'),
    })
  fs.symlinkSync(
    path.join(root, 'node_modules'),
    path.join(temp, 'node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  port = await new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port
      s.close(() => resolve(p))
    })
  })
  base = `http://127.0.0.1:${port}`
  await start()
  const evidence = path.join(temp, 'screenshots')
  // UI flows (in Japanese), the English / Japanese toggle, then accessibility,
  // security and performance. BROWSER_CHANNEL=msedge runs them in Edge.
  const scripts = process.env.BROWSER_CHECKS
    ? process.env.BROWSER_CHECKS.split(',')
    : ['browser-check.cjs', 'i18n-check.cjs', 'quality-check.cjs']
  for (const script of scripts) {
    const checker = spawn(
      process.execPath,
      [path.join(repo, 'docs/evidence', script)],
      {
        cwd: temp,
        env: {
          ...process.env,
          ESTIMATE_BROWSER_TESTS: 'synthetic-only',
          ESTIMATE_TEST_BASE_URL: base,
          ESTIMATE_EVIDENCE_DIR: evidence,
          PLAYWRIGHT_MODULE: path.join(root, 'node_modules/playwright'),
          AXE_MODULE: path.join(root, 'node_modules/@axe-core/playwright'),
        },
        windowsHide: true,
        stdio: 'inherit',
      },
    )
    const code = await new Promise((resolve, reject) => {
      checker.once('error', reject)
      checker.once('exit', resolve)
    })
    if (code !== 0) throw new Error(`Browser checks failed: ${script}`)
  }
  const before = await (await fetch(base + '/api/estimates')).json()
  await stop()
  await start()
  const after = await (await fetch(base + '/api/estimates')).json()
  assert.deepEqual(after, before)
  fs.writeFileSync(
    path.join(temp, 'restart-result.json'),
    JSON.stringify(
      {
        passed: true,
        estimateCount: after.length,
        date: new Date().toISOString(),
      },
      null,
      2,
    ),
  )
  console.log('PASS independent-process restart preserves estimates')
  console.log(`Evidence retained: ${temp}`)
})()
  .catch((e) => {
    console.error(e)
    console.error(`Workspace: ${temp}`)
    process.exitCode = 1
  })
  .finally(stop)
