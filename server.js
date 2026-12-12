const http = require('http');
const https = require('https');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PROXY_SECRET = process.env.PROXY_SECRET || '';

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }

  if (PROXY_SECRET && !safeEqual(req.headers['x-proxy-secret'], PROXY_SECRET)) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden' }));
  }

  if (!req.url.startsWith('/bot') && !req.url.startsWith('/file/bot')) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: false, error_code: 404, description: 'Not found' }));
  }

  const headers = { ...req.headers };
  delete headers.host;
  delete headers.origin;
  delete headers.referer;
  delete headers['x-proxy-secret'];

  const proxyReq = https.request(
    { hostname: 'api.telegram.org', port: 443, path: req.url, method: req.method, headers },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    }
  );

  proxyReq.setTimeout(40000, () => proxyReq.destroy(new Error('Upstream timeout')));
  proxyReq.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error_code: 502, description: 'Bad gateway' }));
  });

  req.on('error', (err) => proxyReq.destroy(err));
  req.pipe(proxyReq, { end: true });
});

server.listen(PORT, () => console.log(`Proxy listening on ${PORT}`));
