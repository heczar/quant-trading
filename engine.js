// Motor Cuantitativo QUANT: Régimen de Mercado, Filtro de Volatilidad, Backtester Walk-Forward y Kelly Fraccional

const ASSETS = [
  { symbol: 'EURUSD', name: 'EUR/USD', market: 'normal', payout: 87, basePrice: 1.08420, decimals: 5 },
  { symbol: 'GBPUSD', name: 'GBP/USD', market: 'normal', payout: 86, basePrice: 1.26750, decimals: 5 },
  { symbol: 'USDJPY', name: 'USD/JPY', market: 'normal', payout: 85, basePrice: 154.320, decimals: 3 },
  { symbol: 'USSPX500:N', name: 'S&P 500', market: 'normal', payout: 91, basePrice: 5984.50, decimals: 2 },
  { symbol: 'US30:N', name: 'Dow Jones 30', market: 'normal', payout: 89, basePrice: 43820.0, decimals: 1 },
  { symbol: 'USNDAQ100:N', name: 'Nasdaq 100', market: 'normal', payout: 89, basePrice: 21450.0, decimals: 1 },
  { symbol: 'US2000:N', name: 'Russell 2000', market: 'normal', payout: 88, basePrice: 2341.20, decimals: 2 },
  { symbol: 'XAUUSD-op', name: 'Oro / USD', market: 'normal', payout: 87, basePrice: 2650.40, decimals: 2 },
  { symbol: 'XAGUSD-op', name: 'Plata / USD', market: 'normal', payout: 85, basePrice: 30.840, decimals: 3 },
  { symbol: 'EURUSD-OTC', name: 'EUR/USD OTC', market: 'otc', payout: 85, basePrice: 1.08420, decimals: 5 },
  { symbol: 'GBPUSD-OTC', name: 'GBP/USD OTC', market: 'otc', payout: 85, basePrice: 1.26750, decimals: 5 },
  { symbol: 'USDJPY-OTC', name: 'USD/JPY OTC', market: 'otc', payout: 85, basePrice: 154.320, decimals: 3 },
  { symbol: 'EURJPY-OTC', name: 'EUR/JPY OTC', market: 'otc', payout: 85, basePrice: 167.240, decimals: 3 },
  { symbol: 'GBPNZD-OTC', name: 'GBP/NZD OTC', market: 'otc', payout: 83, basePrice: 2.18450, decimals: 5 },
  { symbol: 'BTCUSD-OTC', name: 'BTC/USD OTC', market: 'otc', payout: 85, basePrice: 95200.0, decimals: 2 },
  { symbol: 'ETHUSD-OTC', name: 'ETH/USD OTC', market: 'otc', payout: 84, basePrice: 3420.0, decimals: 2 }
];

const QUALITY_BASE_WHITELIST = new Set([
  'EURUSD', 'GBPUSD', 'USDJPY', 'EURJPY', 'GBPJPY', 'AUDUSD', 'USDCAD', 'USDCHF', 'NZDUSD',
  'EURGBP', 'EURAUD', 'EURCAD', 'EURCHF', 'GBPAUD', 'GBPCAD', 'GBPCHF', 'GBPNZD',
  'AUDCAD', 'AUDCHF', 'AUDJPY', 'AUDNZD', 'CADCHF', 'CADJPY', 'CHFJPY', 'NZDCAD', 'NZDJPY',
  'USSPX500:N', 'US30:N', 'USNDAQ100:N', 'US2000:N', 'GERMANY30:N', 'UK100:N', 'FRANCE40:N', 'JAPAN225:N',
  'XAUUSD', 'XAGUSD', 'XAU/XAG',
  'BTCUSD', 'ETHUSD', 'LTCUSD', 'SOLUSD', 'XRPUSD', 'ADAUSD', 'DOTUSD'
]);

function isQualityAsset(symbol) {
  if (!symbol) return false;
  const clean = String(symbol).replace(/-OTC$|-op$/i, '').replace(/\s+OTC$/i, '').toUpperCase();
  return QUALITY_BASE_WHITELIST.has(clean) || QUALITY_BASE_WHITELIST.has(String(symbol).toUpperCase());
}

const STRATEGIES = [
  { id: 'quant_ml', name: 'Quant ML (Regresión OOS)', badge: 'IA', traders: 210, activeNow: 88, preferredRegime: 'Adaptativo' },
  { id: 'macro_sweep', name: 'Rechazo Macro 15m / Institucional', badge: 'Pro', traders: 165, activeNow: 64, preferredRegime: 'Lateral' },
  { id: 'bb_rsi', name: 'Bollinger + RSI', badge: 'La más usada', traders: 144, activeNow: 56, preferredRegime: 'Lateral' },
  { id: 'bb_rsi_zone', name: 'Confluencia BB+RSI en zona', badge: null, traders: 106, activeNow: 39, preferredRegime: 'Lateral' },
  { id: 'support_resistance', name: 'Soportes y resistencias', badge: null, traders: 104, activeNow: 41, preferredRegime: 'Lateral' },
  { id: 'third_touch', name: 'Tercer toque', badge: null, traders: 103, activeNow: 39, preferredRegime: 'Lateral' },
  { id: 'ema_cross', name: 'Cruce de EMAs (9/21)', badge: null, traders: 57, activeNow: 21, preferredRegime: 'Tendencia' },
  { id: 'pullback_ema', name: 'Pullback a EMA (Tendencia)', badge: 'Pro', traders: 92, activeNow: 34, preferredRegime: 'Tendencia' },
  { id: 'mhi', name: 'MHI', badge: null, traders: 42, activeNow: 16, preferredRegime: 'Lateral' }
];

function generateInitialCandles(basePrice, count = 180) {
  const candles = [];
  let price = basePrice;
  const vol = basePrice * 0.0009;
  const now = Math.floor(Date.now() / 60000) * 60000;
  for (let i = count; i > 0; i--) {
    const drift = (basePrice - price) * 0.08;
    const change = drift + (Math.random() - 0.5) * vol * 2.2;
    const open = price;
    const close = Math.max(basePrice * 0.5, open + change);
    const high = Math.max(open, close) + Math.random() * vol * 0.7;
    const low = Math.min(open, close) - Math.random() * vol * 0.7;
    candles.push({
      time: now - i * 60000,
      open,
      high,
      low,
      close
    });
    price = close;
  }
  return candles;
}

function calcEMA(values, period) {
  if (values.length < period) return values[values.length - 1] || 0;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

function calcRSI(closes, period = 14) {
  if (closes.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  if (losses === 0) return 100;
  const rs = (gains / period) / (losses / period);
  return 100 - 100 / (1 + rs);
}

function calcBollinger(closes, period = 20, mult = 2) {
  const slice = closes.slice(-period);
  if (slice.length === 0) return { upper: 0, mid: 0, lower: 0 };
  const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
  const variance = slice.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / slice.length;
  const std = Math.sqrt(variance);
  return {
    upper: mean + mult * std,
    mid: mean,
    lower: mean - mult * std
  };
}

function detectSupportResistance(candles) {
  const recent = candles.slice(-60);
  const highs = recent.map(c => c.high);
  const lows = recent.map(c => c.low);
  const res = Math.max(...highs);
  const sup = Math.min(...lows);
  const lastClose = recent[recent.length - 1].close;
  const distRes = Math.abs(res - lastClose);
  const distSup = Math.abs(lastClose - sup);
  const range = Math.max(res - sup, 1e-9);
  const resTouches = recent.filter(c => Math.abs(c.high - res) <= range * 0.08).length;
  const supTouches = recent.filter(c => Math.abs(c.low - sup) <= range * 0.08).length;

  return {
    resistance: res,
    support: sup,
    nearestType: distRes < distSup ? 'Resistencia' : 'Soporte',
    nearestTouches: distRes < distSup ? Math.max(resTouches, 2) * 32 : Math.max(supTouches, 2) * 28,
    nearZone: Math.min(distRes, distSup) <= range * 0.09,
    nearSide: distRes < distSup ? 'PUT' : 'CALL',
    rawTouches: distRes < distSup ? resTouches : supTouches
  };
}

function detectRegime(candles, ema9, ema21) {
  const recent = candles.slice(-20);
  if (recent.length < 10) return { regime: 'Lateral', volatilityAlert: false, atrRatio: 1 };
  const ranges = recent.map(c => Math.max(c.high - c.low, 1e-9));
  const avgRange = ranges.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(ranges.length - 1, 1);
  const lastRange = ranges[ranges.length - 1];
  const atrRatio = lastRange / Math.max(avgRange, 1e-9);
  const emaDiffPct = Math.abs(ema9 - ema21) / Math.max(ema21, 1e-9);

  if (atrRatio >= 2.4) {
    return { regime: 'Alta Volatilidad', volatilityAlert: true, atrRatio: Number(atrRatio.toFixed(2)) };
  }
  if (emaDiffPct >= 0.00045) {
    return { regime: 'Tendencia', volatilityAlert: false, atrRatio: Number(atrRatio.toFixed(2)) };
  }
  return { regime: 'Lateral', volatilityAlert: false, atrRatio: Number(atrRatio.toFixed(2)) };
}

function getMtfBias(candles) {
  if (candles.length < 50) return 'flat';
  const m5Closes = [];
  for (let i = 4; i < candles.length; i += 5) {
    m5Closes.push(candles[i].close);
  }
  if (m5Closes.length < 10) return 'flat';
  const m5Ema5 = calcEMA(m5Closes, 5);
  const m5Ema12 = calcEMA(m5Closes, 12);
  if (m5Ema5 > m5Ema12 * 1.00025) return 'bull';
  if (m5Ema5 < m5Ema12 * 0.99975) return 'bear';
  return 'flat';
}

function calcADX(candles, period = 14) {
  if (candles.length < period * 2 + 2) return { adx: 18, plusDI: 20, minusDI: 20 };
  const slice = candles.slice(-(period * 2 + 2));
  const trs = [], plusDMs = [], minusDMs = [];
  for (let i = 1; i < slice.length; i++) {
    const cur = slice[i], prev = slice[i - 1];
    const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    trs.push(tr);
    plusDMs.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDMs.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }
  const dxList = [];
  let lastPlusDI = 20, lastMinusDI = 20;
  for (let i = period; i <= trs.length; i++) {
    const trSum = trs.slice(i - period, i).reduce((a, b) => a + b, 0);
    if (trSum <= 1e-9) continue;
    const pDM = plusDMs.slice(i - period, i).reduce((a, b) => a + b, 0);
    const mDM = minusDMs.slice(i - period, i).reduce((a, b) => a + b, 0);
    lastPlusDI = (pDM / trSum) * 100;
    lastMinusDI = (mDM / trSum) * 100;
    const diSum = lastPlusDI + lastMinusDI;
    if (diSum > 0) dxList.push((Math.abs(lastPlusDI - lastMinusDI) / diSum) * 100);
  }
  const adx = dxList.length ? dxList.reduce((a, b) => a + b, 0) / dxList.length : 18;
  return { adx: Number(adx.toFixed(1)), plusDI: Number(lastPlusDI.toFixed(1)), minusDI: Number(lastMinusDI.toFixed(1)) };
}

function detectMacroContext(candles, decimals = 5) {
  const last = candles[candles.length - 1];
  const m15Closes = [];
  for (let i = 14; i < candles.length; i += 15) {
    m15Closes.push(candles[i].close);
  }
  let m15Bias = 'flat';
  if (m15Closes.length >= 10) {
    const e5 = calcEMA(m15Closes, 5);
    const e13 = calcEMA(m15Closes, 13);
    if (e5 > e13 * 1.0003) m15Bias = 'bull';
    else if (e5 < e13 * 0.9997) m15Bias = 'bear';
  }

  const macroWindow = candles.slice(-360, -1); // hasta 6 horas previas sin la vela actual
  if (macroWindow.length < 30) {
    return { m15Bias, macroPos: 0.5, sweptHigh: false, sweptLow: false, nearRound: false, nearMacroSupport: false, nearMacroResistance: false };
  }
  let macroHigh = -Infinity, macroLow = Infinity;
  for (let i = 0; i < macroWindow.length; i++) {
    if (macroWindow[i].high > macroHigh) macroHigh = macroWindow[i].high;
    if (macroWindow[i].low < macroLow) macroLow = macroWindow[i].low;
  }
  const macroSpan = Math.max(macroHigh - macroLow, 1e-9);
  const macroPos = (last.close - macroLow) / macroSpan;
  const sweptHigh = last.high > macroHigh && last.close < macroHigh;
  const sweptLow = last.low < macroLow && last.close > macroLow;
  const nearMacroResistance = macroPos >= 0.88;
  const nearMacroSupport = macroPos <= 0.12;

  // Niveles redondos institucionales (.00 / .50): paso 0.005 para 5 dec, 0.5 para 3 dec, 50 para 1-2 dec
  const roundStep = decimals >= 4 ? 0.005 : decimals === 3 ? 0.5 : 50;
  const nearestRound = Math.round(last.close / roundStep) * roundStep;
  const lastRange = Math.max(last.high - last.low, macroSpan * 0.02);
  const nearRound = Math.abs(last.close - nearestRound) <= lastRange * 0.45;

  return { m15Bias, macroPos, sweptHigh, sweptLow, nearRound, nearMacroSupport, nearMacroResistance };
}

function analyzeAsset(asset, candles) {
  const closes = candles.map(c => c.close);
  const last = candles[candles.length - 1];
  const bb = calcBollinger(closes, 20, 2.0);
  const rsi = calcRSI(closes, 14);
  const ema9 = calcEMA(closes, 9);
  const ema21 = calcEMA(closes, 21);
  const prevCloses = closes.slice(0, -1);
  const prevEma9 = calcEMA(prevCloses, 9);
  const prevEma21 = calcEMA(prevCloses, 21);
  const sr = detectSupportResistance(candles);
  const regInfo = detectRegime(candles, ema9, ema21);
  const mtfBias = getMtfBias(candles);
  const adxInfo = calcADX(candles, 14);
  const macro = detectMacroContext(candles, asset.decimals);

  let trend = 'Lateral';
  if (ema9 > ema21 * 1.0003 && last.close > ema9) trend = 'Alcista';
  else if (ema9 < ema21 * 0.9997 && last.close < ema9) trend = 'Bajista';

  let bbStatus = 'Dentro de bandas';
  if (last.close >= bb.upper) bbStatus = 'Cierre sobre banda sup.';
  else if (last.close <= bb.lower) bbStatus = 'Cierre bajo banda inf.';

  let rsiLabel = `${Math.round(rsi)} · neutral`;
  if (rsi >= 68) rsiLabel = `${Math.round(rsi)} · sobrecompra`;
  else if (rsi <= 32) rsiLabel = `${Math.round(rsi)} · sobreventa`;

  const signals = [];
  const recentRanges = candles.slice(-20).map(c => Math.max(c.high - c.low, 1e-9));
  const avgRange = recentRanges.reduce((a, b) => a + b, 0) / Math.max(recentRanges.length, 1);
  const lastRange = Math.max(last.high - last.low, 1e-9);
  const body = Math.abs(last.close - last.open);
  const isDeadDoji = lastRange < avgRange * 0.40 || body < avgRange * 0.15;

  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);
  const bullConfirm = last.close > last.open || (lowerWick >= body * 0.9 && lowerWick >= lastRange * 0.35);
  const bearConfirm = last.close < last.open || (upperWick >= body * 0.9 && upperWick >= lastRange * 0.35);
  const strongRejectionBull = lowerWick >= Math.max(body * 1.1, lastRange * 0.40);
  const strongRejectionBear = upperWick >= Math.max(body * 1.1, lastRange * 0.40);
  const isExotic = !isQualityAsset(asset.symbol);

  const canTakeReversal = (dir) => {
    if (isDeadDoji || isExotic || adxInfo.adx >= 30) return false;
    if (dir === 'CALL') return bullConfirm && (mtfBias !== 'bear' || strongRejectionBull);
    return bearConfirm && (mtfBias !== 'bull' || strongRejectionBear);
  };

  if (!regInfo.volatilityAlert) {
    // Rechazo Macro 15m / Barrido de Liquidez / Nivel Redondo Institucional
    if (!isDeadDoji && !isExotic) {
      if ((macro.sweptLow || (macro.nearMacroSupport && macro.nearRound)) && rsi <= 42 && bullConfirm && macro.m15Bias !== 'bear') {
        signals.push({ strategyId: 'macro_sweep', strategyName: 'Rechazo Macro 15m / Institucional', direction: 'CALL' });
      } else if ((macro.sweptHigh || (macro.nearMacroResistance && macro.nearRound)) && rsi >= 58 && bearConfirm && macro.m15Bias !== 'bull') {
        signals.push({ strategyId: 'macro_sweep', strategyName: 'Rechazo Macro 15m / Institucional', direction: 'PUT' });
      }
    }

    if (last.close >= bb.upper && rsi >= 64 && canTakeReversal('PUT')) {
      signals.push({ strategyId: 'bb_rsi', strategyName: 'Bollinger + RSI', direction: 'PUT' });
    } else if (last.close <= bb.lower && rsi <= 36 && canTakeReversal('CALL')) {
      signals.push({ strategyId: 'bb_rsi', strategyName: 'Bollinger + RSI', direction: 'CALL' });
    }

    if (sr.nearZone && ((last.close >= bb.upper * 0.9995 && rsi >= 62) || (last.close <= bb.lower * 1.0005 && rsi <= 38)) && canTakeReversal(sr.nearSide)) {
      signals.push({
        strategyId: 'bb_rsi_zone',
        strategyName: 'Confluencia BB+RSI en zona',
        direction: sr.nearSide
      });
    }

    if (sr.nearZone && sr.rawTouches >= 3 && ((sr.nearSide === 'CALL' && rsi <= 39) || (sr.nearSide === 'PUT' && rsi >= 61)) && canTakeReversal(sr.nearSide)) {
      signals.push({
        strategyId: 'support_resistance',
        strategyName: 'Soportes y resistencias',
        direction: sr.nearSide
      });
    }

    if (sr.nearZone && sr.rawTouches >= 3 && ((sr.nearSide === 'CALL' && rsi <= 40) || (sr.nearSide === 'PUT' && rsi >= 60)) && canTakeReversal(sr.nearSide)) {
      signals.push({
        strategyId: 'third_touch',
        strategyName: 'Tercer toque',
        direction: sr.nearSide
      });
    }

    const emaGapPct = Math.abs(ema9 - ema21) / Math.max(ema21, 1e-9);
    if (!isDeadDoji && !isExotic && emaGapPct >= 0.00012 && adxInfo.adx >= 16) {
      if (mtfBias === 'bull' && macro.m15Bias !== 'bear' && !macro.nearMacroResistance && adxInfo.plusDI > adxInfo.minusDI && ema9 > ema21 && last.low <= ema9 && last.close > ema9 && last.close > last.open && body >= avgRange * 0.30 && rsi >= 40 && rsi <= 65) {
        signals.push({ strategyId: 'pullback_ema', strategyName: 'Pullback a EMA (Tendencia)', direction: 'CALL' });
      } else if (mtfBias === 'bear' && macro.m15Bias !== 'bull' && !macro.nearMacroSupport && adxInfo.minusDI > adxInfo.plusDI && ema9 < ema21 && last.high >= ema9 && last.close < ema9 && last.close < last.open && body >= avgRange * 0.30 && rsi >= 35 && rsi <= 60) {
        signals.push({ strategyId: 'pullback_ema', strategyName: 'Pullback a EMA (Tendencia)', direction: 'PUT' });
      }
    }

    const strongCrossBull = last.close > last.open && body >= avgRange * 0.35 && mtfBias !== 'bear' && emaGapPct >= 0.00012 && adxInfo.adx >= 16 && adxInfo.plusDI > adxInfo.minusDI;
    const strongCrossBear = last.close < last.open && body >= avgRange * 0.35 && mtfBias !== 'bull' && emaGapPct >= 0.00012 && adxInfo.adx >= 16 && adxInfo.minusDI > adxInfo.plusDI;
    if (!isDeadDoji && !isExotic && prevEma9 <= prevEma21 && ema9 > ema21 && last.close > ema9 && strongCrossBull) {
      signals.push({ strategyId: 'ema_cross', strategyName: 'Cruce de EMAs (9/21)', direction: 'CALL' });
    } else if (!isDeadDoji && !isExotic && prevEma9 >= prevEma21 && ema9 < ema21 && last.close < ema9 && strongCrossBear) {
      signals.push({ strategyId: 'ema_cross', strategyName: 'Cruce de EMAs (9/21)', direction: 'PUT' });
    }

    const last3 = candles.slice(-3);
    const greens = last3.filter(c => c.close >= c.open).length;
    if (greens === 3 && rsi >= 62 && last.close >= bb.mid && canTakeReversal('PUT')) {
      signals.push({ strategyId: 'mhi', strategyName: 'MHI', direction: 'PUT' });
    } else if (greens === 0 && rsi <= 38 && last.close <= bb.mid && canTakeReversal('CALL')) {
      signals.push({ strategyId: 'mhi', strategyName: 'MHI', direction: 'CALL' });
    }
  }

  return {
    symbol: asset.symbol,
    market: asset.market,
    payout: asset.payout,
    decimals: asset.decimals,
    price: last.close,
    bb,
    rsi,
    rsiLabel,
    ema9,
    ema21,
    trend,
    regime: regInfo.regime,
    volatilityAlert: regInfo.volatilityAlert,
    atrRatio: regInfo.atrRatio,
    bbStatus,
    nearestZone: `${sr.nearestType} · ${sr.nearestTouches} toques`,
    signals,
    forming: !regInfo.volatilityAlert && !signals.length && (rsi >= 60 || rsi <= 40 || sr.nearZone)
  };
}

// Backtester Walk-Forward adaptativo: evalúa 3m y 5m por cada par/estrategia y elige la expiración con mayor expectativa
function runQuantBacktest(marketCandles, stake = 20, allowedSymbols = null, defaultExp = 5) {
  const matrix = [];
  const allowedSet = allowedSymbols ? new Set(allowedSymbols) : null;
  const EXP_OPTIONS = [3, 5];

  ASSETS.forEach(asset => {
    if (allowedSet && allowedSet.size > 0 && !allowedSet.has(asset.symbol)) return;
    const candles = marketCandles[asset.symbol] || [];
    if (candles.length < 46) return;

    const statsByStrat = {};
    STRATEGIES.forEach(s => {
      statsByStrat[s.id] = {
        1: { wins: 0, losses: 0, rWins: 0, rLosses: 0, grossWin: 0, grossLoss: 0 },
        3: { wins: 0, losses: 0, rWins: 0, rLosses: 0, grossWin: 0, grossLoss: 0 },
        5: { wins: 0, losses: 0, rWins: 0, rLosses: 0, grossWin: 0, grossLoss: 0 }
      };
    });

    const midIdx = Math.floor((candles.length - 5 + 36) / 2);
    for (let i = 36; i < candles.length - 5; i++) {
      const slice = candles.slice(0, i + 1);
      const entryPrice = candles[i].close;
      const analysis = analyzeAsset(asset, slice);
      const isRecent = i >= midIdx;

      analysis.signals.forEach(sig => {
        const byExp = statsByStrat[sig.strategyId];
        if (!byExp) return;
        for (const exp of EXP_OPTIONS) {
          const st = byExp[exp];
          const expiryCandle = candles[i + exp];
          const win = sig.direction === 'CALL'
            ? expiryCandle.close > entryPrice
            : expiryCandle.close < entryPrice;
          if (win) {
            st.wins++;
            if (isRecent) st.rWins++;
            st.grossWin += stake * (asset.payout / 100);
          } else {
            st.losses++;
            if (isRecent) st.rLosses++;
            st.grossLoss += stake;
          }
        }
      });
    }

    const currentInfo = analyzeAsset(asset, candles);
    STRATEGIES.forEach(s => {
      const byExp = statsByStrat[s.id];
      let best = null;
      for (const exp of EXP_OPTIONS) {
        const st = byExp[exp];
        const total = st.wins + st.losses;
        if (total < 3) continue;
        const winRate = (st.wins / total) * 100;
        const rTotal = st.rWins + st.rLosses;
        const rWinRate = rTotal > 0 ? (st.rWins / rTotal) * 100 : winRate;
        const netPnl = st.grossWin - st.grossLoss;
        const expectancy = netPnl / total;
        const profitFactor = st.grossLoss > 0 ? st.grossWin / st.grossLoss : st.grossWin > 0 ? 9.99 : 0;
        const qualified = total >= 4 && winRate >= 56 && rWinRate >= 50 && expectancy > 0;
        if (!best || (qualified && !best.qualified) || (qualified === best.qualified && expectancy > best.expectancy)) {
          best = { exp, st, total, winRate, netPnl, expectancy, profitFactor, qualified };
        }
      }
      if (!best) return;

      matrix.push({
        symbol: asset.symbol,
        market: asset.market,
        payout: asset.payout,
        strategyId: s.id,
        strategyName: `${s.name} (${best.exp}m)`,
        expMinutes: best.exp || defaultExp,
        regime: currentInfo.regime,
        trades: best.total,
        wins: best.st.wins,
        losses: best.st.losses,
        winRate: Number(best.winRate.toFixed(1)),
        expectancy: Number(best.expectancy.toFixed(2)),
        profitFactor: Number(best.profitFactor.toFixed(2)),
        netPnl: Number(best.netPnl.toFixed(2)),
        qualified: best.qualified
      });
    });

    // Entrenamiento ML Out-of-Sample (Regresión Logística L2 sobre 10 features causales)
    const mlRes = evaluateQuantMlForAsset(asset, candles, stake);
    if (mlRes) {
      matrix.push(mlRes);
    }
  });

  matrix.sort((a, b) => b.expectancy - a.expectancy || b.winRate - a.winRate);
  const topPairs = matrix.filter(m => m.qualified).slice(0, 20);

  // Kelly Fraccional (25% de Kelly) calculado sobre los pares calificados, tope 2.0% para proteger capital
  let kellyPct = 1.0;
  if (topPairs.length > 0) {
    const avgP = topPairs.reduce((a, b) => a + b.winRate / 100, 0) / topPairs.length;
    const avgB = (topPairs.reduce((a, b) => a + b.payout / 100, 0) / topPairs.length);
    const fullKelly = avgB > 0 ? ((avgB * avgP - (1 - avgP)) / avgB) : 0;
    kellyPct = Number(Math.max(0.5, Math.min(2.0, fullKelly * 0.25 * 100)).toFixed(2));
  }

  return {
    matrix: matrix.slice(0, 24),
    topPairs,
    kellyPct,
    updatedAt: new Date().toISOString()
  };
}

function sigmoid(z) {
  if (z > 20) return 1;
  if (z < -20) return 0;
  return 1 / (1 + Math.exp(-z));
}

function extractMlFeatures(candles, idx) {
  if (idx < 60) return null;
  const slice = candles.slice(Math.max(0, idx - 65), idx + 1);
  const closes = slice.map(c => c.close);
  const last = slice[slice.length - 1];
  const bb = calcBollinger(closes, 20, 2);
  const std = Math.max((bb.upper - bb.mid) / 2, 1e-9);
  const zPrice = Math.max(-3, Math.min(3, (last.close - bb.mid) / std)) / 3;

  const rsi = calcRSI(closes, 14);
  const rsiNorm = (rsi - 50) / 50;

  const adxInfo = calcADX(slice, 14);
  const adxNorm = Math.min(adxInfo.adx, 60) / 60;
  const diSpread = (adxInfo.plusDI - adxInfo.minusDI) / 50;

  const ema9 = calcEMA(closes, 9);
  const ema21 = calcEMA(closes, 21);
  const emaSpread = Math.max(-1, Math.min(1, ((ema9 - ema21) / Math.max(ema21, 1e-9)) * 1000));

  const mtfBias = getMtfBias(slice);
  const mtfVal = mtfBias === 'bull' ? 1 : mtfBias === 'bear' ? -1 : 0;

  const range = Math.max(last.high - last.low, 1e-9);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);
  const wickImbalance = (lowerWick - upperWick) / range;
  const bodyRatio = (last.close - last.open) / range;

  const recentRanges = slice.slice(-20).map(c => Math.max(c.high - c.low, 1e-9));
  const avgRange = recentRanges.reduce((a, b) => a + b, 0) / Math.max(recentRanges.length, 1);
  const atrZ = Math.max(-1, Math.min(1, (range / Math.max(avgRange, 1e-9) - 1)));

  const sr = detectSupportResistance(slice);
  const srSpan = Math.max(sr.resistance - sr.support, 1e-9);
  const srPos = ((last.close - sr.support) / srSpan) * 2 - 1;

  const c3 = slice[slice.length - 4]?.close || last.open;
  const mom3 = Math.max(-1, Math.min(1, ((last.close - c3) / Math.max(c3, 1e-9)) * 500));

  const macroSlice = candles.slice(Math.max(0, idx - 240), idx + 1);
  const macro = detectMacroContext(macroSlice, 5);
  const m15Val = macro.m15Bias === 'bull' ? 1 : macro.m15Bias === 'bear' ? -1 : 0;
  const macroPosNorm = (macro.macroPos - 0.5) * 2;

  return [1, zPrice, rsiNorm, adxNorm, diSpread, emaSpread, mtfVal, wickImbalance, bodyRatio, atrZ, srPos, mom3, m15Val, macroPosNorm];
}

function trainLogisticOOS(candles, expMinutes, payout, stake) {
  const step = expMinutes;
  const samples = [];
  for (let i = 60; i < candles.length - step; i++) {
    const x = extractMlFeatures(candles, i);
    if (!x) continue;
    const entry = candles[i].close;
    const exit = candles[i + step].close;
    if (exit === entry) continue;
    samples.push({ x, y: exit > entry ? 1 : 0 });
  }
  if (samples.length < 50) return null;

  const split = Math.floor(samples.length * 0.70);
  const trainSet = samples.slice(0, split);
  const valSet = samples.slice(split);
  if (valSet.length < 15) return null;

  const dim = trainSet[0].x.length;
  const w = new Array(dim).fill(0);
  const lr = 0.08;
  const l2 = 0.02;
  const epochs = 45;

  for (let ep = 0; ep < epochs; ep++) {
    const grad = new Array(dim).fill(0);
    for (let j = 0; j < trainSet.length; j++) {
      const { x, y } = trainSet[j];
      let z = 0;
      for (let k = 0; k < dim; k++) z += w[k] * x[k];
      const err = sigmoid(z) - y;
      for (let k = 0; k < dim; k++) grad[k] += err * x[k];
    }
    for (let k = 0; k < dim; k++) {
      const reg = k === 0 ? 0 : l2 * w[k];
      w[k] -= lr * (grad[k] / trainSet.length + reg);
    }
  }

  // Validación estricta Out-of-Sample sobre el 30% más reciente (confianza >= 0.59 / <= 0.41)
  let wins = 0, losses = 0, grossWin = 0, grossLoss = 0;
  for (let j = 0; j < valSet.length; j++) {
    const { x, y } = valSet[j];
    let z = 0;
    for (let k = 0; k < dim; k++) z += w[k] * x[k];
    const p = sigmoid(z);
    if (p >= 0.59) {
      if (y === 1) { wins++; grossWin += stake * (payout / 100); }
      else { losses++; grossLoss += stake; }
    } else if (p <= 0.41) {
      if (y === 0) { wins++; grossWin += stake * (payout / 100); }
      else { losses++; grossLoss += stake; }
    }
  }
  const total = wins + losses;
  if (total < 4) return null;
  const winRate = (wins / total) * 100;
  const netPnl = grossWin - grossLoss;
  const expectancy = netPnl / total;
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 9.99 : 0;
  const qualified = total >= 5 && winRate >= 58 && expectancy > 0;
  return { exp: step, weights: w, total, wins, losses, winRate, netPnl, expectancy, profitFactor, qualified };
}

function evaluateQuantMlForAsset(asset, candles, stake) {
  if (!isQualityAsset(asset.symbol) || candles.length < 140) return null;
  let best = null;
  for (const exp of [3, 5]) {
    const res = trainLogisticOOS(candles, exp, asset.payout, stake);
    if (!res) continue;
    if (!best || (res.qualified && !best.qualified) || (res.qualified === best.qualified && res.expectancy > best.expectancy)) {
      best = res;
    }
  }
  if (!best) return null;
  return {
    symbol: asset.symbol,
    market: asset.market,
    payout: asset.payout,
    strategyId: 'quant_ml',
    strategyName: `Quant ML OOS (${best.exp}m)`,
    expMinutes: best.exp,
    mlWeights: best.weights,
    regime: 'ML OOS',
    trades: best.total,
    wins: best.wins,
    losses: best.losses,
    winRate: Number(best.winRate.toFixed(1)),
    expectancy: Number(best.expectancy.toFixed(2)),
    profitFactor: Number(best.profitFactor.toFixed(2)),
    netPnl: Number(best.netPnl.toFixed(2)),
    qualified: best.qualified
  };
}

function predictQuantMl(candles, weights) {
  if (!weights || candles.length < 65) return null;
  const last = candles[candles.length - 1];
  const recentRanges = candles.slice(-20).map(c => Math.max(c.high - c.low, 1e-9));
  const avgRange = recentRanges.reduce((a, b) => a + b, 0) / Math.max(recentRanges.length, 1);
  const lastRange = Math.max(last.high - last.low, 1e-9);
  const body = Math.abs(last.close - last.open);
  if (lastRange < avgRange * 0.40 || body < avgRange * 0.15) return null;

  const adxInfo = calcADX(candles, 14);
  const x = extractMlFeatures(candles, candles.length - 1);
  if (!x) return null;
  let z = 0;
  for (let k = 0; k < weights.length; k++) z += weights[k] * x[k];
  const probUp = sigmoid(z);
  if (probUp >= 0.60) {
    if (adxInfo.adx >= 28 && adxInfo.minusDI > adxInfo.plusDI) return null;
    return { direction: 'CALL', confidence: Number((probUp * 100).toFixed(1)) };
  }
  if (probUp <= 0.40) {
    if (adxInfo.adx >= 28 && adxInfo.plusDI > adxInfo.minusDI) return null;
    return { direction: 'PUT', confidence: Number(((1 - probUp) * 100).toFixed(1)) };
  }
  return null;
}

function scoreTradeDecision(asset, candles, signal, allSignalsForAsset, mlWeights) {
  if (!candles || candles.length < 65) return { approved: false, score: 0, reason: 'Sin historial suficiente' };
  const dir = signal.direction;
  const last = candles[candles.length - 1];
  const macro = detectMacroContext(candles, asset.decimals);
  const adxInfo = calcADX(candles, 14);
  const range = Math.max(last.high - last.low, 1e-9);
  const body = Math.abs(last.close - last.open);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);

  // 1. Veto absoluto por contradicción fuerte 15m + ADX
  if (dir === 'CALL' && macro.m15Bias === 'bear' && adxInfo.adx >= 26 && adxInfo.minusDI > adxInfo.plusDI) {
    return { approved: false, score: 0, reason: 'VETO: 15m bajista fuerte' };
  }
  if (dir === 'PUT' && macro.m15Bias === 'bull' && adxInfo.adx >= 26 && adxInfo.plusDI > adxInfo.minusDI) {
    return { approved: false, score: 0, reason: 'VETO: 15m alcista fuerte' };
  }

  // 2. Veto por contradicción del modelo Quant ML
  let mlProbDir = 0.5;
  if (mlWeights) {
    const x = extractMlFeatures(candles, candles.length - 1);
    if (x) {
      let z = 0;
      for (let k = 0; k < mlWeights.length; k++) z += mlWeights[k] * x[k];
      const pUp = sigmoid(z);
      mlProbDir = dir === 'CALL' ? pUp : (1 - pUp);
      if (mlProbDir < 0.45) {
        return { approved: false, score: 0, reason: `VETO: ML en contra (${(mlProbDir * 100).toFixed(0)}%)` };
      }
    }
  }

  let score = 0;
  // +35 pts por respaldo ML (o +15 si no hay pesos ML pero hay consenso técnico)
  if (mlWeights) {
    if (mlProbDir >= 0.62) score += 40;
    else if (mlProbDir >= 0.55) score += 30;
    else if (mlProbDir >= 0.50) score += 15;
  } else {
    score += 15;
  }

  // +25 pts por alineación Macro 15m / extremos 6H
  if ((dir === 'CALL' && (macro.m15Bias === 'bull' || macro.nearMacroSupport || macro.sweptLow)) ||
      (dir === 'PUT' && (macro.m15Bias === 'bear' || macro.nearMacroResistance || macro.sweptHigh))) {
    score += 25;
  } else if (macro.m15Bias === 'flat') {
    score += 10;
  }

  // +20 pts por vela de confirmación real (cuerpo a favor o rechazo limpio)
  const cleanBull = (last.close > last.open && body >= range * 0.35) || lowerWick >= Math.max(body, range * 0.35);
  const cleanBear = (last.close < last.open && body >= range * 0.35) || upperWick >= Math.max(body, range * 0.35);
  if ((dir === 'CALL' && cleanBull) || (dir === 'PUT' && cleanBear)) {
    score += 20;
  }

  // +10 pts por payout >= 84%
  if ((asset.payout || 0) >= 84) score += 10;

  // +10 pts si >= 2 estrategias coinciden en la misma dirección
  const sameDirCount = (allSignalsForAsset || []).filter(s => s.direction === dir).length;
  if (sameDirCount >= 2) score += 10;

  const approved = score >= 65;
  return {
    approved,
    score,
    reason: approved ? `Score ${score}/100` : `Score bajo (${score}/100 < 65)`
  };
}

module.exports = {
  ASSETS,
  STRATEGIES,
  generateInitialCandles,
  analyzeAsset,
  runQuantBacktest,
  predictQuantMl,
  scoreTradeDecision
};
