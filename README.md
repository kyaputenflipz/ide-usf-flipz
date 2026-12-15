# Stethoscore

**Stethoscore** (estetoscópio + score) é um programa para Windows que calcula o **IDE (Índice de Desempenho da Equipa)** de cada médico de família
a partir do MIM@UF (relatórios P02.01.R03 e P02.01.R01), sem browser automatizado e sem precisar de
direitos de administrador.

- Cores por indicador (esperado / aceitável / fora), análise por médico e visão geral da USF
- Incentivos estimados a partir do IDE médio da USF
- Exportação em PDF
- Português (pt-PT) e inglês
- Atualização automática a partir das versões publicadas aqui

Não guarda nem trata dados de utentes. As credenciais do MIM@UF nunca fazem parte do código.

## Descarregar

A última versão do `Stethoscore.exe` está em **[Releases](../../releases/latest)**.

## Como sai uma versão nova

1. As alterações são propostas num *pull request*; o GitHub compila o `.exe` para teste (separador **Checks** → *Artifacts*).
2. Quando o pull request é aceite (**Merge**) e a versão em `stethoscore/app.py` (`VERSION = "x.y.z"`) é nova,
   o GitHub publica automaticamente a versão `vx.y.z` com o `.exe` e o texto de `NOVIDADES.md`.
3. Os programas instalados mostram o botão **Nova versão** e atualizam-se com um clique.

Para compilar à mão num PC com Python: `build.bat`.

## Estrutura

- `stethoscore/app.py` – servidor local e janela (Edge em modo aplicação), definições, PDF, atualizações
- `stethoscore/portal.py` – ligação ao MIM@UF (MicroStrategy) só com pedidos HTTP
- `stethoscore/updater.py` – verificação e instalação de versões novas
- `stethoscore/web/` – interface
- `stethoscore/default_indicators.json` – indicadores, limites e pesos de origem

## Licença

Código aberto sob a licença [MIT](LICENSE): pode ser usado, alterado e partilhado livremente,
desde que se mantenha o aviso de autoria. Sem garantias.

Projeto independente, sem ligação à SPMS, ao SNS ou à ACSS. MIM@UF e MicroStrategy pertencem aos
respetivos titulares.

Criado por José Filipe Pinheiro – kyaputenflipz.
