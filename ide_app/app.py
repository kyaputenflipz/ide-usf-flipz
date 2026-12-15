"""IDE USF - Índice de Desempenho por médico a partir do MIM@UF.

Arranca um pequeno servidor local (só acessível neste computador) e abre a
interface numa janela do Microsoft Edge em modo aplicação.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import portal
from messages import LANG, M

APP_NAME = "IDE USF"
AUTHOR = "José Filipe Pinheiro - kyaputenflipz"
SOCIAL = {
    "facebook": "https://www.facebook.com/filipepinheirojfp",
    "x": "https://x.com/kyaputenflipz",
    "instagram": "https://www.instagram.com/kyaputenflipz/",
    "linkedin": "https://www.linkedin.com/in/josefilipepinheiro/",
}
VERSION = "1.0.0"


# ---------------------------------------------------------------- caminhos
def resource_dir():
    if getattr(sys, "frozen", False):
        return getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    return os.path.dirname(os.path.abspath(__file__))


def exe_dir():
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


def pick_data_dir():
    override = os.environ.get("IDE_FLIPZ_DATA")
    candidates = [override] if override else []
    candidates.append(os.path.join(exe_dir(), "IDE USF - dados"))
    local = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    candidates.append(os.path.join(local, "IDE USF"))
    for c in candidates:
        try:
            os.makedirs(c, exist_ok=True)
            test = os.path.join(c, ".w")
            with open(test, "w") as f:
                f.write("1")
            os.remove(test)
            return c
        except OSError:
            continue
    return tempfile.mkdtemp(prefix="ide_usf_")


WEB = os.path.join(resource_dir(), "web")
DATA = pick_data_dir()
HIST = os.path.join(DATA, "historico")
os.makedirs(HIST, exist_ok=True)
CONFIG_FILE = os.path.join(DATA, "config.json")
LOG_FILE = os.path.join(DATA, "registo.log")


def log(msg):
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")
    except OSError:
        pass


# ---------------------------------------------------------------- credenciais (DPAPI no Windows)
def _dpapi(data: bytes, protect: bool) -> bytes:
    import ctypes
    from ctypes import wintypes

    class BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    buf = ctypes.create_string_buffer(data, len(data))
    blob_in = BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    blob_out = BLOB()
    fn = ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
    if protect:
        ok = fn(ctypes.byref(blob_in), "IDE USF", None, None, None, 0, ctypes.byref(blob_out))
    else:
        ok = fn(ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out))
    if not ok:
        raise OSError("DPAPI falhou")
    out = ctypes.string_at(blob_out.pbData, blob_out.cbData)
    ctypes.windll.kernel32.LocalFree(blob_out.pbData)
    return out


def protect(text: str) -> str:
    raw = text.encode("utf-8")
    if os.name == "nt":
        try:
            return "dpapi:" + base64.b64encode(_dpapi(raw, True)).decode()
        except Exception:
            pass
    return "b64:" + base64.b64encode(raw).decode()


def unprotect(token: str) -> str:
    try:
        kind, data = token.split(":", 1)
        raw = base64.b64decode(data)
        if kind == "dpapi":
            raw = _dpapi(raw, False)
        return raw.decode("utf-8")
    except Exception:
        return ""


# ---------------------------------------------------------------- configuração
def hash_pw(pw: str, salt: str) -> str:
    return hashlib.sha256((salt + pw).encode("utf-8")).hexdigest()


def default_config():
    with open(os.path.join(resource_dir(), "default_indicators.json"), encoding="utf-8") as f:
        indicators = json.load(f)
    salt = secrets.token_hex(8)
    return {
        "indicators": indicators,
        "incentives": {"medicos": 2860, "enfermeiros": 460, "administrativos": 147},
        "name_overrides": {},
        "theme": "auto",
        "lang": "pt",
        "pdf_dir": os.path.join(os.path.expanduser("~"), "Documents", "IDE USF"),
        "admin_salt": salt,
        "admin_hash": hash_pw("admin", salt),
        "saved_user": "",
        "saved_pass": "",
    }


_cfg_lock = threading.Lock()


def load_config():
    with _cfg_lock:
        cfg = default_config()
        if os.path.exists(CONFIG_FILE):
            try:
                with open(CONFIG_FILE, encoding="utf-8") as f:
                    cfg.update(json.load(f))
            except Exception:
                log("config.json inválido; a usar valores de origem\n" + traceback.format_exc())
        LANG["value"] = cfg.get("lang") if cfg.get("lang") in ("pt", "en") else "pt"
        return cfg


def save_config(cfg):
    with _cfg_lock:
        tmp = CONFIG_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(cfg, f, ensure_ascii=False, indent=1)
        os.replace(tmp, CONFIG_FILE)


def public_config(cfg):
    return {k: cfg[k] for k in ("indicators", "incentives", "name_overrides", "theme", "pdf_dir", "lang")}


# ---------------------------------------------------------------- histórico
def hist_path(period):
    if not (len(period) == 7 and period[4] == "-" and period.replace("-", "").isdigit()):
        raise ValueError("período inválido")
    return os.path.join(HIST, period + ".json")


def load_run(period):
    p = hist_path(period)
    if not os.path.exists(p):
        return None
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def save_run(run):
    p = hist_path(run["period"])
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(run, f, ensure_ascii=False)
    os.replace(tmp, p)


def list_runs():
    out = []
    for f in sorted(os.listdir(HIST), reverse=True):
        if f.endswith(".json"):
            out.append(f[:-5])
    return out


# ---------------------------------------------------------------- browsers
def find_browsers():
    """Edge (e depois Chrome) instalados neste computador, por ordem de preferência."""
    cands = []
    for env in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        base = os.environ.get(env)
        if base:
            cands.append(os.path.join(base, "Microsoft", "Edge", "Application", "msedge.exe"))
    for env in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
        base = os.environ.get(env)
        if base:
            cands.append(os.path.join(base, "Google", "Chrome", "Application", "chrome.exe"))
    out = []
    for c in cands:
        if os.path.exists(c) and c not in out:
            out.append(c)
    for name in ("msedge", "google-chrome", "chromium", "chrome"):
        p = shutil.which(name)
        if p and p not in out:
            out.append(p)
    return out


def find_browser():
    b = find_browsers()
    return b[0] if b else None


def open_window(url):
    exe = find_browser()
    if exe:
        try:
            profile = os.path.join(os.environ.get("LOCALAPPDATA") or DATA, "IDE USF", "janela")
            subprocess.Popen([exe, f"--app={url}", "--new-window",
                              f"--user-data-dir={profile}",
                              "--no-first-run", "--no-default-browser-check",
                              "--disable-background-timer-throttling",
                              "--disable-renderer-backgrounding",
                              "--window-size=1440,920"])
            return
        except OSError:
            log("Falha a abrir o Edge\n" + traceback.format_exc())
    webbrowser.open(url)


class PdfEngineError(RuntimeError):
    """Nenhum browser conseguiu gerar o PDF (a interface usa então o 'Imprimir')."""


def _wait_file(path, seconds):
    end = time.time() + seconds
    last = -1
    while time.time() < end:
        if os.path.exists(path):
            size = os.path.getsize(path)
            if size > 0 and size == last:
                return True
            last = size
        time.sleep(0.5)
    return os.path.exists(path) and os.path.getsize(path) > 0


def html_to_pdf(html: str, out_path: str):
    if os.environ.get("IDE_FORCE_PDF_FAIL"):
        raise PdfEngineError(M("pdf_failed"))
    browsers = find_browsers()
    if not browsers:
        raise PdfEngineError(M("no_edge"))
    tmpdir = tempfile.mkdtemp(prefix="ide_pdf_")
    src = os.path.join(tmpdir, "relatorio.html")
    with open(src, "w", encoding="utf-8") as f:
        f.write(html)
    uri = pathlib.Path(src).as_uri()
    flags = 0x08000000 if os.name == "nt" else 0  # CREATE_NO_WINDOW
    attempt = 0
    try:
        for exe in browsers:
            for mode in ("--headless=new", "--headless"):
                attempt += 1
                pdf = os.path.join(tmpdir, f"r{attempt}.pdf")
                args = [exe, mode, "--disable-gpu", "--no-first-run", "--no-default-browser-check",
                        "--disable-extensions", "--disable-sync", "--no-pdf-header-footer",
                        "--print-to-pdf-no-header", "--run-all-compositor-stages-before-draw",
                        "--virtual-time-budget=5000",
                        f"--user-data-dir={os.path.join(tmpdir, f'perfil{attempt}')}",
                        f"--print-to-pdf={pdf}", uri]
                if os.name != "nt":
                    args.insert(1, "--no-sandbox")
                try:
                    p = subprocess.run(args, timeout=60, capture_output=True, creationflags=flags)
                    rc, err = p.returncode, (p.stderr or b"")[-600:].decode("utf-8", "replace")
                except subprocess.TimeoutExpired:
                    rc, err = "timeout", ""
                except OSError as ex:
                    rc, err = "oserror", str(ex)
                if _wait_file(pdf, 15):
                    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
                    shutil.copyfile(pdf, out_path)
                    if attempt > 1:
                        log(f"PDF criado na tentativa {attempt} ({os.path.basename(exe)} {mode})")
                    return
                log(f"PDF falhou: {exe} {mode} rc={rc} stderr={err.strip()}")
        raise PdfEngineError(M("pdf_failed"))
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def open_path(path):
    try:
        if os.name == "nt":
            os.startfile(path)  # noqa
        elif sys.platform == "darwin":
            subprocess.Popen(["open", path])
        else:
            subprocess.Popen(["xdg-open", path])
    except Exception:
        log("Não consegui abrir " + path)


_dialog_lock = threading.Lock()


def _tk_dialog(kind, initialdir, initialfile=""):
    """Abre um diálogo do Windows (Guardar como / Escolher pasta).

    Devolve o caminho escolhido, "" se o utilizador cancelou, ou None se o
    diálogo não estiver disponível neste computador.
    """
    with _dialog_lock:
        try:
            import tkinter
            from tkinter import filedialog
            root = tkinter.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            root.lift()
            root.focus_force()
            start = initialdir if initialdir and os.path.isdir(initialdir) else os.path.expanduser("~")
            if kind == "save":
                path = filedialog.asksaveasfilename(
                    parent=root, title=M("dlg_save"), initialdir=start, initialfile=initialfile,
                    defaultextension=".pdf", filetypes=[("PDF", "*.pdf")])
            else:
                path = filedialog.askdirectory(parent=root, title=M("dlg_folder"),
                                               initialdir=start, mustexist=False)
            root.destroy()
            return os.path.normpath(path) if path else ""
        except Exception:
            log("Diálogo do Windows indisponível\n" + traceback.format_exc())
            return None


def choose_folder(initial):
    return _tk_dialog("folder", initial)


def safe_filename(name, default="IDE.pdf"):
    name = "".join(ch for ch in (name or default) if ch not in '<>:"/\\|?*').strip() or default
    return name if name.lower().endswith(".pdf") else name + ".pdf"


def start_dir(cfg):
    for c in (cfg.get("pdf_last_dir"), cfg.get("pdf_dir")):
        if c and os.path.isdir(c):
            return c
    return cfg.get("pdf_dir") or os.path.expanduser("~")


# ---------------------------------------------------------------- estado das tarefas
class Job:
    def __init__(self):
        self.lock = threading.Lock()
        self.state = {"running": False}

    def start(self, user, password, period, base):
        with self.lock:
            if self.state.get("running"):
                return False
            self.state = {"running": True, "msg": M("p_prepare"), "done": 0, "total": 0,
                          "period": period, "error": None, "finished": False}
        threading.Thread(target=self._run, args=(user, password, period, base), daemon=True).start()
        return True

    def _progress(self, e):
        with self.lock:
            self.state.update({k: v for k, v in e.items() if k in ("msg", "done", "total")})

    def _run(self, user, password, period, base):
        try:
            res = portal.fetch_month(user, password, period, base=base, progress=self._progress)
            old = load_run(period) or {}
            res["manual"] = old.get("manual", {})
            save_run(res)
            with self.lock:
                self.state.update({"running": False, "finished": True, "msg": "Concluído."})
        except portal.PortalError as e:
            with self.lock:
                self.state.update({"running": False, "error": str(e)})
        except Exception as e:  # erro inesperado
            log("Erro na obtenção\n" + traceback.format_exc())
            with self.lock:
                self.state.update({"running": False, "error": M("unexpected", err=e, log=LOG_FILE)})

    def snapshot(self):
        with self.lock:
            return dict(self.state)


JOB = Job()
TOKEN = secrets.token_urlsafe(16)
ADMIN_SESSIONS = set()
LAST_PING = {"t": 0.0, "bye": 0.0, "start": time.time()}
PORTAL_BASE = os.environ.get("IDE_FLIPZ_PORTAL", portal.BASE)

STATIC_TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
                ".js": "application/javascript; charset=utf-8", ".svg": "image/svg+xml",
                ".png": "image/png", ".ico": "image/x-icon"}


class Handler(BaseHTTPRequestHandler):
    server_version = "IDEUSF"

    def log_message(self, *a):
        pass

    # --- utilitários
    def _send(self, code, body, ctype="application/json; charset=utf-8"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False)
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 20_000_000:
            raise ValueError("pedido demasiado grande")
        return json.loads(self.rfile.read(n).decode("utf-8") or "{}") if n else {}

    def _authorized(self):
        return self.headers.get("X-Token") == TOKEN

    def _is_admin(self):
        return self.headers.get("X-Admin") in ADMIN_SESSIONS

    # --- GET
    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path in ("/", "/index.html"):
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if q.get("t", [""])[0] != TOKEN:
                return self._send(403, M("open_exe"), "text/plain; charset=utf-8")
            with open(os.path.join(WEB, "index.html"), encoding="utf-8") as f:
                page = f.read().replace("__TOKEN__", TOKEN).replace("__VERSION__", VERSION).replace("__AUTHOR__", AUTHOR)
            return self._send(200, page, STATIC_TYPES[".html"])
        if path == "/bye":
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if q.get("t", [""])[0] == TOKEN:
                LAST_PING["bye"] = time.time()
            return self._send(200, {"ok": True})
        if path.startswith("/static/"):
            name = os.path.normpath(path[len("/static/"):]).lstrip("\\/")
            full = os.path.join(WEB, name)
            if not full.startswith(WEB) or not os.path.isfile(full):
                return self._send(404, "não encontrado", "text/plain")
            with open(full, "rb") as f:
                return self._send(200, f.read(), STATIC_TYPES.get(os.path.splitext(full)[1], "application/octet-stream"))
        if not path.startswith("/api/"):
            return self._send(404, "não encontrado", "text/plain")
        if not self._authorized():
            return self._send(403, {"error": "proibido"})
        try:
            return self._api_get(path)
        except Exception as e:
            log("GET " + path + "\n" + traceback.format_exc())
            return self._send(500, {"error": str(e)})

    def _api_get(self, path):
        if path == "/api/ping":
            LAST_PING["t"] = time.time()
            return self._send(200, {"ok": True})
        if path == "/api/state":
            cfg = load_config()
            return self._send(200, {
                "config": public_config(cfg), "version": VERSION, "runs": list_runs(),
                "saved_user": cfg.get("saved_user", ""), "has_saved_pass": bool(cfg.get("saved_pass")),
                "data_dir": DATA, "job": JOB.snapshot(),
            })
        if path == "/api/progress":
            return self._send(200, JOB.snapshot())
        if path.startswith("/api/run/"):
            run = load_run(path.rsplit("/", 1)[1])
            return self._send(200, run or {})
        return self._send(404, {"error": "desconhecido"})

    # --- POST
    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/bye":
            return self.do_GET()
        if not self._authorized():
            return self._send(403, {"error": "proibido"})
        try:
            data = self._json()
            return self._api_post(path, data)
        except Exception as e:
            log("POST " + path + "\n" + traceback.format_exc())
            return self._send(500, {"error": str(e)})

    def _api_post(self, path, d):
        if path == "/api/fetch":
            cfg = load_config()
            user = (d.get("user") or "").strip()
            pw = d.get("password") or ""
            if not pw and d.get("use_saved") and cfg.get("saved_pass"):
                pw = unprotect(cfg["saved_pass"])
            if not user or not pw:
                return self._send(400, {"error": M("need_login")})
            period = d.get("period") or ""
            hist_path(period)  # valida
            if d.get("remember"):
                cfg["saved_user"] = user
                cfg["saved_pass"] = protect(pw)
            else:
                cfg["saved_user"] = user if d.get("remember_user", True) else ""
                cfg["saved_pass"] = ""
            save_config(cfg)
            if not JOB.start(user, pw, period, PORTAL_BASE):
                return self._send(409, {"error": M("busy")})
            return self._send(200, {"ok": True})
        if path == "/api/forget":
            cfg = load_config()
            cfg["saved_pass"] = ""
            save_config(cfg)
            return self._send(200, {"ok": True})
        if path == "/api/manual":
            run = load_run(d["period"])
            if not run:
                return self._send(404, {"error": M("no_run")})
            run["manual"] = d.get("manual") or {}
            save_run(run)
            return self._send(200, {"ok": True})
        if path == "/api/theme":
            cfg = load_config()
            if d.get("theme") in ("auto", "light", "dark"):
                cfg["theme"] = d["theme"]
                save_config(cfg)
            return self._send(200, {"ok": True})
        if path == "/api/open_link":
            url = SOCIAL.get(d.get("key"))
            if url:
                webbrowser.open(url)
            return self._send(200, {"ok": bool(url)})
        if path == "/api/lang":
            cfg = load_config()
            if d.get("lang") in ("pt", "en"):
                cfg["lang"] = d["lang"]
                LANG["value"] = d["lang"]
                save_config(cfg)
            return self._send(200, {"ok": True})
        if path == "/api/admin/login":
            cfg = load_config()
            if d.get("user") == "admin" and hash_pw(d.get("password") or "", cfg["admin_salt"]) == cfg["admin_hash"]:
                sid = secrets.token_urlsafe(16)
                ADMIN_SESSIONS.add(sid)
                return self._send(200, {"ok": True, "session": sid})
            return self._send(401, {"error": M("admin_wrong")})
        if path == "/api/admin/save":
            if not self._is_admin():
                return self._send(401, {"error": M("admin_expired")})
            cfg = load_config()
            for k in ("indicators", "incentives", "name_overrides", "pdf_dir"):
                if k in d:
                    cfg[k] = d[k]
            if d.get("new_password"):
                cfg["admin_salt"] = secrets.token_hex(8)
                cfg["admin_hash"] = hash_pw(d["new_password"], cfg["admin_salt"])
            save_config(cfg)
            return self._send(200, {"ok": True, "config": public_config(cfg)})
        if path == "/api/admin/reset_indicators":
            if not self._is_admin():
                return self._send(401, {"error": M("admin_expired")})
            cfg = load_config()
            cfg["indicators"] = default_config()["indicators"]
            save_config(cfg)
            return self._send(200, {"ok": True, "config": public_config(cfg)})
        if path == "/api/choose_folder":
            cfg = load_config()
            res = choose_folder(cfg.get("pdf_dir"))
            if res is None:
                return self._send(200, {"ok": False})
            return self._send(200, {"ok": True, "path": res})
        if path == "/api/pdf":
            # Um único PDF: pergunta onde guardar (Guardar como…)
            cfg = load_config()
            name = safe_filename(d.get("filename"))
            target = _tk_dialog("save", start_dir(cfg), name)
            if target == "":
                return self._send(200, {"ok": False, "cancelled": True})
            if target is None:  # sem diálogo: usa a pasta das definições
                target = os.path.join(cfg.get("pdf_dir") or DATA, name)
            if not target.lower().endswith(".pdf"):
                target += ".pdf"
            try:
                html_to_pdf(d["html"], target)
            except PdfEngineError:
                return self._send(200, {"ok": False, "engine_failed": True, "log": LOG_FILE})
            cfg = load_config()
            cfg["pdf_last_dir"] = os.path.dirname(target)
            save_config(cfg)
            open_path(target)
            return self._send(200, {"ok": True, "path": target})
        if path == "/api/pdf_multi":
            # Vários PDF (um por médico): pergunta só a pasta
            cfg = load_config()
            files = d.get("files") or []
            if not files:
                return self._send(400, {"error": M("nothing")})
            folder = _tk_dialog("folder", start_dir(cfg))
            if folder == "":
                return self._send(200, {"ok": False, "cancelled": True})
            if folder is None:
                folder = cfg.get("pdf_dir") or DATA
            os.makedirs(folder, exist_ok=True)
            done = []
            for f in files:
                out = os.path.join(folder, safe_filename(f.get("filename")))
                try:
                    html_to_pdf(f["html"], out)
                except PdfEngineError:
                    return self._send(200, {"ok": False, "engine_failed": True, "log": LOG_FILE})
                done.append(out)
            cfg = load_config()
            cfg["pdf_last_dir"] = folder
            save_config(cfg)
            open_path(folder)
            return self._send(200, {"ok": True, "path": folder, "count": len(done)})
        if path == "/api/open_pdf_dir":
            cfg = load_config()
            os.makedirs(cfg["pdf_dir"], exist_ok=True)
            open_path(cfg["pdf_dir"])
            return self._send(200, {"ok": True})
        return self._send(404, {"error": "desconhecido"})


def watchdog(server):
    """Fecha o programa quando a janela é fechada (deixa de receber 'ping')."""
    while True:
        time.sleep(2)
        now = time.time()
        t, bye = LAST_PING["t"], LAST_PING["bye"]
        if JOB.snapshot().get("running"):
            continue
        closed = bye and bye >= t and now - bye > 6          # janela fechada (sem novo ping)
        silent = t and now - t > 180                          # sem sinal há 3 minutos
        never = not t and now - LAST_PING["start"] > 180      # a janela nunca chegou a abrir
        if closed or silent or never:
            log("Janela fechada; a terminar.")
            server.shutdown()
            return


def main():
    server = ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("IDE_FLIPZ_PORT", "0"))), Handler)
    port = server.server_address[1]
    url = f"http://127.0.0.1:{port}/?t={TOKEN}"
    log(f"Início v{VERSION} em {url.split('?')[0]} ; dados em {DATA}")
    if os.environ.get("IDE_FLIPZ_NO_WINDOW"):
        print(url, flush=True)
    else:
        open_window(url)
        threading.Thread(target=watchdog, args=(server,), daemon=True).start()
    server.serve_forever()


if __name__ == "__main__":
    main()
