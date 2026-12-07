import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { Resvg } = require('@resvg/resvg-js');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dshq');
const outDir = resolve(root, 'png');
mkdirSync(outDir, { recursive: true });

const jobs = [
  ['dshq-mark.svg', [512, 256, 128, 64, 48, 32, 24, 16], 'mark'],
  ['dshq-mark-small.svg', [32, 24, 16], 'mark-small'],
  ['dshq-mark-mono.svg', [256], 'mark-mono'],
  ['dshq-mark-reversed.svg', [256], 'mark-reversed'],
  ['dshq-icon-q.svg', [512, 256, 192, 180, 48, 32, 16], 'icon-q'],
  ['dshq-icon-window.svg', [256], 'icon-window'],
  ['dshq-logo-horizontal.svg', [992, 496], 'lockup-horizontal'],
  ['dshq-logo-horizontal-dark.svg', [992, 496], 'lockup-horizontal-dark'],
  ['dshq-logo-stacked.svg', [880, 440], 'lockup-stacked'],
];

for (const [file, widths, prefix] of jobs) {
  const svg = readFileSync(resolve(root, file));
  for (const width of widths) {
    const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: width } });
    const png = resvg.render().asPng();
    const name = `${prefix}-${width}.png`;
    writeFileSync(resolve(outDir, name), png);
    console.log(name, png.length);
  }
}
