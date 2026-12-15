<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logotipo-escuro.png">
    <img src="docs/logotipo.png" alt="Stethoscore" width="440">
  </picture>
</p>

<p align="center">
  <b>O IDE de cada médico de família, a partir do MIM@UF, num clique.</b><br>
  Estetoscópio + score: auscultar os indicadores da USF.
</p>

<p align="center">
  <a href="../../releases/latest"><img alt="Última versão" src="https://img.shields.io/github/v/release/kyaputenflipz/stethoscore?label=vers%C3%A3o&color=1F2A5C"></a>
  <img alt="Windows" src="https://img.shields.io/badge/Windows-sem%20admin-1F2A5C">
  <a href="LICENSE"><img alt="Licença MIT" src="https://img.shields.io/badge/licen%C3%A7a-MIT-E2554B"></a>
</p>

<p align="center">
  <img src="docs/visao-geral.png" alt="Visão geral da USF: IDE da unidade, compensação e IDE por médico" width="900">
</p>

> As imagens usam dados de exemplo.

## O que faz

**Stethoscore** é um programa para Windows que calcula o **IDE (Índice de Desempenho da Equipa)** de cada
médico de família a partir do MIM@UF (relatórios P02.01.R03 e P02.01.R01), sem browser automatizado e sem
precisar de direitos de administrador.

- **Cores por indicador**: esperado, aceitável ou fora do aceitável
- **Visão geral da USF**: IDE médio, gráfico por médico e mapa de todos os indicadores
- **Análise de cada médico**: pontos fortes, prioridades e o que fazer para melhorar
- **Incentivos estimados** a partir do IDE médio da USF
- **Atualizar automaticamente**: recua do mês atual até encontrar relatórios e pára quando nada mudou
- **PDF** da USF e de cada médico
- Português (pt-PT) e inglês, tema claro e escuro
- **Atualiza-se sozinho** a partir das versões publicadas aqui

Não guarda nem trata dados de utentes. As credenciais do MIM@UF nunca fazem parte do código.

<p align="center">
  <img src="docs/medico.png" alt="Página de um médico: IDE, dimensões, compensação e indicadores com cores" width="900">
</p>

## Descarregar e usar

1. Descarregue o **`Stethoscore.exe`** da [última versão](../../releases/latest).
2. Ponha-o numa pasta (pode ser uma pasta partilhada da USF) e abra-o: aparece numa janela própria.
3. Clique em **Obter dados**, escolha **Atualizar automaticamente** e introduza o utilizador do MIM@UF.

<p align="center">
  <img src="docs/obter-dados.png" alt="Janela Obter dados do MIM@UF" width="420">
</p>

Mais pormenores em [LEIA-ME.txt](LEIA-ME.txt).

## Como sai uma versão nova

1. As alterações são propostas num *pull request*; o GitHub compila o `.exe` para teste (separador **Checks** → *Artifacts*).
2. Quando o pull request é aceite (**Merge**) e a versão em `stethoscore/app.py` (`VERSION = "x.y.z"`) é nova,
   o GitHub publica automaticamente a versão `vx.y.z` com o `.exe` e o texto de `NOVIDADES.md`.
3. Os programas instalados mostram o botão **Nova versão** e atualizam-se com um clique.

Para compilar à mão num PC com Python: `build.bat`.

## Estrutura

| Ficheiro | Para que serve |
|---|---|
| `stethoscore/app.py` | Servidor local e janela (Edge em modo aplicação), definições, PDF, atualizações |
| `stethoscore/portal.py` | Ligação ao MIM@UF (MicroStrategy) só com pedidos HTTP |
| `stethoscore/updater.py` | Verificação e instalação de versões novas |
| `stethoscore/web/` | Interface |
| `stethoscore/default_indicators.json` | Indicadores, limites e pesos de origem |

## Licença

Código aberto sob a licença [MIT](LICENSE): pode ser usado, alterado e partilhado livremente,
desde que se mantenha o aviso de autoria. Sem garantias.

Projeto independente, sem ligação à SPMS, ao SNS ou à ACSS. MIM@UF e MicroStrategy pertencem aos
respetivos titulares.

<p align="center">
  <img src="docs/icone.png" alt="" width="48"><br>
  Criado por <b>José Filipe Pinheiro</b> – kyaputenflipz
</p>
