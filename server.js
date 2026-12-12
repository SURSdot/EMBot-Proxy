const http = require('http');
const https = require('https');

const PORT = process.env.PORT || 3000;

function addCorsHeaders(headers = {}) {
  return {
    ...headers,
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization, X-Requested-With',
  };
}

const server = http.createServer((req, res) => {
  // Preflight для браузерных запросов
  if (req.method === 'OPTIONS') {
    res.writeHead(204, addCorsHeaders());
    return res.end();
  }

  // Health-check для Render (не пробрасываем в Telegram)
  if (req.url === '/' || req.url === '/health') {
    res.writeHead(200, addCorsHeaders({ 'Content-Type': 'application/json' }));
    return res.end(JSON.stringify({ ok: true, service: 'native-tg-proxy' }));
  }

  const headers = { ...req.headers };
  delete headers.host;
  delete headers.origin;
  delete headers.referer;

  const options = {
    hostname: 'api.telegram.org',
    port: 443,
    path: req.url,
    method: req.method,
    headers,
  };

  const proxyReq = https.request(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode || 502, addCorsHeaders(proxyRes.headers));
    proxyRes.pipe(res, { end: true });
  });

  proxyReq.setTimeout(30000, () => {
    proxyReq.destroy(new Error('Upstream timeout to api.telegram.org'));
  });

  proxyReq.on('error', (err) => {
    console.error('Proxy error:', err.message);
    if (!res.headersSent) {
      res.writeHead(502, addCorsHeaders({ 'Content-Type': 'application/json' }));
    }
    res.end(JSON.stringify({ ok: false, error_code: 502, description: err.message }));
  });

  req.on('error', (err) => proxyReq.destroy(err));
  req.pipe(proxyReq, { end: true });
});

server.listen(PORT, () => {
  console.log(`Native proxy server running on port ${PORT}`);
});