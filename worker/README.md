# Worker de IQ Option para FutureTrade

Este worker conecta tu cuenta de IQ Option (**Demo / PRACTICE** y **Real**) con **FutureTrade** para:
- Leer saldo en vivo y cambiar dinámicamente entre **Demo** y **Real** desde la pestaña **Bot → CUENTA**.
- Enviar velas reales de IQ Option al escáner de FutureTrade.
- Ejecutar órdenes reales cuando el bot dispare una señal válida y reportar el resultado al instante.

## Instalación y uso

1. Instala Python 3.10+ y las dependencias:
   ```bash
   cd worker
   pip install -r requirements.txt
   ```
2. Crea tu archivo `.env` a partir de `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Completa `IQ_EMAIL`, `IQ_PASSWORD` y `FUTURETRADE_URL` (por ejemplo `http://localhost:3100/futuretrade` o `https://futura.com.ve/futuretrade`).
3. En la pestaña **Cuenta** de FutureTrade, selecciona **`IQ Option (Worker)`** y guarda.
4. Ejecuta el worker:
   ```bash
   python iq_worker.py
   ```
