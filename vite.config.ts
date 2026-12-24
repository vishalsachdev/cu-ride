import { defineConfig, type Plugin } from 'vite';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const notices = 'THIRD-PARTY-NOTICES.txt';
const read = (path: string) => readFileSync(path, 'utf8');
function licenses(dirs: Set<string>) {
  return [...dirs].sort().map(dir => {
    const { name, version, license } = JSON.parse(read(join(dir, 'package.json')));
    const file = readdirSync(dir).find(f => /^licen[cs]e(\.(txt|md))?$/i.test(f));
    if (!file) throw new Error('Missing licence for ' + name);
    const text = read(join(dir, file));
    // Only Vite's browser helpers ship. Its compiler dependencies stay on the build machine.
    return [name, version, license].join(' ') + '\n\n' +
      (name === 'vite' ? text.split('# Licenses of bundled dependencies')[0] : text);
  }).join('\n\n');
}

// Copy only assets that have a credit record.
function copyPublic(src: string, dest: string, approved: Set<string>, rel = '') {
  for (const entry of readdirSync(join(src, rel), { withFileTypes: true })) {
    const path = join(rel, entry.name);
    if (path === notices) continue;
    if (entry.isDirectory()) { copyPublic(src, dest, approved, path); continue; }
    if (!approved.has('public/' + path.split('\\').join('/'))) throw new Error('Missing asset credit ' + path);
    if (!entry.isFile()) throw new Error('Unexpected public link or special file: ' + path);
    const packed = /^(models\/(trees\/trees|people\/people|people\/p\/people|rider\/rider5|rider\/p\/rider5|cars\/bus)|landmarks\/alma_(near|mid|far))\.bin$/.test(path) ? path + '.pk'
      : /^landmarks\/hero\/[^/]+(?<!\.hp)\.bin$/.test(path) ? path.slice(0, -4) + '.hp.bin' : '';
    if (packed && existsSync(join(src, packed))) continue;
    mkdirSync(join(dest, rel), { recursive: true });
    copyFileSync(join(src, path), join(dest, path));
  }
}

export default defineConfig(({ command }) => {
  const building = command === 'build', deps = new Set<string>();
  let root: string;
  // Include packages imported only by workers as well as the main chunks.
  const inspect = (): Plugin => ({
    name: 'ride-bundle-inputs', apply: 'build', enforce: 'pre',
    generateBundle(_, files) {
      for (const file of Object.values(files)) {
        if (file.type !== 'chunk') continue;
        for (const id of file.moduleIds) {
          const match = id.match(/^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//);
          if (match && !id.startsWith('\0')) deps.add(match[1]);
        }
      }
    },
  });
  const assets: Plugin = {
    name: 'ride-public', enforce: 'post',
    configResolved(c) {
      root = c.root;
      const output = resolve(root, c.build.outDir);
      const source = join(root, 'public');
      if (building && (output === source || output.startsWith(source + '/'))) throw new Error('Output must be outside public');
    },
    buildStart() { deps.clear(); },
    configureServer(server) {
      server.middlewares.use('/' + notices, (_req, res) => {
        const names = Object.keys(JSON.parse(read(join(root, 'package.json'))).dependencies);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(licenses(new Set([...names, 'vite'].map(n => join(root, 'node_modules', n)))));
      });
    },
    generateBundle() {
      deps.add(join(root, 'node_modules/vite'));
      this.emitFile({ type: 'asset', fileName: notices, source: licenses(deps) });
    },
    writeBundle(options) {
      const out = resolve(root, options.dir!);
      const { assets } = JSON.parse(read(join(root, 'tools/asset-credits.json')));
      copyPublic(join(root, 'public'), out, new Set(Object.keys(assets)));
    },
  };
  return {
    base: './', publicDir: building ? false : 'public', plugins: [inspect(), assets],
    build: { target: 'es2022', chunkSizeWarningLimit: 2000, copyPublicDir: false },
    worker: { format: 'es', plugins: () => [inspect()] },
    server: { host: '127.0.0.1', hmr: false, watch: { ignored: ['raw','shots','.venv','.git','dist','internal','tools','docs','pipeline','node_modules'].map((d) => `**/cu-ride/${d}/**`) } },
  };
});
