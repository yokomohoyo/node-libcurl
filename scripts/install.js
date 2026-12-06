// A prebuilt binary needs nothing else: it is downloaded by fetch-binary.js,
// with no dependencies. Building from source is the fallback. It runs
// node-gyp: npm's own, or the installing project's. With @mapbox/node-pre-gyp
// in the project (a development dependency here) the build goes through it,
// as it did before.
const { execFileSync } = require('child_process')
const path = require('path')

const { fetchBinary } = require('./fetch-binary')

const root = path.join(__dirname, '..')
const { binary } = require(path.join(root, 'package.json'))

const run = (script, args = []) =>
  execFileSync(process.execPath, [script, ...args], {
    stdio: 'inherit',
    cwd: root,
  })

// ours when developing this package, otherwise the installing project's
const resolve = (request) => {
  try {
    return require.resolve(request, {
      paths: [__dirname, process.env.INIT_CWD, process.cwd()].filter(Boolean),
    })
  } catch {
    return null
  }
}

const fromSource = ['true', 'node-libcurl'].includes(
  process.env.npm_config_build_from_source,
)

const buildFromSource = () => {
  const nodePreGyp = resolve('@mapbox/node-pre-gyp/bin/node-pre-gyp')
  // npm sets npm_config_node_gyp to the node-gyp it ships with
  const nodeGyp =
    process.env.npm_config_node_gyp || resolve('node-gyp/bin/node-gyp.js')
  if (!nodePreGyp && !nodeGyp) {
    console.error(
      'node-libcurl: building from source needs node-gyp, install it in your project first',
    )
    process.exit(1)
  }
  // the vcpkg dependencies are a long source build on Windows, so they are
  // only set up here
  run(path.join(__dirname, 'vcpkg-setup.js'))
  if (nodePreGyp) {
    run(nodePreGyp, ['install', '--build-from-source'])
    return
  }
  // what node-pre-gyp passes to binding.gyp; the target, runtime and header
  // url come from npm's configuration, which node-gyp reads itself
  run(nodeGyp, [
    'rebuild',
    `--module_name=${binary.module_name}`,
    `--module_path=${path.join(root, binary.module_path)}`,
  ])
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
