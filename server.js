const http = require('http');
const https = require('https');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const PROXY_SECRET = process.env.PROXY_SECRET || '';

const upstreamAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 64,
});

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
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cdn-loop',
]);

function safeEqual(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a || '')).digest();
  const hashB = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';

  if (url === '/' || url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }

  if (PROXY_SECRET && !safeEqual(req.headers['x-proxy-secret'], PROXY_SECRET)) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden' }));
  }

  if (!url.startsWith('/bot') && !url.startsWith('/file/bot')) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: false, error_code: 404, description: 'Not found' }));
  }

  const headers = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (!STRIP_REQ_HEADERS.has(key.toLowerCase())) {
      headers[key] = value;
    }
  }

  const proxyReq = https.request(
    {
      hostname: 'api.telegram.org',
      port: 443,
      path: url,
      method: req.method,
      headers,
      agent: upstreamAgent,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    }
  );

  proxyReq.setTimeout(40000, () => proxyReq.destroy(new Error('Upstream timeout')));
  proxyReq.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
    if (!res.writableEnded) {
      res.end(JSON.stringify({ ok: false, error_code: 502, description: 'Bad gateway' }));
    }
  });

  req.on('error', (err) => proxyReq.destroy(err));
  req.pipe(proxyReq, { end: true });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Proxy listening on 0.0.0.0:${PORT}`);
});
