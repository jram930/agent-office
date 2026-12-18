// Packages Agent Office.app into dist/ and copies it to ~/Applications.
import { cp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const name = 'Agent Office';

const [outDir] = await packager({
  dir: root,
  name,
  platform: 'darwin',
  arch: process.arch,
  out: path.join(root, 'dist'),
  overwrite: true,
  asar: false,
  icon: path.join(root, 'build', 'office.icns'),
  appBundleId: 'local.agent-office',
  appCategoryType: 'public.app-category.developer-tools',
  ignore: [/^\/dist($|\/)/, /^\/scripts($|\/)/, /^\/build($|\/)/, /^\/\.git($|\/)/],
});

const app = path.join(outDir, `${name}.app`);
const dest = path.join(os.homedir(), 'Applications', `${name}.app`);
await mkdir(path.dirname(dest), { recursive: true });
await rm(dest, { recursive: true, force: true });
await cp(app, dest, { recursive: true, verbatimSymlinks: true });
console.log(`installed ${dest}`);
