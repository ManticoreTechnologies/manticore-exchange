import { build } from 'esbuild'
import { cpSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { brotliDecompressSync } from 'node:zlib'
rmSync('dist', { recursive: true, force: true })
cpSync('public', 'dist', { recursive: true })
const registries = {}
for (const net of ['main', 'test']) {
  const raw = brotliDecompressSync(readFileSync('registry/' + net + '.json.br'))
  const data = JSON.parse(raw)
  if (
    data.net !== net ||
    !data.rows.length ||
    new Set(data.rows.map((a) => a[0])).size !== data.rows.length
  )
    throw Error('Invalid registry for ' + net)
  registries[net] = 'sha256-' + createHash('sha256').update(raw).digest('base64')
  writeFileSync('dist/registry.' + net + '.json', raw)
}
cpSync(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'dist/inter.woff2',
)
cpSync(
  'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  'dist/mono.woff2',
)
const options = {
  bundle: true,
  minify: true,
  target: ['chrome94', 'firefox93', 'safari16'],
  legalComments: 'eof',
}
await build({
  ...options,
  entryPoints: ['src/app.tsx'],
  outfile: 'dist/app.js',
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"', __REGISTRIES__: JSON.stringify(registries) },
})
await build({
  ...options,
  entryPoints: ['src/style.css'],
  outfile: 'dist/style.css',
  external: ['/*.woff2'],
})
await build({
  entryPoints: ['proxy/local.mjs'],
  outfile: 'dist/mae-core.mjs',
  platform: 'node',
  target: 'node24',
  format: 'esm',
  bundle: true,
  banner: {
    js: '// Manticore Exchange · read-only loopback bridge. Inspect before running.\n// Usage: node mae-core.mjs test  (or main)',
  },
})
const digest = (file, algo, encoding) =>
  createHash(algo)
    .update(readFileSync('dist/' + file))
    .digest(encoding)
const sri = (f) => 'sha384-' + digest(f, 'sha384', 'base64')
writeFileSync(
  'dist/_headers',
  readFileSync('public/_headers', 'utf8').replace(
    "script-src 'self'",
    "script-src '" + sri('app.js') + "'",
  ),
)
writeFileSync(
  'dist/index.html',
  readFileSync('public/index.html', 'utf8')
    .replace('SCRIPT_HASH', sri('app.js'))
    .replace('STYLE_HASH', sri('style.css')),
)
const licenses = [
  'preact',
  'lucide-preact',
  '@noble/curves',
  '@noble/hashes',
  '@scure/base',
  'uqr',
  '@fontsource-variable/inter',
  '@fontsource/ibm-plex-mono',
]
writeFileSync(
  'dist/NOTICE.txt',
  readFileSync('LICENSE', 'utf8') +
    '\n' +
    licenses
      .map(
        (p) =>
          p +
          '\n' +
          readFileSync(
            'node_modules/' +
              p +
              '/' +
              readdirSync('node_modules/' + p).find((f) => /^license/i.test(f)),
            'utf8',
          ),
      )
      .join('\n'),
)
writeFileSync(
  'dist/SHA256SUMS',
  readdirSync('dist')
    .sort()
    .filter((f) => f !== '_headers')
    .map((f) => digest(f, 'sha256', 'hex') + '  ' + f + '\n')
    .join(''),
)
console.log(readFileSync('dist/SHA256SUMS', 'utf8'))
