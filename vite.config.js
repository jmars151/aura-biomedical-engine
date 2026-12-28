import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import url from 'url'

const apiMiddleware = async (req, res, next) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  
  if (pathname.startsWith('/api/')) {
    const apiName = pathname.slice(5); // e.g. 'align' or 'contact'
    const apiFilePath = path.resolve(process.cwd(), 'api', `${apiName}.js`);
    
    if (fs.existsSync(apiFilePath)) {
      try {
        // Dynamically import the handler with cache-busting timestamp
        const modulePath = url.pathToFileURL(apiFilePath).href;
        const { default: handler } = await import(`${modulePath}?t=${Date.now()}`);
        
        // Attach query parameters
        req.query = parsedUrl.query || {};
        
        // Read and parse POST/PUT JSON body
        let body = {};
        if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
          const buffers = [];
          for await (const chunk of req) {
            buffers.push(chunk);
          }
          const rawBody = Buffer.concat(buffers).toString();
          if (rawBody) {
            try {
              body = JSON.parse(rawBody);
            } catch {
              body = rawBody; // Fallback to raw text
            }
          }
        }
        req.body = body;
        
        // Mock Vercel response helper methods
        res.status = (statusCode) => {
          res.statusCode = statusCode;
          return res;
        };
        
        res.json = (data) => {
          if (!res.writableEnded) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(data));
          }
        };
        
        // Run the serverless handler
        await handler(req, res);
        return; // Prevent falling through to Vite static file serving
      } catch (err) {
        console.error(`Error in local API handler ${apiName}:`, err);
        if (!res.writableEnded) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ status: 'error', message: err.message || 'Internal Server Error' }));
        }
        return;
      }
    }
  }
  next();
};

function collectDistFiles(rootDir, currentDir = rootDir) {
  const results = [];
  if (!fs.existsSync(currentDir)) return results;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectDistFiles(rootDir, fullPath));
    } else if (entry.isFile()) {
      const rel = '/' + path.relative(rootDir, fullPath).split(path.sep).join('/');
      if (rel === '/sw.js' || rel.endsWith('.map')) continue;
      results.push(rel);
    }
  }
  return results;
}

const swPrecacheManifestPlugin = () => {
  let resolvedOutDir = path.resolve(process.cwd(), 'dist');
  return {
    name: 'sw-precache-manifest',
    configResolved(config) {
      resolvedOutDir = path.resolve(config.root || process.cwd(), config.build?.outDir || 'dist');
    },
    closeBundle() {
      const swPath = path.join(resolvedOutDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;

      const files = Array.from(new Set(['/', ...collectDistFiles(resolvedOutDir)])).sort();
      const manifestHash = crypto
        .createHash('sha256')
        .update(files.join('\n'))
        .digest('hex')
        .slice(0, 10);

      let swSource = fs.readFileSync(swPath, 'utf8');
      swSource = swSource.replace(
        "const CACHE_NAME = 'aura-shell-v2';",
        `const CACHE_NAME = 'aura-shell-v2-${manifestHash}';`
      );
      swSource = swSource.replace(
        '/*__PRECACHE_MANIFEST__*/[]',
        JSON.stringify(files)
      );
      fs.writeFileSync(swPath, swSource, 'utf8');
    },
  };
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'api-middleware',
      configureServer(server) {
        server.middlewares.use(apiMiddleware);
      },
      configurePreviewServer(server) {
        server.middlewares.use(apiMiddleware);
      }
    },
    swPrecacheManifestPlugin(),
  ],
})
