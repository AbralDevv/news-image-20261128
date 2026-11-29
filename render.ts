import { buildHtml } from './render-page.ts';
import { writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const html = buildHtml();
writeFileSync('page.html', html);
const url = 'file://' + resolve('page.html');

if (process.argv.includes('--measure')) {
  const r = spawnSync(CHROME, ['--no-sandbox','--disable-gpu','--hide-scrollbars','--virtual-time-budget=3000','--window-size=1024,1024','--force-device-scale-factor=1','--dump-dom',url], { encoding:'utf8', maxBuffer: 64*1024*1024 });
  const m = r.stdout.match(/<title>M([\s\S]*?)M<\/title>/);
  if (!m) { console.log('NO MEASURE', (r.stderr||'').slice(0,400)); process.exit(1); }
  writeFileSync('measure.json', m[1]);
  console.log('measured ok');
} else {
  const out = resolve(process.argv[2] || 'entry.png');
  const r = spawnSync(CHROME, ['--no-sandbox','--disable-gpu','--hide-scrollbars','--disable-lcd-text','--window-size=1024,1024','--force-device-scale-factor=1','--screenshot='+out,url], { encoding:'utf8' });
  console.log('render exit', r.status);
  if (r.stderr) console.log(r.stderr.slice(0,300));
}
