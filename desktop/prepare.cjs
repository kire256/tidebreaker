// copies the single-file web build (npm run build:single in the repo root) into app/
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', 'dist-single', 'index.html');
if (!fs.existsSync(src)) { console.error('Run "npm run build:single" in the repo root first.'); process.exit(1); }
fs.mkdirSync(path.join(__dirname, 'app'), { recursive: true });
fs.copyFileSync(src, path.join(__dirname, 'app', 'index.html'));
console.log('app/index.html ready');
