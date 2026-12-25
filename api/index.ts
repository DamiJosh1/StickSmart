import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../server';

export const config = {
  api: {
    bodyParser: false,
  },
};

const app = createApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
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
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
