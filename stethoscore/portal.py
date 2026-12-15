"""Cliente MIM@UF (MicroStrategy Web) para os relatórios P02.01.R03 e P02.01.R01.

Faz, sem browser, o mesmo que um utilizador faz no portal:
login -> projeto -> executar relatório -> responder aos prompts (mês/ano e
grupo de indicadores) -> para cada médico: escolher FLUTUANTE + médico ->
ler todas as páginas da tabela; depois FIXO + médico para os indicadores que
só existem em FX (vacina da gripe, 435).
No fim, o P02.01.R01 (indicadores da unidade) dá os internamentos evitáveis
(365), que só existem ao nível da unidade e chegam com meses de atraso.

Só usa a biblioteca padrão do Python.
"""
from __future__ import annotations

import html as htmlmod
import http.cookiejar
import re
import time
import urllib.parse
import urllib.request

from messages import M

BASE = "https://mimuf-norte.min-saude.pt/MicroStrategy/asp/"
PROJECT = "MIM@UF - Hierarquia dos Locais 2015"
REPORT_ID = "D761769B4245AEFD99D872B672A75A10"  # P02.01.R03
R01_ID = "CEC75FBF4408D5B19C0568B8B3F00D83"     # P02.01.R01
R03_ALIAS = "P02***.01***.R03***. Indicadores por lista de utentes de médico"
R01_ALIAS = "P02***.01***.R01***. Indicadores da unidade funcional"

# Indicadores que não vêm na vista FL do R03
FX_CODES = ("2020.435.01 FX",)            # vacina da gripe: só em FX (desde janeiro)
UNIT_CODE = "2017.365.01 FL"              # internamentos evitáveis: só da unidade (R01)
R01_LOOKBACK = 14                         # meses a recuar à procura de dados do 365
R01_RECHECK_DAYS = 7                      # meses sem dados voltam a ser verificados após N dias
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130.0 Safari/537.36")

PROMPT_MES = "CA4A21724FD36CB2CAF3AF9C2F293822"
PROMPT_GRUPO = "6340279E4A92244B8EBEE894F7F1E5AA"
DOCTOR_ATTR = "833A9A8340E6AE6C5B062B86BB64FEFE"

CODE_RE = re.compile(r">(\d{4}\.\d{3}\.\d{2} F[LX])<")

# Respostas aos prompts, tal como o browser as envia
EV_MES = ('-4098001*.Main***.aspx***.report***.frame***.rb***.rb***_ep***.pb***_CA4A21724FD36CB2CAF3AF9C2F293822@0@10***.4098001*.answerOptions*.2*.answerFormat*.1*.answer*.***<rsl lcl="1046">***<pa key="CA4A21724FD36CB2CAF3AF9C2F293822@0@10">***<exp >***<nd et="14" nt="4" dmt="1" ddt="***-1">***<nd et="5" nt="4" dmt="1" ddt="***-1">***<nd et="1" nt="5" dmt="1" ddt="***-1">***<at did="D966F5FF486FE74847089F90A5EF471D" tp="12" stp="3072" n="Mês" disp***_n="Mês">***</at>***</nd>***<nd et="1" nt="2" dmt="1" ddt="***-1">***<mi >***<es >***<at did="D966F5FF486FE74847089F90A5EF471D" tp="12" stp="3072" n="Mês" disp***_n="Mês">***</at>***<e ei="D966F5FF486FE74847089F90A5EF471D:__MES__" emt="1" disp***_n="__ANO__***-__MM__">***</e>***</es>***</mi>***</nd>***<op fnt="22">***</op>***</nd>***<op fnt="19">***</op>***</nd>***</exp>***</pa>***</rsl>*.promptAnswerName*.*.isDefaultPromptAnswer*.0*.promptAnswerID*.*.answerByID*.*.promptAnswerIsAutoClose*.0*.promptAnswerAction*.null.4098001*.Main***.aspx***.report***.frame***.rb***.rb***_ep***.pb***_9C9EFB6E4278D0B9F86BF59283A0B4DE@0@10***.4098001*.answerOptions***_1*.2*.answerFormat***_1*.1*.answer***_1*.8EDC50504220D3395E64869D3AB0BE9C:__ANO__~1048576~__ANO__*.promptAnswerName***_1*.*.isDefaultPromptAnswer***_1*.0*.promptAnswerID***_1*.*.answerByID***_1*.*.promptAnswerIsAutoClose***_1*.0*.promptAnswerAction***_1*.null.8001*.Main***.aspx***.report***.frame***.rb***.rb***_ep***.8001*.useSetAnswers*.true*.alias*.P02***.01***.R03***. Indicadores por lista de utentes de médico_')
EV_GRUPO = ('-4098001*.Main***.aspx***.report***.frame***.rb***.rb***_ep***.pb***_6340279E4A92244B8EBEE894F7F1E5AA@0@10***.4098001*.answerOptions***_2*.2*.answerFormat***_2*.1*.answer***_2*.76F267DF486EB7C7151321BF8B280B24:27~1048576~Todos os Indicadores*.promptAnswerName***_2*.*.isDefaultPromptAnswer***_2*.0*.promptAnswerID***_2*.*.answerByID***_2*.*.promptAnswerIsAutoClose***_2*.0*.promptAnswerAction***_2*.null.8001*.Main***.aspx***.report***.frame***.rb***.rb***_ep***.8001*.useSetAnswers*.true*.alias*.P02***.01***.R03***. Indicadores por lista de utentes de médico_')

SKIP_DOCTOR_WORDS = ("SEM MEDICO", "SEM MÉDICO", "DESCONHECIDO")


class PortalError(Exception):
    """Erro com mensagem para mostrar ao utilizador.

    kind: 'no_month' (o mês não existe no MIM@UF), 'empty' (relatório sem dados),
          'server' (erro do servidor do MIM@UF), 'network', 'login' ou 'other'."""

    def __init__(self, msg, kind="other"):
        super().__init__(msg)
        self.kind = kind


class Cancelled(Exception):
    """O utilizador carregou em Parar."""


# Textos que o MicroStrategy mostra quando o servidor falha ao gerar o relatório
SERVER_ERROR_MARKERS = ("Erro nos resultados do relat", "não podem ser recuperados",
                        "Intelligence Server", "mstrAlert", "Ocorreu um erro")


def server_failed(page: str) -> bool:
    return not has_data(page) and any(mk in page for mk in SERVER_ERROR_MARKERS)


def pt_number(s: str):
    """'1.331,00' -> 1331.0 ; '77,115' -> 77.115 ; '' -> None"""
    s = (s or "").replace("\xa0", " ").strip()
    if not s or s in ("-", "--"):
        return None
    try:
        return float(s.replace(".", "").replace(",", "."))
    except ValueError:
        return None


def has_data(page: str) -> bool:
    return CODE_RE.search(page) is not None


def state_fields(page: str):
    m = re.search(r'<form id="pageStateForm"[^>]*>(.*?)</form>', page, re.S | re.I)
    if not m:
        raise PortalError(M("bad_state"))
    out = []
    for n, v in re.findall(r'<input name="([^"]*)" value="([^"]*)"', m.group(1)):
        if n in ("evt", "src", "5005"):
            continue
        out.append((n, htmlmod.unescape(v)))
    return out


def parse_rows(page: str, rows: dict):
    """Lê as linhas da tabela: código -> {nome, num, den, valor}."""
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", page, re.S | re.I):
        c = CODE_RE.search(tr)
        if not c:
            continue
        tds = [htmlmod.unescape(t).strip() for t in re.findall(r"<TD[^>]*>([^<]*)</TD>", tr, re.I)]
        code = c.group(1)
        try:
            i = tds.index(code)
        except ValueError:
            continue
        name = tds[i + 1] if len(tds) > i + 1 else ""
        nums = tds[-3:] if len(tds) >= i + 5 else [None, None, tds[-1]]
        rows[code] = {
            "nome": name,
            "num": pt_number(nums[0]) if nums[0] is not None else None,
            "den": pt_number(nums[1]) if nums[1] is not None else None,
            "valor": pt_number(nums[2]),
        }


def doctors_in(page: str):
    out = []
    pat = r'<option[^>]*value="(4[^"]*' + DOCTOR_ATTR + r';[^"]*)"[^>]*>([^<]*)</option>'
    for val, name in re.findall(pat, page):
        name = htmlmod.unescape(name).replace("\xa0", " ").strip()
        out.append((htmlmod.unescape(val), name))
    return out


def is_real_doctor(name: str) -> bool:
    n = name.upper()
    n = n.replace("É", "E")
    return not any(w.replace("É", "E") in n for w in SKIP_DOCTOR_WORDS)


class MimufClient:
    def __init__(self, base=BASE, log=None, timeout=90):
        self.base = base
        self.timeout = timeout
        self.log = log or (lambda msg: None)
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.session_state = ""
        self.last_page = ""

    # ---------- HTTP ----------
    def _open(self, req):
        req.add_header("User-Agent", UA)
        req.add_header("Accept-Language", "pt-PT,pt;q=0.9")
        try:
            with self.opener.open(req, timeout=self.timeout) as r:
                data = r.read()
                charset = r.headers.get_content_charset() or "utf-8"
        except urllib.error.HTTPError as e:
            raise PortalError(M("http_error", code=e.code), "server" if e.code >= 500 else "other") from e
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise PortalError(M("no_network"), "network") from e
        page = data.decode(charset, errors="replace")
        self.last_page = page
        for ss in re.findall(r"microstrategy\.sessionState = '([^']*)'", page)[-1:]:
            self.session_state = ss
        return page

    def get(self, url):
        if not url.startswith("http"):
            url = self.base + url
        return self._open(urllib.request.Request(url))

    def post(self, pairs):
        body = urllib.parse.urlencode(pairs, quote_via=urllib.parse.quote).encode("utf-8")
        req = urllib.request.Request(self.base + "Main.aspx", data=body, method="POST")
        req.add_header("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
        return self._open(req)

    # ---------- passos ----------
    def login(self, user, password):
        self.log(M("p_login"))
        self.get(self.base)
        page = self.post([
            ("Uid", user), ("Pwd", password), ("ConnMode", "1"), ("3054", "Login"),
            ("evt", "3054"), ("src", "Main.aspx.3054"), ("target", "evt=3001&src=Main.aspx.3001"),
            ("key", ""), ("Port", "0"), ("Project", ""), ("Server", ""),
            ("Main.aspx", "*0"), ("login", "*-1.*-1.0.0.0"),
        ])
        m = re.search(r"Server=([A-Za-z0-9\-]+)", page)
        if not m:
            raise PortalError(M("login_refused"), "login")
        server = m.group(1)
        q = urllib.parse.urlencode({"evt": "3010", "src": "Main.aspx.3010", "Port": "0",
                                    "Project": PROJECT, "Server": server, "loginReq": "true"})
        self.get("Main.aspx?" + q)

    def _answer(self, page, events):
        pairs = [("promptLoaded", "true"), ("events", events), ("evt", "1024001"),
                 ("src", "Main.aspx.report.frame.rb.1024001"), ("1024001", "1"), ("evtorder", "1024001")]
        return self.post(pairs + state_fields(page))

    def _wait(self, page):
        for _ in range(60):
            if has_data(page) or "Executando" not in page:
                return page
            time.sleep(2)
            m = re.search(r'location\.replace\("(Main\.aspx\?evt=5005[^"]*)"', page)
            if not m:
                return page
            page = self.get(m.group(1))
        raise PortalError(M("too_slow"), "server")

    def open_report(self, period: str, report_id=REPORT_ID, alias=R03_ALIAS, quiet=False):
        """period = 'AAAA-MM'. Devolve a página do relatório já com dados."""
        ano, mm = period.split("-")
        ev = EV_MES.replace("__MES__", ano + mm).replace("__ANO__", ano).replace("__MM__", mm)
        ev_grupo = EV_GRUPO
        if alias != R03_ALIAS:
            ev = ev.replace(R03_ALIAS, alias)
            ev_grupo = ev_grupo.replace(R03_ALIAS, alias)
        if not quiet:
            self.log(M("p_open", period=period))
        page = self.get(f"Main.aspx?evt=4001&src=Main.aspx.4001&reportID={report_id}&reportViewMode=1")
        answered_mes = False
        for _ in range(5):
            page = self._wait(page)
            if has_data(page):
                return page
            if PROMPT_MES in page:
                if answered_mes:
                    raise PortalError(M("no_month", period=period), "no_month")
                answered_mes = True
                page = self._answer(page, ev)
            elif PROMPT_GRUPO in page:
                page = self._answer(page, ev_grupo)
            else:
                break
        page = self._wait(page)
        if server_failed(page):
            raise PortalError(M("server_error", period=period), "server")
        if not has_data(page):
            raise PortalError(M("empty_report", period=period), "empty")
        return page

    def switch(self, page, doctor_val, tipo_val):
        """Muda o page-by (médico e/ou tipo FL/FX). doctor_val=None mantém o atual."""
        pairs = [("method", "post"), ("iframe", "true"), ("evt", "20003"),
                 ("src", "Main.aspx.report.frame.pbb.20003"), ("autoSubmit", "1")]
        pairs += state_fields(page)
        pairs.append(("UniqueReportID", "{'items':{'0,0':{}},'units':null,'page':'0,0'}"))
        for sel in re.findall(r'<select id="elemKey"[^>]*>(.*?)</select>', page, re.S):
            m = re.search(r'<option selected="1" value="([^"]*)"', sel) or re.search(r'<option[^>]*value="([^"]*)"', sel)
            val = htmlmod.unescape(m.group(1)) if m else ""
            if val.startswith("4") and doctor_val:
                val = doctor_val
            elif val.startswith("2"):
                val = tipo_val
            pairs.append(("elemKey", val))
        pairs += [("sessionState", self.session_state), ("xhr", "true")]
        return self.post(pairs)

    def read_all_pages(self, page):
        rows = {}
        parse_rows(page, rows)
        last = max([int(y) for y in re.findall(
            r"evt=4050&(?:amp;)?src=Main\.aspx\.report\.frame\.rb\.4050&(?:amp;)?yPos=(\d+)", page)] or [0])
        for y in range(1, last + 1):
            pairs = [("iframe", "true"), ("evt", "4050"), ("src", "Main.aspx.report.frame.rb.4050"),
                     ("yPos", str(y)), ("xPos", "0")] + state_fields(page)
            page = self.post(pairs)
            parse_rows(page, rows)
        m = re.search(r"Linhas de dados: \d+ - \d+ de (\d+)", page)
        total = int(m.group(1)) if m else None
        return rows, total, page

    def _last_ypos(self, page):
        return max([int(y) for y in re.findall(
            r"evt=4050&(?:amp;)?src=Main\.aspx\.report\.frame\.rb\.4050&(?:amp;)?yPos=(\d+)", page)] or [0])

    def read_until(self, page, codes):
        """Lê páginas só até encontrar todos os códigos pedidos (mais rápido)."""
        rows = {}
        parse_rows(page, rows)
        last = self._last_ypos(page)
        y = 0
        while not all(c in rows for c in codes) and y < last:
            y += 1
            pairs = [("iframe", "true"), ("evt", "4050"), ("src", "Main.aspx.report.frame.rb.4050"),
                     ("yPos", str(y)), ("xPos", "0")] + state_fields(page)
            page = self.post(pairs)
            parse_rows(page, rows)
        return {c: rows[c] for c in codes if c in rows}, page

    def logout(self):
        try:
            self.get("Main.aspx?evt=3008&src=Main.aspx.3008")
        except Exception:
            pass


def _months_back(period, n):
    ano, mm = (int(x) for x in period.split("-"))
    for _ in range(n):
        yield f"{ano:04d}-{mm:02d}"
        mm -= 1
        if mm == 0:
            ano, mm = ano - 1, 12


def _fresh(day, days):
    try:
        return time.time() - time.mktime(time.strptime(day, "%Y-%m-%d")) < days * 86400
    except (TypeError, ValueError):
        return False


def fetch_unit_365(client, period, cache, dump=None):
    """Procura o valor da unidade do indicador 365 no P02.01.R01, do mês pedido
    para trás, até encontrar um mês com dados. Devolve (mês, linha) ou (None, None).
    `cache` (dict) guarda o que já se sabe por mês, para não repetir pedidos."""
    today = time.strftime("%Y-%m-%d")
    empties = []
    for m in _months_back(period, R01_LOOKBACK):
        c = cache.get(m)
        if c and c.get("valor") is not None:
            return m, c
        if c and c.get("sem_dados") and _fresh(c["sem_dados"], R01_RECHECK_DAYS):
            continue
        client.log(M("p_r01", period=m))
        try:
            page = client.open_report(m, report_id=R01_ID, alias=R01_ALIAS, quiet=True)
            fl = re.search(r'value="(2[^"]*;FLUTUANTE)"', page)
            if fl and UNIT_CODE not in page:
                page = client.switch(page, None, htmlmod.unescape(fl.group(1)))
            rows, page = client.read_until(page, (UNIT_CODE,))
        except PortalError as e:
            msg = str(e)
            if dump and e.kind != "no_month":
                dump("r01_" + m, client.last_page, msg)
            if e.kind == "no_month":
                cache[m] = {"sem_dados": today}
                continue
            if e.kind == "empty":
                empties.append(m)
                if len(empties) >= 3:   # três meses seguidos sem nada: o problema não é o mês
                    for x in empties:
                        cache.pop(x, None)
                    raise
                cache[m] = {"sem_dados": today}
                continue
            raise
        row = rows.get(UNIT_CODE)
        if row and row.get("valor") is not None:
            cache[m] = dict(row)
            return m, cache[m]
        if dump and not row and m == period:   # uma amostra chega para perceber o que veio
            dump("r01_" + m, page, "indicador 365 não encontrado")
        cache[m] = {"sem_dados": today}
    return None, None


def fetch_period(client, period, progress=None, r01_cache=None, dump=None):
    """Lê um mês com uma sessão já iniciada. Devolve o dicionário do mês."""
    progress = progress or (lambda e: None)
    dump = dump or (lambda *a: None)
    r01_cache = {} if r01_cache is None else r01_cache
    avisos = []
    page = client.open_report(period)
    docs = [(v, n) for v, n in doctors_in(page) if is_real_doctor(n)]
    if not docs:
        raise PortalError(M("no_doctors"))
    m = re.search(r'value="(2[^"]*;FLUTUANTE)"', page)
    if not m:
        raise PortalError(M("no_flutuante"))
    tipo = htmlmod.unescape(m.group(1))
    mfx = re.search(r'value="(2[^"]*;FIXO)"', page)
    tipo_fx = htmlmod.unescape(mfx.group(1)) if mfx else None
    fx_ok = tipo_fx is not None
    if not fx_ok:
        avisos.append(M("w_fx"))
    result = []
    progress({"msg": M("p_found", n=len(docs)), "done": 0, "total": len(docs)})
    for i, (val, name) in enumerate(docs, 1):
        progress({"msg": M("p_reading", name=name), "done": i - 1, "total": len(docs)})
        page = client.switch(page, val, tipo)
        if not has_data(page):
            if server_failed(page):
                raise PortalError(M("server_error", period=period), "server")
            raise PortalError(M("no_data_for", name=name))
        rows, total, page = client.read_all_pages(page)
        if total and len(rows) < total:
            raise PortalError(M("incomplete", name=name, got=len(rows), total=total))
        # Indicadores que só existem em FX (não interrompe se falhar)
        if fx_ok:
            try:
                page = client.switch(page, val, tipo_fx)
                fx_rows, page = client.read_until(page, FX_CODES)
                rows.update(fx_rows)
            except PortalError as e:
                dump("fx_" + str(i), client.last_page, str(e))
                avisos.append(M("w_fx"))
                fx_ok = False
        result.append({"raw_name": name, "rows": rows})
    progress({"msg": M("p_unit"), "done": len(docs), "total": len(docs)})
    unit = {}
    try:
        m365, row = fetch_unit_365(client, period, r01_cache, dump)
        if row:
            unit[UNIT_CODE] = dict(row, periodo=m365)
            for d in result:
                d["rows"][UNIT_CODE] = dict(unit[UNIT_CODE], unidade=True)
        else:
            avisos.append(M("w_365_none"))
    except PortalError as e:
        dump("r01_erro", client.last_page, str(e))
        avisos.append(M("w_365_fail"))
    progress({"msg": M("p_done"), "done": len(docs), "total": len(docs)})
    return {"period": period, "fetched_at": time.strftime("%Y-%m-%d %H:%M"), "doctors": result,
            "unit": unit, "avisos": sorted(set(avisos), key=avisos.index)}


def fetch_month(user, password, period, base=BASE, progress=None, r01_cache=None, dump=None):
    """Descarrega todos os médicos de um mês (abre e fecha a sessão).

    progress(dict) recebe eventos: {'msg':..., 'done':n, 'total':n}
    r01_cache: dict (persistido pelo chamador) com o 365 da unidade por mês.
    dump(nome, html, motivo): guarda páginas para diagnóstico quando algo extra falha.
    """
    progress = progress or (lambda e: None)
    client = MimufClient(base=base, log=lambda m: progress({"msg": m}))
    try:
        client.login(user, password)
        return fetch_period(client, period, progress, r01_cache, dump)
    finally:
        client.logout()


def compare_runs(old, new):
    """Quantos valores mudaram entre duas obtenções do mesmo mês (0 = iguais)."""
    def flat(run):
        out = {}
        for d in (run or {}).get("doctors") or []:
            for code, r in (d.get("rows") or {}).items():
                out[(d.get("raw_name"), code)] = (r.get("num"), r.get("den"), r.get("valor"))
        return out
    a, b = flat(old), flat(new)
    return sum(1 for k in set(a) | set(b) if a.get(k) != b.get(k))


AUTO_MAX_MONTHS = 12        # no máximo recua um ano
AUTO_MAX_MISSING = 3        # meses seguidos sem relatório antes de desistir


def fetch_auto(user, password, start, load_stored, save, base=BASE, progress=None,
               r01_cache=None, dump=None):
    """Atualização automática: do mês `start` para trás.

    - mês que ainda não existe no MIM@UF: passa ao anterior (até AUTO_MAX_MISSING seguidos);
    - mês novo ou com valores diferentes do que está guardado: guarda e continua para trás;
    - mês igual ao guardado: pára (os anteriores já estão em dia);
    - erro do servidor / rede / login: pára e diz porquê.
    Devolve (resumo, erro): resumo = [{'period','status','n'}], erro = PortalError ou None.
    """
    progress = progress or (lambda e: None)
    summary = []
    current = {"period": start}

    def prog(e):
        progress(dict(e, period=current["period"]))

    client = MimufClient(base=base, log=lambda m: prog({"msg": m}))
    missing = 0
    try:
        client.login(user, password)
        first_year = None
        for period in _months_back(start, AUTO_MAX_MONTHS):
            if first_year and period[:4] != first_year:
                # não passa para o ano anterior ao do mês mais recente encontrado
                summary.append({"period": period, "status": "year_start"})
                break
            current["period"] = period
            try:
                res = fetch_period(client, period, prog, r01_cache, dump)
            except PortalError as e:
                if e.kind in ("no_month", "empty") and not any(x["status"] in ("new", "changed", "same") for x in summary):
                    summary.append({"period": period, "status": "unavailable"})
                    missing += 1
                    if missing >= AUTO_MAX_MISSING:
                        summary.append({"period": period, "status": "gave_up", "n": missing})
                        break
                    continue
                summary.append({"period": period, "status": "error", "kind": e.kind})
                return summary, e
            first_year = first_year or period[:4]
            old = load_stored(period)
            n = compare_runs(old, res) if old else None
            if old and n == 0:
                summary.append({"period": period, "status": "same"})
                break
            save(res)
            summary.append({"period": period, "status": "changed" if old else "new", "n": n or 0,
                            "avisos": res.get("avisos") or []})
        else:
            summary.append({"period": current["period"], "status": "limit", "n": AUTO_MAX_MONTHS})
        return summary, None
    finally:
        client.logout()
