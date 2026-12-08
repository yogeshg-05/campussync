/**
 * @fileoverview Express application factory, static asset caching, security & compression
 * middleware, centralized error handling, and graceful Cloud Run shutdown.
 */

import express from 'express';
import compression from 'compression';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createEventsRouter } from './routes/events.js';
import { createHelmetMiddleware, createRateLimiter } from './middleware/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

/**
 * Constructs and configures the CampusSync Express application.
 * @param {Object} [options] - Optional configuration overrides (e.g., rate limit settings for tests).
 * @returns {import('express').Express} Configured Express app instance.
 */
export function createApp(options = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (Helmet + strict CSP) and gzip compression
  app.use(createHelmetMiddleware());
  app.use(compression({ threshold: 512 }));

  // Bounded JSON body parser
  app.use(express.json({ limit: '64kb' }));

  // Rate limit API endpoints
  app.use('/api', createRateLimiter(options.rateLimit));

  // Static frontend assets with ETag and browser caching
  app.use(
    express.static(PUBLIC_DIR, {
      etag: true,
      maxAge: '1d',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      }
    })
  );

  // REST API routes
  app.use('/api', createEventsRouter());

  // API 404 handler
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`
    });
  });

  // Centralized error handler
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({
        error: 'Malformed JSON payload.'
      });
    }

    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({
        error: 'Request payload exceeds 64KB limit.'
      });
    }

    const statusCode = err && Number.isInteger(err.status) ? err.status : 500;
    const message =
      statusCode >= 500 ? 'Internal server error' : err.message || 'Request failed';

    return res.status(statusCode).json({ error: message });
  });

  return app;
}

/**
 * Starts the HTTP server when this module is the main entry point,
 * listening on process.env.PORT || 8080 with SIGTERM/SIGINT graceful shutdown.
 */
const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const port = Number(process.env.PORT) || 8080;
  const app = createApp();

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`CampusSync listening on http://0.0.0.0:${port}`);
  });

  const shutdown = (signal) => {
    console.log(`Received ${signal}. Closing CampusSync HTTP server gracefully...`);
    server.close(() => {
      console.log('HTTP server closed cleanly.');
      process.exit(0);
    });

    setTimeout(() => {
      console.error('Forced shutdown after timeout.');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
