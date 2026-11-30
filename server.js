cat << 'EOF' > ~/hodlie-bingx-v9/server.js
import express from 'express';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(__dirname));

const BASE_URL = 'https://open-api.bingx.com';
const PORT = Number(process.env.PORT || 3000);

function resolveCreds(req) {
  const apiKey = String(req.headers['x-bx-apikey'] || process.env.BINGX_API_KEY || '').trim();
  const apiSecret = String(req.headers['x-bx-apisecret'] || process.env.BINGX_API_SECRET || '').trim();
  return { apiKey, apiSecret };
}

function signQuery(paramsObj, apiSecret) {
  const timestamp = Date.now();
  const query = new URLSearchParams({ ...paramsObj, timestamp }).toString();
  const signature = crypto.createHmac('sha256', apiSecret).update(query).digest('hex');
  return `${query}&signature=${signature}`;
}

app.get('/api/bingx/ticker', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || 'BTC-USDT');
    const r = await fetch(`${BASE_URL}/openApi/swap/v2/quote/ticker?symbol=${encodeURIComponent(symbol)}`);
    const data = await r.json();
    const price = Number(data?.data?.lastPrice || data?.data?.price || 0);
    res.json({ code: 0, symbol, price, raw: data });
  } catch (err) {
    res.status(502).json({ code: -1, error: err.message });
  }
});

app.get('/api/bingx/account', async (req, res) => {
  try {
    const { apiKey, apiSecret } = resolveCreds(req);
    if (!apiKey || !apiSecret) {
      return res.status(401).json({ code: -1, msg: 'API Key e API Secret mancanti' });
    }
    const qs = signQuery({}, apiSecret);
    const r = await fetch(`${BASE_URL}/openApi/swap/v2/user/balance?${qs}`, {
      headers: { 'X-BX-APIKEY': apiKey }
    });
    const data = await r.json();
    res.json(data);
  } catch (err) {
    res.status(502).json({ code: -1, error: err.message });
  }
});

app.post('/api/bingx/order', async (req, res) => {
  try {
    const { apiKey, apiSecret } = resolveCreds(req);
    if (!apiKey || !apiSecret) {
      return res.status(401).json({ code: -1, msg: 'API Key e API Secret mancanti' });
    }
    const { symbol = 'BTC-USDT', side = 'BUY', positionSide = 'LONG', leverage = 1, marginUsdt = 100 } = req.body || {};
    const qs = signQuery({
      symbol,
      type: 'MARKET',
      side,
      positionSide,
      leverage: Math.max(1, Math.round(Number(leverage))),
      quoteOrderQty: Number(marginUsdt)
    }, apiSecret);
    const r = await fetch(`${BASE_URL}/openApi/swap/v2/trade/order?${qs}`, {
      method: 'POST',
      headers: { 'X-BX-APIKEY': apiKey }
    });
    const data = await r.json();
    res.json(data);
  } catch (err) {
    res.status(502).json({ code: -1, error: err.message });
  }
});

app.post('/api/bingx/close', async (req, res) => {
  try {
    const { apiKey, apiSecret } = resolveCreds(req);
    if (!apiKey || !apiSecret) {
      return res.status(401).json({ code: -1, msg: 'API Key e API Secret mancanti' });
    }
    const { symbol = 'BTC-USDT', positionSide = 'LONG', quantity = 0.001 } = req.body || {};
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
    res.json(data);
  } catch (err) {
    res.status(502).json({ code: -1, error: err.message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Hodlie BingX Bridge active on http://0.0.0.0:${PORT}`);
});
EOF
