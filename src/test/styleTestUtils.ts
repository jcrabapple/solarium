import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const STYLES_DIR = resolve(process.cwd(), 'src/styles');
const FEATURES_DIR = resolve(STYLES_DIR, 'features');

export function readTokensCss(): string {
  return readFileSync(resolve(STYLES_DIR, 'tokens.css'), 'utf8');
}

export function readAppCss(): string {
  return readFileSync(resolve(STYLES_DIR, 'app.css'), 'utf8');
}

export function readFeatureCss(fileName: string): string {
  return readFileSync(resolve(FEATURES_DIR, fileName), 'utf8');
}

export function listFeatureCssFiles(): string[] {
  return readdirSync(FEATURES_DIR)
    .filter((entry) => entry.endsWith('.css'))
    .sort();
}

export function readAllAppStyles(): string {
  const featureCss = listFeatureCssFiles().map((file) => readFeatureCss(file));
  return [readAppCss(), ...featureCss].join('\n');
}
