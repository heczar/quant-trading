import os
import sys
import time
import logging
import requests
from dotenv import load_dotenv
from iqoptionapi.stable_api import IQ_Option
from iqoptionapi import constants as iq_constants

# Evitar que hacer clic en la ventana de Windows congele el worker en modo "Seleccionar"
if sys.platform == "win32":
    try:
        import ctypes
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetStdHandle(-10)
        mode = ctypes.c_uint()
        if kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            kernel32.SetConsoleMode(handle, mode.value & ~0x0040)
    except Exception:
        pass

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s"
)

FUTURETRADE_URL = os.getenv("FUTURETRADE_URL", "http://localhost:3100/futuretrade").rstrip("/")
WORKER_TOKEN = os.getenv("WORKER_TOKEN", "ft_worker_secret_local")
IQ_EMAIL = os.getenv("IQ_EMAIL", "")
IQ_PASSWORD = os.getenv("IQ_PASSWORD", "")
IQ_DEFAULT_MODE = os.getenv("IQ_DEFAULT_MODE", "PRACTICE").upper()
SYNC_ASSETS_ENV = [a.strip() for a in os.getenv("SYNC_ASSETS", "").split(",") if a.strip()]

HEADERS = {
    "Content-Type": "application/json",
    "x-worker-token": WORKER_TOKEN
}


def connect_iq():
    if not IQ_EMAIL or not IQ_PASSWORD:
        raise RuntimeError("Falta IQ_EMAIL o IQ_PASSWORD en el archivo .env")

    iq = IQ_Option(IQ_EMAIL, IQ_PASSWORD)
    check, reason = iq.connect()
    if not check:
        raise RuntimeError(f"No se pudo conectar a IQ Option: {reason}")

    iq.change_balance(IQ_DEFAULT_MODE)
    logging.info("Conectado a IQ Option en modo %s | Saldo: %s", IQ_DEFAULT_MODE, iq.get_balance())
    return iq


QUALITY_BASE_WHITELIST = {
    "EURUSD", "GBPUSD", "USDJPY", "EURJPY", "GBPJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD",
    "EURGBP", "EURAUD", "EURCAD", "EURCHF", "GBPAUD", "GBPCAD", "GBPCHF", "GBPNZD",
    "AUDCAD", "AUDCHF", "AUDJPY", "AUDNZD", "CADCHF", "CADJPY", "CHFJPY", "NZDCAD", "NZDJPY",
    "USSPX500:N", "US30:N", "USNDAQ100:N", "US2000:N", "GERMANY30:N", "UK100:N", "FRANCE40:N", "JAPAN225:N",
    "XAUUSD", "XAGUSD", "XAU/XAG",
    "BTCUSD", "ETHUSD", "LTCUSD", "SOLUSD", "XRPUSD", "ADAUSD", "DOTUSD"
}


def is_quality_asset(sym):
    if not sym:
        return False
    s = sym.upper()
    clean = s.removesuffix("-OTC").removesuffix("-OP").removesuffix(" OTC").strip()
    return clean in QUALITY_BASE_WHITELIST or s in QUALITY_BASE_WHITELIST


def get_open_iq_assets(iq):
    """Detecta instantáneamente los activos líquidos principales abiertos en IQ Option (sin exóticos ni basura)."""
    open_list = []
    seen = set()
    try:
        init_data = iq.get_all_init()
        result = (init_data or {}).get("result", {})
        now_ts = time.time()
        for opt_type in ("turbo",):
            actives = result.get(opt_type, {}).get("actives", {})
            if not isinstance(actives, dict):
                continue
            for _id, info in actives.items():
                if not isinstance(info, dict):
                    continue
                schedule = info.get("schedule", [])
                in_schedule = True if not schedule else any(
                    isinstance(s, (list, tuple)) and len(s) >= 2 and s[0] <= now_ts <= s[1]
                    for s in schedule
                )
                if info.get("enabled") and not info.get("is_suspended") and in_schedule:
                    name = info.get("name", "")
                    sym = name.split(".")[-1] if "." in name else name
                    if not sym or sym in seen or not is_quality_asset(sym):
                        continue
                    commission = info.get("option", {}).get("profit", {}).get("commission", 17)
                    payout = int(round(100 - float(commission)))
                    try:
                        iq_constants.ACTIVES[sym] = int(_id)
                    except Exception:
                        pass
                    if payout >= 75:
                        seen.add(sym)
                        open_list.append((sym, payout))
    except Exception as exc:
        logging.warning("No se pudo listar activos abiertos: %s", exc)

    if not open_list:
        fallback = SYNC_ASSETS_ENV or ["EURUSD-OTC", "GBPUSD-OTC", "USDJPY-OTC", "EURJPY-OTC", "AUDCAD-OTC", "EURUSD", "GBPUSD", "USDJPY"]
        return [(s, 83) for s in fallback]

    open_list.sort(key=lambda x: x[1], reverse=True)
    return open_list[:80]


synced_assets = set()


def sync_candles(iq, assets_with_payout):
    now_s = time.time()
    for sym, payout in assets_with_payout:
        try:
            count = 15 if sym in synced_assets else 300
            raw = iq.get_candles(sym, 60, count, now_s)
            if not raw:
                continue
            closed = [c for c in raw if int(c.get("to", 0)) <= now_s]
            if not closed:
                closed = raw[:-1] if len(raw) > 1 else raw
            if len(closed) >= 30:
                synced_assets.add(sym)
            candles = [
                {
                    "time": int(c["from"]) * 1000,
                    "open": float(c["open"]),
                    "high": float(c["max"]),
                    "low": float(c["min"]),
                    "close": float(c["close"])
                }
                for c in closed
            ]
            requests.post(
                f"{FUTURETRADE_URL}/api/worker/candles",
                headers=HEADERS,
                json={"symbol": sym, "payout": payout, "candles": candles},
                timeout=8
            )
        except Exception as exc:
            logging.warning("Error sincronizando velas de %s: %s", sym, exc)


suspended_until = {}


def execute_order(iq, order, current_mode):
    asset = order["asset"]
    if suspended_until.get(asset, 0) > time.time():
        return
    direction = order["direction"].lower()
    amount = float(order["amount"])
    expiration = int(order.get("timeframe", 1))
    gale_enabled = bool(order.get("galeEnabled", False))
    gale_count = int(order.get("galeCount", 2))
    gale_mult = float(order.get("galeMultiplier", 2.2))

    max_attempts = 1 + (gale_count if gale_enabled else 0)
    stake = amount

    for step in range(max_attempts):
        logging.info("Enviando orden IQ [%s] %s %s %.2f USD (Gale %d)", current_mode, asset, direction.upper(), stake, step)
        try:
            requests.post(
                f"{FUTURETRADE_URL}/api/worker/event",
                headers=HEADERS,
                json={"message": f"IQ [{current_mode}]: {asset} {direction.upper()} {stake:.2f} USD"},
                timeout=3
            )
        except Exception:
            pass
        ok, order_id = iq.buy(stake, asset, direction, expiration)
        if not ok:
            msg = str(order_id)
            logging.error("IQ Option rechazó la orden en %s: %s", asset, msg)
            if "suspended" in msg.lower() or "not available" in msg.lower():
                suspended_until[asset] = time.time() + 600
                logging.warning("Activo %s pausado 10 min por suspensión en IQ Option.", asset)
                try:
                    requests.post(
                        f"{FUTURETRADE_URL}/api/worker/event",
                        headers=HEADERS,
                        json={"message": f"{asset} pausado 10 min (no disponible ahora en IQ)"},
                        timeout=3
                    )
                except Exception:
                    pass
            return

        result_status, pnl = iq.check_win_v4(order_id)
        is_win = pnl > 0
        outcome = "win" if is_win else ("tie" if pnl == 0 else "loss")
        balance = float(iq.get_balance())

        requests.post(
            f"{FUTURETRADE_URL}/api/worker/trade-result",
            headers=HEADERS,
            json={
                "asset": asset,
                "strategy": order.get("strategy", "QUANT Bot"),
                "direction": order["direction"],
                "amount": round(stake, 2),
                "payout": order.get("payout", 83),
                "galeStep": step,
                "accountMode": "real" if current_mode == "REAL" else "demo",
                "result": outcome,
                "pnl": round(float(pnl), 2),
                "balance": balance
            },
            timeout=5
        )

        if is_win or pnl == 0:
            break
        stake = round(stake * gale_mult, 2)


def main():
    iq = connect_iq()
    current_mode = IQ_DEFAULT_MODE
    last_candle_sync = 0
    last_assets_refresh = time.time()
    open_assets = [a for a in get_open_iq_assets(iq) if suspended_until.get(a[0], 0) <= time.time()]
    logging.info("Activos abiertos detectados en IQ Option (%d): %s", len(open_assets), [a[0] for a in open_assets])

    while True:
        try:
            if not iq.check_connect():
                logging.warning("Sesión perdida, reconectando...")
                iq = connect_iq()

            active_open = [a for a in open_assets if suspended_until.get(a[0], 0) <= time.time()]
            balance = float(iq.get_balance())
            resp = requests.post(
                f"{FUTURETRADE_URL}/api/worker/heartbeat",
                headers=HEADERS,
                json={
                    "balance": balance,
                    "mode": current_mode,
                    "email": IQ_EMAIL,
                    "openAssets": [a[0] for a in active_open]
                },
                timeout=15
            )
            data = resp.json()

            desired_mode = "REAL" if data.get("botConfig", {}).get("accountMode") == "real" else "PRACTICE"
            if desired_mode != current_mode:
                iq.change_balance(desired_mode)
                current_mode = desired_mode
                logging.info("Cuenta cambiada a %s | Saldo: %s", current_mode, iq.get_balance())

            if time.time() - last_assets_refresh >= 300 or not open_assets:
                fresh = get_open_iq_assets(iq)
                if fresh:
                    open_assets = [a for a in fresh if suspended_until.get(a[0], 0) <= time.time()]
                last_assets_refresh = time.time()

            if time.time() - last_candle_sync >= 25:
                active_sync = [a for a in open_assets if suspended_until.get(a[0], 0) <= time.time()]
                sync_candles(iq, active_sync)
                last_candle_sync = time.time()

            for order in data.get("pendingOrders", []):
                execute_order(iq, order, current_mode)

        except KeyboardInterrupt:
            logging.info("Worker detenido por el usuario.")
            break
        except Exception as exc:
            logging.error("Error en ciclo del worker: %s", exc)

        time.sleep(1)


if __name__ == "__main__":
    main()
