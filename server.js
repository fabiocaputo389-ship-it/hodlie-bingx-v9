import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_URL = 'https://open-api.bingx.com';
const PORT = Number(process.env.PORT || 3000);

function resolveCreds(req) {
  const apiKey = String(req.headers['x-bx-apikey'] || process.env.BINGX_API_KEY || '').trim();
  const apiSecret = String(req.headers['x-bx-apisecret'] || process.env.BINGX_API_SECRET || '').trim();
  return { apiKey, apiSecret };
}

function signQuery(paramsObj, apiSecret) {
  const timestamp = Date.now();
  const sortedEntries = Object.entries({ ...paramsObj, timestamp })
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  const query = new URLSearchParams(sortedEntries).toString();
  const signature = crypto.createHmac('sha256', apiSecret).update(query).digest('hex');
  return `${query}&signature=${signature}`;
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-BX-APIKEY, X-BX-APISECRET'
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { resolve({}); }
    });
  });
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon'
  };
  return map[ext] || 'application/octet-stream';
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = urlObj.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-BX-APIKEY, X-BX-APISECRET'
    });
    return res.end();
  }

  if (req.method === 'GET' && pathname === '/api/bingx/health') {
    return sendJson(res, 200, { ok: true, service: 'Hodlie BingX Live Bridge v9.0', timestamp: Date.now() });
  }

  if (req.method === 'GET' && pathname === '/api/bingx/ticker') {
    try {
      const symbol = String(urlObj.searchParams.get('symbol') || 'BTC-USDT');
      const market = String(urlObj.searchParams.get('market') || 'swap').toLowerCase();
      const endpoint = market === 'spot'
        ? `${BASE_URL}/openApi/spot/v1/ticker/24hr?symbol=${encodeURIComponent(symbol)}`
        : `${BASE_URL}/openApi/swap/v2/quote/ticker?symbol=${encodeURIComponent(symbol)}`;
      const r = await fetch(endpoint);
      const data = await r.json();
      const d = Array.isArray(data?.data) ? data.data[0] : data?.data;
      const price = Number(d?.lastPrice || d?.price || d?.close || 0);
      return sendJson(res, 200, { code: data?.code ?? 0, symbol, market, price, raw: data });
    } catch (err) {
      return sendJson(res, 502, { code: -1, error: err.message });
    }
  }

  if (req.method === 'GET' && pathname === '/api/bingx/klines') {
    try {
      const symbol = String(urlObj.searchParams.get('symbol') || 'BTC-USDT');
      const interval = String(urlObj.searchParams.get('interval') || '15m');
      const limit = Math.min(200, Math.max(10, Number(urlObj.searchParams.get('limit') || 60)));
      const r = await fetch(
        `${BASE_URL}/openApi/swap/v3/quote/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=${limit}`
      );
      const data = await r.json();
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { code: -1, error: err.message });
    }
  }

  if (req.method === 'GET' && pathname === '/api/bingx/account') {
    try {
      const { apiKey, apiSecret } = resolveCreds(req);
      if (!apiKey || !apiSecret) {
        return sendJson(res, 401, { code: -1, msg: 'API Key e API Secret mancanti' });
      }
      const qs = signQuery({}, apiSecret);
      const r = await fetch(`${BASE_URL}/openApi/swap/v2/user/balance?${qs}`, {
        headers: { 'X-BX-APIKEY': apiKey }
      });
      const data = await r.json();
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { code: -1, error: err.message });
    }
  }

  if (req.method === 'GET' && pathname === '/api/bingx/positions') {
    try {
      const { apiKey, apiSecret } = resolveCreds(req);
      if (!apiKey || !apiSecret) {
        return sendJson(res, 401, { code: -1, msg: 'API Key e API Secret mancanti' });
      }
      const qs = signQuery({}, apiSecret);
      const r = await fetch(`${BASE_URL}/openApi/swap/v2/user/positions?${qs}`, {
        headers: { 'X-BX-APIKEY': apiKey }
      });
      const data = await r.json();
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { code: -1, error: err.message });
    }
  }

  if (req.method === 'POST' && pathname === '/api/bingx/order') {
    try {
      const { apiKey, apiSecret } = resolveCreds(req);
      if (!apiKey || !apiSecret) {
        return sendJson(res, 401, { code: -1, msg: 'API Key e API Secret mancanti' });
      }
      const body = await readBody(req);
      const {
        symbol = 'BTC-USDT',
        side = 'BUY',
        positionSide = 'LONG',
        leverage = 1,
        marginUsdt = 100,
        takeProfit = null,
        stopLoss = null
      } = body;

      const lev = Math.max(1, Math.round(Number(leverage)));
      if (lev > 0) {
        const levQs = signQuery({ symbol, side: positionSide, leverage: lev }, apiSecret);
        await fetch(`${BASE_URL}/openApi/swap/v2/trade/leverage?${levQs}`, {
          method: 'POST',
          headers: { 'X-BX-APIKEY': apiKey }
        });
      }

      const orderParams = {
        symbol,
        type: 'MARKET',
        side,
        positionSide,
        quoteOrderQty: Number(marginUsdt)
      };

      if (takeProfit && Number(takeProfit) > 0) {
        orderParams.takeProfit = JSON.stringify({
          type: 'TAKE_PROFIT_MARKET',
          stopPrice: Number(takeProfit),
          price: Number(takeProfit),
          workingType: 'MARK_PRICE'
        });
      }
      if (stopLoss && Number(stopLoss) > 0) {
        orderParams.stopLoss = JSON.stringify({
          type: 'STOP_MARKET',
          stopPrice: Number(stopLoss),
          price: Number(stopLoss),
          workingType: 'MARK_PRICE'
        });
      }

      const qs = signQuery(orderParams, apiSecret);
      const r = await fetch(`${BASE_URL}/openApi/swap/v2/trade/order?${qs}`, {
        method: 'POST',
        headers: { 'X-BX-APIKEY': apiKey }
      });
      const data = await r.json();
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { code: -1, error: err.message });
    }
  }

  if (req.method === 'POST' && pathname === '/api/bingx/close') {
    try {
      const { apiKey, apiSecret } = resolveCreds(req);
      if (!apiKey || !apiSecret) {
        return sendJson(res, 401, { code: -1, msg: 'API Key e API Secret mancanti' });
      }
      const body = await readBody(req);
      const { symbol = 'BTC-USDT', positionSide = 'LONG', quantity = 0.001 } = body;
      const closeSide = positionSide === 'SHORT' ? 'BUY' : 'SELL';
      const qs = signQuery({
        symbol,
        type: 'MARKET',
        side: closeSide,
        positionSide,
        quantity: Number(quantity)
      }, apiSecret);
      const r = await fetch(`${BASE_URL}/openApi/swap/v2/trade/order?${qs}`, {
        method: 'POST',
        headers: { 'X-BX-APIKEY': apiKey }
      });
      const data = await r.json();
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 502, { code: -1, error: err.message });
    }
  }

  const safePath = path.normalize(pathname === '/' ? 'index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(__dirname, safePath);
  if (filePath.startsWith(__dirname) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.writeHead(200, { 'Content-Type': getMimeType(filePath) });
    return fs.createReadStream(filePath).pipe(res);
  }

  const fallbackIndex = path.join(__dirname, 'index.html');
  if (fs.existsSync(fallbackIndex)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(fallbackIndex).pipe(res);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Hodlie BingX Bridge active on http://0.0.0.0:${PORT}`);
});
