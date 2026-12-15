// Helpers de alto nivel para o YouTube.

import { sleep } from './browser.mjs';

export function youtubeSearchUrl(query) {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

async function dismissConsent(browser) {
  try {
    const clicked = await browser.evaluate(`(() => {
      const selectors = [
        'ytd-consent-bump-v2-lightbox button',
        'form[action*="consent"] button',
        'button[aria-label*="Aceitar"]',
        'button[aria-label*="Accept"]'
      ];
      for (const s of selectors) {
        const btn = document.querySelector(s);
        if (btn) { btn.click(); return s; }
      }
      return null;
    })()`);
    if (clicked) {
      await sleep(1200);
      return clicked;
    }
  } catch {
    // pagina pode estar navegando
  }
  return null;
}

/**
 * Pesquisa no YouTube na aba atual e devolve os primeiros resultados.
 * @returns {Promise<Array<{title:string, channel:string, url:string}>>}
 */
export async function searchYouTube(browser, query, { limit = 8, timeoutMs = 25000 } = {}) {
  await browser.navigate(youtubeSearchUrl(query));
  await dismissConsent(browser);

  const n = Math.max(1, Math.min(Number(limit) || 8, 30));
  const start = Date.now();
  let found = false;
  while (Date.now() - start < timeoutMs) {
    try {
      found = await browser.evaluate(
        `document.querySelectorAll('ytd-video-renderer a#video-title').length > 0`,
        { awaitPromise: false },
      );
    } catch {
      found = false;
    }
    if (found) break;
    await dismissConsent(browser);
    await sleep(400);
  }

  if (!found) {
    const info = await browser.info().catch(() => ({ title: '?', url: '?' }));
    throw new Error(
      `Nenhum resultado do YouTube em ${timeoutMs}ms (titulo: ${info.title} | url: ${info.url}). ` +
        'A pagina pode ter pedido consentimento/login ou estar bloqueada.',
    );
  }

  const raw = await browser.evaluate(`JSON.stringify(
    [...document.querySelectorAll('ytd-video-renderer')].slice(0, ${n}).map((el) => ({
      title: el.querySelector('#video-title')?.textContent?.trim() ?? '',
      channel: (el.querySelector('#channel-name a')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      url: el.querySelector('#video-title')?.href ?? ''
    }))
  )`);
  return JSON.parse(raw ?? '[]');
}

/**
 * Pesquisa e clica no primeiro resultado (clique real, para contar como gesto do usuario).
 * Devolve o resultado clicado e o estado do player.
 */
export async function playFirstYouTubeResult(browser, query, { timeoutMs = 25000 } = {}) {
  const results = await searchYouTube(browser, query, { limit: 3, timeoutMs });
  if (!results.length) throw new Error('Nenhum resultado de video encontrado para a pesquisa');

  const first = results[0];
  await browser.click('ytd-video-renderer #video-title');

  const start = Date.now();
  let state = null;
  while (Date.now() - start < timeoutMs) {
    await sleep(500);
    try {
      const snapshot = await browser.evaluate(
        `(() => {
          const v = document.querySelector('video');
          if (!v) return null;
          return {
            paused: v.paused,
            currentTime: v.currentTime,
            duration: Number.isFinite(v.duration) ? v.duration : null,
            readyState: v.readyState,
            url: location.href,
            title: document.title
          };
        })()`,
        { awaitPromise: false },
      );
      if (snapshot && snapshot.url.includes('youtube.com/watch')) {
        state = snapshot;
        if (!snapshot.paused && snapshot.currentTime > 0) break;
      }
    } catch {
      // navegacao em andamento
    }
  }

  if (!state) {
    const info = await browser.info().catch(() => ({ title: '?', url: '?' }));
    throw new Error(
      `O primeiro resultado nao abriu como video do YouTube (titulo: ${info.title} | url: ${info.url})`,
    );
  }
  return { first, state };
}
