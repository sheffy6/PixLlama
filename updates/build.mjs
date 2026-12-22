import { readFileSync, writeFileSync, readdirSync, lstatSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { appFiles, audit, demand, modules, packageName, parseTag, unpack } from './releases.mjs'

const lock = JSON.parse(readFileSync('package-lock.json'))
const version = JSON.parse(readFileSync('package.json')).version
const sha = process.env.GITHUB_SHA
const seq = Number(process.env.GITHUB_RUN_NUMBER)
const stable = process.env.PUBLISH_STABLE === 'true'
const tag = 'v' + version + (stable ? '' : '-unstable.' + seq)
demand(
  /^[a-f0-9]{40}$/.test(sha) &&
    parseTag(tag) &&
    seq > 0 &&
    Number.isSafeInteger(seq) &&
    version === lock.version,
  'Invalid build identity.',
)
const files = {}
function include(path) {
  const stat = lstatSync(path)
  demand(!stat.isSymbolicLink(), 'Unexpected symlink.')
  if (stat.isDirectory()) {
    for (const name of readdirSync(path).sort()) include(join(path, name))
  } else {
    demand(stat.isFile(), 'Expected an ordinary file.')
    files[path] = readFileSync(path).toString('base64')
  }
}
for (const name of appFiles) include(name)
for (const m of modules) include('node_modules/' + m)
for (const name of [
  'index.html',
  'favicon.png',
  'apple-touch-icon.png',
  'sample-house.png',
  'mark.svg',
  'assets',
])
  include('dist/' + name)
const dependencies = Object.create(null)
for (const [path, pkg] of Object.entries(lock.packages)) {
  if (path && !pkg.dev) {
    const name = path.split('node_modules/').pop()
    ;(dependencies[name] ??= []).push(pkg.version)
  }
}
await audit(dependencies)
const raw = gzipSync(JSON.stringify({ schema: 1, tag, seq, sha, files, dependencies }))
unpack(raw, { tag, seq }, sha)
writeFileSync(packageName, raw)
writeFileSync('release-tag.txt', tag)
writeFileSync(
  'notes.md',
  stable
    ? readFileSync('RELEASE.md')
    : 'Preview of checked main commit ' +
        sha +
        '. This build may change before the next stable release.\n\n' +
        'See the [changes](https://github.com/sheffy6/PixLlama/commit/' +
        sha +
        ').\n',
)
console.log(tag, sha, raw.length)
