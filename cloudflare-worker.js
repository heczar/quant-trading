// Cloudflare Worker para enrutar https://futura.com.ve/futuretrade* hacia tu servidor de FutureTrade
// Ruta en Cloudflare: futura.com.ve/futuretrade*

const ORIGIN_HOST = "https://tu-servidor-futuretrade.ejemplo.com"; // O URL de tu Cloudflare Tunnel

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const targetUrl = new URL(url.pathname + url.search, ORIGIN_HOST);

    const headers = new Headers(request.headers);
    headers.set("X-Forwarded-Host", url.host);
    headers.set("X-Forwarded-Proto", "https");

    const proxyRequest = new Request(targetUrl.toString(), {
      method: request.method,
      headers,
      body: request.method !== "GET" && request.method !== "HEAD" ? request.body : undefined,
      redirect: "manual"
    });

    return fetch(proxyRequest);
  }
};
