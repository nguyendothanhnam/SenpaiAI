const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const projectRoot = __dirname
const config = getDefaultConfig(projectRoot)

// Watch only shared source. Resolve React and native libraries from mobile,
// never from frontend/node_modules (the web uses a different React version).
config.watchFolders = [
  '../frontend/src/i18n/locales',
  '../frontend/src/features/payments',
  '../frontend/src/themes',
  '../frontend/src/services',
  '../frontend/public/avatars',
  '../shared-games',
].map(folder => path.resolve(projectRoot, folder))
// Keep nested dependency resolution inside mobile (Expo ships some nested modules).
// Pin React explicitly to the native copy when resolving shared files.
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')]
config.resolver.extraNodeModules = {
  '@games': path.resolve(projectRoot, '../shared-games'),
  react: path.resolve(projectRoot, 'node_modules/react'),
  'react-native': path.resolve(projectRoot, 'node_modules/react-native'),
}

module.exports = config
