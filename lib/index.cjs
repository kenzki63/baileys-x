'use strict'

// Node 20.19+ can synchronously require an ES module graph that contains no
// top-level await. Keeping this shim lets the existing CommonJS bot use the
// same public surface as ESM consumers without maintaining a second build.
module.exports = require('./index.js')
