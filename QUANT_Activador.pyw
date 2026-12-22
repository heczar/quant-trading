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
        self.root.title("QUANT · Activador Futura")
        self.root.geometry("560x440")
        self.root.configure(bg="#050505")
        self.root.resizable(False, False)

        self.procs = {}
        self.running = False
        self.updating = False

        header = tk.Frame(root, bg="#050505", pady=14)
        header.pack(fill="x", padx=18)
        tk.Label(
            header, text="QUANT  ·  FUTURA", font=("Segoe UI", 16, "bold"),
            fg="#ffffff", bg="#050505"
        ).pack(anchor="w")
        tk.Label(
            header, text="Activador todo-en-uno + Auto-Actualizador GitHub",
            font=("Segoe UI", 9), fg="#94a3b8", bg="#050505"
        ).pack(anchor="w")

        status_frame = tk.Frame(root, bg="#0f0f12", highlightbackground="#27272a", highlightthickness=1, padx=14, pady=10)
        status_frame.pack(fill="x", padx=18, pady=(0, 12))

        self.lbl_status = tk.Label(
            status_frame, text="● Sistema detenido", font=("Segoe UI", 11, "bold"),
            fg="#f43f5e", bg="#0f0f12"
        )
        self.lbl_status.pack(anchor="w")

        btn_frame = tk.Frame(root, bg="#050505")
        btn_frame.pack(fill="x", padx=18, pady=(0, 12))

        self.btn_toggle = tk.Button(
            btn_frame, text="▶  Encender Todo", font=("Segoe UI", 11, "bold"),
            bg="#8b5cf6", fg="#ffffff", activebackground="#7c3aed", activeforeground="#ffffff",
            relief="flat", padx=14, pady=10, cursor="hand2", command=self.toggle_all
        )
        self.btn_toggle.pack(side="left", fill="x", expand=True, padx=(0, 6))

        self.btn_update = tk.Button(
            btn_frame, text="↻  Actualizar", font=("Segoe UI", 10, "bold"),
            bg="#27272a", fg="#e2e8f0", activebackground="#3f3f46", activeforeground="#ffffff",
            relief="flat", padx=12, pady=10, cursor="hand2", command=self.update_async
        )
        self.btn_update.pack(side="left", padx=(0, 6))

        self.btn_web = tk.Button(
            btn_frame, text="Abrir Panel", font=("Segoe UI", 10, "bold"),
            bg="#06b6d4", fg="#050505", activebackground="#0891b2", activeforeground="#ffffff",
            relief="flat", padx=12, pady=10, cursor="hand2",
            command=lambda: webbrowser.open("https://futura.com.ve/futuretrade")
        )
        self.btn_web.pack(side="right")

        self.log_box = scrolledtext.ScrolledText(
            root, height=13, bg="#0b0c12", fg="#cbd5e1",
            font=("Consolas", 9), relief="flat", borderwidth=1
        )
        self.log_box.pack(fill="both", expand=True, padx=18, pady=(0, 16))
        self.log("Listo. Pulsa '↻ Actualizar' para bajar cambios de GitHub o '▶ Encender Todo'.")

        self.root.protocol("WM_DELETE_WINDOW", self.on_close)

    def log(self, text):
        self.log_box.insert(tk.END, text + "\n")
        self.log_box.see(tk.END)

    def stream_output(self, name, proc):
        try:
            for line in iter(proc.stdout.readline, ""):
                if not line:
                    break
                clean = line.strip()
                if clean:
                    self.root.after(0, self.log, f"[{name}] {clean[:140]}")
        except Exception:
            pass

    def start_proc(self, name, cmd, cwd):
        proc = subprocess.Popen(
            cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, bufsize=1, creationflags=CREATE_NO_WINDOW
        )
        self.procs[name] = proc
        threading.Thread(target=self.stream_output, args=(name, proc), daemon=True).start()

    def update_async(self):
        if self.updating:
            return
        if self.running:
            self.stop_all()
        self.updating = True
        self.btn_update.config(state="disabled", text="Actualizando...")
        threading.Thread(target=self._run_update, daemon=True).start()

    def _run_update(self):
        try:
            self.root.after(0, self.log, "[GITHUB] Descargando última versión desde GitHub...")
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

            self.root.after(0, self.log, f"[GITHUB] Actualización completa ({updated_files} archivos). .env y datos intactos.")
        except Exception as e:
            self.root.after(0, self.log, f"[GITHUB] Error actualizando: {e}")
        finally:
            self.updating = False
            self.root.after(0, lambda: self.btn_update.config(state="normal", text="↻  Actualizar"))

    def toggle_all(self):
        if not self.running:
            self.start_all()
        else:
            self.stop_all()

    def start_all(self):
        self.running = True
        self.btn_toggle.config(text="■  Detener Todo", bg="#f43f5e", activebackground="#e11d48")
        self.lbl_status.config(text="● Sistema activo (Servidor + Túnel + IQ Option)", fg="#10b981")

        if sys.platform == "win32":
            subprocess.run(["taskkill", "/F", "/IM", "node.exe"], creationflags=CREATE_NO_WINDOW, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        self.log("Iniciando Servidor QUANT...")
        self.start_proc("SERVER", ["node", "--env-file=.env", "server.js"], BASE_DIR)

        tunnel_bat = os.path.join(BASE_DIR, "start_tunnel.bat")
        if os.path.exists(tunnel_bat):
            self.log("Iniciando Túnel Cloudflare...")
            self.start_proc("TUNNEL", ["cmd", "/c", tunnel_bat], BASE_DIR)

        worker_dir = os.path.join(BASE_DIR, "worker")
        if os.path.exists(os.path.join(worker_dir, "iq_worker.py")):
            self.log("Iniciando Worker IQ Option...")
            self.start_proc("IQ", [sys.executable if not getattr(sys, "frozen", False) else "python", "iq_worker.py"], worker_dir)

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
        self.btn_toggle.config(text="▶  Encender Todo", bg="#8b5cf6", activebackground="#7c3aed")
        self.lbl_status.config(text="● Sistema detenido", fg="#f43f5e")
        self.log("Todos los servicios fueron detenidos.")

    def on_close(self):
        if self.running:
            self.stop_all()
        self.root.destroy()


if __name__ == "__main__":
    root = tk.Tk()
    QuantLauncherApp(root)
    root.mainloop()
