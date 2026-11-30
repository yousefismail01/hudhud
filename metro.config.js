// Learn more https://docs.expo.dev/guides/customizing-metro
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The tafsir ships as a read-only SQLite file (assets/tafsir/, src/lib/tafsir.ts).
config.resolver.assetExts = [...config.resolver.assetExts, 'db'];

/**
 * The /dev benches (src/app/dev) are for development only. A release bundle
 * (`expo export`, and `expo export:embed --dev false`, which Xcode and EAS Build
 * run for a release) is made with NODE_ENV=production, set by the Expo CLI before
 * this file is read; there the folder is left out of Metro's file map, so Expo
 * Router never sees the routes and nothing they alone import (their fixtures)
 * is bundled. A /dev link in a release build then meets +not-found.
 */
if (process.env.NODE_ENV === 'production') {
  const devRoutes = new RegExp(`^${escape(path.join(__dirname, 'src', 'app', 'dev'))}(/.*)?$`);
  const blockList = config.resolver.blockList;
  config.resolver.blockList = [...(Array.isArray(blockList) ? blockList : blockList ? [blockList] : []), devRoutes];
}

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = config;
