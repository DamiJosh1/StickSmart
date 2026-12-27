export const config = {
  api: {
    bodyParser: false,
  },
};

let cachedApp = null;
let initPromise = null;

async function getApp() {
  if (cachedApp) return cachedApp;
  if (!initPromise) {
    initPromise = import('./_app.mjs').then(({ createApp }) => {
      cachedApp = createApp();
      return cachedApp;
    });
  }
  return initPromise;
}

export default async function handler(req, res) {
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
    const app = await getApp();
    app(req, res);
  } catch (err) {
    initPromise = null;
    const errName = err instanceof Error ? err.name : 'UnknownError';
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error('[VercelHandler] Error:', errName, errMsg);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: `Server startup error (${errName}): ${errMsg.slice(0, 220)}`,
          },
        })
      );
    }
  }
}
