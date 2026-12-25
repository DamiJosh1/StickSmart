import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../server';

export const config = {
  api: {
    bodyParser: false,
  },
};

let cachedApp: ReturnType<typeof createApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp;
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const rawUrl = req.url ?? '/';
    if (rawUrl.startsWith('/api/index')) {
      const parsed = new URL(rawUrl, 'http://localhost');
      const rewrittenPath = parsed.searchParams.get('__sticksmart_path');
      if (rewrittenPath !== null) {
        parsed.searchParams.delete('__sticksmart_path');
        const remainingQuery = parsed.searchParams.toString();
        const normalizedPath = `/api/${rewrittenPath.replace(/^\/+/, '')}`;
        req.url = remainingQuery ? `${normalizedPath}?${remainingQuery}` : normalizedPath;
      }
    }
    const app = getApp();
    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    console.error('[VercelHandler] Initialization or dispatch error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: 'The server encountered an error while starting up. Please try again shortly.',
          },
        })
      );
    }
  }
}
