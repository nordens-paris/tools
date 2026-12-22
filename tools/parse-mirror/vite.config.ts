import crypto from 'node:crypto';
import fs from 'node:fs';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Browsers keep the sim for a day; a new build gets a new URL by itself.
const simHash = crypto.createHash('sha1');
// The guild repo has no wowsim.wasm.gz until it's fetched, so a missing file is fine here.
for (const file of ['wowsim.wasm.gz', 'worker.js', 'wasm_exec.js']) if (fs.existsSync(`web/public/sim/${file}`)) simHash.update(fs.readFileSync(`web/public/sim/${file}`));

/**
 * The hosted site's build (Render sets RENDER; SIM_BROTLI=1 elsewhere) also writes the sim with brotli: 4.9 MB to
 * download instead of 6.8. Quality 10 takes about 25 s and 150 MB; 11 would save another 0.2 MB for 70 s. Browsers
 * only take brotli over HTTPS, so local installs skip it.
 */
const brotliSim = (): Plugin => ({
  name: 'brotli-sim',
  apply: 'build',
  async closeBundle() {
    const gz = 'dist/sim/wowsim.wasm.gz';
    if (!(process.env.RENDER || process.env.SIM_BROTLI) || !fs.existsSync(gz)) return;
    const wasm = zlib.gunzipSync(fs.readFileSync(gz));
    const { BROTLI_PARAM_QUALITY, BROTLI_PARAM_LGWIN, BROTLI_PARAM_SIZE_HINT } = zlib.constants;
    const br = await promisify(zlib.brotliCompress)(wasm, { params: { [BROTLI_PARAM_QUALITY]: 10, [BROTLI_PARAM_LGWIN]: 22, [BROTLI_PARAM_SIZE_HINT]: wasm.length } });
    fs.writeFileSync('dist/sim/wowsim.wasm.br', br);
  },
});

export default defineConfig({
  root: 'web',
  define: { __SIM_VERSION__: JSON.stringify(simHash.digest('hex').slice(0, 12)) },
  plugins: [react(), brotliSim()],
  server: {
    // The desktop app's preview gives a free port in PORT when 5173 is taken. A taken port is an error: the next one up
    // is the API server's.
    port: Number(process.env.PORT) || 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:5174' },
    fs: { allow: ['..'] },
  },
  build: { outDir: '../dist', emptyOutDir: true },
});
