// Navegador controlado via Chrome DevTools Protocol (CDP).
// Funcoes de baixo nivel (HTTP do Chrome) + classe Browser com acoes de pagina.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CDP } from './cdp.mjs';

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 9222;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function baseUrl(port = DEFAULT_PORT, host = DEFAULT_HOST) {
  return `http://${host}:${port}`;
}

export async function browserVersion({ host = DEFAULT_HOST, port = DEFAULT_PORT } = {}) {
  const res = await fetch(`${baseUrl(port, host)}/json/version`);
  if (!res.ok) throw new Error(`Chrome respondeu HTTP ${res.status} em ${baseUrl(port, host)}`);
  return res.json();
}

export async function getTargets({ host = DEFAULT_HOST, port = DEFAULT_PORT } = {}) {
  const res = await fetch(`${baseUrl(port, host)}/json`);
  if (!res.ok) throw new Error(`Chrome respondeu HTTP ${res.status} em ${baseUrl(port, host)}`);
  return res.json();
}

export async function openNewTab(url = 'about:blank', { host = DEFAULT_HOST, port = DEFAULT_PORT } = {}) {
  const res = await fetch(`${baseUrl(port, host)}/json/new?${encodeURIComponent(url)}`, {
    method: 'PUT',
  });
  if (!res.ok) throw new Error(`Falha ao abrir aba: HTTP ${res.status}`);
  return res.json();
}

export async function closeTarget(id, { host = DEFAULT_HOST, port = DEFAULT_PORT } = {}) {
  const res = await fetch(`${baseUrl(port, host)}/json/close/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`Falha ao fechar aba: HTTP ${res.status}`);
  return res.text();
}

export function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const candidates =
    process.platform === 'win32'
      ? [
          path.join(process.env.ProgramFiles ?? '', 'Google/Chrome/Application/chrome.exe'),
          path.join(process.env['ProgramFiles(x86)'] ?? '', 'Google/Chrome/Application/chrome.exe'),
          path.join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'),
          path.join(process.env.LOCALAPPDATA ?? '', 'Chromium/Application/chrome.exe'),
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
          ];

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  throw new Error('Chrome nao encontrado. Defina a variavel de ambiente CHROME_PATH.');
}

export function defaultProfileDir() {
  return path.join(os.tmpdir(), 'dsh-chrome-profile');
}

/**
 * Garante um Chrome com porta de depuracao aberta.
 * Se ja houver um respondendo na porta, reaproveita (nao abre outro).
 */
export async function launchChrome({
  host = DEFAULT_HOST,
  port = DEFAULT_PORT,
  profileDir,
  headless = false,
  extraArgs = [],
  url,
} = {}) {
  try {
    const version = await browserVersion({ host, port });
    return { launched: false, version, host, port };
  } catch {
    // nao ha nada escutando; sobe um Chrome novo
  }

  const chromePath = findChrome();
  const profile = profileDir ?? defaultProfileDir();
  mkdirSync(profile, { recursive: true });

  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate',
    ...(headless ? ['--headless=new'] : []),
    ...extraArgs,
  ];
  if (url) args.push(url);

  const child = spawn(chromePath, args, { detached: true, stdio: 'ignore' });
  child.unref();

  const deadline = Date.now() + 20000;
  let lastError;
  while (Date.now() < deadline) {
    await sleep(300);
    try {
      const version = await browserVersion({ host, port });
      return { launched: true, version, host, port, pid: child.pid };
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Chrome nao respondeu na porta ${port}: ${lastError?.message ?? 'timeout'}`);
}

export class Browser {
  constructor({ host = DEFAULT_HOST, port = DEFAULT_PORT } = {}) {
    this.host = host;
    this.port = port;
    this._cdp = null;
    this._target = null;
  }

  get base() {
    return baseUrl(this.port, this.host);
  }

  async version() {
    return browserVersion({ host: this.host, port: this.port });
  }

  async targets({ pagesOnly = false } = {}) {
    const all = await getTargets({ host: this.host, port: this.port });
    return pagesOnly ? all.filter((t) => t.type === 'page') : all;
  }

  async tabs() {
    return this.targets({ pagesOnly: true });
  }

  /** Escolhe uma aba por indice, id ou trecho da URL/titulo. Sem arg -> primeira pagina. */
  async selectTarget(tab) {
    const pages = await this.tabs();
    if (!pages.length) return null;
    if (tab === undefined || tab === null) return pages[0];

    if (typeof tab === 'number') {
      if (!Number.isInteger(tab) || tab < 0 || tab >= pages.length) {
        throw new Error(`Aba ${tab} nao existe (abas abertas: ${pages.length})`);
      }
      return pages[tab];
    }

    const s = String(tab);
    if (/^\d+$/.test(s)) {
      const i = Number(s);
      if (i < 0 || i >= pages.length) {
        throw new Error(`Aba ${i} nao existe (abas abertas: ${pages.length})`);
      }
      return pages[i];
    }

    return (
      pages.find((p) => p.id === s) ??
      pages.find((p) => (p.title ?? '').includes(s) || (p.url ?? '').includes(s)) ??
      (() => {
        throw new Error(`Aba nao encontrada: ${s}`);
      })()
    );
  }

  /** Conecta a uma aba (cria uma about:blank se nao houver nenhuma). */
  async connect(tab) {
    if (this._cdp) return this._cdp;

    let target = await this.selectTarget(tab);
    if (!target) {
      target = await openNewTab('about:blank', { host: this.host, port: this.port });
    }
    if (!target.webSocketDebuggerUrl) {
      const fresh = (await this.tabs()).find((t) => t.id === target.id);
      if (fresh?.webSocketDebuggerUrl) target = fresh;
    }
    if (!target.webSocketDebuggerUrl) {
      throw new Error(`A aba "${target.title ?? target.id}" nao expoe webSocketDebuggerUrl`);
    }

    this._target = target;
    this._cdp = await CDP.connect(target.webSocketDebuggerUrl);
    await this._cdp.send('Page.enable').catch(() => {});
    await this._cdp.send('Runtime.enable').catch(() => {});
    return this._cdp;
  }

  async close() {
    this._cdp?.close();
    this._cdp = null;
    this._target = null;
  }

  get target() {
    return this._target;
  }

  async evaluate(expression, options) {
    const cdp = await this.connect();
    return cdp.evaluate(expression, options);
  }

  async info() {
    return {
      title: await this.evaluate('document.title'),
      url: await this.evaluate('location.href'),
    };
  }

  async waitForReady({ timeoutMs = 30000 } = {}) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const state = await this.evaluate('document.readyState', { awaitPromise: false });
        if (state === 'complete') return true;
      } catch {
        // durante navegacao o contexto pode sumir por um instante
      }
      await sleep(200);
    }
    throw new Error(`Timeout (${timeoutMs}ms) aguardando a pagina carregar`);
  }

  async navigate(url, { wait = true, timeoutMs = 30000 } = {}) {
    const cdp = await this.connect();
    await cdp.send('Page.navigate', { url });
    if (wait) await this.waitForReady({ timeoutMs });
    return url;
  }

  /** Abre uma aba nova e passa a controla-la. */
  async newTab(url = 'about:blank') {
    const target = await openNewTab(url, { host: this.host, port: this.port });
    await this.close();
    this._target = target;
    await this.connect();
    return target;
  }

  async elementRect(selector) {
    const rect = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
    })()`);
    if (!rect) throw new Error(`Elemento nao encontrado: ${selector}`);
    if (rect.width <= 0 || rect.height <= 0) throw new Error(`Elemento invisivel: ${selector}`);
    return rect;
  }

  /**
   * Traz a aba para frente. Necessario antes de input real: aba em segundo plano
   * (document.hidden) ignora eventos de mouse/teclado via CDP.
   * Usa Target.activateTarget (nivel browser) porque Page.bringToFront sozinho
   * nao torna a aba visivel em todos os casos.
   */
  async activate({ timeoutMs = 5000 } = {}) {
    const cdp = await this.connect();
    const targetId = this._target?.id;
    if (targetId) {
      try {
        const version = await browserVersion({ host: this.host, port: this.port });
        const browserCdp = await CDP.connect(version.webSocketDebuggerUrl);
        try {
          await browserCdp.send('Target.activateTarget', { targetId });
        } finally {
          browserCdp.close();
        }
      } catch {
        // melhor esforco; o bringToFront abaixo ainda tenta
      }
    }
    await cdp.send('Page.bringToFront').catch(() => {});

    const deadline = Date.now() + timeoutMs;
    let visibility = 'visible';
    while (Date.now() < deadline) {
      try {
        visibility = await cdp.evaluate('document.visibilityState', { awaitPromise: false });
        if (visibility === 'visible') break;
      } catch {
        // navegacao em andamento
      }
      await sleep(150);
    }
    return visibility;
  }

  /** Clique de mouse de verdade (gera gesto de usuario, dispara eventos reais). */
  async click(selector) {
    const cdp = await this.connect();
    await this.activate();
    const rect = await this.elementRect(selector);
    await sleep(120);
    const base = { x: rect.x, y: rect.y, button: 'left', clickCount: 1 };
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
    return rect;
  }

  /**
   * Foca um campo, limpa o conteudo (Ctrl+A / Cmd+A) e digita via Input.insertText.
   * Opcionalmente envia Enter no final.
   */
  async type(selector, text, { clear = true, enter = false } = {}) {
    const cdp = await this.connect();
    await this.activate();
    const ok = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      el.focus();
      return true;
    })()`);
    if (!ok) throw new Error(`Campo nao encontrado: ${selector}`);

    if (clear) {
      await sleep(60);
      const modifier = process.platform === 'darwin' ? 4 : 2; // Meta : Ctrl
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'a',
        code: 'KeyA',
        windowsVirtualKeyCode: 65,
        nativeVirtualKeyCode: 65,
        modifiers: modifier,
      });
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'a',
        code: 'KeyA',
        windowsVirtualKeyCode: 65,
        nativeVirtualKeyCode: 65,
        modifiers: modifier,
      });
    }

    await sleep(60);
    await cdp.send('Input.insertText', { text });
    await sleep(60);

    if (enter) {
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
        nativeVirtualKeyCode: 13,
        text: '\r',
        unmodifiedText: '\r',
      });
      await cdp.send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
        nativeVirtualKeyCode: 13,
      });
    }
  }

  /** Texto visivel de um elemento (ou da pagina inteira). */
  async text(selector, { limit = 20000 } = {}) {
    const expr = selector
      ? `document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`
      : `document.body?.innerText ?? ''`;
    const value = await this.evaluate(expr);
    return String(value ?? '').slice(0, limit);
  }

  /** Print da aba em PNG. fullPage captura a pagina inteira. */
  async screenshot(file, { fullPage = false } = {}) {
    const cdp = await this.connect();
    const params = { format: 'png', fromSurface: true, captureBeyondViewport: fullPage };
    if (fullPage) {
      const metrics = await cdp.send('Page.getLayoutMetrics');
      const size = metrics.cssContentSize ?? metrics.contentSize;
      params.clip = {
        x: 0,
        y: 0,
        width: Math.ceil(size.width),
        height: Math.ceil(size.height),
        scale: 1,
      };
    }
    const { data } = await cdp.send('Page.captureScreenshot', params);
    const abs = path.resolve(file);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, Buffer.from(data, 'base64'));
    return abs;
  }
}
