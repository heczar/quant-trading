# Cómo anclar FutureTrade en `https://futura.com.ve/futuretrade` con Cloudflare

Tu aplicativo ya corre nativamente bajo la subruta `/futuretrade` (incluyendo API `/futuretrade/api/*`, WebSocket `/futuretrade/ws` y PWA `manifest.webmanifest`).

## Opción recomendada: Cloudflare Tunnel + Cloudflare Worker

1. **Ejecuta FutureTrade en tu VPS o servidor** (por ejemplo en el puerto `3100`):
   ```bash
   PORT=3100 BASE_PATH=/futuretrade node server.js
   ```
   *(Recomendado usar `pm2 start server.js --name futuretrade` para mantenerlo activo 24/7).*

2. **Expón el puerto con Cloudflare Tunnel (`cloudflared`)** sin abrir puertos en tu firewall, apuntando por ejemplo a un subdominio técnico interno como `ft-origin.futura.com.ve` -> `http://localhost:3100`.

3. **Crea el Worker en Cloudflare** usando el archivo [`cloudflare-worker.js`](./cloudflare-worker.js) y reemplaza `ORIGIN_HOST` por `https://ft-origin.futura.com.ve`.

4. **Asigna la ruta en Cloudflare Workers Routes**:
   - **Route:** `futura.com.ve/futuretrade*`
   - **Worker:** `futuretrade-proxy`

Con eso, `https://futura.com.ve` sigue intacto y `https://futura.com.ve/futuretrade` abre tu aplicativo con HTTPS y WebSockets funcionando al instante.
