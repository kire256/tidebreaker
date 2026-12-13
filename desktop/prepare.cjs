// Copies the single-file web build (npm run build:single in the repo root) into app/ and writes app/edition.json.
// Environment (all optional):
//   TB_EDITION=full|demo         which edition to package (default full)
//   TB_STEAM_APP_ID=<id>         Steam app id of THIS build (full game or demo); no id = runs without Steam
//   TB_STEAM_FULL_APP_ID=<id>    the full game's app id, for the demo's "Get the full game" store link
//   TB_STORE=steam|itch          where the full game is sold (default steam); itch builds never start Steam
//   TB_STORE_URL=<https url>     the full game's page, for the demo's link when the store is not Steam
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', 'dist-single', 'index.html');
if (!fs.existsSync(src)) { console.error('Run "npm run build:single" in the repo root first.'); process.exit(1); }
const app = path.join(__dirname, 'app');
fs.mkdirSync(app, { recursive: true });
fs.copyFileSync(src, path.join(app, 'index.html'));
const num = (v) => (v && /^\d+$/.test(v) ? Number(v) : 0);
const edition = {
  edition: process.env.TB_EDITION === 'demo' ? 'demo' : 'full',
  store: process.env.TB_STORE === 'itch' ? 'itch' : 'steam',
  storeUrl: /^https:\/\//.test(process.env.TB_STORE_URL || '') ? process.env.TB_STORE_URL : '',
  steamAppId: process.env.TB_STORE === 'itch' ? 0 : num(process.env.TB_STEAM_APP_ID),
  steamFullAppId: process.env.TB_STORE === 'itch' ? 0 : num(process.env.TB_STEAM_FULL_APP_ID) || num(process.env.TB_STEAM_APP_ID),
};
fs.writeFileSync(path.join(app, 'edition.json'), JSON.stringify(edition, null, 2));
console.log('app/ ready:', JSON.stringify(edition));
