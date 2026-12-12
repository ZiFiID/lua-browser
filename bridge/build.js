'use strict';
// Builds dist/lua-browser-bridge.exe as a Node single-executable application (no pkg download needed).
const { execSync } = require('child_process');
const fs = require('fs');
fs.mkdirSync('dist', { recursive: true });
require('esbuild').buildSync({ entryPoints: ['index.js'], bundle: true, platform: 'node', format: 'cjs', outfile: 'dist/bundle.js', external: ['bufferutil', 'utf-8-validate'], logLevel: 'error' });
fs.writeFileSync('dist/sea-config.json', JSON.stringify({ main: 'dist/bundle.js', output: 'dist/sea.blob', disableExperimentalSEAWarning: true }));
execSync('node --experimental-sea-config dist/sea-config.json', { stdio: 'inherit' });
fs.copyFileSync(process.execPath, 'dist/lua-browser-bridge.exe');
execSync('node node_modules/postject/dist/cli.js dist/lua-browser-bridge.exe NODE_SEA_BLOB dist/sea.blob --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2', { stdio: 'inherit' });
console.log('built dist/lua-browser-bridge.exe');
