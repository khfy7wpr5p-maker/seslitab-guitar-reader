import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const original = 'return _common_serializationHelpers__WEBPACK_IMPORTED_MODULE_9__.smoSerialize.prettifyXml(dom);'

test('Smoosic export returns the completed MusicXML document without a browser XSLT dependency', () => {
  const adapt = require('../experiments/smoosic-mobile/smoosic-export-loader.cjs')
  const source = 'const dom = makeScore(); ' + original
  assert.equal(adapt(source), 'const dom = makeScore(); return dom;')
  assert.throws(() => adapt('return anotherConverter(dom);'), /Smoosic/)
  assert.throws(() => adapt(source + source), /Smoosic/)
})
