const UPSTREAM_ORIGIN = 'https://api.telegram.org';
const TIMEOUT_MS = 40_000;

const STRIP_REQ_HEADERS = new Set([
  'host',
  'origin',
  'referer',
  'x-proxy-secret',
  'connection',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cdn-loop',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
]);

const STRIP_RES_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'upgrade',
]);

const encoder = new TextEncoder();

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function safeEqual(provided, expected) {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(String(provided || ''))),
    crypto.subtle.digest('SHA-256', encoder.encode(String(expected || ''))),
  ]);
  return crypto.subtle.timingSafeEqual(hashA, hashB);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/' || url.pathname === '/health') {
      return jsonResponse({ ok: true }, 200);
    }

    const expectedSecret = env.PROXY_SECRET || '';
    if (expectedSecret) {
      const provided = request.headers.get('x-proxy-secret');
      if (!provided || !(await safeEqual(provided, expectedSecret))) {
        return jsonResponse({ ok: false, error_code: 403, description: 'Forbidden' }, 403);
      }
    }

    if (!url.pathname.startsWith('/bot') && !url.pathname.startsWith('/file/bot')) {
      return jsonResponse({ ok: false, error_code: 404, description: 'Not found' }, 404);
    }

    const reqHeaders = new Headers();
    for (const [key, value] of request.headers.entries()) {
      if (!STRIP_REQ_HEADERS.has(key.toLowerCase())) {
        reqHeaders.set(key, value);
      }
    }

    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';

    try {
      const upstreamRes = await fetch(`${UPSTREAM_ORIGIN}${url.pathname}${url.search}`, {
        method: request.method,
        headers: reqHeaders,
        body: hasBody ? request.body : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      const resHeaders = new Headers();
      for (const [key, value] of upstreamRes.headers.entries()) {
        if (!STRIP_RES_HEADERS.has(key.toLowerCase())) {
          resHeaders.set(key, value);
        }
      }

      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: resHeaders,
      });
    } catch {
      return jsonResponse({ ok: false, error_code: 502, description: 'Bad gateway' }, 502);
    }
  },
};
