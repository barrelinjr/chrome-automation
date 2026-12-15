# chrome-automation

Automação de navegador Chrome via **CDP (Chrome DevTools Protocol)**, em Node.js puro — **sem dependências externas**. Controla o Chrome de verdade: navegar, clicar, digitar, ler texto, tirar print e pesquisar/tocar no YouTube.

Requisitos: **Node.js 22+** (usa `WebSocket` e `fetch` nativos) e Google Chrome instalado.

## Início rápido

```powershell
cd chrome-automation

# 1. Sobe o Chrome com depuração (reaproveita se já houver um na porta 9222)
node cli.mjs launch

# 2. Pesquisa no YouTube e lista os resultados
node cli.mjs youtube "Bohemian Rhapsody Queen"

# 3. Pesquisa e dá play no primeiro resultado
node cli.mjs play "Bohemian Rhapsody Queen"
```

> O `launch` usa um perfil temporário separado (`%TEMP%\dsh-chrome-profile`), então não mexe no seu Chrome normal nem nos seus logins. Para usar seu perfil real, passe `--profile "C:\caminho\do\perfil"`.

## Painel no Windows (`.bat`)

Para não digitar comandos, use o painel:

```powershell
.\"Abrir Painel.bat"
```

Ou dê **duplo clique** em `Abrir Painel.bat` no Explorer. Ele abre um menu no console com as mesmas funções da CLI (abrir Chrome, pesquisar/tocar no YouTube, navegar, clicar, digitar, ler texto, tirar print, executar JavaScript e gerenciar abas).

- Usa o **PowerShell 5.1** nativo do Windows + Node.js; não precisa instalar `pwsh`.
- Para um atalho na Área de Trabalho, copie a pasta `chrome-automation` e crie um `.bat` que chame `%~dp0chrome-automation\painel.ps1`.
- Teste rápido do painel sem abrir o menu: `powershell -ExecutionPolicy Bypass -File painel.ps1 -SelfTest`

## Comandos

| Comando | O que faz |
|---|---|
| `node cli.mjs status` | Versão do Chrome + abas abertas |
| `node cli.mjs launch [url]` | Sobe o Chrome com depuração (porta 9222) e abre `url` opcional |
| `node cli.mjs tabs` | Lista as abas (índice, título, URL, id) |
| `node cli.mjs newtab <url>` | Abre uma aba nova |
| `node cli.mjs navigate <url>` | Navega a aba selecionada |
| `node cli.mjs activate` | Traz a aba selecionada para frente (clique/digitação já fazem isso) |
| `node cli.mjs click <selector>` | Clique real em um elemento CSS |
| `node cli.mjs type <selector> <texto>` | Foca, limpa e digita (`--enter` envia Enter, `--no-clear` não limpa) |
| `node cli.mjs text [selector]` | Texto visível do elemento (ou da página inteira) |
| `node cli.mjs eval <js>` | Avalia JavaScript na página (`--json` formata) |
| `node cli.mjs screenshot <arquivo.png>` | Print da aba (`--full` captura a página inteira) |
| `node cli.mjs close-tab [aba]` | Fecha uma aba |
| `node cli.mjs youtube <pesquisa>` | Pesquisa no YouTube e lista os resultados (`--n 8`) |
| `node cli.mjs play <pesquisa>` | Pesquisa e dá play no primeiro resultado |

### Flags

- `--port <n>` — porta de depuração (padrão `9222`, ou env `CHROME_DEBUG_PORT`)
- `--host <host>` — host do CDP (padrão `127.0.0.1`)
- `--tab <índice|id|texto>` — escolhe a aba (índice, id ou trecho de título/URL); sem isso usa a primeira. A ordem dos índices pode mudar quando uma aba é ativada — prefira id ou trecho de título/URL em fluxos com várias abas.
- `--profile <dir>` — pasta de perfil para o `launch`
- `--headless` — sobe o Chrome sem janela (`launch`)

## Exemplos

```powershell
# Listar abas e ver qual é a do YouTube
node cli.mjs tabs

# Navegar para uma página
node cli.mjs navigate https://example.com

# Ler todo o texto da página
node cli.mjs text

# Digitar numa busca do Google (no site que estiver aberto)
node cli.mjs type "textarea[name=q]" "clima em São Paulo" --enter

# Clicar num botão e ler o resultado
node cli.mjs click "#botao-enviar"
node cli.mjs text "#resultado"

# Print da tela inteira
node cli.mjs screenshot prints\pagina.png --full

# Rodar JS arbitrário
node cli.mjs eval "document.title"
node cli.mjs eval "JSON.stringify([...document.querySelectorAll('h2')].map(e => e.textContent))" --json

# Escolher a aba pelo título
node cli.mjs --tab YouTube text "ytd-video-renderer"
```

## Usar como biblioteca

```js
import { Browser, launchChrome } from './src/browser.mjs';
import { searchYouTube, playFirstYouTubeResult } from './src/youtube.mjs';

await launchChrome({ port: 9222 });
const browser = new Browser({ port: 9222 });
try {
  await browser.connect();
  const results = await searchYouTube(browser, 'Bohemian Rhapsody Queen');
  console.log(results);
  // await playFirstYouTubeResult(browser, 'Bohemian Rhapsody Queen');
  // await browser.click('#algum-botao');
  // await browser.type('input[name="q"]', 'texto', { enter: true });
} finally {
  await browser.close();
}
```

## Teste

```powershell
node test/selftest.mjs
```

O teste sobe uma página local e valida navegação, digitação, clique, leitura de texto e print — sem depender de internet. Ele sobe/reaproveita o Chrome com depuração na porta 9222.

## Como funciona

- `src/cdp.mjs` — cliente WebSocket mínimo: `send()`, `evaluate()`, eventos.
- `src/browser.mjs` — descoberta/launch do Chrome, seleção de abas e ações reais de página (mouse/teclado via `Input.*`, print via `Page.captureScreenshot`).
- `src/youtube.mjs` — helpers de pesquisa e play no YouTube.
- `cli.mjs` — interface de linha de comando.

Limitações conhecidas: o clique/digitação são reais via CDP, mas não há espera inteligente por animações (use `waitForReady` ou pequenos `sleep` em fluxos mais complexos); CAPTCHAs e logins exigem ação humana; o perfil temporário não tem seus cookies/logins.
