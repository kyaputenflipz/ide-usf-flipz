"""Só no Windows (corre no GitHub): o script de troca espera que o .exe fique livre,
põe o novo no lugar, arranca-o e apaga-se."""
import ctypes
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "stethoscore"))
import updater  # noqa: E402

if os.name != "nt":
    print("só no Windows")
    sys.exit(0)

d = tempfile.mkdtemp(prefix="pasta com espaços ")
exe = os.path.join(d, "Stethoscore.exe")
new = exe + ".new"
sysdir = os.path.join(os.environ["SystemRoot"], "System32")
shutil.copy(os.path.join(sysdir, "hostname.exe"), exe)
shutil.copy(os.path.join(sysdir, "whoami.exe"), new)
want = open(new, "rb").read()

# bloqueia o .exe durante 4 s, como o Windows faz a um programa aberto numa pasta de rede
k32 = ctypes.windll.kernel32
k32.CreateFileW.restype = ctypes.c_void_p
h = k32.CreateFileW(exe, 0x80000000, 0, None, 3, 0x80, None)   # GENERIC_READ, sem partilha
assert h not in (None, ctypes.c_void_p(-1).value), "não consegui bloquear o ficheiro"
threading.Timer(4, lambda: k32.CloseHandle(ctypes.c_void_p(h))).start()

sys.frozen = True
sys.executable = exe
log = os.path.join(d, "registo.log")
script = updater.swap_script(new, log_file=log, tries=20)
t0 = time.time()
subprocess.run(["cmd.exe", "/c", script], cwd=os.path.dirname(script), timeout=60)
took = time.time() - t0
assert open(exe, "rb").read() == want, "o .exe não foi trocado"
assert not os.path.exists(new), "o .new ficou para trás"
assert took >= 3, f"não esperou pelo desbloqueio ({took:.1f}s)"
time.sleep(1)
assert not os.path.exists(script), "o script não se apagou"
print(f"ok: trocado ao fim de {took:.1f}s")
