import fs from 'fs'
import os from 'os'
import path from 'path'
import zlib from 'zlib'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const { binaryUrl, unpack } = require('../../scripts/fetch-binary')
const { version } = require('../../package.json')

const entry = (name: string, body: string, type = '0') => {
  const header = Buffer.alloc(512)
  header.write(name, 0)
  header.write(body.length.toString(8).padStart(11, '0'), 124)
  header.write(type, 156)
  header.write('ustar', 257)
  const data = Buffer.alloc(Math.ceil(body.length / 512) * 512)
  data.write(body)
  return Buffer.concat([header, data])
}

const archive = (...entries: Buffer[]) =>
  zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]))

describe('fetch-binary', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'node-libcurl-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('names the asset as node-pre-gyp did', () => {
    expect(
      binaryUrl({
        npm_config_runtime: 'electron',
        npm_config_target: '45.0.0',
        npm_config_target_platform: 'linux',
        npm_config_target_arch: 'x64',
        npm_config_target_libc: 'glibc',
      }),
    ).toBe(
      `https://github.com/yokomohoyo/node-libcurl/releases/download/v${version}/node_libcurl-v${version}-electron-v45.0-linux-x64-glibc.tar.gz`,
    )
    expect(
      binaryUrl({
        npm_config_target_platform: 'win32',
        npm_config_target_arch: 'x64',
      }),
    ).toMatch(
      new RegExp(
        `/node_libcurl-v.+-node-v${process.versions.modules}-win32-x64-unknown\.tar\.gz$`,
      ),
    )
  })

  it('unpacks files without their leading directory', () => {
    const dest = path.join(dir, 'binding')
    const written = unpack(
      archive(
        entry('binding/', '', '5'),
        entry('binding/node_libcurl.node', 'addon'),
      ),
      dest,
    )
    expect(written).toEqual([path.join(dest, 'node_libcurl.node')])
    expect(fs.readFileSync(written[0], 'utf8')).toBe('addon')
  })

  it('writes nothing outside the destination', () => {
    const dest = path.join(dir, 'binding')
    const written = unpack(
      archive(
        entry('binding/../../escaped', 'x'),
        entry('binding/link', '', '2'),
        entry('top-level', 'x'),
      ),
      dest,
    )
    expect(written).toEqual([])
    expect(fs.existsSync(path.join(dir, 'escaped'))).toBe(false)
    expect(fs.existsSync(path.join(path.dirname(dir), 'escaped'))).toBe(false)
  })
})
