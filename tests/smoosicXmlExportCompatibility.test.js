import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const original = 'return _common_serializationHelpers__WEBPACK_IMPORTED_MODULE_9__.smoSerialize.prettifyXml(dom);'

test('Smoosic export returns the completed MusicXML document without a browser XSLT dependency', () => {
  const adapt = require('../experiments/smoosic-mobile/smoosic-export-loader.cjs')
  const source = 'const dom = makeScore(); ' + original
  assert.equal(adapt(source), 'const dom = makeScore(); return dom;')
  assert.throws(() => adapt('return anotherConverter(dom);'), /Smoosic/)
  assert.throws(() => adapt(source + source), /Smoosic/)
})

test('editor preparation rejects malformed lazy audio before replacing an existing build', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'seslitab-editor-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const source = join(cwd, 'experiments/smoosic-mobile/public')
  const build = join(source, 'build')
  const target = join(cwd, 'public/smoosic-editor')
  const images = join(cwd, 'experiments/smoosic-mobile/node_modules/smoosic/release/styles/images')
  mkdirSync(images, { recursive: true })
  writeFileSync(join(images, 'logo.png'), 'editor logo')
  mkdirSync(build, { recursive: true })
  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, 'index.html'), 'previous')
  for (const file of ['mobile.css', 'musicxml-compat.js', 'status-visibility.js', 'viewport-fit.js']) {
    writeFileSync(join(source, file), '')
  }
  writeFileSync(join(build, 'mobile.js'), 'throw new Error("must not execute")')
  const audio = join(build, '330.js')
  writeFileSync(audio, 'function stop(t) { t ?? t = 1 }')
  const script = fileURLToPath(new URL('../scripts/prepareSmoosicEditor.js', import.meta.url))
  const prepare = () => spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' })
  const rejected = prepare()
  assert.notEqual(rejected.status, 0)
  assert.match(rejected.stderr, /Smoosic syntax check failed for 330\.js/)
  assert.equal(readFileSync(join(target, 'index.html'), 'utf8'), 'previous')
  const valid = 'function stop(t) { t ??= 1 }'
  writeFileSync(audio, valid)
  const accepted = prepare()
  assert.equal(accepted.status, 0, accepted.stderr)
  assert.equal(readFileSync(join(target, 'build/330.js'), 'utf8'), valid)
  assert.equal(readFileSync(join(cwd, 'public/styles/images/logo.png'), 'utf8'), 'editor logo')
})
