// electron-builder settings for the update test: the real app under another name and id, so installing
// it never touches a real CrewSync, updating from a local folder. VERSION picks the version.
const pkg = require('../apps/desktop/package.json');
module.exports = {
  ...pkg.build,
  appId: 'app.crewsync.updatetest',
  productName: 'CrewSync Update Test',
  extraMetadata: {name: 'crewsync-update-test', productName: 'CrewSync Update Test', version: process.env.VERSION},
  publish: {provider: 'generic', url: 'http://127.0.0.1:5400'},
  directories: {output: `../../test-folders/upd/build-${process.env.VERSION}`},
};
