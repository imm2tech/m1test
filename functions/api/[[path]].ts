// Cloudflare Pages Function: proxy /api/* to the Render origin.
//
// The frontend is served from Cloudflare Pages (unlimited static
// bandwidth) while the API stays on Render. A plain _redirects proxy
// rule cannot forward POST bodies reliably, so this function forwards
// method, query string, headers (including Cookie and Authorization)
// and body, and returns the origin status and headers (including
// Set-Cookie) untouched. API responses are never cached.

const ORIGIN = 'https://m1test.onrender.com';

interface PagesContext {
  request: Request;
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request } = context;
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, ORIGIN);

  const headers = new Headers(request.headers);
  headers.delete('host');

  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
    // Required by the fetch spec when streaming a request body.
    (init as { duplex?: string }).duplex = 'half';
  }

  const upstream = await fetch(target.toString(), init);

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.set('Cache-Control', 'no-store');

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
