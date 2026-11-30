// The game's version, injected at build time from package.json (see scripts/bundle.mjs).
// "dev" when the source runs without the build (tests).
/* global __APP_VERSION__ */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const RELEASES_URL = 'https://github.com/sristy0807/cardSchool/releases';
