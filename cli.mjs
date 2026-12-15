#!/usr/bin/env node
// CLI de automacao do Chrome via CDP. Sem dependencias externas.

import {
  Browser,
  baseUrl,
  browserVersion,
  closeTarget,
  DEFAULT_HOST,
  DEFAULT_PORT,
  launchChrome,
  openNewTab,
} from './src/browser.mjs';
import { playFirstYouTubeResult, searchYouTube } from './src/youtube.mjs';

const BOOLEAN_FLAGS = new Set(['enter', 'no-clear', 'full', 'json', 'headless', 'help']);

const HELP = `chrome-automation — automacao de navegador via Chrome/CDP

Uso: node cli.mjs <comando> [args] [--port 9222] [--tab <indice|id|texto>]

Comandos:
  status                       Mostra versao do Chrome e abas abertas
  launch [url]                 Sobe o Chrome com depuracao (reaproveita se ja houver)
  tabs                         Lista as abas abertas
  newtab <url>                 Abre uma aba nova
  navigate <url>               Navega a aba selecionada
  activate                     Traz a aba selecionada para frente
  click <selector>             Clique real em um elemento (CSS selector)
  type <selector> <texto>      Digita em um campo [--enter] [--no-clear]
  text [selector]              Extrai o texto visivel (da pagina toda se omitir selector)
  eval <expressao-js>          Avalia JS na pagina [--json]
  screenshot <arquivo.png>     Salva um print da aba [--full]
  close-tab [aba]              Fecha uma aba
  youtube <pesquisa>           Pesquisa no YouTube e lista os resultados [--n 8]
  play <pesquisa>              Pesquisa no YouTube e da play no primeiro resultado

Flags comuns:
  --port <n>                   Porta de depuracao (padrao: 9222 / env CHROME_DEBUG_PORT)
  --host <host>                Host do CDP (padrao: 127.0.0.1)
  --tab <indice|id|texto>      Aba alvo (indice, id ou trecho de titulo/URL)
  --profile <dir>              Perfil do Chrome para o comando launch
  --headless                   Sobe o Chrome sem janela (launch)
`;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        args[key] = true;
      } else {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) args[key] = true;
        else {
          args[key] = next;
          i++;
        }
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function normalizeUrl(input) {
  if (!input) throw new Error('URL nao informada');
  if (/^[a-z][a-z0-9+.-]*:/i.test(input)) return input;
  return `https://${input}`;
}

function printTabs(pages) {
  if (!pages.length) {
    console.log('(nenhuma aba aberta)');
    return;
  }
  pages.forEach((p, i) => {
    console.log(`[${i}] ${p.title || '(sem titulo)'}`);
    console.log(`    ${p.url}`);
    console.log(`    id: ${p.id}`);
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];

  if (!command || command === 'help' || args.help) {
    console.log(HELP);
    return;
  }

  const host = args.host || process.env.CHROME_DEBUG_HOST || DEFAULT_HOST;
  const port = Number(args.port || process.env.CHROME_DEBUG_PORT || DEFAULT_PORT);
  const tab = args.tab;
  const browser = new Browser({ host, port });
  const positional = args._.slice(1);

  try {
    switch (command) {
      case 'status': {
        const version = await browserVersion({ host, port });
        console.log(`CDP: ${baseUrl(port, host)}`);
        console.log(`Navegador: ${version.Browser}`);
        console.log('Abas:');
        printTabs(await browser.tabs());
        break;
      }

      case 'launch': {
        const result = await launchChrome({
          host,
          port,
          profileDir: args.profile,
          headless: Boolean(args.headless),
        });
        console.log(
          result.launched
            ? `Chrome iniciado (pid ${result.pid}).`
            : 'Chrome ja estava rodando com depuracao; reaproveitando.',
        );
        console.log(`CDP: ${baseUrl(port, host)} | ${result.version.Browser}`);
        if (positional[0]) {
          const newTarget = await openNewTab(normalizeUrl(positional[0]), { host, port });
          console.log(`Aba aberta: ${newTarget.id} (${newTarget.url})`);
        }
        break;
      }

      case 'tabs': {
        printTabs(await browser.tabs());
        break;
      }

      case 'newtab': {
        const target = await openNewTab(normalizeUrl(positional[0]), { host, port });
        console.log(`Aba aberta: ${target.id}`);
        console.log(`URL: ${target.url}`);
        break;
      }

      case 'close-tab': {
        const target = await browser.selectTarget(positional[0] ?? tab);
        if (!target) throw new Error('Nenhuma aba para fechar');
        await closeTarget(target.id, { host, port });
        console.log(`Aba fechada: ${target.title || target.url || target.id}`);
        break;
      }

      case 'navigate': {
        await browser.connect(tab);
        const info = await (async () => {
          await browser.navigate(normalizeUrl(positional[0]));
          return browser.info();
        })();
        console.log(`Titulo: ${info.title}`);
        console.log(`URL: ${info.url}`);
        break;
      }

      case 'activate': {
        await browser.connect(tab);
        const visibility = await browser.activate();
        const info = await browser.info();
        console.log(`Aba ativada (visibility=${visibility}): ${info.title}`);
        console.log(`URL: ${info.url}`);
        break;
      }

      case 'click': {
        if (!positional[0]) throw new Error('Informe o selector CSS');
        await browser.connect(tab);
        await browser.click(positional[0]);
        const info = await browser.info();
        console.log(`Clique feito em "${positional[0]}".`);
        console.log(`Pagina: ${info.title} — ${info.url}`);
        break;
      }

      case 'type': {
        const selector = positional[0];
        const text = positional.slice(1).join(' ');
        if (!selector) throw new Error('Informe o selector CSS e o texto');
        await browser.connect(tab);
        await browser.type(selector, text, {
          enter: Boolean(args.enter),
          clear: !args['no-clear'],
        });
        console.log(`Texto digitado em "${selector}".`);
        break;
      }

      case 'text': {
        await browser.connect(tab);
        const value = await browser.text(positional[0], {
          limit: Number(args.limit) || 20000,
        });
        console.log(value);
        break;
      }

      case 'eval': {
        const expression = positional.join(' ');
        if (!expression) throw new Error('Informe a expressao JS');
        await browser.connect(tab);
        const value = await browser.evaluate(expression);
        if (args.json) console.log(JSON.stringify(value, null, 2));
        else if (value === undefined) console.log('undefined');
        else if (value !== null && typeof value === 'object') console.log(JSON.stringify(value, null, 2));
        else console.log(String(value));
        break;
      }

      case 'screenshot': {
        if (!positional[0]) throw new Error('Informe o caminho do arquivo .png');
        await browser.connect(tab);
        const file = await browser.screenshot(positional[0], { fullPage: Boolean(args.full) });
        console.log(`Print salvo em: ${file}`);
        break;
      }

      case 'youtube': {
        const query = positional.join(' ');
        if (!query) throw new Error('Informe a pesquisa');
        await browser.connect(tab);
        const results = await searchYouTube(browser, query, { limit: Number(args.n) || 8 });
        console.log(`Resultados para "${query}":`);
        results.forEach((r, i) => {
          console.log(`${i + 1}. ${r.title || '(sem titulo)'}`);
          if (r.channel) console.log(`   ${r.channel}`);
          console.log(`   ${r.url}`);
        });
        break;
      }

      case 'play': {
        const query = positional.join(' ');
        if (!query) throw new Error('Informe a pesquisa');
        await browser.connect(tab);
        const { first, state } = await playFirstYouTubeResult(browser, query);
        console.log(`Pesquisa: ${query}`);
        console.log(`Tocando: ${first.title}`);
        console.log(`URL: ${state.url}`);
        console.log(`paused=${state.paused} currentTime=${state.currentTime.toFixed(1)}s`);
        break;
      }

      default:
        throw new Error(`Comando desconhecido: ${command} (use "help")`);
    }
  } finally {
    await browser.close();
  }
}

main()
  .catch((err) => {
    console.error(`Erro: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    // garante saida mesmo se algum socket keep-alive segurar o event loop
    setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref();
  });
