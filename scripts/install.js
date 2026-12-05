// A prebuilt binary needs nothing else: it is downloaded by fetch-binary.js,
// with no dependencies. Building from source is the fallback, and needs
// @mapbox/node-pre-gyp and node-gyp, which are development dependencies here:
// a project that wants a source build installs them next to node-libcurl.
const { execFileSync } = require('child_process')
const path = require('path')

const { fetchBinary } = require('./fetch-binary')

const run = (script, args = []) =>
  execFileSync(process.execPath, [script, ...args], { stdio: 'inherit' })

const fromSource = ['true', 'node-libcurl'].includes(
  process.env.npm_config_build_from_source,
)

const buildFromSource = () => {
  let nodePreGyp
  try {
    nodePreGyp = require.resolve('@mapbox/node-pre-gyp/bin/node-pre-gyp', {
      // ours when developing this package, otherwise the installing project's
      paths: [__dirname, process.env.INIT_CWD, process.cwd()].filter(Boolean),
    })
  } catch {
    console.error(
      'node-libcurl: building from source needs @mapbox/node-pre-gyp and node-gyp, install them in your project first',
    )
    process.exit(1)
  }
  // the vcpkg dependencies are a long source build on Windows, so they are
  // only set up here
  run(path.join(__dirname, 'vcpkg-setup.js'))
  run(nodePreGyp, ['install', '--build-from-source'])
}

const main = async () => {
  if (!fromSource) {
    try {
      const { url } = await fetchBinary()
      console.log(`node-libcurl: installed the prebuilt binary from ${url}`)
      return
    } catch (error) {
      console.error(`node-libcurl: ${error.message}`)
      if (process.env.npm_config_fallback_to_build === 'false') {
        process.exit(1)
      }
      console.log('node-libcurl: no prebuilt binary, building from source')
    }
  }
  buildFromSource()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
