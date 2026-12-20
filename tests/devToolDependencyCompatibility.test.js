import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

const require = createRequire(import.meta.url)
const firebaseRequire = createRequire(require.resolve('firebase-tools/package.json'))

test('Firebase rules watcher observes literal rules-file changes and closes cleanly', { timeout: 10000 }, async () => {
  const chokidar = firebaseRequire('chokidar')
  const directory = await mkdtemp(join(tmpdir(), 'seslitab-rules-watcher-'))
  const rules = join(directory, 'firestore.rules')
  await writeFile(rules, 'initial rules')
  const watcher = chokidar.watch(rules, { persistent: true, ignoreInitial: true })
  try {
    await once(watcher, 'ready')
    const changed = once(watcher, 'change')
    await writeFile(rules, 'updated rules')
    const [changedPath] = await changed
    assert.equal(changedPath, rules)
    assert.ok(new chokidar.FSWatcher() instanceof chokidar.FSWatcher)
  } finally {
    await watcher.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('Firebase CLI no longer installs the legacy FTP transport', () => {
  const paths = Object.keys(require('../package-lock.json').packages)
  assert.deepEqual(paths.filter(path => /node_modules\/(basic-ftp|get-uri)$/.test(path)), [])
})

test('Firebase tooling can select and round-trip a score through a tar archive', async () => {
  const { glob } = firebaseRequire('glob')
  const tar = firebaseRequire('tar')
  const cwd = await mkdtemp(join(tmpdir(), 'seslitab-archive-'))
  const output = join(cwd, 'output')
  const file = join(cwd, 'scores.tar.gz')
  try {
    await mkdir(output)
    await writeFile(join(cwd, 'score.xml'), '<score-partwise/>')
    await writeFile(join(cwd, 'other.txt'), 'excluded')
    const scores = await glob('*.xml', { cwd })
    assert.deepEqual(scores, ['score.xml'])
    await tar.create({ cwd, file, gzip: true }, scores)
    await tar.extract({ cwd: output, file })
    assert.equal(await readFile(join(output, 'score.xml'), 'utf8'), '<score-partwise/>')
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})
