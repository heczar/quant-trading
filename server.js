const fs = require('fs');
const path = require('path');

// Cargar .env si existe (compatible con Windows y Linux)
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split(/\r?\n/).forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  });
}

const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const { ASSETS, STRATEGIES, generateInitialCandles, analyzeAsset, runQuantBacktest, predictQuantMl, scoreTradeDecision } = require('./engine');
const db = require('./db');

const PORT = process.env.PORT || 3100;
const BASE_PATH = (process.env.BASE_PATH || '/futuretrade').replace(/\/+$/, '');
const WORKER_TOKEN = process.env.WORKER_TOKEN || 'ft_worker_secret_local';

// Velas en memoria por activo (compartidas en tiempo real)
const marketCandles = {};
const latestAnalysis = {};
let recentSignals = [];
let todaySignalLog = [];
let scanIndex = 0;
let quantReport = { matrix: [], topPairs: [], kellyPct: 1.5, updatedAt: null };

function initMarket() {
  ASSETS.forEach(asset => {
    marketCandles[asset.symbol] = generateInitialCandles(asset.basePrice, 180);
    latestAnalysis[asset.symbol] = analyzeAsset(asset, marketCandles[asset.symbol]);
  });

  const seedAssets = ['SUIUSD OTC', 'USSPX500:N', 'GBPNZD OTC', 'DOTUSD OTC', 'USDNGN OTC', 'USDPLN OTC'];
  const seedDirs = ['PUT', 'CALL', 'CALL', 'PUT', 'PUT', 'PUT'];
  const seedStrats = ['Bollinger + RSI', 'Bollinger + RSI', 'Bollinger + RSI', 'Tercer toque', 'Bollinger + RSI', 'Soportes y resistencias'];
  recentSignals = seedAssets.map((sym, idx) => {
    const a = ASSETS.find(x => x.symbol === sym) || ASSETS[idx];
    return {
      id: `sig_init_${idx}`,
      symbol: a.symbol,
      market: a.market,
      payout: a.payout,
      strategyId: STRATEGIES[idx % STRATEGIES.length].id,
      strategyName: seedStrats[idx],
      direction: seedDirs[idx],
      candleTime: Date.now() - (idx + 1) * 60000,
      status: 'En espera'
    };
  });

  todaySignalLog = [...recentSignals].map((s, i) => ({
    ...s,
    simulatedWin: i % 4 !== 2
  }));

  quantReport = runQuantBacktest(marketCandles, 20);
}

initMarket();

const scheduledSignals = [
  { id: 'sch_1', time: '09:15', asset: 'EURUSD', direction: 'CALL', timeframe: '1m', note: 'Sesión Londres' },
  { id: 'sch_2', time: '10:30', asset: 'USSPX500:N', direction: 'PUT', timeframe: '1m', note: 'Apertura NY' },
  { id: 'sch_3', time: '15:00', asset: 'GBPNZD OTC', direction: 'CALL', timeframe: '1m', note: 'Rebote soporte' }
];

function computeBacktest(cfg) {
  const startCap = 1000.0;
  let balance = startCap;
  let ops = 0;
  let wins = 0;
  let losses = 0;
  let stoppedReason = null;

  const baseStake = cfg.stakeMode === 'percent'
    ? (balance * cfg.stakeValue) / 100
    : Number(cfg.stakeValue || 20);

  for (const sig of todaySignalLog) {
    if (ops >= cfg.maxTradesDay) {
      stoppedReason = 'Se habría detenido al llegar al máximo de operaciones diarias.';
      break;
    }
    const netToday = balance - startCap;
    if (cfg.dailyTakeProfit > 0 && netToday >= cfg.dailyTakeProfit) {
      stoppedReason = 'Se habría detenido al llegar a la meta de ganancia diaria.';
      break;
    }
    if (cfg.dailyStopLoss > 0 && netToday <= -cfg.dailyStopLoss) {
      stoppedReason = 'Se habría detenido al alcanzar el stop de pérdida diario.';
      break;
    }

    ops++;
    const stake = Math.max(1, Number(baseStake.toFixed(2)));
    if (sig.simulatedWin) {
      wins++;
      balance += stake * (sig.payout / 100);
    } else if (cfg.galeEnabled) {
      const galeStake = stake * cfg.galeMultiplier;
      if (ops % 5 === 0) {
        losses++;
        balance -= stake + galeStake;
      } else {
        wins++;
        balance += galeStake * (sig.payout / 100) - stake;
      }
    } else {
      losses++;
      balance -= stake;
    }
  }

  return {
    operations: ops,
    wins,
    losses,
    pnl: Number((balance - startCap).toFixed(2)),
    finalBalance: Number(balance.toFixed(2)),
    stoppedReason
  };
}

function getSessionStats(trades, accountMode, capital) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayTrades = trades.filter(t => t.time.startsWith(todayStr) && t.accountMode === accountMode);
  const pnl = todayTrades.reduce((acc, t) => acc + (t.pnl || 0), 0);
  const wins = todayTrades.filter(t => t.result === 'win').length;
  const losses = todayTrades.filter(t => t.result === 'loss').length;
  const growthPct = capital > 0 ? (pnl / capital) * 100 : 0;

  let consecutiveLosses = 0;
  for (let i = 0; i < todayTrades.length; i++) {
    if (todayTrades[i].result === 'loss') consecutiveLosses++;
    else break;
  }

  return {
    pnl: Number(pnl.toFixed(2)),
    growthPct: Number(growthPct.toFixed(2)),
    tradesCount: todayTrades.length,
    wins,
    losses,
    consecutiveLosses
  };
}

function getRanking(user, session, botConfig, period = 'this_week') {
  const baseList = period === 'last_week'
    ? [
        { name: 'Santiago Daniel Olivera', country: 'UY', volumeUsd: 1420.50, ops: 148 },
        { name: 'Valentina Rojas', country: 'CO', volumeUsd: 1185.00, ops: 96 },
        { name: 'Nestor Enrique Brunke', country: 'AR', volumeUsd: 940.25, ops: 210 },
        { name: 'Carlos Mendoza', country: 'VE', volumeUsd: 680.00, ops: 64 },
        { name: 'Martina Duarte', country: 'UY', volumeUsd: 512.40, ops: 42 }
      ]
    : [
        { name: 'Santiago Daniel Olivera', country: 'UY', volumeUsd: 708.36, ops: 123 },
        { name: 'Nestor Enrique Brunke', country: 'AR', volumeUsd: 632.56, ops: 376 },
        { name: 'Valentina Rojas', country: 'CO', volumeUsd: 495.80, ops: 58 },
        { name: 'Jairo Humberto Orrego', country: 'CO', volumeUsd: 412.10, ops: 34 },
        { name: 'Leonardo Rodrigo Macedo', country: 'UY', volumeUsd: 185.00, ops: 19 },
        { name: user.name, country: user.country, volumeUsd: Number((session.tradesCount * botConfig.stakeValue).toFixed(2)), ops: session.tradesCount, isMe: true }
      ];

  return baseList
    .sort((a, b) => b.volumeUsd - a.volumeUsd)
    .map((item, index) => ({ rank: index + 1, ...item }));
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  });
  return out;
}

function setSessionCookie(res, token) {
  res.setHeader(
    'Set-Cookie',
    `ft_session=${encodeURIComponent(token)}; Path=${BASE_PATH}; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}`
  );
}

function clearSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `ft_session=; Path=${BASE_PATH}; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

function requireAuth(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const user = db.getSessionUser(cookies.ft_session);
  if (!user) {
    return res.status(401).json({ ok: false, error: 'No autenticado' });
  }
  req.user = user;
  req.sessionToken = cookies.ft_session;
  next();
}

const app = express();
app.use(express.json());

app.get('/', (req, res) => {
  res.redirect(`${BASE_PATH}/`);
});

const router = express.Router();
router.use(express.static(path.join(__dirname, 'public')));

router.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'FutureTrade', basePath: BASE_PATH, time: new Date().toISOString() });
});

// ==================== AUTENTICACIÓN POR CORREO PERSONAL ====================
router.get('/api/auth/me', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const user = db.getSessionUser(cookies.ft_session);
  if (!user) {
    return res.status(401).json({ ok: false, authenticated: false });
  }
  res.json({ ok: true, authenticated: true, user });
});

router.post('/api/auth/register', (req, res) => {
  const { email, password, name, country } = req.body || {};
  if (!email || !password || password.length < 6) {
    return res.status(400).json({ ok: false, error: 'Ingresa un correo válido y una contraseña de al menos 6 caracteres.' });
  }
  try {
    const user = db.createUser({ email, password, name: name || email.split('@')[0], country: country || 'VE' });
    const token = db.createSession(user.id);
    setSessionCookie(res, token);
    res.json({ ok: true, user });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ ok: false, error: 'Ese correo ya está registrado. Inicia sesión.' });
    }
    res.status(500).json({ ok: false, error: 'No se pudo crear la cuenta.' });
  }
});

router.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ ok: false, error: 'Ingresa tu correo y contraseña.' });
  }
  const user = db.authenticateUser(email, password);
  if (!user) {
    return res.status(401).json({ ok: false, error: 'Correo o contraseña incorrectos.' });
  }
  const token = db.createSession(user.id);
  setSessionCookie(res, token);
  res.json({ ok: true, user });
});

router.post('/api/auth/logout', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  db.deleteSession(cookies.ft_session);
  clearSessionCookie(res);
  res.json({ ok: true });
});

// ==================== GOOGLE OAUTH 2.0 (SESIÓN PARALELA) ====================
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';

function getGoogleRedirectUri(req) {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}${BASE_PATH}/api/auth/google/callback`;
}

router.get('/api/auth/google/status', (req, res) => {
  res.json({
    enabled: Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET),
    redirectUri: getGoogleRedirectUri(req)
  });
});

router.get('/api/auth/google', (req, res) => {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return res.redirect(`${BASE_PATH}/?auth_error=google_not_configured`);
  }
  const state = require('crypto').randomBytes(16).toString('hex');
  res.setHeader('Set-Cookie', `ft_oauth_state=${state}; Path=${BASE_PATH}; HttpOnly; SameSite=Lax; Max-Age=600`);
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: getGoogleRedirectUri(req),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account'
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

router.get('/api/auth/google/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    const cookies = parseCookies(req.headers.cookie);
    if (!code || !state || state !== cookies.ft_oauth_state) {
      return res.redirect(`${BASE_PATH}/?auth_error=invalid_oauth_state`);
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: getGoogleRedirectUri(req),
        grant_type: 'authorization_code'
      })
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.redirect(`${BASE_PATH}/?auth_error=google_token_failed`);
    }

    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    const profile = await userRes.json();
    if (!profile.email) {
      return res.redirect(`${BASE_PATH}/?auth_error=google_no_email`);
    }

    const user = db.findOrCreateGoogleUser({
      googleId: profile.sub,
      email: profile.email,
      name: profile.name || profile.email.split('@')[0]
    });
    const sessionToken = db.createSession(user.id);
    setSessionCookie(res, sessionToken);
    res.redirect(`${BASE_PATH}/`);
  } catch (err) {
    res.redirect(`${BASE_PATH}/?auth_error=google_error`);
  }
});

// ==================== ENDPOINTS PROTEGIDOS POR USUARIO ====================
router.get('/api/state', requireAuth, (req, res) => {
  const user = req.user;
  const botConfig = db.getBotConfig(user.id);
  const plan = db.getPlan(user.id);
  const trades = db.getTrades(user.id);
  const sessionStats = getSessionStats(trades, botConfig.accountMode, plan.capital);

  const hasLiveWorker = Date.now() - lastWorkerHeartbeatTs < 45000 && liveWorkerSymbols.size > 0;
  const activePool = hasLiveWorker ? ASSETS.filter(a => liveWorkerSymbols.has(a.symbol)) : ASSETS;

  res.json({
    user,
    botConfig,
    plan,
    trades,
    assets: activePool,
    strategies: STRATEGIES,
    analysis: latestAnalysis,
    candles: marketCandles,
    recentSignals: hasLiveWorker ? recentSignals.filter(s => liveWorkerSymbols.has(s.symbol)) : recentSignals,
    scheduledSignals,
    sessionStats,
    backtest: computeBacktest(botConfig),
    quantReport,
    workerConnected: hasLiveWorker,
    workerMode: liveWorkerMode,
    rankingThisWeek: getRanking(user, sessionStats, botConfig, 'this_week'),
    rankingLastWeek: getRanking(user, sessionStats, botConfig, 'last_week')
  });
});

router.post('/api/quant/run', requireAuth, (req, res) => {
  const cfg = db.getBotConfig(req.user.id);
  const hasLive = Date.now() - lastWorkerHeartbeatTs < 45000 && liveWorkerSymbols.size > 0;
  const expMins = parseInt(cfg.timeframe, 10) || 3;
  quantReport = runQuantBacktest(marketCandles, cfg.stakeValue || 20, hasLive ? liveWorkerSymbols : null, expMins);
  res.json({ ok: true, quantReport });
});

router.post('/api/bot/toggle', requireAuth, (req, res) => {
  const cfg = db.getBotConfig(req.user.id);
  cfg.isRunning = !cfg.isRunning;
  db.saveBotConfig(req.user.id, cfg);
  res.json({ ok: true, isRunning: cfg.isRunning });
});

router.post('/api/bot/config', requireAuth, (req, res) => {
  const current = db.getBotConfig(req.user.id);
  const next = { ...current, ...req.body };
  db.saveBotConfig(req.user.id, next);
  res.json({ ok: true, botConfig: next, backtest: computeBacktest(next) });
});

router.post('/api/plan', requireAuth, (req, res) => {
  const current = db.getPlan(req.user.id);
  const next = { ...current, ...req.body };
  db.savePlan(req.user.id, next);
  const trades = db.getTrades(req.user.id);
  res.json({ ok: true, plan: next, sessionStats: getSessionStats(trades, next.accountMode, next.capital) });
});

router.post('/api/trades/manual', requireAuth, (req, res) => {
  const { asset, strategy, direction, amount, result, payout = 83 } = req.body;
  const plan = db.getPlan(req.user.id);
  const stake = Number(amount) || 10;
  const pnl = result === 'win'
    ? Number((stake * (payout / 100)).toFixed(2))
    : result === 'loss'
      ? -stake
      : 0;

  const trade = {
    id: `tr_${Date.now()}`,
    time: new Date().toISOString(),
    asset: asset || 'EURUSD',
    strategy: strategy || 'Análisis propio (manual)',
    direction: direction || 'CALL',
    amount: stake,
    payout,
    galeStep: 0,
    source: 'manual',
    accountMode: plan.accountMode || 'demo',
    result: result || 'win',
    pnl
  };

  db.insertTrade(req.user.id, trade);

  let nextDemo = req.user.demoBalance;
  let nextReal = req.user.realBalance;
  if (trade.accountMode === 'demo') {
    nextDemo = Number((nextDemo + pnl).toFixed(2));
    plan.capital = nextDemo;
    db.savePlan(req.user.id, plan);
  } else {
    nextReal = Number((nextReal + pnl).toFixed(2));
  }
  db.updateUserBalances(req.user.id, nextDemo, nextReal);

  const updatedUser = db.getUserById(req.user.id);
  const trades = db.getTrades(req.user.id);
  res.json({
    ok: true,
    trade,
    user: updatedUser,
    sessionStats: getSessionStats(trades, trade.accountMode, plan.capital),
    trades
  });
});

router.post('/api/account/reset-demo', requireAuth, (req, res) => {
  const updatedUser = db.resetDemoTrades(req.user.id);
  const trades = db.getTrades(req.user.id);
  const plan = db.getPlan(req.user.id);
  res.json({
    ok: true,
    user: updatedUser,
    sessionStats: getSessionStats(trades, 'demo', plan.capital),
    trades
  });
});

router.post('/api/account/connect', requireAuth, (req, res) => {
  const { name, country, brokerProvider, iqEmail, iqPassword } = req.body || {};
  const updatedUser = db.updateUserProfile(req.user.id, {
    name,
    country,
    brokerProvider,
    iqEmail,
    iqPassword
  });
  res.json({ ok: true, user: updatedUser });
});

router.post('/api/webhook/tradingview', (req, res) => {
  const { asset = 'EURUSD', direction = 'CALL', strategy = 'TradingView Webhook', payout = 85 } = req.body || {};
  const sig = {
    id: `sig_tv_${Date.now()}`,
    symbol: asset,
    market: asset.includes('OTC') ? 'otc' : 'normal',
    payout,
    strategyId: 'webhook',
    strategyName: strategy,
    direction: direction.toUpperCase() === 'PUT' ? 'PUT' : 'CALL',
    candleTime: Date.now(),
    status: 'Webhook recibido'
  };
  recentSignals = [sig, ...recentSignals].slice(0, 12);
  broadcast({ type: 'new_signal', signal: sig, recentSignals });
  res.json({ ok: true, signal: sig });
});

// ==================== PUENTE CON WORKER EXTERNO (IQ OPTION) ====================
const workerQueues = {}; // userId -> []
const workerStatuses = {}; // userId -> {}
const assetCooldowns = {}; // `${userId}:${symbol}` -> timestamp
let liveWorkerSymbols = new Set();
let liveWorkerMode = 'PRACTICE';
let lastWorkerHeartbeatTs = 0;

function requireWorkerAuth(req, res, next) {
  const token = req.headers['x-worker-token'];
  if (token !== WORKER_TOKEN) {
    return res.status(401).json({ ok: false, error: 'Invalid worker token' });
  }
  next();
}

router.post('/api/worker/heartbeat', requireWorkerAuth, (req, res) => {
  const { balance, mode, email, userEmail, openAssets } = req.body || {};
  const users = db.getAllActiveBotUsers();
  const target = users.find(u => u.email === (userEmail || email)) || users[0];
  if (!target) return res.status(404).json({ ok: false, error: 'No hay usuario registrado' });

  lastWorkerHeartbeatTs = Date.now();
  liveWorkerMode = mode || 'PRACTICE';
  if (Array.isArray(openAssets) && openAssets.length > 0) {
    liveWorkerSymbols = new Set(openAssets);
  }

  workerStatuses[target.id] = {
    connected: true,
    lastHeartbeat: new Date().toISOString(),
    mode: liveWorkerMode,
    email: email || target.iqEmail,
    openAssets: Array.isArray(openAssets) ? openAssets : (workerStatuses[target.id]?.openAssets || [])
  };

  if (typeof balance === 'number' && target.brokerProvider === 'IQ Option (Worker)') {
    if ((mode || '').toUpperCase() === 'REAL') {
      db.updateUserBalances(target.id, target.demoBalance, Number(balance.toFixed(2)));
    } else {
      db.updateUserBalances(target.id, Number(balance.toFixed(2)), target.realBalance);
    }
  }

  const orders = workerQueues[target.id] || [];
  workerQueues[target.id] = [];

  res.json({
    ok: true,
    isRunning: target.botConfig.isRunning,
    botConfig: target.botConfig,
    pendingOrders: orders
  });
});

router.post('/api/worker/candles', requireWorkerAuth, (req, res) => {
  const { symbol, payout, candles } = req.body || {};
  if (!symbol || !Array.isArray(candles) || candles.length === 0) {
    return res.status(400).json({ ok: false, error: 'Missing symbol or candles' });
  }
  liveWorkerSymbols.add(symbol);
  let asset = ASSETS.find(a => a.symbol === symbol);
  if (!asset) {
    asset = {
      symbol,
      name: symbol,
      market: symbol.includes('OTC') ? 'otc' : 'normal',
      payout: Number(payout || 83),
      basePrice: candles[candles.length - 1].close,
      decimals: 5
    };
    ASSETS.push(asset);
  } else if (typeof payout === 'number') {
    asset.payout = payout;
  }
  const incoming = candles.slice(-500);
  if (Array.isArray(marketCandles[symbol]) && marketCandles[symbol].length >= 50 && incoming.length < 100) {
    const byTime = new Map(marketCandles[symbol].map(c => [c.time, c]));
    incoming.forEach(c => byTime.set(c.time, c));
    marketCandles[symbol] = Array.from(byTime.values()).sort((a, b) => a.time - b.time).slice(-500);
  } else {
    marketCandles[symbol] = incoming;
  }
  latestAnalysis[symbol] = analyzeAsset(asset, marketCandles[symbol]);
  if (!quantReport.topPairs || quantReport.topPairs.length === 0) {
    const activeTf = db.getAllActiveBotUsers().find(u => u.botConfig?.isRunning)?.botConfig?.timeframe || '3m';
    quantReport = runQuantBacktest(marketCandles, 20, liveWorkerSymbols, parseInt(activeTf, 10) || 3);
  }
  res.json({ ok: true, symbol });
});

router.post('/api/worker/event', requireWorkerAuth, (req, res) => {
  const { message } = req.body || {};
  if (message) broadcast({ type: 'worker_event', message });
  res.json({ ok: true });
});

router.post('/api/worker/trade-result', requireWorkerAuth, (req, res) => {
  const { userEmail, asset, strategy, direction, amount, payout, galeStep = 0, accountMode = 'demo', result, pnl, balance } = req.body || {};
  const users = db.getAllActiveBotUsers();
  const target = users.find(u => u.email === userEmail) || users[0];
  if (!target) return res.status(404).json({ ok: false, error: 'No user' });

  const trade = {
    id: `tr_iq_${Date.now()}`,
    time: new Date().toISOString(),
    asset: asset || 'EURUSD',
    strategy: strategy || 'IQ Option Worker',
    direction: direction || 'CALL',
    amount: Number(amount || 0),
    payout: Number(payout || 83),
    galeStep: Number(galeStep || 0),
    source: 'bot',
    accountMode,
    result: result || 'win',
    pnl: Number(pnl || 0)
  };
  db.insertTrade(target.id, trade);
  const streakKey = `${target.id}:${trade.asset}`;
  global.__assetLossStreak = global.__assetLossStreak || {};
  global.__globalLossStreak = global.__globalLossStreak || {};
  global.__globalPauseUntil = global.__globalPauseUntil || {};
  if (trade.pnl < 0) {
    global.__assetLossStreak[streakKey] = (global.__assetLossStreak[streakKey] || 0) + 1;
    global.__globalLossStreak[target.id] = (global.__globalLossStreak[target.id] || 0) + 1;
    const mins = global.__assetLossStreak[streakKey] >= 2 ? 30 : 12;
    assetCooldowns[streakKey] = Date.now() + mins * 60000;
    if (mins >= 25) {
      console.log(`[BOT] ${trade.asset} en pausa ${mins}m tras ${global.__assetLossStreak[streakKey]} pérdidas seguidas`);
    }
    if (global.__globalLossStreak[target.id] >= 2) {
      global.__globalPauseUntil[target.id] = Date.now() + 15 * 60000;
      global.__globalLossStreak[target.id] = 0;
      console.log(`[BOT] Freno anti-racha: pausa global de 15m para ${target.email} tras 2 pérdidas seguidas`);
    }
  } else {
    global.__assetLossStreak[streakKey] = 0;
    global.__globalLossStreak[target.id] = 0;
  }

  if (typeof balance === 'number') {
    if (accountMode === 'real') db.updateUserBalances(target.id, target.demoBalance, Number(balance.toFixed(2)));
    else db.updateUserBalances(target.id, Number(balance.toFixed(2)), target.realBalance);
  }

  const updatedUser = db.getUserById(target.id);
  const trades = db.getTrades(target.id);
  const plan = db.getPlan(target.id);
  broadcast({
    type: 'trade_executed',
    userId: target.id,
    trade,
    user: updatedUser,
    sessionStats: getSessionStats(trades, accountMode, plan.capital),
    trades
  });
  res.json({ ok: true, trade });
});

router.get('/api/worker/credentials', requireWorkerAuth, (req, res) => {
  const userEmail = (req.query.userEmail || '').toString().trim().toLowerCase();
  const rows = db.db.prepare('SELECT email, iq_email, iq_password_enc, broker_provider FROM users').all();
  const match = userEmail
    ? rows.find(r => r.email === userEmail)
    : rows.find(r => r.iq_email && r.iq_password_enc);

  if (!match || !match.iq_email || !match.iq_password_enc) {
    return res.status(404).json({ ok: false, error: 'No hay credenciales IQ Option guardadas para este usuario.' });
  }
  res.json({
    ok: true,
    userEmail: match.email,
    iqEmail: match.iq_email,
    iqPassword: db.decryptSecret(match.iq_password_enc)
  });
});

router.get('/api/worker/status', requireAuth, (req, res) => {
  const st = workerStatuses[req.user.id] || { connected: false, lastHeartbeat: null, mode: 'PRACTICE', email: null };
  const isFresh = st.lastHeartbeat && (Date.now() - new Date(st.lastHeartbeat).getTime() < 15000);
  res.json({ ...st, connected: Boolean(isFresh) });
});

router.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use(BASE_PATH, router);

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: `${BASE_PATH}/ws` });

function broadcast(payload) {
  const msg = JSON.stringify(payload);
  wss.clients.forEach(client => {
    if (client.readyState === 1) {
      client.send(msg);
    }
  });
}

// Loop en tiempo real cada 2s
let lastEvaluatedMinute = 0;
setInterval(() => {
  const now = new Date();
  const sec = now.getSeconds();
  const currentMinute = Math.floor(now.getTime() / 60000) * 60000;
  // Evaluar exactamente 1 vez por minuto apenas cierra la vela (sec >= 2) para entrar cerca de la apertura :00
  const isCandleClose = currentMinute > lastEvaluatedMinute && sec >= 2;
  if (isCandleClose) lastEvaluatedMinute = currentMinute;

  const hasLiveWorker = Date.now() - lastWorkerHeartbeatTs < 45000 && liveWorkerSymbols.size > 0;
  const activePool = hasLiveWorker ? ASSETS.filter(a => liveWorkerSymbols.has(a.symbol)) : ASSETS;

  scanIndex = (scanIndex + 1) % Math.max(activePool.length, 1);
  const scanningAsset = activePool[scanIndex]?.symbol || 'EURUSD';

  activePool.forEach(asset => {
    const list = marketCandles[asset.symbol];
    if (!list || list.length === 0) return;

    // Solo simular velas si NO están siendo alimentadas por el worker real de IQ Option
    if (!liveWorkerSymbols.has(asset.symbol)) {
      const last = list[list.length - 1];
      const vol = asset.basePrice * 0.0005;
      if (last.time < currentMinute) {
        const open = last.close;
        const close = open + (Math.random() - 0.5) * vol * 1.4;
        list.push({
          time: currentMinute,
          open,
          high: Math.max(open, close) + Math.random() * vol * 0.4,
          low: Math.min(open, close) - Math.random() * vol * 0.4,
          close
        });
        if (list.length > 500) list.shift();
      } else {
        const drift = (asset.basePrice - last.close) * 0.015;
        const nextClose = Math.max(asset.basePrice * 0.5, last.close + drift + (Math.random() - 0.5) * vol * 0.6);
        last.close = nextClose;
        last.high = Math.max(last.high, nextClose);
        last.low = Math.min(last.low, nextClose);
      }
    }

    latestAnalysis[asset.symbol] = analyzeAsset(asset, list);
  });

  if (isCandleClose) {
    const activeTf = db.getAllActiveBotUsers().find(u => u.botConfig?.isRunning)?.botConfig?.timeframe || '5m';
    if (!quantReport.updatedAt || (Date.now() - new Date(quantReport.updatedAt).getTime() >= 180000) || (quantReport.topPairs || []).length === 0) {
      quantReport = runQuantBacktest(marketCandles, 20, hasLiveWorker ? liveWorkerSymbols : null, parseInt(activeTf, 10) || 5);
    }
    const triggered = [];
    activePool.forEach(asset => {
      const info = latestAnalysis[asset.symbol];
      if (!info) return;
      info.signals.forEach(s => {
        triggered.push({
          id: `sig_${Date.now()}_${asset.symbol}_${s.strategyId}`,
          symbol: asset.symbol,
          market: asset.market,
          payout: asset.payout,
          strategyId: s.strategyId,
          strategyName: s.strategyName,
          direction: s.direction,
          candleTime: currentMinute,
          status: 'Señal detectada'
        });
      });

      const mlTop = (quantReport.topPairs || []).find(tp => tp.symbol === asset.symbol && tp.strategyId === 'quant_ml' && tp.mlWeights);
      if (mlTop && marketCandles[asset.symbol]) {
        const pred = predictQuantMl(marketCandles[asset.symbol], mlTop.mlWeights);
        if (pred) {
          triggered.push({
            id: `sig_${Date.now()}_${asset.symbol}_quant_ml`,
            symbol: asset.symbol,
            market: asset.market,
            payout: asset.payout,
            strategyId: 'quant_ml',
            strategyName: `Quant ML OOS (${mlTop.expMinutes}m · ${pred.confidence}%)`,
            direction: pred.direction,
            candleTime: currentMinute,
            status: 'Señal ML OOS'
          });
        }
      }
    });

    console.log(`[QUANT] Ciclo ${now.toTimeString().slice(0, 5)} | Activos: ${activePool.length} | Calificados: ${quantReport.topPairs.length} | Señales: ${triggered.length}`);

    if (triggered.length > 0) {
      // Ordenar señales por mayor calidad histórica (expectancy / winRate) y payout
      const scoreMap = new Map(
        (quantReport.topPairs || []).map(tp => [`${tp.symbol}:${tp.strategyId}`, tp.expectancy * 100 + tp.winRate])
      );
      triggered.sort((a, b) => {
        const sa = (scoreMap.get(`${a.symbol}:${a.strategyId}`) || 0) + ((a.payout || 0) >= 84 ? 25 : 0);
        const sb = (scoreMap.get(`${b.symbol}:${b.strategyId}`) || 0) + ((b.payout || 0) >= 84 ? 25 : 0);
        return sb - sa || (b.payout - a.payout);
      });
      recentSignals = [...triggered.slice(0, 6), ...recentSignals].slice(0, 12);
      todaySignalLog.push(...triggered.slice(0, 2).map(s => ({ ...s, simulatedWin: Math.random() > 0.36 })));

      // Evaluar ejecución para cada usuario con bot encendido
      const activeUsers = db.getAllActiveBotUsers().filter(u => u.botConfig?.isRunning);
      if (activeUsers.length === 0) {
        console.log(`[BOT] ${triggered.length} señal(es) detectada(s) (${triggered.slice(0, 3).map(s => s.symbol).join(', ')}), pero el Bot está APAGADO en la web.`);
      }
      activeUsers.forEach(u => {
        const cfg = u.botConfig;

        const trades = db.getTrades(u.id);
        const plan = db.getPlan(u.id);
        const stats = getSessionStats(trades, cfg.accountMode, plan.capital);

        // Cortacircuitos automático (Stop / Meta / Máx ops)
        if (
          stats.tradesCount >= cfg.maxTradesDay ||
          (cfg.dailyStopLoss > 0 && stats.pnl <= -cfg.dailyStopLoss) ||
          (cfg.dailyTakeProfit > 0 && stats.pnl >= cfg.dailyTakeProfit)
        ) {
          cfg.isRunning = false;
          db.saveBotConfig(u.id, cfg);
          console.log(`[BOT] Cortacircuitos pausó a ${u.email} (PnL: ${stats.pnl}, Ops: ${stats.tradesCount}/${cfg.maxTradesDay})`);
          broadcast({ type: 'bot_status', userId: u.id, isRunning: false, reason: `Límite alcanzado (PnL: ${stats.pnl}, Ops: ${stats.tradesCount}/${cfg.maxTradesDay})` });
          return;
        }

        const todayStr = new Date().toISOString().slice(0, 10);
        const todayModeTrades = trades.filter(t => t.time.startsWith(todayStr) && t.accountMode === cfg.accountMode);

        const workerOpen = u.brokerProvider === 'IQ Option (Worker)' ? (workerStatuses[u.id]?.openAssets || []) : [];
        const nowTs = Date.now();
        const skipReasons = [];
        const eligibleTop = (quantReport.topPairs || []).filter(tp => {
          if (cfg.marketFilter === 'normal' && tp.market !== 'normal') return false;
          if (cfg.marketFilter === 'otc' && tp.market !== 'otc') return false;
          if (!cfg.enabledStrategies.includes(tp.strategyId)) return false;
          return true;
        });
        const match = triggered.find(s => {
          if ((s.payout || 0) < 80) {
            skipReasons.push(`${s.symbol}: payout bajo (${s.payout}%)`);
            return false;
          }
          if (cfg.marketFilter === 'normal' && s.market !== 'normal') {
            skipReasons.push(`${s.symbol}: filtro=Normal (activo es ${s.market})`);
            return false;
          }
          if (cfg.marketFilter === 'otc' && s.market !== 'otc') {
            skipReasons.push(`${s.symbol}: filtro=OTC (activo es ${s.market})`);
            return false;
          }
          if ((assetCooldowns[`${u.id}:${s.symbol}`] || 0) > nowTs) {
            skipReasons.push(`${s.symbol}: en cooldown`);
            return false;
          }
          // Auto-poda real: bloquear activo si lleva 0/3+ hoy, o estrategia si lleva >=5 ops con <40% hoy
          const assetToday = todayModeTrades.filter(t => t.asset === s.symbol);
          if (assetToday.length >= 3 && assetToday.every(t => t.result === 'loss')) {
            skipReasons.push(`${s.symbol}: bloqueado hoy (0/${assetToday.length})`);
            return false;
          }
          const stratToday = todayModeTrades.filter(t => (t.strategy || '').toLowerCase().includes(s.strategyId === 'quant_ml' ? 'quant ml' : s.strategyName.split(' ')[0].toLowerCase()));
          if (stratToday.length >= 5) {
            const stratWins = stratToday.filter(t => t.result === 'win').length;
            if ((stratWins / stratToday.length) < 0.40) {
              skipReasons.push(`${s.symbol}: ${s.strategyId} podada (${stratWins}/${stratToday.length} hoy)`);
              return false;
            }
          }
          if (u.brokerProvider === 'IQ Option (Worker)' && !workerOpen.includes(s.symbol)) {
            skipReasons.push(`${s.symbol}: cerrado en IQ`);
            return false;
          }
          if (!cfg.enabledStrategies.includes(s.strategyId)) {
            skipReasons.push(`${s.symbol}: estrategia ${s.strategyId} desactivada`);
            return false;
          }
          if (cfg.autoQuant && eligibleTop.length > 0) {
            const ok = eligibleTop.some(tp => tp.symbol === s.symbol && tp.strategyId === s.strategyId);
            if (!ok) {
              skipReasons.push(`${s.symbol} (${s.strategyName}): fuera de TopPairs`);
              return false;
            }
          }
          const assetObj = ASSETS.find(a => a.symbol === s.symbol) || { symbol: s.symbol, payout: s.payout, decimals: 5 };
          const mlEntry = (quantReport.matrix || []).find(m => m.symbol === s.symbol && m.strategyId === 'quant_ml' && m.mlWeights);
          const assetSignals = triggered.filter(x => x.symbol === s.symbol);
          const verdict = scoreTradeDecision(assetObj, marketCandles[s.symbol], s, assetSignals, mlEntry?.mlWeights);
          if (!verdict.approved) {
            skipReasons.push(`${s.symbol} (${s.strategyName}): ${verdict.reason}`);
            return false;
          }
          s.judgeScore = verdict.score;
          return true;
        });
        if (!match) {
          if (skipReasons.length > 0) {
            console.log(`[BOT] Señal omitida (${u.email}): ${skipReasons.slice(0, 3).join(' | ')}`);
          }
          return;
        }

        const refBal = cfg.accountMode === 'real' ? u.realBalance : u.demoBalance;
        let stake = Number(cfg.stakeValue || 20);
        if (cfg.stakeMode === 'kelly') {
          stake = Number(((Math.max(refBal, 10) * quantReport.kellyPct) / 100).toFixed(2));
        } else if (cfg.stakeMode === 'percent') {
          stake = Number(((Math.max(refBal, 10) * cfg.stakeValue) / 100).toFixed(2));
        }
        stake = Math.max(1, stake);

        if ((global.__globalPauseUntil?.[u.id] || 0) > Date.now()) {
          const leftMin = Math.ceil((global.__globalPauseUntil[u.id] - Date.now()) / 60000);
          console.log(`[BOT] Freno anti-racha activo (${leftMin}m restantes) para ${u.email}`);
          return;
        }

        const matchedTop = cfg.autoQuant
          ? (quantReport.topPairs || []).find(tp => tp.symbol === match.symbol && tp.strategyId === match.strategyId)
          : null;
        const orderTimeframe = matchedTop?.expMinutes || parseInt(cfg.timeframe, 10) || 3;

        // Cooldown obligatorio mayor a la expiración (exp + 6 min) para evitar re-entrada antes de cerrar
        assetCooldowns[`${u.id}:${match.symbol}`] = Date.now() + (orderTimeframe + 6) * 60000;

        if (u.brokerProvider === 'IQ Option (Worker)') {
          console.log(`[BOT] Orden enviada -> ${match.symbol} ${match.direction} ${orderTimeframe}m $${stake} (${match.strategyName})`);
          workerQueues[u.id] = workerQueues[u.id] || [];
          workerQueues[u.id].push({
            orderId: `ord_${Date.now()}_${u.id}`,
            asset: match.symbol,
            strategy: match.strategyName,
            direction: match.direction,
            amount: stake,
            payout: match.payout,
            timeframe: orderTimeframe,
            accountMode: cfg.accountMode,
            galeEnabled: cfg.galeEnabled,
            galeCount: cfg.galeCount,
            galeMultiplier: cfg.galeMultiplier
          });
        } else {
          const win = Math.random() > 0.38;
          const pnl = win ? Number((stake * (match.payout / 100)).toFixed(2)) : -stake;
          const trade = {
            id: `tr_${Date.now()}_${u.id}`,
            time: new Date().toISOString(),
            asset: match.symbol,
            strategy: match.strategyName,
            direction: match.direction,
            amount: stake,
            payout: match.payout,
            galeStep: 0,
            source: 'bot',
            accountMode: cfg.accountMode,
            result: win ? 'win' : 'loss',
            pnl
          };
          db.insertTrade(u.id, trade);

          let nextDemo = u.demoBalance;
          let nextReal = u.realBalance;
          if (cfg.accountMode === 'demo') {
            nextDemo = Number((nextDemo + pnl).toFixed(2));
            plan.capital = nextDemo;
            db.savePlan(u.id, plan);
          } else {
            nextReal = Number((nextReal + pnl).toFixed(2));
          }
          db.updateUserBalances(u.id, nextDemo, nextReal);

          const updatedUser = db.getUserById(u.id);
          const updatedTrades = db.getTrades(u.id);
          broadcast({
            type: 'trade_executed',
            userId: u.id,
            trade,
            user: updatedUser,
            sessionStats: getSessionStats(updatedTrades, cfg.accountMode, plan.capital),
            trades: updatedTrades
          });
        }
      });
    }
  }

  broadcast({
    type: 'tick',
    secondsLeft: 60 - sec,
    scanningAsset,
    assets: activePool,
    workerConnected: hasLiveWorker,
    workerMode: liveWorkerMode,
    analysis: latestAnalysis,
    recentSignals: hasLiveWorker ? recentSignals.filter(s => liveWorkerSymbols.has(s.symbol)) : recentSignals
  });
}, 2000);

server.listen(PORT, () => {
  console.log(`FutureTrade multi-user running at http://localhost:${PORT}${BASE_PATH}/`);
});
