import os
import sys
import shutil
import zipfile
import tempfile
import urllib.request
import subprocess
import threading
import webbrowser
import tkinter as tk
from tkinter import scrolledtext

GITHUB_REPO_ZIP = "https://github.com/heczar/quant-trading/archive/refs/heads/main.zip"
PRESERVE_PATHS = {".env", "worker/.env", "QUANT.exe"}
PRESERVE_PREFIXES = ("data/", "node_modules/", "build/", "dist/", ".git/")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if getattr(sys, "frozen", False):
    BASE_DIR = os.path.dirname(sys.executable)

CREATE_NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0


class QuantLauncherApp:
    def __init__(self, root):
        self.root = root
        self.root.title("QUANT · Centro de Control Futura")
        self.root.geometry("1200x760")
        self.root.minsize(860, 560)
        self.root.configure(bg="#050505")
        self.root.resizable(True, True)
        if sys.platform == "win32":
            try:
                self.root.state("zoomed")
            except Exception:
                pass

        self.procs = {}
        self.running = False
        self.updating = False
        self.status_badges = {}
        self.log_boxes = {}

        # Header superior
        header = tk.Frame(root, bg="#0b0c12", highlightbackground="#27272a", highlightthickness=1, pady=12, padx=18)
        header.pack(fill="x", padx=14, pady=(12, 10))

        title_col = tk.Frame(header, bg="#0b0c12")
        title_col.pack(side="left", fill="y")
        tk.Label(
            title_col, text="QUANT  ·  FUTURA", font=("Segoe UI", 18, "bold"),
            fg="#ffffff", bg="#0b0c12"
        ).pack(anchor="w")
        tk.Label(
            title_col, text="Centro de Control en Tiempo Real (Servidor + Túnel Cloudflare + Worker IQ Option)",
            font=("Segoe UI", 9), fg="#94a3b8", bg="#0b0c12"
        ).pack(anchor="w")

        btn_frame = tk.Frame(header, bg="#0b0c12")
        btn_frame.pack(side="right")

        self.btn_toggle = tk.Button(
            btn_frame, text="▶  Encender Todo", font=("Segoe UI", 11, "bold"),
            bg="#8b5cf6", fg="#ffffff", activebackground="#7c3aed", activeforeground="#ffffff",
            relief="flat", padx=18, pady=9, cursor="hand2", command=self.toggle_all
        )
        self.btn_toggle.pack(side="left", padx=(0, 8))

        self.btn_update = tk.Button(
            btn_frame, text="↻  Actualizar GitHub", font=("Segoe UI", 10, "bold"),
            bg="#27272a", fg="#e2e8f0", activebackground="#3f3f46", activeforeground="#ffffff",
            relief="flat", padx=14, pady=9, cursor="hand2", command=self.update_async
        )
        self.btn_update.pack(side="left", padx=(0, 8))

        self.btn_web = tk.Button(
            btn_frame, text="Abrir Panel Web", font=("Segoe UI", 10, "bold"),
            bg="#06b6d4", fg="#050505", activebackground="#0891b2", activeforeground="#ffffff",
            relief="flat", padx=14, pady=9, cursor="hand2",
            command=lambda: webbrowser.open("https://futura.com.ve/futuretrade")
        )
        self.btn_web.pack(side="left", padx=(0, 8))

        self.btn_clear = tk.Button(
            btn_frame, text="Limpiar Logs", font=("Segoe UI", 10),
            bg="#18181b", fg="#94a3b8", activebackground="#27272a", activeforeground="#ffffff",
            relief="flat", padx=12, pady=9, cursor="hand2", command=self.clear_logs
        )
        self.btn_clear.pack(side="left")

        # Barra de estado general y tarjetas de cada módulo
        status_bar = tk.Frame(root, bg="#050505")
        status_bar.pack(fill="x", padx=14, pady=(0, 10))

        main_status = tk.Frame(status_bar, bg="#0f0f12", highlightbackground="#27272a", highlightthickness=1, padx=14, pady=8)
        main_status.pack(side="left", fill="x", expand=True, padx=(0, 8))
        self.lbl_status = tk.Label(
            main_status, text="● Sistema detenido", font=("Segoe UI", 11, "bold"),
            fg="#f43f5e", bg="#0f0f12"
        )
        self.lbl_status.pack(anchor="w")

        for key, label in [("SERVER", "Servidor Node"), ("TUNNEL", "Túnel Cloudflare"), ("IQ", "Worker IQ Option")]:
            card = tk.Frame(status_bar, bg="#0f0f12", highlightbackground="#27272a", highlightthickness=1, padx=14, pady=8)
            card.pack(side="left", padx=(0, 8))
            tk.Label(card, text=label, font=("Segoe UI", 8), fg="#94a3b8", bg="#0f0f12").pack(anchor="w")
            badge = tk.Label(card, text="● Detenido", font=("Segoe UI", 10, "bold"), fg="#f43f5e", bg="#0f0f12")
            badge.pack(anchor="w")
            self.status_badges[key] = badge

        # Contenedor principal de 3 columnas para ver todo en tiempo real
        panes = tk.Frame(root, bg="#050505")
        panes.pack(fill="both", expand=True, padx=14, pady=(0, 10))
        panes.columnconfigure(0, weight=1, uniform="col")
        panes.columnconfigure(1, weight=1, uniform="col")
        panes.columnconfigure(2, weight=1, uniform="col")
        panes.rowconfigure(0, weight=1)

        cols = [
            ("SERVER", "1. Servidor QUANT (Motor y Web)", "#8b5cf6"),
            ("TUNNEL", "2. Túnel Cloudflare (futura.com.ve)", "#06b6d4"),
            ("IQ", "3. Worker IQ Option (Operativa)", "#d9f99d"),
        ]
        for idx, (key, title, accent) in enumerate(cols):
            frame = tk.Frame(panes, bg="#0b0c12", highlightbackground="#27272a", highlightthickness=1)
            frame.grid(row=0, column=idx, sticky="nsew", padx=(0 if idx == 0 else 6, 0))

            top = tk.Frame(frame, bg="#11121a", pady=7, padx=10)
            top.pack(fill="x")
            tk.Label(top, text=title, font=("Segoe UI", 10, "bold"), fg=accent, bg="#11121a").pack(anchor="w")

            box = scrolledtext.ScrolledText(
                frame, bg="#07080d", fg="#e2e8f0", insertbackground="#ffffff",
                font=("Consolas", 9), relief="flat", borderwidth=0, wrap="word"
            )
            box.pack(fill="both", expand=True, padx=6, pady=6)
            box.tag_config("err", foreground="#fb7185")
            box.tag_config("ok", foreground="#34d399")
            box.tag_config("info", foreground="#38bdf8")
            self.log_boxes[key] = box

        # Barra inferior de estado / GitHub
        footer = tk.Frame(root, bg="#0b0c12", highlightbackground="#27272a", highlightthickness=1, padx=12, pady=6)
        footer.pack(fill="x", padx=14, pady=(0, 12))
        self.lbl_footer = tk.Label(
            footer,
            text="Listo. Pulsa '↻ Actualizar GitHub' para bajar mejoras o '▶ Encender Todo' para iniciar.",
            font=("Consolas", 9), fg="#94a3b8", bg="#0b0c12", anchor="w"
        )
        self.lbl_footer.pack(fill="x")

        self.root.protocol("WM_DELETE_WINDOW", self.on_close)

    def set_badge(self, key, text, color):
        badge = self.status_badges.get(key)
        if badge:
            badge.config(text=text, fg=color)

    def log(self, key, text):
        box = self.log_boxes.get(key)
        if not box:
            self.lbl_footer.config(text=text)
            return
        lower = text.lower()
        tag = None
        if any(w in lower for w in ("error", "fail", "exception", "traceback", "closed", "loss", "desconect")):
            tag = "err"
        elif any(w in lower for w in ("win", "connected", "online", "listening", "ok", "registered", "exitosa", "abierta", "calificad")):
            tag = "ok"
        elif any(w in lower for w in ("orden", "signal", "backtest", "github", "iniciando")):
            tag = "info"
        box.insert(tk.END, text + "\n", tag)
        # Mantener máximo 800 líneas por panel para no consumir memoria
        lines = int(box.index("end-1c").split(".")[0])
        if lines > 800:
            box.delete("1.0", f"{lines - 600}.0")
        box.see(tk.END)

    def clear_logs(self):
        for box in self.log_boxes.values():
            box.delete("1.0", tk.END)
        self.lbl_footer.config(text="Logs limpiados.")

    def stream_output(self, name, proc):
        try:
            for line in iter(proc.stdout.readline, ""):
                if not line:
                    break
                clean = line.rstrip()
                if clean:
                    self.root.after(0, self.log, name, clean)
        except Exception:
            pass
        finally:
            self.root.after(0, self.set_badge, name, "● Detenido", "#f43f5e")

    def start_proc(self, name, cmd, cwd):
        proc = subprocess.Popen(
            cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, bufsize=1, creationflags=CREATE_NO_WINDOW
        )
        self.procs[name] = proc
        self.set_badge(name, "● Activo", "#10b981")
        threading.Thread(target=self.stream_output, args=(name, proc), daemon=True).start()

    def update_async(self):
        if self.updating:
            return
        if self.running:
            self.stop_all()
        self.updating = True
        self.btn_update.config(state="disabled", text="Actualizando...")
        self.lbl_footer.config(text="[GITHUB] Descargando última versión desde GitHub...", fg="#38bdf8")
        threading.Thread(target=self._run_update, daemon=True).start()

    def _run_update(self):
        try:
            req = urllib.request.Request(GITHUB_REPO_ZIP, headers={"User-Agent": "QUANT-Updater"})
            with tempfile.TemporaryDirectory() as tmpdir:
                zip_path = os.path.join(tmpdir, "repo.zip")
                with urllib.request.urlopen(req, timeout=25) as resp, open(zip_path, "wb") as out:
                    shutil.copyfileobj(resp, out)

                updated_files = 0
                with zipfile.ZipFile(zip_path, "r") as zf:
                    for member in zf.infolist():
                        if member.is_dir():
                            continue
                        parts = member.filename.split("/", 1)
                        if len(parts) < 2 or not parts[1]:
                            continue
                        rel = parts[1].replace("\\", "/")
                        if rel in PRESERVE_PATHS or any(rel.startswith(p) for p in PRESERVE_PREFIXES):
                            continue
                        target = os.path.join(BASE_DIR, *rel.split("/"))
                        os.makedirs(os.path.dirname(target), exist_ok=True)
                        with zf.open(member, "r") as src, open(target, "wb") as dst:
                            shutil.copyfileobj(src, dst)
                        updated_files += 1

            msg = f"[GITHUB] Actualización completa ({updated_files} archivos). .env y datos intactos."
            self.root.after(0, lambda: self.lbl_footer.config(text=msg, fg="#34d399"))
            self.root.after(0, self.log, "SERVER", msg)
        except Exception as e:
            msg = f"[GITHUB] Error actualizando: {e}"
            self.root.after(0, lambda: self.lbl_footer.config(text=msg, fg="#fb7185"))
        finally:
            self.updating = False
            self.root.after(0, lambda: self.btn_update.config(state="normal", text="↻  Actualizar GitHub"))

    def toggle_all(self):
        if not self.running:
            self.start_all()
        else:
            self.stop_all()

    def start_all(self):
        self.running = True
        self.btn_toggle.config(text="■  Detener Todo", bg="#f43f5e", activebackground="#e11d48")
        self.lbl_status.config(text="● Sistema activo (Servidor + Túnel + IQ Option)", fg="#10b981")
        self.lbl_footer.config(text="Servicios iniciados. Monitoreando en tiempo real...", fg="#34d399")

        if sys.platform == "win32":
            subprocess.run(["taskkill", "/F", "/IM", "node.exe"], creationflags=CREATE_NO_WINDOW, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        self.log("SERVER", "Iniciando Servidor QUANT...")
        self.start_proc("SERVER", ["node", "--env-file=.env", "server.js"], BASE_DIR)

        tunnel_bat = os.path.join(BASE_DIR, "start_tunnel.bat")
        if os.path.exists(tunnel_bat):
            self.log("TUNNEL", "Iniciando Túnel Cloudflare...")
            self.start_proc("TUNNEL", ["cmd", "/c", tunnel_bat], BASE_DIR)
        else:
            self.set_badge("TUNNEL", "● No encontrado", "#f59e0b")

        worker_dir = os.path.join(BASE_DIR, "worker")
        if os.path.exists(os.path.join(worker_dir, "iq_worker.py")):
            self.log("IQ", "Iniciando Worker IQ Option...")
            self.start_proc("IQ", [sys.executable if not getattr(sys, "frozen", False) else "python", "iq_worker.py"], worker_dir)
        else:
            self.set_badge("IQ", "● No encontrado", "#f59e0b")

    def stop_all(self):
        self.running = False
        for name, proc in list(self.procs.items()):
            try:
                proc.terminate()
            except Exception:
                pass
        self.procs.clear()
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/F", "/IM", "node.exe"], creationflags=CREATE_NO_WINDOW, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            subprocess.run(["taskkill", "/F", "/IM", "cloudflared.exe"], creationflags=CREATE_NO_WINDOW, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for key in ("SERVER", "TUNNEL", "IQ"):
            self.set_badge(key, "● Detenido", "#f43f5e")
        self.btn_toggle.config(text="▶  Encender Todo", bg="#8b5cf6", activebackground="#7c3aed")
        self.lbl_status.config(text="● Sistema detenido", fg="#f43f5e")
        self.lbl_footer.config(text="Todos los servicios fueron detenidos.", fg="#94a3b8")

    def on_close(self):
        if self.running:
            self.stop_all()
        self.root.destroy()


if __name__ == "__main__":
    root = tk.Tk()
    QuantLauncherApp(root)
    root.mainloop()
