"""Atualização automática a partir das versões publicadas no GitHub (Releases).

Como funciona:
1. check() pergunta ao GitHub qual é a última versão publicada
   (https://api.github.com/repos/<repo>/releases/latest) e compara com a atual.
2. apply() descarrega o .exe novo para junto do atual, muda o nome do atual
   para "Stethoscore.exe.old" (num disco local o Windows deixa mudar o nome a um
   programa aberto), põe o novo no lugar e arranca-o. O .old é apagado no próximo arranque.
3. Numa pasta de rede o Windows não deixa mexer no .exe enquanto está aberto: aí
   swap_script() prepara um pequeno script que espera que a app feche, troca o
   ficheiro e volta a abri-la.

Não precisa de direitos de administrador: só escreve na pasta onde está o .exe.
"""
from __future__ import annotations

import glob
import json
import os
import re
import sys
import time
import urllib.request

UA = "Stethoscore-updater"
API = os.environ.get("STETHOSCORE_GITHUB_API", "https://api.github.com")   # alterável só para testes
CHECK_EVERY = 6 * 3600          # no máximo uma pergunta ao GitHub a cada 6 horas
MIN_EXE_SIZE = 1_000_000


class UpdateError(Exception):
    pass


def parse_version(v: str):
    nums = re.findall(r"\d+", v or "")
    return tuple(int(n) for n in nums[:3]) + (0,) * (3 - len(nums[:3]))


def is_frozen():
    return bool(getattr(sys, "frozen", False))


def current_exe():
    return sys.executable if is_frozen() else None


def _get_json(url, timeout=8):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def check(repo, version, cache_file=None, force=False):
    """Devolve {'available': bool, 'latest': 'x.y.z', 'notes': str, 'page': url, 'asset': url}."""
    now = time.time()
    if cache_file and not force:
        try:
            with open(cache_file, encoding="utf-8") as f:
                c = json.load(f)
            if now - c.get("t", 0) < CHECK_EVERY and c.get("repo") == repo:
                info = c["info"]
                info["available"] = parse_version(info.get("latest")) > parse_version(version)
                return info
        except (OSError, ValueError, KeyError):
            pass
    rel = _get_json(f"{API}/repos/{repo}/releases/latest")
    asset = next((a.get("browser_download_url") for a in rel.get("assets") or []
                  if (a.get("name") or "").lower().endswith(".exe")), None)
    info = {
        "latest": (rel.get("tag_name") or "").lstrip("vV"),
        "notes": (rel.get("body") or "").strip()[:3000],
        "page": rel.get("html_url") or f"https://github.com/{repo}/releases",
        "asset": asset,
    }
    if cache_file:
        try:
            with open(cache_file, "w", encoding="utf-8") as f:
                json.dump({"t": now, "repo": repo, "info": info}, f)
        except OSError:
            pass
    info["available"] = bool(asset) and parse_version(info["latest"]) > parse_version(version)
    return info


def cleanup_old():
    """Apaga versões antigas deixadas por atualizações anteriores (se ninguém as estiver a usar)."""
    exe = current_exe()
    if not exe:
        return
    for f in glob.glob(exe + ".old*") + glob.glob(exe + ".new"):
        try:
            os.remove(f)
        except OSError:
            pass


def download(asset_url, dest, progress=None):
    req = urllib.request.Request(asset_url, headers={"User-Agent": UA, "Accept": "application/octet-stream"})
    with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0)
        got = 0
        while True:
            chunk = r.read(256 * 1024)
            if not chunk:
                break
            f.write(chunk)
            got += len(chunk)
            if progress:
                progress(got, total)
    with open(dest, "rb") as f:
        head = f.read(2)
    if head != b"MZ" or os.path.getsize(dest) < MIN_EXE_SIZE:
        os.remove(dest)
        raise UpdateError("o ficheiro descarregado não é um programa válido")


def swap_script(new_file, log_file=None, tries=90):
    """Cria (em %TEMP%) um .cmd que espera que o .exe fique livre, põe o novo no lugar
    e arranca-o. Devolve o caminho do script."""
    import tempfile
    exe = current_exe()
    def q(p):   # % tem significado especial em .cmd
        return str(p).replace("%", "%%")
    log_line = (f'>>"{q(log_file)}" echo %date% %time% Atualizacao: o .exe continuou ocupado (aberto noutro computador?)'
                if log_file else "rem")
    script = "\r\n".join([
        "@echo off",
        "chcp 65001 >nul",
        f'set "EXE={q(exe)}"',
        f'set "NEW={q(new_file)}"',
        "set /a N=0",
        ":loop",
        'move /y "%NEW%" "%EXE%" >nul 2>&1 && goto ok',
        "set /a N+=1",
        f"if %N% geq {int(tries)} goto fail",
        "ping -n 2 127.0.0.1 >nul",
        "goto loop",
        ":ok",
        'start "" "%EXE%"',
        '(goto) 2>nul & del "%~f0"',
        ":fail",
        log_line,
        '(goto) 2>nul & del "%~f0"',
        "",
    ])
    path = os.path.join(tempfile.gettempdir(), "stethoscore_atualizar_%d.cmd" % os.getpid())
    with open(path, "w", encoding="utf-8") as f:
        f.write(script)
    return path


def swap(new_file):
    """Troca o .exe atual pelo novo. Levanta PermissionError se o Windows não deixar."""
    exe = current_exe()
    old = exe + ".old"
    if os.path.exists(old):
        try:
            os.remove(old)
        except OSError:
            old = exe + ".old%d" % int(time.time())
    os.rename(exe, old)
    try:
        os.rename(new_file, exe)
    except OSError:
        os.rename(old, exe)          # repõe a versão anterior
        raise
    return exe
