(() => {
  const BASE = '/futuretrade';
  let appState = null;
  let activeTab = 'senales';
  let analyzeMarket = 'normal';
  let analyzeSymbol = 'EURUSD';
  let rankingPeriod = 'this';
  let scannerSweepX = 0.25;

  const CHECKLIST_ITEMS = [
    '¿Estoy en una zona clara? (soporte, resistencia o banda de Bollinger)',
    '¿El patrón aparece después del movimiento que necesita?',
    '¿La vela del patrón ya cerró?',
    '¿El RSI acompaña? (sobreventa para CALL, sobrecompra para PUT)',
    '¿Hay confirmación, o es un patrón que la necesita?',
    '¿El monto respeta mi gestión (1–2 % de la cuenta)?',
    '¿Estoy tranquilo? Si vengo de dos pérdidas seguidas, hoy no entro más.'
  ];

  const PLAN_STRATEGIES = [
    'Bollinger + RSI',
    'Soportes y resistencias',
    'Tercer toque',
    'Confluencia BB+RSI en zona',
    'Cruce de EMAs (9/21)',
    'MHI',
    'Análisis propio (manual)'
  ];

  function fmtMoney(n) {
    const val = Number(n || 0);
    return val.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' USD';
  }

  function showToast(msg) {
    const el = document.getElementById('ftToast');
    el.textContent = msg;
    el.classList.remove('hidden');
    setTimeout(() => el.classList.add('hidden'), 2600);
  }

  async function api(path, method = 'GET', body = null) {
    const opts = { method, headers: { 'Content-Type': 'application/json' } };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(`${BASE}${path}`, opts);
    return res.json();
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll('.ft-tab').forEach(s => s.classList.toggle('active', s.id === `tab-${tab}`));
    document.querySelectorAll('.ft-nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    renderCharts();
  }

  // Gráfico de velas + Bandas de Bollinger en Canvas
  function drawCandles(canvasId, candles, analysis, withBeam = false) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !candles || candles.length === 0) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const view = candles.slice(-38);
    const highs = view.map(c => c.high);
    const lows = view.map(c => c.low);
    const maxP = Math.max(...highs);
    const minP = Math.min(...lows);
    const pad = (maxP - minP) * 0.18 || 0.001;
    const topP = maxP + pad;
    const botP = minP - pad;
    const yOf = p => h - ((p - botP) / (topP - botP)) * (h - 24) - 12;

    // Grid sutil
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = (h / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const step = (w - 76) / view.length;
    const candleW = Math.max(4, step * 0.56);

    // Bandas de Bollinger simuladas sobre la serie visible
    const closes = view.map(c => c.close);
    const upperPts = [];
    const lowerPts = [];
    for (let i = 0; i < closes.length; i++) {
      const slice = closes.slice(Math.max(0, i - 14), i + 1);
      const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
      const std = Math.sqrt(slice.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / slice.length);
      const x = 14 + i * step + step / 2;
      upperPts.push({ x, y: yOf(mean + 2 * std) });
      lowerPts.push({ x, y: yOf(mean - 2 * std) });
    }

    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(139, 92, 246, 0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    upperPts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
    ctx.stroke();

    ctx.strokeStyle = 'rgba(6, 182, 212, 0.5)';
    ctx.beginPath();
    lowerPts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
    ctx.stroke();
    ctx.restore();

    // Velas
    view.forEach((c, idx) => {
      const x = 14 + idx * step + step / 2;
      const isUp = c.close >= c.open;
      const color = isUp ? '#10b981' : '#f43f5e';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.3;

      ctx.beginPath();
      ctx.moveTo(x, yOf(c.high));
      ctx.lineTo(x, yOf(c.low));
      ctx.stroke();

      const yOpen = yOf(c.open);
      const yClose = yOf(c.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(2.5, Math.abs(yClose - yOpen));
      ctx.fillRect(x - candleW / 2, bodyTop, candleW, bodyH);
    });

    // Línea precio actual
    const last = view[view.length - 1];
    const lastY = yOf(last.close);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.6)';
    ctx.beginPath();
    ctx.moveTo(0, lastY);
    ctx.lineTo(w - 64, lastY);
    ctx.stroke();
    ctx.restore();

    // Etiqueta precio
    const dec = analysis?.decimals ?? 3;
    ctx.fillStyle = '#06b6d4';
    ctx.fillRect(w - 64, lastY - 10, 60, 20);
    ctx.fillStyle = '#050505';
    ctx.font = '700 11px JetBrains Mono, monospace';
    ctx.fillText(last.close.toFixed(dec), w - 60, lastY + 4);

    // Barra escáner Futura
    if (withBeam) {
      const bx = 20 + scannerSweepX * (w - 96);
      const grad = ctx.createLinearGradient(bx - 24, 0, bx + 24, 0);
      grad.addColorStop(0, 'rgba(139, 92, 246, 0)');
      grad.addColorStop(0.5, 'rgba(6, 182, 212, 0.28)');
      grad.addColorStop(1, 'rgba(139, 92, 246, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(bx - 24, 0, 48, h);

      ctx.strokeStyle = '#8b5cf6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx, h);
      ctx.stroke();
    }
  }

  function renderCharts() {
    if (!appState) return;
    if (activeTab === 'senales') {
      const sym = document.getElementById('scannerCurrentAsset').textContent || 'EURUSD';
      drawCandles('scannerChart', appState.candles[sym] || appState.candles['EURUSD'], appState.analysis[sym], true);
    }
    if (activeTab === 'analizar') {
      drawCandles('analyzeChart', appState.candles[analyzeSymbol], appState.analysis[analyzeSymbol], false);
    }
  }

  function updateHeroButtons() {
    const running = appState.botConfig.isRunning;
    const modeLabel = appState.botConfig.accountMode === 'real' ? 'Cuenta Real' : 'Cuenta Demo';
    const sub = `${modeLabel} · ${appState.botConfig.timeframe}`;

    [
      ['btnToggleBotMain', 'heroPlayIcon', 'heroBotTitle', 'heroBotSub'],
      ['btnToggleBotAnalyze', 'analyzePlayIcon', 'analyzeBotTitle', 'analyzeBotSub'],
      ['btnToggleBotControl', 'controlPlayIcon', 'controlBotTitle', 'controlBotSub']
    ].forEach(([btnId, icoId, titleId, subId]) => {
      const btn = document.getElementById(btnId);
      btn.classList.toggle('running', running);
      document.getElementById(icoId).textContent = running ? '■' : '▶';
      document.getElementById(titleId).textContent = running ? 'Bot operando (Detener)' : 'Encender bot';
      document.getElementById(subId).textContent = sub;
    });

    document.getElementById('scannerTitle').textContent = running ? 'BOT OPERANDO Y ESCANEANDO' : 'BOT ESCANEANDO';
  }

  function renderSignalsTab() {
    const { sessionStats, botConfig, recentSignals, assets } = appState;
    const pnlEl = document.getElementById('kpiSessionPnl');
    pnlEl.textContent = sessionStats.tradesCount ? `${sessionStats.pnl >= 0 ? '+' : ''}${fmtMoney(sessionStats.pnl)}` : '—';
    pnlEl.className = `ft-kpi-value ${sessionStats.pnl > 0 ? 'ft-text-win' : sessionStats.pnl < 0 ? 'ft-text-loss' : ''}`;

    const grEl = document.getElementById('kpiSessionGrowth');
    grEl.textContent = sessionStats.tradesCount ? `${sessionStats.growthPct >= 0 ? '+' : ''}${sessionStats.growthPct}%` : '—';

    document.getElementById('scannerMeta').textContent = `${assets.length} activos · ${botConfig.timeframe.toUpperCase()}`;
    document.getElementById('signalsSubMeta').textContent = `${botConfig.accountMode === 'real' ? 'Real' : 'Demo'} · ${botConfig.timeframe.toUpperCase()}`;
    document.getElementById('toggleAutoScanner').checked = botConfig.autoScanner;

    const grid = document.getElementById('signalsGrid');
    grid.innerHTML = recentSignals.map(s => `
      <div class="ft-signal-card">
        <div>
          <div class="ft-signal-asset">${s.symbol} <span class="ft-badge-type">BINARIA</span></div>
          <p class="ft-muted">${s.strategyName}</p>
          <p class="ft-muted">Payout <strong>${s.payout}%</strong></p>
        </div>
        <div style="text-align:right">
          <div class="ft-signal-dir ${s.direction}">${s.direction === 'CALL' ? '▲ CALL' : '▼ PUT'}</div>
          <p class="ft-muted" style="margin-top:6px">${botConfig.isRunning ? 'En monitoreo' : 'Bot apagado'}</p>
        </div>
      </div>
    `).join('');
  }

  function renderAnalyzeTab() {
    const filtered = appState.assets.filter(a => a.market === analyzeMarket);
    if (!filtered.some(a => a.symbol === analyzeSymbol)) {
      analyzeSymbol = filtered[0]?.symbol || 'EURUSD';
    }

    const pills = document.getElementById('analyzeAssetPills');
    pills.innerHTML = filtered.map(a => `
      <button type="button" class="ft-chip-btn ${a.symbol === analyzeSymbol ? 'active' : ''}" data-sym="${a.symbol}">
        ${a.symbol}
      </button>
    `).join('');
    pills.querySelectorAll('button').forEach(b => {
      b.onclick = () => {
        analyzeSymbol = b.dataset.sym;
        renderAnalyzeTab();
        renderCharts();
      };
    });

    const info = appState.analysis[analyzeSymbol];
    if (!info) return;
    document.getElementById('analyzeSelectedSymbol').textContent = info.symbol;
    document.getElementById('analyzeSelectedPrice').textContent = `${info.price.toFixed(info.decimals)} · Payout ${info.payout}%`;
    document.getElementById('anTrend').textContent = `${info.trend} · ${info.regime || 'Lateral'}`;
    document.getElementById('anBollinger').textContent = info.bbStatus;
    document.getElementById('anRsi').textContent = info.rsiLabel;
    document.getElementById('anZone').textContent = info.nearestZone;

    const topSig = info.signals[0];
    document.getElementById('anReadingTitle').textContent = topSig ? `${topSig.direction} · ${topSig.strategyName}` : 'Sin señal';
    document.getElementById('anReadingDesc').textContent = topSig
      ? 'Condiciones técnicas alineadas al cierre de la última vela.'
      : 'El bot espera que se forme un patrón en este activo.';
    const badge = document.getElementById('anReadingBadge');
    badge.textContent = topSig ? (topSig.direction === 'CALL' ? '▲ CALL' : '▼ PUT') : 'Sin señal ahora';
    badge.className = `ft-reading-badge ${topSig ? (topSig.direction === 'CALL' ? 'ft-text-win' : 'ft-text-loss') : ''}`;
  }

  function updateGaleWarning() {
    const stake = Number(document.getElementById('cfgStakeValue').value || 20);
    const gales = Number(appState.botConfig.galeCount || 2);
    const mult = Number(appState.botConfig.galeMultiplier || 2.2);
    const stop = Number(document.getElementById('cfgDailyStopLoss').value || 60);
    let total = stake;
    let cur = stake;
    for (let i = 0; i < gales; i++) {
      cur = cur * mult;
      total += cur;
    }
    const el = document.getElementById('galeRiskWarning');
    const over = total > stop;
    el.className = `ft-gale-warning ${over ? 'danger' : ''}`;
    el.innerHTML = `Con monto <strong>${fmtMoney(stake)}</strong>, si se pierden la entrada y los ${gales} gales, la secuencia completa pierde <strong>${fmtMoney(total)}</strong>.${over ? ' ⚠️ Supera tu Stop diario configurado.' : ''}`;
  }

  function renderBotTab() {
    const { sessionStats, botConfig, trades, backtest, strategies, user, quantReport } = appState;
    document.getElementById('botSessionBalanceMeta').textContent = `en cuenta ${botConfig.accountMode === 'real' ? 'Real' : 'Demo'} de ${fmtMoney(botConfig.accountMode === 'real' ? user.realBalance : user.demoBalance)}`;
    const pnlEl = document.getElementById('botKpiPnl');
    pnlEl.textContent = sessionStats.tradesCount ? `${sessionStats.pnl >= 0 ? '+' : ''}${fmtMoney(sessionStats.pnl)}` : '—';
    pnlEl.className = `ft-kpi-value ${sessionStats.pnl > 0 ? 'ft-text-win' : sessionStats.pnl < 0 ? 'ft-text-loss' : ''}`;
    document.getElementById('botKpiWins').textContent = `${sessionStats.wins} de ${sessionStats.tradesCount}`;
    document.getElementById('botKpiToday').textContent = `${sessionStats.tradesCount} de ${botConfig.maxTradesDay}`;

    // Auto-Quant Matrix
    document.getElementById('cfgAutoQuant').checked = botConfig.autoQuant !== false;
    if (quantReport) {
      document.getElementById('quantSummaryLabel').textContent = `${quantReport.topPairs.length} pares calificados · Kelly óptimo: ${quantReport.kellyPct}% del capital`;
      const qBody = document.getElementById('quantMatrixTable');
      qBody.innerHTML = quantReport.matrix.slice(0, 8).map(m => `
        <tr>
          <td><strong>${m.symbol}</strong><br><span class="ft-muted">${m.strategyName}</span></td>
          <td><span class="ft-badge-type">${m.regime}</span></td>
          <td class="mono ${m.winRate >= 56 ? 'ft-text-win' : 'ft-text-loss'}"><strong>${m.winRate}%</strong> (${m.wins}/${m.trades})</td>
          <td class="mono ${m.expectancy > 0 ? 'ft-text-win' : 'ft-text-loss'}">${m.expectancy >= 0 ? '+' : ''}${m.expectancy}</td>
          <td><span class="ft-badge-type" style="${m.qualified ? 'color:#34d399;border:1px solid rgba(16,185,129,0.4)' : ''}">${m.qualified ? 'Activo Quant' : 'Descartado'}</span></td>
        </tr>
      `).join('');
    }

    const tbody = document.getElementById('botTradesTable');
    tbody.innerHTML = trades.length
      ? trades.slice(0, 15).map(t => {
          const d = new Date(t.time);
          const hhmm = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          return `
            <tr>
              <td class="mono">${hhmm}</td>
              <td><strong>${t.asset}</strong><br><span class="ft-muted">${t.strategy}</span></td>
              <td class="${t.direction === 'CALL' ? 'ft-text-win' : 'ft-text-loss'}"><strong>${t.direction}</strong></td>
              <td class="mono">${fmtMoney(t.amount)}</td>
              <td class="mono ${t.pnl >= 0 ? 'ft-text-win' : 'ft-text-loss'}"><strong>${t.pnl >= 0 ? '+' : ''}${fmtMoney(t.pnl)}</strong></td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="5" class="ft-muted" style="text-align:center;padding:18px">Todavía no hay entradas hoy.</td></tr>`;

    // Backtest
    document.getElementById('btOps').textContent = backtest.operations;
    document.getElementById('btWinLoss').textContent = `${backtest.wins} / ${backtest.losses}`;
    const btPnl = document.getElementById('btPnl');
    btPnl.textContent = `${backtest.pnl >= 0 ? '+' : ''}${fmtMoney(backtest.pnl)}`;
    btPnl.className = `ft-kpi-value ${backtest.pnl >= 0 ? 'ft-text-win' : 'ft-text-loss'}`;
    document.getElementById('btBalance').textContent = fmtMoney(backtest.finalBalance);
    document.getElementById('btReason').textContent = backtest.stoppedReason || '';

    // Controles
    document.querySelectorAll('#cfgAccountMode button').forEach(b => b.classList.toggle('active', b.dataset.val === botConfig.accountMode));
    document.getElementById('cfgAccountBalance').textContent = `Saldo: ${fmtMoney(botConfig.accountMode === 'real' ? user.realBalance : user.demoBalance)}`;
    document.querySelectorAll('#cfgSignalSource button').forEach(b => b.classList.toggle('active', b.dataset.val === botConfig.signalSource));
    document.querySelectorAll('#cfgTimeframe button').forEach(b => b.classList.toggle('active', b.dataset.val === botConfig.timeframe));
    document.querySelectorAll('#cfgMarketFilter button').forEach(b => b.classList.toggle('active', b.dataset.val === botConfig.marketFilter));
    document.querySelectorAll('#cfgGaleCount button').forEach(b => b.classList.toggle('active', Number(b.dataset.val) === botConfig.galeCount));
    document.querySelectorAll('#cfgGaleMultiplier button').forEach(b => b.classList.toggle('active', Number(b.dataset.val) === botConfig.galeMultiplier));
    document.querySelectorAll('#cfgStakeMode button').forEach(b => b.classList.toggle('active', b.dataset.val === botConfig.stakeMode));

    document.getElementById('cfgGaleEnabled').checked = botConfig.galeEnabled;
    document.getElementById('cfgSmartGale').checked = botConfig.smartGale;
    document.getElementById('cfgCyclesEnabled').checked = botConfig.cyclesEnabled;
    document.getElementById('cfgStakeValue').value = botConfig.stakeValue;
    document.getElementById('cfgMaxTradesDay').value = botConfig.maxTradesDay;
    document.getElementById('cfgMaxConcurrent').value = botConfig.maxConcurrent;
    document.getElementById('cfgDailyStopLoss').value = botConfig.dailyStopLoss;
    document.getElementById('cfgDailyTakeProfit').value = botConfig.dailyTakeProfit;

    // Lista de estrategias
    const list = document.getElementById('cfgStrategiesList');
    list.innerHTML = strategies.map(s => `
      <div class="ft-strat-row">
        <strong>${s.name}</strong>
        <label class="ft-switch">
          <input type="checkbox" data-strat="${s.id}" ${botConfig.enabledStrategies.includes(s.id) ? 'checked' : ''} />
          <span class="ft-slider"></span>
        </label>
      </div>
    `).join('');
    list.querySelectorAll('input').forEach(inp => {
      inp.onchange = async () => {
        const id = inp.dataset.strat;
        const set = new Set(appState.botConfig.enabledStrategies);
        if (inp.checked) set.add(id);
        else set.delete(id);
        const res = await api('/api/bot/config', 'POST', { enabledStrategies: Array.from(set) });
        appState.botConfig = res.botConfig;
        appState.backtest = res.backtest;
        renderBotTab();
        renderSocialTab();
      };
    });

    updateGaleWarning();
  }

  function renderPlanTab() {
    const { plan, user, sessionStats, trades } = appState;
    const bal = plan.accountMode === 'real' ? user.realBalance : user.demoBalance;
    document.getElementById('planBalanceDisplay').textContent = fmtMoney(bal);

    const stopUsd = (plan.capital * plan.stopPct) / 100;
    const metaUsd = (plan.capital * plan.targetPct) / 100;

    const pnlEl = document.getElementById('planKpiPnl');
    pnlEl.textContent = `${sessionStats.pnl >= 0 ? '+' : ''}${fmtMoney(sessionStats.pnl)}`;
    pnlEl.className = `ft-kpi-value ${sessionStats.pnl > 0 ? 'ft-text-win' : sessionStats.pnl < 0 ? 'ft-text-loss' : ''}`;
    document.getElementById('planKpiStopMeta').textContent = `stop -${stopUsd.toFixed(2)} · meta +${metaUsd.toFixed(2)}`;
    document.getElementById('planKpiOps').textContent = `${sessionStats.tradesCount} / ${plan.maxTradesDay}`;
    document.getElementById('planKpiWinLoss').textContent = `${sessionStats.wins} G · ${sessionStats.losses} P`;
    document.getElementById('planKpiLosses').textContent = `${sessionStats.consecutiveLosses} / ${plan.maxConsecutiveLosses}`;

    // Semáforo
    const ratio = stopUsd > 0 ? Math.min(96, Math.max(4, ((-sessionStats.pnl) / stopUsd) * 100)) : 4;
    document.getElementById('planMeterPointer').style.left = `${sessionStats.pnl >= 0 ? 4 : ratio}%`;
    const statusTitle = document.getElementById('planStatusTitle');
    if (sessionStats.consecutiveLosses >= plan.maxConsecutiveLosses || sessionStats.pnl <= -stopUsd) {
      statusTitle.textContent = 'Límite alcanzado: cerrá sesión por hoy';
      statusTitle.className = 'ft-text-loss';
    } else if (sessionStats.pnl >= metaUsd) {
      statusTitle.textContent = '¡Meta del día cumplida!';
      statusTitle.className = 'ft-text-win';
    } else {
      statusTitle.textContent = sessionStats.tradesCount === 0 ? 'Día limpio: arrancás de cero' : 'Sesión en curso bajo control';
      statusTitle.className = 'ft-text-win';
    }

    document.querySelectorAll('#planAccountMode button').forEach(b => b.classList.toggle('active', b.dataset.val === plan.accountMode));
    document.getElementById('planCapital').value = plan.capital;
    document.getElementById('planRiskPct').value = plan.riskPct;
    document.getElementById('planStopPct').value = plan.stopPct;
    document.getElementById('planTargetPct').value = plan.targetPct;
    document.getElementById('planMaxTrades').value = plan.maxTradesDay;
    document.getElementById('planMaxLosses').value = plan.maxConsecutiveLosses;
    document.getElementById('planSchedule').value = plan.schedule;
    document.getElementById('planPersonalRules').value = plan.personalRules;

    const chips = document.getElementById('planStrategyChips');
    chips.innerHTML = PLAN_STRATEGIES.map(s => `
      <button type="button" class="ft-chip-btn ${plan.strategies.includes(s) ? 'active' : ''}" data-pstrat="${s}">${s}</button>
    `).join('');
    chips.querySelectorAll('button').forEach(b => {
      b.onclick = () => {
        const name = b.dataset.pstrat;
        const set = new Set(appState.plan.strategies);
        if (set.has(name)) set.delete(name);
        else set.add(name);
        appState.plan.strategies = Array.from(set);
        renderPlanTab();
      };
    });

    // Checklist
    const checkedCount = (plan.checklist || []).filter(Boolean).length;
    document.getElementById('checklistCounter').textContent = `${checkedCount}/7`;
    const cl = document.getElementById('planChecklist');
    cl.innerHTML = CHECKLIST_ITEMS.map((txt, idx) => `
      <label class="ft-check-item">
        <input type="checkbox" data-cl="${idx}" ${plan.checklist?.[idx] ? 'checked' : ''} />
        <span>${txt}</span>
      </label>
    `).join('');
    cl.querySelectorAll('input').forEach(inp => {
      inp.onchange = async () => {
        const idx = Number(inp.dataset.cl);
        const next = [...(appState.plan.checklist || Array(7).fill(false))];
        next[idx] = inp.checked;
        appState.plan.checklist = next;
        await api('/api/plan', 'POST', { checklist: next });
        renderPlanTab();
      };
    });

    // Registro hoy
    const todayLog = document.getElementById('planTodayLog');
    todayLog.innerHTML = trades.length
      ? `<table class="ft-table"><thead><tr><th>Activo</th><th>Estrategia</th><th>Dir.</th><th>Monto</th><th>PnL</th></tr></thead><tbody>${
          trades.slice(0, 10).map(t => `
            <tr>
              <td><strong>${t.asset}</strong></td>
              <td class="ft-muted">${t.strategy}</td>
              <td class="${t.direction === 'CALL' ? 'ft-text-win' : 'ft-text-loss'}">${t.direction}</td>
              <td class="mono">${fmtMoney(t.amount)}</td>
              <td class="mono ${t.pnl >= 0 ? 'ft-text-win' : 'ft-text-loss'}">${t.pnl >= 0 ? '+' : ''}${fmtMoney(t.pnl)}</td>
            </tr>
          `).join('')
        }</tbody></table>`
      : `<div style="padding:16px;text-align:center" class="ft-muted">Hoy todavía no operaste en ${plan.accountMode === 'real' ? 'Real' : 'Demo'}.</div>`;

    document.getElementById('planWeeklySummary').innerHTML = `
      <div class="ft-row-between">
        <span>Total operaciones registradas</span>
        <strong class="mono">${trades.length}</strong>
      </div>
      <div class="ft-row-between">
        <span>Balance neto acumulado</span>
        <strong class="mono ${sessionStats.pnl >= 0 ? 'ft-text-win' : 'ft-text-loss'}">${sessionStats.pnl >= 0 ? '+' : ''}${fmtMoney(sessionStats.pnl)}</strong>
      </div>
    `;
  }

  function renderRankingTab() {
    const list = rankingPeriod === 'this' ? appState.rankingThisWeek : appState.rankingLastWeek;
    const container = document.getElementById('rankingList');
    container.innerHTML = list.map(r => {
      const medal = r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : r.rank;
      return `
        <div class="ft-card ft-rank-card ${r.isMe ? 'me' : ''}">
          <div class="ft-rank-left">
            <span class="ft-rank-num">${medal}</span>
            <span class="ft-badge-type">${r.country}</span>
            <strong>${r.name}${r.isMe ? ' (Tú)' : ''}</strong>
          </div>
          <div class="ft-rank-vol">
            <div>${fmtMoney(r.volumeUsd)}</div>
            <span class="ft-muted">${r.ops} op.</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderSocialTab() {
    const { strategies, botConfig } = appState;
    const maxT = Math.max(...strategies.map(s => s.traders), 1);
    const list = document.getElementById('socialList');
    list.innerHTML = strategies.map((s, idx) => {
      const active = botConfig.enabledStrategies.includes(s.id);
      const pct = Math.round((s.traders / maxT) * 100);
      return `
        <div class="ft-card ft-social-card">
          <div class="ft-row-between">
            <div>
              <strong>${idx === 0 ? '🔥' : idx + 1} ${s.name}</strong>
              ${s.badge ? `<span class="ft-badge-futura" style="margin-left:6px">${s.badge}</span>` : ''}
            </div>
            <button type="button" class="ft-chip-btn ${active ? 'active' : ''}" data-soc="${s.id}">
              ${active ? 'La usás ✓' : 'Probar'}
            </button>
          </div>
          <div class="ft-progress-track">
            <div class="ft-progress-fill" style="width:${pct}%"></div>
          </div>
          <span class="ft-muted">${s.traders} traders la usan · <span class="ft-text-win">${s.activeNow} ahora</span></span>
        </div>
      `;
    }).join('') + `
      <div class="ft-card ft-social-card">
        <strong>📡 Señales programadas</strong>
        <span class="ft-muted">Operá horarios puntuales o webhooks desde TradingView en la pestaña Bot y Cuenta.</span>
      </div>
    `;

    list.querySelectorAll('button[data-soc]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.dataset.soc;
        const set = new Set(appState.botConfig.enabledStrategies);
        if (set.has(id)) set.delete(id);
        else set.add(id);
        const res = await api('/api/bot/config', 'POST', { enabledStrategies: Array.from(set) });
        appState.botConfig = res.botConfig;
        appState.backtest = res.backtest;
        renderSocialTab();
        renderBotTab();
        showToast('Estrategias actualizadas en tu bot');
      };
    });
  }

  function renderAccountTab() {
    const { user } = appState;
    document.getElementById('headerBalancePill').textContent = fmtMoney(user.demoBalance);
    document.getElementById('accUserName').textContent = user.name;
    document.getElementById('accPlanLabel').textContent = `${user.email} · ${user.planType}`;
    document.getElementById('accDemoBalance').textContent = fmtMoney(user.demoBalance);
    document.getElementById('accBrokerProvider').textContent = user.brokerProvider;
    document.getElementById('accInputName').value = user.name;
    document.getElementById('accInputCountry').value = user.country;
    document.getElementById('accInputBroker').value = user.brokerProvider;
    document.getElementById('accIqEmail').value = user.iqEmail || '';
    document.getElementById('accIqPassword').value = '';
    document.getElementById('accIqPassword').placeholder = user.hasIqCredentials ? 'Guardada cifrada (AES-256)' : '••••••••';
  }

  function renderAll() {
    if (!appState) return;
    updateHeroButtons();
    renderSignalsTab();
    renderAnalyzeTab();
    renderBotTab();
    renderPlanTab();
    renderRankingTab();
    renderSocialTab();
    renderAccountTab();
    renderCharts();
  }

  function populateManualModal() {
    document.getElementById('manAsset').innerHTML = appState.assets.map(a => `<option value="${a.symbol}">${a.symbol}</option>`).join('');
    document.getElementById('manStrategy').innerHTML = PLAN_STRATEGIES.map(s => `<option value="${s}">${s}</option>`).join('');
  }

  function wireEvents() {
    document.querySelectorAll('.ft-nav-item').forEach(btn => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });
    document.getElementById('btnQuickAccount').onclick = () => switchTab('cuenta');

    const toggleBot = async () => {
      const res = await api('/api/bot/toggle', 'POST');
      appState.botConfig.isRunning = res.isRunning;
      updateHeroButtons();
      renderSignalsTab();
      showToast(res.isRunning ? 'Bot encendido en modo monitoreo' : 'Bot detenido');
    };
    document.getElementById('btnToggleBotMain').onclick = toggleBot;
    document.getElementById('btnToggleBotAnalyze').onclick = toggleBot;
    document.getElementById('btnToggleBotControl').onclick = toggleBot;

    document.getElementById('toggleAutoScanner').onchange = async (e) => {
      const res = await api('/api/bot/config', 'POST', { autoScanner: e.target.checked });
      appState.botConfig = res.botConfig;
    };

    document.querySelectorAll('#analyzeMarketToggle button').forEach(b => {
      b.onclick = () => {
        analyzeMarket = b.dataset.market;
        document.querySelectorAll('#analyzeMarketToggle button').forEach(x => x.classList.toggle('active', x === b));
        renderAnalyzeTab();
        renderCharts();
      };
    });

    // Segmented controls in Bot config
    function bindSeg(id, key, isNum = false) {
      document.querySelectorAll(`#${id} button`).forEach(b => {
        b.onclick = async () => {
          const val = isNum ? Number(b.dataset.val) : b.dataset.val;
          if (key === 'accountMode' && val === 'real' && appState.botConfig.accountMode !== 'real') {
            const ok = window.confirm('Vas a cambiar a CUENTA REAL. Las operaciones usarán dinero real según tu configuración. ¿Confirmas?');
            if (!ok) return;
          }
          const res = await api('/api/bot/config', 'POST', { [key]: val });
          appState.botConfig = res.botConfig;
          appState.backtest = res.backtest;
          renderBotTab();
          updateHeroButtons();
        };
      });
    }
    bindSeg('cfgAccountMode', 'accountMode');
    bindSeg('cfgSignalSource', 'signalSource');
    bindSeg('cfgTimeframe', 'timeframe');
    bindSeg('cfgMarketFilter', 'marketFilter');
    bindSeg('cfgGaleCount', 'galeCount', true);
    bindSeg('cfgGaleMultiplier', 'galeMultiplier', true);
    bindSeg('cfgStakeMode', 'stakeMode');

    ['cfgStakeValue', 'cfgDailyStopLoss'].forEach(id => {
      document.getElementById(id).oninput = updateGaleWarning;
    });

    document.getElementById('cfgAutoQuant').onchange = async (e) => {
      const res = await api('/api/bot/config', 'POST', { autoQuant: e.target.checked });
      appState.botConfig = res.botConfig;
      showToast(e.target.checked ? 'Modo Automático Quant activado' : 'Modo Manual activado');
    };

    document.getElementById('btnRunQuant').onclick = async () => {
      const res = await api('/api/quant/run', 'POST');
      appState.quantReport = res.quantReport;
      renderBotTab();
      showToast('Backtest Quant recalculado con velas actuales');
    };

    document.getElementById('btnApplySniperPreset').onclick = async () => {
      const payload = {
        marketFilter: 'ambos',
        autoQuant: true,
        stakeMode: 'kelly',
        galeEnabled: false,
        smartGale: false,
        cyclesEnabled: false,
        maxTradesDay: 12,
        maxConcurrent: 2,
        dailyStopLoss: 50,
        dailyTakeProfit: 60
      };
      const res = await api('/api/bot/config', 'POST', payload);
      appState.botConfig = res.botConfig;
      appState.backtest = res.backtest;
      renderBotTab();
      showToast('Sesión Óptima aplicada: 12 ops · Stop $50 · Meta $60 · Kelly 2%');
    };

    document.getElementById('btnSaveBotConfig').onclick = async () => {
      const payload = {
        galeEnabled: document.getElementById('cfgGaleEnabled').checked,
        smartGale: document.getElementById('cfgSmartGale').checked,
        cyclesEnabled: document.getElementById('cfgCyclesEnabled').checked,
        stakeValue: Number(document.getElementById('cfgStakeValue').value),
        maxTradesDay: Number(document.getElementById('cfgMaxTradesDay').value),
        maxConcurrent: Number(document.getElementById('cfgMaxConcurrent').value),
        dailyStopLoss: Number(document.getElementById('cfgDailyStopLoss').value),
        dailyTakeProfit: Number(document.getElementById('cfgDailyTakeProfit').value)
      };
      const res = await api('/api/bot/config', 'POST', payload);
      appState.botConfig = res.botConfig;
      appState.backtest = res.backtest;
      renderBotTab();
      showToast('Configuración del bot guardada');
    };

    // Plan
    document.querySelectorAll('#planAccountMode button').forEach(b => {
      b.onclick = () => {
        appState.plan.accountMode = b.dataset.val;
        renderPlanTab();
      };
    });
    document.getElementById('btnSavePlan').onclick = async () => {
      const payload = {
        accountMode: appState.plan.accountMode,
        capital: Number(document.getElementById('planCapital').value),
        riskPct: Number(document.getElementById('planRiskPct').value),
        stopPct: Number(document.getElementById('planStopPct').value),
        targetPct: Number(document.getElementById('planTargetPct').value),
        strategies: appState.plan.strategies,
        maxTradesDay: Number(document.getElementById('planMaxTrades').value),
        maxConsecutiveLosses: Number(document.getElementById('planMaxLosses').value),
        schedule: document.getElementById('planSchedule').value,
        personalRules: document.getElementById('planPersonalRules').value
      };
      const res = await api('/api/plan', 'POST', payload);
      appState.plan = res.plan;
      renderPlanTab();
      showToast('Plan de trading guardado');
    };
    document.getElementById('btnSyncPlan').onclick = async () => {
      appState = await api('/api/state');
      renderAll();
      showToast('Día actualizado');
    };

    // Modal entrada manual
    const openModal = () => document.getElementById('manualTradeModal').classList.remove('hidden');
    const closeModal = () => document.getElementById('manualTradeModal').classList.add('hidden');
    document.getElementById('btnOpenManualModal').onclick = openModal;
    document.getElementById('btnAddManualTrade').onclick = openModal;
    document.getElementById('btnCloseManualModal').onclick = closeModal;

    document.getElementById('btnSubmitManualTrade').onclick = async () => {
      const res = await api('/api/trades/manual', 'POST', {
        asset: document.getElementById('manAsset').value,
        direction: document.getElementById('manDirection').value,
        strategy: document.getElementById('manStrategy').value,
        amount: Number(document.getElementById('manAmount').value),
        result: document.getElementById('manResult').value
      });
      appState.user = res.user;
      appState.sessionStats = res.sessionStats;
      appState.trades = res.trades;
      closeModal();
      renderAll();
      showToast('Entrada registrada en tu Plan');
    };

    // Ranking
    document.querySelectorAll('#rankingPeriodToggle button').forEach(b => {
      b.onclick = () => {
        rankingPeriod = b.dataset.period;
        document.querySelectorAll('#rankingPeriodToggle button').forEach(x => x.classList.toggle('active', x === b));
        renderRankingTab();
      };
    });

    // Cuenta
    document.getElementById('btnResetDemo').onclick = async () => {
      const res = await api('/api/account/reset-demo', 'POST');
      appState.user = res.user;
      appState.sessionStats = res.sessionStats;
      appState.trades = res.trades;
      renderAll();
      showToast('Cuenta Demo reiniciada a 1.000 USD');
    };
    document.getElementById('btnSaveAccount').onclick = async () => {
      const iqEmail = document.getElementById('accIqEmail').value.trim();
      const iqPassword = document.getElementById('accIqPassword').value;
      const res = await api('/api/account/connect', 'POST', {
        name: document.getElementById('accInputName').value,
        country: document.getElementById('accInputCountry').value.toUpperCase(),
        brokerProvider: document.getElementById('accInputBroker').value,
        iqEmail: iqEmail || undefined,
        iqPassword: iqPassword || undefined
      });
      appState.user = res.user;
      renderAll();
      showToast('Perfil y conector actualizados');
    };

    document.getElementById('btnLogout').onclick = async () => {
      await api('/api/auth/logout', 'POST');
      appState = null;
      document.getElementById('appShell').classList.add('hidden');
      document.getElementById('authGate').classList.remove('hidden');
      showToast('Sesión cerrada');
    };
  }

  let wsConnected = false;
  function connectWS() {
    if (wsConnected) return;
    wsConnected = true;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}${BASE}/ws`);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'tick' && appState) {
        if (msg.assets) appState.assets = msg.assets;
        appState.workerConnected = msg.workerConnected;
        appState.workerMode = msg.workerMode;
        appState.analysis = msg.analysis;
        appState.recentSignals = msg.recentSignals;
        document.getElementById('kpiNextCandle').textContent = `0:${String(msg.secondsLeft).padStart(2, '0')}`;
        document.getElementById('scannerCurrentAsset').textContent = msg.scanningAsset;

        const bannerTag = document.getElementById('bannerModeLabel');
        const bannerDesc = document.getElementById('bannerModeDesc');
        if (msg.workerConnected) {
          bannerTag.textContent = `IQ Option En Vivo (${msg.workerMode === 'REAL' ? 'REAL' : 'DEMO'})`;
          bannerDesc.textContent = `${(msg.assets || []).length} activos reales sincronizados · 1 fuente de verdad`;
        } else {
          bannerTag.textContent = appState.user.brokerProvider === 'IQ Option (Worker)' ? 'Esperando Worker IQ' : 'Simulador Demo';
          bannerDesc.textContent = appState.user.brokerProvider === 'IQ Option (Worker)'
            ? 'Enciende iq_worker.py para sincronizar velas reales de IQ Option'
            : 'Simulador en tiempo real · 6 estrategias activables';
        }

        if (activeTab === 'senales') renderSignalsTab();
        if (activeTab === 'analizar') renderAnalyzeTab();
        renderCharts();
      }
      if (msg.type === 'worker_event') {
        showToast(msg.message);
      }
      if (msg.type === 'bot_status' && appState && msg.userId === appState.user.id) {
        appState.botConfig.isRunning = msg.isRunning;
        updateHeroButtons();
        showToast(msg.reason || (msg.isRunning ? 'Bot activado' : 'Bot pausado'));
      }
      if (msg.type === 'trade_executed' && appState && msg.userId === appState.user.id) {
        appState.user = msg.user;
        appState.sessionStats = msg.sessionStats;
        appState.trades = msg.trades;
        renderAll();
        showToast(`Nueva operación: ${msg.trade.asset} (${msg.trade.direction})`);
      }
    };
    ws.onclose = () => { wsConnected = false; };
  }

  let scannerAnimStarted = false;
  function startScannerAnimation() {
    if (scannerAnimStarted) return;
    scannerAnimStarted = true;
    const frame = () => {
      if (appState && activeTab === 'senales') {
        scannerSweepX -= 0.0038;
        if (scannerSweepX < 0) scannerSweepX = 1;
        renderCharts();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  let eventsWired = false;
  async function enterPanel() {
    document.getElementById('authGate').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    appState = await api('/api/state');
    populateManualModal();
    if (!eventsWired) {
      wireEvents();
      eventsWired = true;
    }
    renderAll();
    connectWS();
    startScannerAnimation();
  }

  function wireAuthGate() {
    let authMode = 'login';
    const errBox = document.getElementById('authError');
    const regFields = document.getElementById('authRegisterFields');
    const submitBtn = document.getElementById('authSubmitBtn');
    const titleEl = document.getElementById('authTitle');

    document.querySelectorAll('#authModeToggle button').forEach(btn => {
      btn.onclick = () => {
        authMode = btn.dataset.auth;
        document.querySelectorAll('#authModeToggle button').forEach(x => x.classList.toggle('active', x === btn));
        regFields.classList.toggle('hidden', authMode === 'login');
        titleEl.textContent = authMode === 'login' ? 'Accede a tu panel de trading' : 'Crea tu cuenta personal';
        submitBtn.textContent = authMode === 'login' ? 'Entrar al panel' : 'Crear cuenta y entrar';
        errBox.classList.add('hidden');
      };
    });

    const params = new URLSearchParams(window.location.search);
    const oauthErr = params.get('auth_error');
    if (oauthErr) {
      errBox.textContent = oauthErr === 'google_not_configured'
        ? 'Google OAuth aún no tiene GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET configurados en el servidor.'
        : 'No se pudo completar la autorización con Google. Intenta de nuevo.';
      errBox.classList.remove('hidden');
    }

    document.getElementById('btnGoogleAuth').onclick = async () => {
      const st = await api('/api/auth/google/status');
      if (!st.enabled) {
        errBox.textContent = `Para activar Google OAuth en producción, configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET con Redirect URI: ${st.redirectUri}`;
        errBox.classList.remove('hidden');
        return;
      }
      window.location.href = `${BASE}/api/auth/google`;
    };

    document.getElementById('authForm').onsubmit = async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const email = document.getElementById('authEmail').value.trim();
      const password = document.getElementById('authPassword').value;
      const name = document.getElementById('authName').value.trim();
      const country = document.getElementById('authCountry').value.trim() || 'VE';

      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload = authMode === 'login' ? { email, password } : { email, password, name, country };
      const res = await api(endpoint, 'POST', payload);

      if (!res.ok) {
        errBox.textContent = res.error || 'No se pudo iniciar sesión.';
        errBox.classList.remove('hidden');
        return;
      }
      await enterPanel();
    };
  }

  async function init() {
    wireAuthGate();
    const me = await api('/api/auth/me');
    if (me.authenticated) {
      await enterPanel();
    } else {
      document.getElementById('authGate').classList.remove('hidden');
      document.getElementById('appShell').classList.add('hidden');
    }
  }

  init();
})();
