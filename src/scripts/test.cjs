// Copy source only; every run gets a new empty data directory.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const name = JSON.parse(
  fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
).name
const temp = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-tests-`))
console.log(`Isolated test workspace (retained for diagnosis): ${temp}`)
for (const entry of [
  'app',
  'lib',
  'types',
  'components',
  '__tests__',
  'scripts',
  'tsconfig.json',
  'package.json',
  'next-env.d.ts',
  'next.config.ts',
]) {
  const source = path.join(root, entry)
  if (fs.existsSync(source))
    fs.cpSync(source, path.join(temp, entry), { recursive: true })
}
fs.symlinkSync(
  path.join(root, 'node_modules'),
  path.join(temp, 'node_modules'),
  process.platform === 'win32' ? 'junction' : 'dir',
)
function tests(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? tests(path.join(dir, entry.name))
        : /\.test\.(tsx?|mjs|js)$/.test(entry.name)
          ? [path.join(dir, entry.name)]
          : [],
    )
}
const child = spawn(
  process.execPath,
  [
    '--import',
    'tsx',
    '--test',
    '--test-concurrency=1',
    // npm run test:coverage: server code (API routes + lib) and the React components.
    ...(process.argv.includes('--coverage')
      ? [
          '--experimental-test-coverage',
          '--test-coverage-include=lib/**',
          '--test-coverage-include=app/api/**',
          '--test-coverage-include=components/**',
          '--test-coverage-include=app/page.tsx',
          // CI fails if line coverage drops below 90%.
          '--test-coverage-lines=90',
        ]
      : []),
    ...tests(path.join(temp, '__tests__')),
  ],
  {
    cwd: temp,
    env: {
      ...process.env,
      ISOLATED_TEST_RUN: '1',
      NEXT_TELEMETRY_DISABLED: '1',
    },
    stdio: 'inherit',
    windowsHide: true,
  },
)
child.once('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
child.once('exit', (code) => {
  process.exitCode = code ?? 1
})
process.once('SIGINT', () => {
  child.kill()
  process.exitCode = 130
})
