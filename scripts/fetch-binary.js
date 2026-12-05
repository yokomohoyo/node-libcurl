// Fetches the prebuilt addon for this platform from the release named in
// package.json's `binary` block and unpacks it into `binary.module_path`.
//
// This is what `node-pre-gyp install` did. It is done here with Node's own
// fetch and zlib so that node-pre-gyp, node-gyp and tar are not runtime
// dependencies of the package: an app that ships node-libcurl would otherwise
// ship them too.
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const pkg = require('../package.json')

const rootPath = path.join(__dirname, '..')

const libc = (platform) => {
  if (platform !== 'linux') {
    return 'unknown'
  }
  // only a glibc build of Node reports a glibc version
  const { glibcVersionRuntime } = process.report.getReport().header
  return glibcVersionRuntime ? 'glibc' : 'musl'
}

// The names node-pre-gyp gives `{node_abi}`: `electron-v45.0` for Electron
// 45.0.x, `node-v137` for the Node running this script.
const nodeAbi = (runtime, target) => {
  if (runtime === 'electron') {
    const [major, minor] = String(target).split('.')
    if (!major || !minor) {
      throw new Error(`cannot tell the Electron version from "${target}"`)
    }
    return `electron-v${major}.${minor}`
  }
  if (runtime === 'node') {
    return `node-v${process.versions.modules}`
  }
  throw new Error(`no prebuilt binaries for the "${runtime}" runtime`)
}

const binaryUrl = (env = process.env) => {
  const { binary } = pkg
  const platform = env.npm_config_target_platform || process.platform
  const values = {
    module_name: binary.module_name,
    version: pkg.version,
    node_abi: nodeAbi(
      env.npm_config_runtime || 'node',
      env.npm_config_target || process.versions.node,
    ),
    platform,
    arch: env.npm_config_target_arch || process.arch,
    libc: env.npm_config_target_libc || libc(platform),
  }
  const fill = (template) =>
    template.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match)

  const host = env.npm_config_node_libcurl_binary_host_mirror || binary.host
  return [
    host.replace(/\/+$/, ''),
    fill(binary.remote_path).replace(/^\.?\/+|\/+$/g, ''),
    fill(binary.package_name),
  ].join('/')
}

const download = async (url) => {
  if (!url.startsWith('https://')) {
    throw new Error(`refusing to download over anything but https: ${url}`)
  }
  let lastError
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(5 * 60 * 1000),
      })
      if (response.status === 404) {
        // no such binary: trying again will not make one
        const error = new Error(`no prebuilt binary at ${url}`)
        error.notFound = true
        throw error
      }
      if (!response.ok) {
        throw new Error(`${url} answered ${response.status}`)
      }
      return Buffer.from(await response.arrayBuffer())
    } catch (error) {
      if (error.notFound) {
        throw error
      }
      lastError = error
    }
  }
  throw lastError
}

const text = (block, start, end) => {
  const field = block.subarray(start, end)
  const nul = field.indexOf(0)
  return field.toString('utf8', 0, nul === -1 ? field.length : nul)
}

// Writes the regular files of a .tar.gz under `dest`, dropping the leading
// directory of each entry (the archive holds `binding/node_libcurl.node`).
// Anything that is not a regular file is skipped, and so is any entry that
// would land outside `dest`.
const unpack = (tarGz, dest) => {
  const tar = zlib.gunzipSync(tarGz)
  const written = []

  for (let offset = 0; offset + 512 <= tar.length; ) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) {
      break
    }
    const size = parseInt(text(header, 124, 136).trim() || '0', 8)
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new Error('corrupt archive')
    }
    const type = text(header, 156, 157)
    const prefix = text(header, 345, 500)
    const name = (prefix ? `${prefix}/` : '') + text(header, 0, 100)
    const body = tar.subarray(offset + 512, offset + 512 + size)
    offset += 512 + Math.ceil(size / 512) * 512

    if (type !== '0' && type !== '') {
      continue
    }
    if (body.length !== size) {
      throw new Error('truncated archive')
    }
    const parts = name.split('/').filter(Boolean).slice(1)
    const target = path.resolve(dest, ...parts)
    if (!parts.length || !target.startsWith(path.resolve(dest) + path.sep)) {
      continue
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, body)
    written.push(target)
  }

  return written
}

const fetchBinary = async () => {
  const { binary } = pkg
  const url = binaryUrl()
  const dest = path.resolve(rootPath, binary.module_path)
  const written = unpack(await download(url), dest)
  const addon = path.join(dest, `${binary.module_name}.node`)
  if (!written.includes(addon)) {
    throw new Error(`${url} has no ${binary.module_name}.node`)
  }
  return { url, addon }
}

module.exports = { binaryUrl, fetchBinary, unpack }
