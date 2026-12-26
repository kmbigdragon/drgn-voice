const { getDefaultConfig } = require('expo/metro-config')
const path = require('node:path')

const config = getDefaultConfig(__dirname)
const { resolveRequest } = config.resolver

// packages/core belongs to the web app too, which has a newer React. Two copies
// in one app do not work, so everything here gets the one React Native needs.
config.resolver.resolveRequest = (context, name, platform) => {
  const resolve = resolveRequest ?? context.resolveRequest
  if (/^react($|\/)/.test(name)) {
    return resolve({ ...context, originModulePath: path.join(__dirname, 'package.json') }, name, platform)
  }
  return resolve(context, name, platform)
}

module.exports = config
