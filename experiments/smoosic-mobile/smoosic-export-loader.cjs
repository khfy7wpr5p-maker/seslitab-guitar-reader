// Smoosic 1.0.44 finishes building the score before using XSLT only to
// indent XML. Keep the original DOM for XMLSerializer and round-trip checks.
// Recheck the upstream export path on upgrades instead of patching blindly.
module.exports = function preserveMusicXmlDocument(source) {
  const call = 'return _common_serializationHelpers__WEBPACK_IMPORTED_MODULE_9__.smoSerialize.prettifyXml(dom);'
  const index = source.indexOf(call)
  if (index === -1 || index !== source.lastIndexOf(call)) {
    throw new Error('Unexpected Smoosic MusicXML export. Review the pinned dependency before building.')
  }
  return source.replace(call, 'return dom;')
}
