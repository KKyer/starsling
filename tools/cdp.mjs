// tools/cdp.mjs
// Zero-dependency Chrome DevTools Protocol (CDP) harness for local headless tests.
// Node 24+ only: uses the built-in global fetch and WebSocket. No npm packages.
//
// Library use:
//   import { findBrowser, launch } from './tools/cdp.mjs';
//   const cdp = await launch({ width: 1280, height: 800 });
//   try {
//     await cdp.navigate('file:///D:/.../index.html');
//     await cdp.click(200, 140);
//     const state = await cdp.eval('window.gameState');
//     await cdp.screenshot('tools/screenshots/shot.png');
//   } finally {
//     await cdp.close();
//   }
//
// CLI smoke test (proves real mouse event dispatch end-to-end):
//   node tools/cdp.mjs smoke [url]

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const READY_TIMEOUT_MS = 15000;
const LOAD_TIMEOUT_MS = 10000;
const SETTLE_MS = 300;

/** Sleep helper. @param {number} ms */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Locate a Chromium-based browser executable.
 * Order: CHROME_PATH env var first, then common Chrome install paths, then Edge.
 * @returns {string} path to chrome.exe / msedge.exe
 */
export function findBrowser() {
  const env = process.env;
  const envChrome = env.CHROME_PATH ? env.CHROME_PATH.trim().replace(/^"(.*)"$/, '$1') : '';
  const candidates = [
    envChrome,
    // Chrome (Windows)
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    env.PROGRAMFILES && path.join(env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    env['PROGRAMFILES(X86)'] && path.join(env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
    // Edge (Windows)
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Microsoft/Edge/Application/msedge.exe'),
    env.PROGRAMFILES && path.join(env.PROGRAMFILES, 'Microsoft/Edge/Application/msedge.exe'),
    env['PROGRAMFILES(X86)'] && path.join(env['PROGRAMFILES(X86)'], 'Microsoft/Edge/Application/msedge.exe'),
    // Non-Windows fallbacks (harmless elsewhere)
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  throw new Error('No Chrome/Edge executable found. Set CHROME_PATH to the browser executable.');
}

// ---------------------------------------------------------------------------
// Formatting helpers for CDP Runtime payloads
// ---------------------------------------------------------------------------

function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Convert a CDP RemoteObject (console argument / thrown value) to printable text. */
function remoteToText(arg) {
  if (!arg) return '';
  if (arg.type === 'string') return arg.value ?? arg.description ?? '';
  if (arg.type === 'undefined') return 'undefined';
  if ('value' in arg) {
    if (arg.value === null) return 'null';
    if (typeof arg.value === 'object') return safeJson(arg.value);
    return String(arg.value);
  }
  if (arg.unserializableValue !== undefined) return String(arg.unserializableValue);
  if (arg.description !== undefined) return String(arg.description);
  return arg.type ?? '';
}

/** Human-readable text for Runtime.exceptionThrown's exceptionDetails. */
function exceptionToText(details) {
  const ex = details?.exception;
  const base = details?.text || 'Uncaught';
  if (ex) {
    // For `throw new Error(...)`, description carries "Error: msg\n    at ..." (the stack).
    if (ex.description) return ex.description;
    const value = remoteToText(ex);
    if (value) return `${base} ${value}`;
  }
  return base;
}

// ---------------------------------------------------------------------------
// Process / socket helpers (all cleanup helpers are best-effort, never throw)
// ---------------------------------------------------------------------------

/** Kill the browser process (and its helper tree on Windows). */
function killBrowser(child) {
  if (!child || child.pid == null) return;
  try {
    child.kill();
  } catch {
    /* already gone */
  }
  if (process.platform === 'win32') {
    // Chrome runs renderer/GPU/utility helpers as child processes; /T kills the whole tree.
    try {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      /* ignore */
    }
  }
}

/** Resolve once the child has exited (or after timeoutMs, whichever comes first). */
function waitForExit(child, timeoutMs = 2500) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    let timer = null;
    const done = () => {
      if (timer) clearTimeout(timer);
      child.off('exit', done);
      resolve();
    };
    timer = setTimeout(done, timeoutMs);
    child.once('exit', done);
  });
}

/** Remove the throwaway profile dir, retrying briefly for Windows file-handle release. */
async function removeProfileDir(dir) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      /* ignore */
    }
    if (!existsSync(dir)) return;
    await sleep(150);
  }
}

/**
 * Fail fast when something is already listening on the debugging port. Without this,
 * a second launch() on the same port would happily connect its new WebSocket to the
 * FIRST browser's /json/list target and drive the wrong page.
 */
function assertPortAvailable(port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', (err) => {
      reject(new Error(`Remote debugging port ${port} is already in use (${err.code || err.message})`));
    });
    probe.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
      probe.close(() => resolve());
    });
  });
}

/** Open a WebSocket and resolve with it once 'open' fires. */
function openWebSocket(wsUrl, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let timer = null;
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      ws.removeEventListener('open', onOpen);
      ws.removeEventListener('error', onError);
      ws.removeEventListener('close', onClose);
      if (err) {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        reject(err);
      } else {
        resolve(ws);
      }
    };
    const onOpen = () => finish(null);
    const onError = (ev) =>
      finish(new Error(`CDP WebSocket error: ${ev?.message || ev?.error?.message || 'connection failed'}`));
    const onClose = (ev) => finish(new Error(`CDP WebSocket closed before open (code ${ev?.code ?? '?'})`));
    timer = setTimeout(() => finish(new Error('Timed out opening CDP WebSocket')), timeoutMs);
    ws.addEventListener('open', onOpen);
    ws.addEventListener('error', onError);
    ws.addEventListener('close', onClose);
  });
}

// ---------------------------------------------------------------------------
// launch()
// ---------------------------------------------------------------------------

/**
 * Launch headless Chrome and connect to its page target via CDP.
 *
 * @param {object} [options]
 * @param {number} [options.port=9333]   remote debugging port
 * @param {number} [options.width=1280]  initial window width
 * @param {number} [options.height=800]  initial window height
 * @param {string} [options.url='about:blank'] page to open once connected (if not about:blank)
 * @returns {Promise<object>} cdp handle
 */
export async function launch({ port = 9333, width = 1280, height = 800, url = 'about:blank' } = {}) {
  const browser = findBrowser();
  await assertPortAvailable(port);

  // A fresh profile is essential: Chrome refuses remote debugging on the default
  // profile, and it keeps parallel runs from colliding.
  const profileDir = mkdtempSync(path.join(tmpdir(), 'cdp-profile-'));
  const args = [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    '--disable-extensions',
    '--disable-features=Translate',
    '--allow-file-access-from-files',
    'about:blank',
  ];

  // No shell: the browser path contains spaces ("C:/Program Files/...").
  const child = spawn(browser, args, { stdio: 'ignore', windowsHide: true });
  let spawnError = null;
  child.on('error', (err) => {
    spawnError = err;
  });

  // ---- connection state ---------------------------------------------------
  let ws = null;
  let nextId = 1;
  let closed = false;
  let cleanupPromise = null;
  /** @type {Map<number, {resolve: Function, reject: Function, method: string}>} */
  const pending = new Map();
  /** @type {Map<string, Set<Function>>} */
  const handlers = new Map();

  const errors = []; // page exceptions, console errors/warnings, Log errors
  const requests = []; // { url, type } for every requestWillBeSent
  const consoleAll = []; // { type, text } for every consoleAPICalled

  // ---- protocol plumbing --------------------------------------------------

  function on(eventName, handler) {
    if (typeof handler !== 'function') throw new TypeError('on(eventName, handler): handler must be a function');
    let set = handlers.get(eventName);
    if (!set) handlers.set(eventName, (set = new Set()));
    set.add(handler);
    return () => set.delete(handler);
  }

  function dispatch(method, params) {
    const set = handlers.get(method);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        handler(params, method);
      } catch {
        /* a bad listener must not break CDP event processing */
      }
    }
  }

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (closed || !ws || ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`Cannot send ${method}: CDP WebSocket is not open`));
        return;
      }
      const id = nextId++;
      pending.set(id, { resolve, reject, method });
      try {
        ws.send(JSON.stringify({ id, method, params: params ?? {} }));
      } catch (err) {
        pending.delete(id);
        reject(err);
      }
    });
  }

  // ---- lifecycle ----------------------------------------------------------

  function cleanup() {
    if (cleanupPromise) return cleanupPromise;
    closed = true;
    cleanupPromise = (async () => {
      for (const [, entry] of pending) entry.reject(new Error('CDP connection closed'));
      pending.clear();
      if (ws) {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      }
      killBrowser(child);
      await waitForExit(child, 2500);
      await removeProfileDir(profileDir);
    })();
    return cleanupPromise;
  }

  function close() {
    return cleanup();
  }

  // ---- page interaction methods ------------------------------------------

  /**
   * Navigate and wait for Page.loadEventFired (10s fallback), then settle ~300ms.
   * @param {string} targetUrl
   */
  async function navigate(targetUrl) {
    let timer = null;
    let off = null;
    try {
      // Register the listener BEFORE navigating: fast pages (data:/file:) can fire
      // Page.loadEventFired before the Page.navigate response is processed.
      const loaded = new Promise((resolve) => {
        off = on('Page.loadEventFired', () => resolve());
        timer = setTimeout(resolve, LOAD_TIMEOUT_MS);
      });
      const res = await send('Page.navigate', { url: targetUrl });
      if (res && res.errorText) {
        throw new Error(`Navigation failed (${targetUrl}): ${res.errorText}`);
      }
      // A same-document navigation (e.g. hash change) returns no loaderId and never
      // fires Page.loadEventFired; skip the load wait so it doesn't hit the 10s fallback.
      if (!res || res.loaderId) await loaded;
      await sleep(SETTLE_MS);
      return res;
    } finally {
      if (timer !== null) clearTimeout(timer);
      if (off) off();
    }
  }

  /**
   * Evaluate an expression in the page and return its value by value.
   * Awaits promises; throws with the exception description if evaluation throws.
   * @param {string} expression
   */
  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      const details = res.exceptionDetails;
      const description =
        details.exception?.description || exceptionToText(details) || details.text || 'Evaluation failed';
      const err = new Error(description);
      err.exceptionDetails = details;
      throw err;
    }
    const result = res.result;
    if (!result) return undefined;
    if ('value' in result) return result.value;
    if (result.unserializableValue !== undefined) {
      switch (result.unserializableValue) {
        case 'NaN': return NaN;
        case 'Infinity': return Infinity;
        case '-Infinity': return -Infinity;
        case '-0': return -0;
        default: return result.unserializableValue;
      }
    }
    return undefined;
  }

  /** Override the viewport size / device scale factor. */
  async function setViewport(w, h, deviceScaleFactor = 1) {
    return send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor,
      mobile: false,
    });
  }

  /** Capture a PNG screenshot and write it to filePath (parent dirs created). */
  async function screenshot(filePath) {
    const res = await send('Page.captureScreenshot', { format: 'png' });
    if (!res || !res.data) throw new Error('Page.captureScreenshot returned no image data');
    const absPath = path.resolve(filePath);
    mkdirSync(path.dirname(absPath), { recursive: true });
    writeFileSync(absPath, Buffer.from(res.data, 'base64'));
    return absPath;
  }

  /**
   * Move the mouse. While dragging pass { buttons: 1 } so the left button stays pressed
   * (a bare mousemove would otherwise look like a hover with buttons = 0).
   */
  async function mouseMove(x, y, opts = {}) {
    const buttons = typeof opts === 'number' ? opts : (opts?.buttons ?? 0);
    const button = buttons & 1 ? 'left' : buttons & 2 ? 'right' : buttons & 4 ? 'middle' : 'none';
    return send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      button,
      buttons,
      pointerType: 'mouse',
    });
  }

  async function mouseDown(x, y) {
    return send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
      pointerType: 'mouse',
    });
  }

  async function mouseUp(x, y) {
    return send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
      pointerType: 'mouse',
    });
  }

  /** Real left click: move -> 40ms -> press -> 50ms -> release. */
  async function click(x, y) {
    await mouseMove(x, y);
    await sleep(40);
    await mouseDown(x, y);
    await sleep(50);
    await mouseUp(x, y);
  }

  /**
   * Press at points[0], glide through interpolated positions to each following point
   * with the left button held (buttons: 1), release at the last point.
   * @param {{x: number, y: number}[]} points
   */
  async function drag(points, { stepsPerSegment = 8, stepDelay = 12 } = {}) {
    if (!Array.isArray(points) || points.length === 0) {
      throw new Error('drag(points): expected a non-empty array of { x, y } points');
    }
    const first = points[0];
    const last = points[points.length - 1];
    const steps = Math.max(1, Math.floor(stepsPerSegment));
    await mouseDown(first.x, first.y);
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        await mouseMove(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, { buttons: 1 });
        if (stepDelay > 0) await sleep(stepDelay);
      }
    }
    await mouseUp(last.x, last.y);
  }

  // ---- public handle ------------------------------------------------------

  const cdp = {
    send,
    on,
    errors,
    requests,
    consoleAll,
    navigate,
    eval: evaluate,
    setViewport,
    screenshot,
    mouseMove,
    mouseDown,
    mouseUp,
    click,
    drag,
    sleep,
    close,
  };

  try {
    // 1. Poll the DevTools HTTP endpoint until a page target with a WS URL appears.
    const deadline = Date.now() + READY_TIMEOUT_MS;
    let target = null;
    while (Date.now() < deadline) {
      if (spawnError) {
        throw new Error(`Failed to start browser "${browser}": ${spawnError.message}`);
      }
      if (child.exitCode !== null) {
        throw new Error(
          `Browser exited with code ${child.exitCode} before CDP became ready (is port ${port} already in use?)`
        );
      }
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
          signal: AbortSignal.timeout(1500),
        });
        if (res.ok) {
          const list = await res.json();
          if (Array.isArray(list)) {
            target = list.find((t) => t && t.type === 'page' && t.webSocketDebuggerUrl) || null;
          }
        }
      } catch {
        /* endpoint not listening yet; keep polling */
      }
      if (target) break;
      await sleep(120);
    }
    if (!target) {
      throw new Error(`Timed out after ${READY_TIMEOUT_MS / 1000}s waiting for a CDP page target on port ${port}`);
    }

    // 2. Connect the raw WebSocket and wait for 'open' before sending anything.
    ws = await openWebSocket(target.webSocketDebuggerUrl);

    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        const raw =
          typeof ev.data === 'string'
            ? ev.data
            : ev.data instanceof ArrayBuffer
              ? Buffer.from(ev.data).toString('utf8')
              : String(ev.data);
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg.id !== undefined) {
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        if (msg.error) {
          const err = new Error(
            `CDP error in ${entry.method}: ${msg.error.message || 'unknown error'} (code ${msg.error.code})`
          );
          err.code = msg.error.code;
          err.data = msg.error.data;
          entry.reject(err);
        } else {
          entry.resolve(msg.result ?? {});
        }
      } else if (msg.method) {
        dispatch(msg.method, msg.params || {});
      }
    });

    ws.addEventListener('close', () => {
      for (const [, entry] of pending) entry.reject(new Error('CDP WebSocket closed'));
      pending.clear();
    });
    ws.addEventListener('error', () => {
      /* a close event follows; cleanup happens there / in close() */
    });

    // 3. Register collectors BEFORE enabling domains so no early event is missed.
    on('Runtime.exceptionThrown', ({ exceptionDetails } = {}) => {
      if (!exceptionDetails) return;
      errors.push({
        type: 'exception',
        text: exceptionToText(exceptionDetails),
        url: exceptionDetails.url || '',
        lineNumber: exceptionDetails.lineNumber,
        columnNumber: exceptionDetails.columnNumber,
      });
    });

    on('Runtime.consoleAPICalled', ({ type, args } = {}) => {
      const text = (args || []).map(remoteToText).join(' ');
      consoleAll.push({ type, text });
      if (type === 'error' || type === 'warning') {
        // Same shape as consoleAll entries; type is 'error' or 'warning'.
        errors.push({ type, text });
      }
    });

    on('Log.entryAdded', ({ entry } = {}) => {
      if (!entry || entry.level !== 'error') return;
      errors.push({
        type: 'log',
        level: entry.level,
        text: entry.text || '',
        url: entry.url || '',
        lineNumber: entry.lineNumber,
      });
    });

    on('Network.requestWillBeSent', ({ request, type } = {}) => {
      if (!request) return;
      requests.push({ url: request.url, type });
    });

    // 4. Enable the domains we rely on.
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Page.enable');
    await send('Network.enable');

    // --window-size sizes the outer window, and new headless on Windows subtracts
    // frame/browser UI from it (e.g. 1280x800 -> ~1258x702 content area). Pin the
    // layout viewport to the requested size so click coordinates and screenshots
    // match width/height deterministically regardless of the host display.
    await setViewport(width, height, 1);

    // 5. Optional initial navigation when the caller passed a non-default url.
    if (url && url !== 'about:blank') {
      await navigate(url);
    }

    return cdp;
  } catch (err) {
    await cleanup();
    throw err;
  }
}

// ---------------------------------------------------------------------------
// CLI smoke test: node tools/cdp.mjs smoke [url]
// ---------------------------------------------------------------------------

const SMOKE_HTML =
  '<title>cdp-ok</title>' +
  '<button id=b style="position:fixed;left:100px;top:100px;width:200px;height:80px" ' +
  'onclick="this.textContent=\'clicked\'">btn</button>';
const SMOKE_URL = 'data:text/html,' + encodeURIComponent(SMOKE_HTML);

async function runSmoke(url = SMOKE_URL) {
  let cdp = null;
  let exitCode = 0;
  try {
    cdp = await launch();
    await cdp.navigate(url);
    await cdp.click(200, 140); // inside the 200x80 button fixed at (100,100)
    const text = await cdp.eval("document.getElementById('b').textContent");
    if (text !== 'clicked') {
      throw new Error(`click did not register: expected "clicked", got ${JSON.stringify(text)}`);
    }
    console.log(`SMOKE OK (errors: ${cdp.errors.length})`);
    for (const e of cdp.errors) {
      console.log(`  [${e.type}${e.level ? ':' + e.level : ''}] ${e.text}`);
    }
  } catch (err) {
    console.error(`SMOKE FAIL: ${err?.message || err}`);
    if (cdp && cdp.errors.length > 0) {
      console.error(`errors: ${cdp.errors.length}`);
      for (const e of cdp.errors) {
        console.error(`  [${e.type}${e.level ? ':' + e.level : ''}] ${e.text}`);
      }
    }
    exitCode = 1;
  } finally {
    if (cdp) {
      try {
        await cdp.close();
      } catch {
        /* ignore */
      }
    }
  }
  return exitCode;
}

// Run the CLI only when this file is the entry point (not when imported).
function isDirectRun() {
  if (!process.argv[1]) return false;
  const invoked = path.resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self;
}

if (isDirectRun()) {
  const [command, urlArg] = process.argv.slice(2);
  if (command === 'smoke') {
    runSmoke(urlArg).then(
      (code) => process.exit(code),
      (err) => {
        console.error(`SMOKE FAIL: ${err?.stack || err}`);
        process.exit(1);
      }
    );
  } else {
    console.error('Usage: node tools/cdp.mjs smoke [url]');
    process.exit(1);
  }
}
