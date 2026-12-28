import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from './src/env.mjs';
import { createAppServer } from './src/appServer.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadDotEnv(__dirname);

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const { server } = createAppServer({
  publicDir: join(__dirname, 'public'),
  dataDir: join(__dirname, 'data')
});

server.listen(PORT, HOST, () => {
  console.log(`\n  FITDROP v1 MVP running on http://localhost:${PORT}`);
  console.log(`  Open in mobile browser or desktop viewport to explore weekly drops & AI try-on.\n`);
});
