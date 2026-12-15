"""Mensagens do programa (pt-PT por defeito; inglês opcional)."""

LANG = {"value": "pt"}

MSG = {
    "pt": {
        "bad_state": "Resposta inesperada do portal (sem estado de página).",
        "http_error": "O portal respondeu com erro {code}.",
        "no_network": "Não foi possível ligar ao MIM@UF. Este computador tem acesso à rede da saúde (RIS)?",
        "login_refused": "Login recusado. Verifique o utilizador e a password.",
        "too_slow": "O relatório está a demorar demasiado. Tente novamente daqui a pouco.",
        "no_month": "O mês {period} ainda não tem dados no MIM@UF. Experimente um mês anterior.",
        "empty_report": "O relatório de {period} veio sem dados. Pode ainda não estar disponível.",
        "no_doctors": "Não encontrei médicos no relatório.",
        "no_flutuante": "Não encontrei a opção FLUTUANTE no relatório.",
        "no_data_for": "O portal não devolveu dados para {name}.",
        "incomplete": "Leitura incompleta para {name} ({got} de {total} indicadores).",
        "p_login": "A iniciar sessão…",
        "p_open": "A abrir o relatório P02.01.R03 ({period})…",
        "p_found": "{n} médicos encontrados.",
        "p_reading": "A ler {name}…",
        "p_done": "Concluído.",
        "p_prepare": "A preparar…",
        "unexpected": "Erro inesperado: {err}. Detalhes em {log}",
        "need_login": "Indique o utilizador e a password.",
        "busy": "Já está a decorrer uma obtenção de dados.",
        "no_run": "Sem dados para esse mês.",
        "admin_wrong": "Utilizador ou palavra-passe errados.",
        "admin_expired": "Sessão de administração expirada.",
        "nothing": "Nada para exportar.",
        "no_edge": "Não encontrei o Microsoft Edge para criar o PDF.",
        "pdf_failed": "O Edge não conseguiu criar o PDF.",
        "open_exe": "Abra a aplicação pelo IDE USF.exe",
        "dlg_save": "Guardar PDF",
        "dlg_folder": "Escolha a pasta para guardar os PDF",
    },
    "en": {
        "bad_state": "Unexpected response from the portal (no page state).",
        "http_error": "The portal returned error {code}.",
        "no_network": "Couldn't connect to MIM@UF. Does this computer have access to the health network (RIS)?",
        "login_refused": "Login refused. Check the username and password.",
        "too_slow": "The report is taking too long. Please try again shortly.",
        "no_month": "{period} has no data in MIM@UF yet. Try an earlier month.",
        "empty_report": "The {period} report came back empty. It may not be available yet.",
        "no_doctors": "No doctors found in the report.",
        "no_flutuante": "The FLUTUANTE option wasn't found in the report.",
        "no_data_for": "The portal returned no data for {name}.",
        "incomplete": "Incomplete read for {name} ({got} of {total} indicators).",
        "p_login": "Signing in…",
        "p_open": "Opening report P02.01.R03 ({period})…",
        "p_found": "{n} doctors found.",
        "p_reading": "Reading {name}…",
        "p_done": "Done.",
        "p_prepare": "Preparing…",
        "unexpected": "Unexpected error: {err}. Details in {log}",
        "need_login": "Enter the username and password.",
        "busy": "A data fetch is already running.",
        "no_run": "No data for that month.",
        "admin_wrong": "Wrong username or password.",
        "admin_expired": "Admin session expired.",
        "nothing": "Nothing to export.",
        "no_edge": "Microsoft Edge wasn't found, so the PDF can't be created.",
        "pdf_failed": "Edge couldn't create the PDF.",
        "open_exe": "Open the app with IDE USF.exe",
        "dlg_save": "Save PDF",
        "dlg_folder": "Choose the folder to save the PDFs in",
    },
}


def M(key, **kw):
    table = MSG.get(LANG["value"], MSG["pt"])
    text = table.get(key) or MSG["pt"].get(key, key)
    return text.format(**kw) if kw else text
