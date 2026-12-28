const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = path.join(__dirname, 'data', 'futuretrade.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const APP_SECRET = process.env.APP_SECRET || 'futuretrade_futura_dev_secret_change_in_prod';
const ENC_KEY = crypto.scryptSync(APP_SECRET, 'futuretrade_salt_v1', 32);

const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    country TEXT DEFAULT 'VE',
    plan_type TEXT DEFAULT 'Personal Pro',
    demo_balance REAL DEFAULT 1000.0,
    real_balance REAL DEFAULT 0.0,
    broker_provider TEXT DEFAULT 'Demo Simulador',
    iq_email TEXT DEFAULT NULL,
    iq_password_enc TEXT DEFAULT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS bot_configs (
    user_id INTEGER PRIMARY KEY,
    config_json TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS trading_plans (
    user_id INTEGER PRIMARY KEY,
    plan_json TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS trades (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    time TEXT NOT NULL,
    asset TEXT NOT NULL,
    strategy TEXT NOT NULL,
    direction TEXT NOT NULL,
    amount REAL NOT NULL,
    payout REAL NOT NULL,
    gale_step INTEGER DEFAULT 0,
    source TEXT NOT NULL,
    account_mode TEXT NOT NULL,
    result TEXT NOT NULL,
    pnl REAL NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

const verRow = db.prepare('PRAGMA user_version').get();
if ((verRow?.user_version || 0) < 2) {
  const rows = db.prepare('SELECT user_id, config_json FROM bot_configs').all();
  const upd = db.prepare('UPDATE bot_configs SET config_json = ? WHERE user_id = ?');
  rows.forEach(r => {
    try {
      const cfg = JSON.parse(r.config_json);
      Object.assign(cfg, {
        isRunning: true,
        autoQuant: true,
        marketFilter: 'ambos',
        stakeMode: 'kelly',
        galeEnabled: false,
        smartGale: false,
        cyclesEnabled: false,
        maxTradesDay: 30,
        maxConcurrent: 2,
        dailyStopLoss: 0,
        dailyTakeProfit: 0
      });
      upd.run(JSON.stringify(cfg), r.user_id);
    } catch (_) {}
  });
  db.exec('PRAGMA user_version = 2');
}

if ((verRow?.user_version || 0) < 3) {
  const rows = db.prepare('SELECT user_id, config_json FROM bot_configs').all();
  const upd = db.prepare('UPDATE bot_configs SET config_json = ? WHERE user_id = ?');
  rows.forEach(r => {
    try {
      const cfg = JSON.parse(r.config_json);
      cfg.timeframe = '3m';
      upd.run(JSON.stringify(cfg), r.user_id);
    } catch (_) {}
  });
  db.exec('PRAGMA user_version = 3');
}

if ((verRow?.user_version || 0) < 4) {
  const rows = db.prepare('SELECT user_id, config_json FROM bot_configs').all();
  const upd = db.prepare('UPDATE bot_configs SET config_json = ? WHERE user_id = ?');
  rows.forEach(r => {
    try {
      const cfg = JSON.parse(r.config_json);
      Object.assign(cfg, {
        isRunning: true,
        autoQuant: true,
        marketFilter: 'normal',
        timeframe: '5m',
        enabledStrategies: ['bb_rsi', 'bb_rsi_zone', 'support_resistance', 'pullback_ema'],
        stakeMode: 'kelly',
        galeEnabled: false,
        maxTradesDay: 12,
        dailyStopLoss: 50,
        dailyTakeProfit: 60
      });
      upd.run(JSON.stringify(cfg), r.user_id);
    } catch (_) {}
  });
  db.exec('PRAGMA user_version = 4');
}

if ((verRow?.user_version || 0) < 5) {
  const rows = db.prepare('SELECT user_id, config_json FROM bot_configs').all();
  const upd = db.prepare('UPDATE bot_configs SET config_json = ? WHERE user_id = ?');
  rows.forEach(r => {
    try {
      const cfg = JSON.parse(r.config_json);
      const list = Array.isArray(cfg.enabledStrategies) ? cfg.enabledStrategies : [];
      if (!list.includes('quant_ml')) list.unshift('quant_ml');
      cfg.enabledStrategies = list;
      upd.run(JSON.stringify(cfg), r.user_id);
    } catch (_) {}
  });
  db.exec('PRAGMA user_version = 5');
}

if ((verRow?.user_version || 0) < 6) {
  const rows = db.prepare('SELECT user_id, config_json FROM bot_configs').all();
  const upd = db.prepare('UPDATE bot_configs SET config_json = ? WHERE user_id = ?');
  rows.forEach(r => {
    try {
      const cfg = JSON.parse(r.config_json);
      const list = Array.isArray(cfg.enabledStrategies) ? cfg.enabledStrategies : [];
      if (!list.includes('macro_sweep')) list.splice(1, 0, 'macro_sweep');
      cfg.enabledStrategies = list;
      upd.run(JSON.stringify(cfg), r.user_id);
    } catch (_) {}
  });
  db.exec('PRAGMA user_version = 6');
}

try { db.exec('ALTER TABLE users ADD COLUMN google_id TEXT'); } catch (_) {}
try { db.exec("ALTER TABLE users ADD COLUMN auth_provider TEXT DEFAULT 'email'"); } catch (_) {}

const DEFAULT_BOT_CONFIG = {
  isRunning: true,
  autoScanner: true,
  autoQuant: true,
  accountMode: 'demo',
  signalSource: 'scanner',
  timeframe: '5m',
  marketFilter: 'normal',
  enabledStrategies: ['quant_ml', 'macro_sweep', 'bb_rsi', 'bb_rsi_zone', 'support_resistance', 'pullback_ema'],
  enabledAssets: 'all',
  galeEnabled: false,
  galeCount: 2,
  galeMultiplier: 2.2,
  smartGale: false,
  cyclesEnabled: false,
  stakeMode: 'kelly',
  stakeValue: 20,
  maxTradesDay: 12,
  maxConcurrent: 2,
  dailyStopLoss: 50,
  dailyTakeProfit: 60
};

const DEFAULT_PLAN = {
  accountMode: 'demo',
  capital: 1000.0,
  riskPct: 2,
  stopPct: 5,
  targetPct: 4,
  strategies: ['Bollinger + RSI', 'Soportes y resistencias', 'Tercer toque'],
  maxTradesDay: 8,
  maxConsecutiveLosses: 2,
  schedule: '09:00 a 11:30 y 15:00 a 17:00',
  personalRules: 'No operar noticias de alto impacto. Si pierdo 2 seguidas, cierro sesión.',
  checklist: [false, false, false, false, false, false, false]
};

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, keyHex] = (stored || '').split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  return keyBuf.length === derived.length && crypto.timingSafeEqual(keyBuf, derived);
}

function encryptSecret(plainText) {
  if (!plainText) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(payload) {
  if (!payload) return null;
  const [ivHex, tagHex, dataHex] = payload.split(':');
  if (!ivHex || !tagHex || !dataHex) return null;
  const decipher = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

function createUser({ email, password, name, country = 'VE' }) {
  const cleanEmail = email.trim().toLowerCase();
  const pwHash = hashPassword(password);
  const now = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT INTO users (email, password_hash, name, country, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const info = stmt.run(cleanEmail, pwHash, name.trim() || cleanEmail.split('@')[0], country.toUpperCase(), now);
  const userId = Number(info.lastInsertRowid);

  db.prepare('INSERT INTO bot_configs (user_id, config_json) VALUES (?, ?)').run(userId, JSON.stringify(DEFAULT_BOT_CONFIG));
  db.prepare('INSERT INTO trading_plans (user_id, plan_json) VALUES (?, ?)').run(userId, JSON.stringify(DEFAULT_PLAN));

  return getUserById(userId);
}

function findOrCreateGoogleUser({ googleId, email, name }) {
  const cleanEmail = email.trim().toLowerCase();
  let row = db.prepare('SELECT * FROM users WHERE google_id = ? OR email = ?').get(googleId, cleanEmail);
  if (row) {
    if (!row.google_id) {
      db.prepare("UPDATE users SET google_id = ?, auth_provider = 'google' WHERE id = ?").run(googleId, row.id);
    }
    return getUserById(row.id);
  }
  const randomPwHash = hashPassword(crypto.randomBytes(24).toString('hex'));
  const now = new Date().toISOString();
  const info = db.prepare(`
    INSERT INTO users (email, password_hash, name, country, google_id, auth_provider, created_at)
    VALUES (?, ?, ?, 'VE', ?, 'google', ?)
  `).run(cleanEmail, randomPwHash, (name || cleanEmail.split('@')[0]).trim(), googleId, now);
  const userId = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO bot_configs (user_id, config_json) VALUES (?, ?)').run(userId, JSON.stringify(DEFAULT_BOT_CONFIG));
  db.prepare('INSERT INTO trading_plans (user_id, plan_json) VALUES (?, ?)').run(userId, JSON.stringify(DEFAULT_PLAN));
  return getUserById(userId);
}

function authenticateUser(email, password) {
  const cleanEmail = email.trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
  if (!row || !verifyPassword(password, row.password_hash)) {
    return null;
  }
  return sanitizeUser(row);
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    country: row.country,
    planType: row.plan_type,
    demoBalance: Number(row.demo_balance),
    realBalance: Number(row.real_balance),
    brokerProvider: row.broker_provider,
    iqEmail: row.iq_email,
    hasIqCredentials: Boolean(row.iq_email && row.iq_password_enc)
  };
}

function getUserById(userId) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  return sanitizeUser(row);
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);
  return token;
}

function getSessionUser(token) {
  if (!token) return null;
  const sess = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!sess || sess.expires_at < Date.now()) {
    if (sess) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return getUserById(sess.user_id);
}

function deleteSession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function getBotConfig(userId) {
  const row = db.prepare('SELECT config_json FROM bot_configs WHERE user_id = ?').get(userId);
  return row ? { ...DEFAULT_BOT_CONFIG, ...JSON.parse(row.config_json) } : { ...DEFAULT_BOT_CONFIG };
}

function saveBotConfig(userId, cfg) {
  db.prepare('INSERT OR REPLACE INTO bot_configs (user_id, config_json) VALUES (?, ?)').run(userId, JSON.stringify(cfg));
}

function getPlan(userId) {
  const row = db.prepare('SELECT plan_json FROM trading_plans WHERE user_id = ?').get(userId);
  return row ? { ...DEFAULT_PLAN, ...JSON.parse(row.plan_json) } : { ...DEFAULT_PLAN };
}

function savePlan(userId, plan) {
  db.prepare('INSERT OR REPLACE INTO trading_plans (user_id, plan_json) VALUES (?, ?)').run(userId, JSON.stringify(plan));
}

function getTrades(userId) {
  return db.prepare('SELECT * FROM trades WHERE user_id = ? ORDER BY time DESC LIMIT 100').all(userId).map(r => ({
    id: r.id,
    time: r.time,
    asset: r.asset,
    strategy: r.strategy,
    direction: r.direction,
    amount: r.amount,
    payout: r.payout,
    galeStep: r.gale_step,
    source: r.source,
    accountMode: r.account_mode,
    result: r.result,
    pnl: r.pnl
  }));
}

function insertTrade(userId, trade) {
  db.prepare(`
    INSERT INTO trades (id, user_id, time, asset, strategy, direction, amount, payout, gale_step, source, account_mode, result, pnl)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    trade.id,
    userId,
    trade.time,
    trade.asset,
    trade.strategy,
    trade.direction,
    trade.amount,
    trade.payout,
    trade.galeStep || 0,
    trade.source || 'bot',
    trade.accountMode || 'demo',
    trade.result,
    trade.pnl
  );
}

function updateUserBalances(userId, demoBalance, realBalance) {
  db.prepare('UPDATE users SET demo_balance = ?, real_balance = ? WHERE id = ?').run(demoBalance, realBalance, userId);
}

function updateUserProfile(userId, { name, country, brokerProvider, iqEmail, iqPassword }) {
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!current) return null;
  const nextEnc = iqPassword ? encryptSecret(iqPassword) : current.iq_password_enc;
  db.prepare(`
    UPDATE users
    SET name = ?, country = ?, broker_provider = ?, iq_email = ?, iq_password_enc = ?
    WHERE id = ?
  `).run(
    name || current.name,
    country || current.country,
    brokerProvider || current.broker_provider,
    iqEmail !== undefined ? iqEmail : current.iq_email,
    nextEnc,
    userId
  );
  return getUserById(userId);
}

function resetDemoTrades(userId) {
  db.prepare("DELETE FROM trades WHERE user_id = ? AND account_mode = 'demo'").run(userId);
  db.prepare('UPDATE users SET demo_balance = 1000.0 WHERE id = ?').run(userId);
  const plan = getPlan(userId);
  plan.capital = 1000.0;
  savePlan(userId, plan);
  return getUserById(userId);
}

function getAllActiveBotUsers() {
  const rows = db.prepare(`
    SELECT u.id, u.email, u.name, u.demo_balance, u.real_balance, u.broker_provider, u.iq_email, b.config_json
    FROM users u
    JOIN bot_configs b ON b.user_id = u.id
  `).all();
  return rows.map(r => ({
    id: r.id,
    email: r.email,
    name: r.name,
    demoBalance: r.demo_balance,
    realBalance: r.real_balance,
    brokerProvider: r.broker_provider,
    iqEmail: r.iq_email,
    botConfig: { ...DEFAULT_BOT_CONFIG, ...JSON.parse(r.config_json) }
  }));
}

module.exports = {
  db,
  createUser,
  findOrCreateGoogleUser,
  authenticateUser,
  getUserById,
  createSession,
  getSessionUser,
  deleteSession,
  getBotConfig,
  saveBotConfig,
  getPlan,
  savePlan,
  getTrades,
  insertTrade,
  updateUserBalances,
  updateUserProfile,
  resetDemoTrades,
  getAllActiveBotUsers,
  decryptSecret
};
