// Teste de ponta a ponta contra uma pagina local (nao depende de internet).
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, statSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Browser, closeTarget, launchChrome } from '../src/browser.mjs';

const PORT = Number(process.env.CHROME_DEBUG_PORT || 9222);
const profileDir = path.join(os.tmpdir(), 'dsh-chrome-profile-selftest');

const page = `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Teste</title></head>
  <body>
    <h1>Laboratorio</h1>
    <input id="name" value="antigo">
    <button id="go" onclick="document.getElementById('out').textContent = 'Ola, ' + document.getElementById('name').value">Enviar</button>
    <p id="out">vazio</p>
  </body>
</html>`;

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(page);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const appUrl = `http://127.0.0.1:${server.address().port}/`;

let target;
const browser = new Browser({ port: PORT });
const shot = path.join(os.tmpdir(), `chrome-automation-selftest-${Date.now()}.png`);

try {
  await launchChrome({ port: PORT, profileDir });
  target = await browser.newTab(appUrl);
  await browser.waitForReady();

  assert.equal(await browser.evaluate('document.title'), 'Teste');

  await browser.type('#name', 'Mundo');
  await browser.click('#go');
  assert.equal((await browser.text('#out')).trim(), 'Ola, Mundo');

  await browser.type('#name', 'Outro');
  await browser.type('#name', 'Digitei', { clear: true });
  assert.equal(await browser.evaluate('document.querySelector("#name").value'), 'Digitei');

  await browser.navigate(`${appUrl}?nav=ok`);
  await browser.waitForReady();
  assert.equal(await browser.evaluate('location.search'), '?nav=ok');

  await browser.screenshot(shot);
  assert.ok(existsSync(shot), 'print nao foi criado');
  assert.ok(statSync(shot).size > 1000, 'print suspeito de estar vazio');

  console.log('OK: selftest passou (navegar, digitar, clicar, ler texto, print)');
} finally {
  await browser.close();
  if (target?.id) await closeTarget(target.id, { port: PORT }).catch(() => {});
  server.close();
  server.closeAllConnections?.();
  try {
    unlinkSync(shot);
  } catch {
    // arquivo pode nao existir se o teste falhou antes do print
  }
}
