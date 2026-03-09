const fs = require('fs/promises');
const path = require('path');
const { defineConfig } = require('vite');

const MODELS_DIR = path.resolve(__dirname, 'models');

function sanitizeFileName(name) {
  return path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

module.exports = defineConfig({
  plugins: [
    {
      name: 'models-storage-api',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.method === 'GET' && req.url === '/api/models/manifest') {
            try {
              await fs.mkdir(MODELS_DIR, { recursive: true });
              const entries = await fs.readdir(MODELS_DIR, { withFileTypes: true });
              const files = entries
                .filter((entry) => entry.isFile())
                .map((entry) => entry.name);

              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ files }));
              return;
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: err.message }));
              return;
            }
          }

          if (req.method === 'POST' && req.url === '/api/models/upload') {
            try {
              const raw = await readBody(req);
              const payload = JSON.parse(raw || '{}');
              const incoming = Array.isArray(payload.files) ? payload.files : [];

              await fs.mkdir(MODELS_DIR, { recursive: true });
              const existing = new Set(await fs.readdir(MODELS_DIR));

              const saved = [];
              const skipped = [];

              for (const file of incoming) {
                if (!file || typeof file.name !== 'string' || typeof file.contentBase64 !== 'string') {
                  continue;
                }

                const safeName = sanitizeFileName(file.name);
                if (!safeName) continue;

                if (existing.has(safeName)) {
                  skipped.push(safeName);
                  continue;
                }

                const outPath = path.join(MODELS_DIR, safeName);
                const buffer = Buffer.from(file.contentBase64, 'base64');
                await fs.writeFile(outPath, buffer);
                existing.add(safeName);
                saved.push(safeName);
              }

              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ saved, skipped }));
              return;
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: err.message }));
              return;
            }
          }

          next();
        });
      },
    },
  ],
});
