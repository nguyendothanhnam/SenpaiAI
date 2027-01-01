// Expo loads CommonJS plugins before Metro transpilation.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {withAndroidManifest} = require('expo/config-plugins')

// Android 11+ filters package queries made by Linking.canOpenURL.
module.exports = function withMomo(config) {
  return withAndroidManifest(config, mod => {
    const manifest = mod.modResults.manifest
    manifest.queries ??= [{}]
    const queries = manifest.queries[0]
    queries.intent ??= []
    if (!queries.intent.some(intent => intent.data?.some(data => data.$['android:scheme'] === 'momo'))) {
      queries.intent.push({
        action: [{$: {'android:name': 'android.intent.action.VIEW'}}],
        data: [{$: {'android:scheme': 'momo'}}],
      })
    }
    return mod
  })
}
