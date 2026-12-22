@echo off
title FutureTrade Cloudflare Tunnel
echo Conectando tu PC con futura.com.ve/futuretrade ...
where cloudflared >nul 2>&1 || (
  echo Instalando cloudflared...
  winget install -e --id Cloudflare.cloudflared
)
cloudflared tunnel run --token eyJhIjoiNWFjZmI1YjVjNjc3OTNlOTU2MzNlMjA0NGEzYmM4ZjYiLCJ0IjoiNjZkNzU5ZjUtNzM5My00YjY1LWI2YjEtYTcxYTQzNjJiNmExIiwicyI6InBsd1BkWS93UUFxRDFJeG5JWXpNV0puNmRva3NINnBSdTVya1hRY21MVU09In0=
pause
