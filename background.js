const origin = 'https://www.netflix.com';
const popupUrl = chrome.runtime.getURL('popup.html');
const runWindowUrl = `${popupUrl}?window=1`;
const timeoutMs = 90_000;
const landingPath = /^\/(?:[a-z]{2}\/?)?$/i;
const loginPath = /^\/(?:[a-z]{2}\/)?login\/?$/i;
const logoutPath = /^\/(?:[a-z]{2}\/)?(?:logout|sign-?out)\/?$/i;
const accountPath = /^\/(?:[a-z]{2}\/)?(?:youraccount|account(?:\/(?:overview|security|password(?:\/change)?))?|(?:change)?password)\/?$/i;
const accountPending = ['after-sign-out', 'after-sign-in'];
const emailDiagnostics = new Set([
  'email-field-not-found', 'email-field-has-no-form', 'continue-not-found',
  'email-submit-ready', 'email-prepare-denied', 'email-form-retry', 'email-clicked',
  'path-changed', 'button-replaced-or-hidden', 'button-disabled', 'fields-changed',
  'advance-denied', 'changed-after-advance', 'verification',
]);
const transitions = {
  logout: accountPending,
  email: ['code', 'submitting'],
  code: ['help', 'submitting'],
  help: ['password', 'submitting'],
  password: ['submitting'],
  account: ['security'],
  security: ['change-password'],
  'change-password': ['saving'],
};
let queue = Promise.resolve();
let activeRun;
let ownerPort;
let lastPage;

function logRun(run, event, details = {}) {
  console.info('[NFX Sign-In]', run.id.slice(0, 8), event, JSON.stringify(details));
}

function serialize(work) {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

function saveRun(run, result) {
  if (activeRun?.phase !== run.phase) logRun(run, 'phase', { phase: run.phase });
  activeRun = run;
  try {
    ownerPort?.postMessage({
      phase: run.phase,
      done: run.done,
      tabId: run.tabId,
      result,
    });
  } catch {
    // The disconnect handler clears the run when the window goes away.
  }
}

async function openAccount(run) {
  const { departureDocumentId, ...progress } = run;
  saveRun({ ...progress, phase: 'email' });
  await chrome.tabs.update(run.tabId, { url: origin + '/account' });
}

async function finish(run, phase) {
  const result = ['changed', 'save-unconfirmed'].includes(phase)
    ? { email: run.email, password: run.newPassword }
    : undefined;
  if (phase === 'changed') await chrome.tabs.remove(run.tabId).catch(() => {});
  saveRun({
    id: run.id,
    windowId: run.windowId,
    ...(phase !== 'changed' && phase !== 'closed' && { tabId: run.tabId }),
    phase,
    done: true,
  }, result);
  await chrome.alarms.clear(run.id);
  if (phase === 'logged-in') await chrome.windows.remove(run.windowId).catch(() => {});
  if (result) await chrome.windows.update(run.windowId, { focused: true }).catch(() => {});
}

function generatePassword(currentPassword) {
  const count = 900000;
  const random = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % count);
  let candidate;
  do {
    crypto.getRandomValues(random);
    candidate = String(100000 + (random[0] % count));
  } while (random[0] >= limit || candidate === currentPassword);
  return candidate;
}

async function discardRun(run) {
  activeRun = undefined;
  ownerPort = undefined;
  lastPage = undefined;
  await chrome.alarms.clear(run.id);
  if (!run.done && run.tabId !== undefined) await chrome.tabs.remove(run.tabId).catch(() => {});
}

async function start({ email, password, clearCookies = true, onlyLogin = true, signOutDevices = true, manualPassword = false }) {
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(email) ||
      typeof password !== 'string' || !password.length) {
    return { error: 'Enter an email address and password.' };
  }
  if (activeRun) {
    await chrome.windows.update(activeRun.windowId, { focused: true }).catch(() => {});
    return { error: 'Close the existing NFX Sign-In window before starting another run.' };
  }
  const useLogout = clearCookies === false;
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  const run = {
    id: crypto.randomUUID(),
    tabId: tab.id,
    phase: useLogout ? 'logout' : 'clear',
    expires: Date.now() + timeoutMs,
    email,
    password,
    onlyLogin: onlyLogin !== false,
    manualPassword: manualPassword === true,
    signOutDevices: onlyLogin === false && signOutDevices === true,
  };
  try {
    const owner = await chrome.windows.create({ url: runWindowUrl, type: 'popup', focused: false, width: 392, height: 520 });
    run.windowId = owner.id;
    saveRun(run);
    await chrome.alarms.create(run.id, { when: run.expires });
    await chrome.tabs.update(tab.id, { url: origin + (useLogout ? '/logout' : '/clearcookies/'), active: true });
    return { ok: true };
  } catch {
    await discardRun(run);
    if (run.windowId !== undefined) await chrome.windows.remove(run.windowId).catch(() => {});
    return { error: 'Chrome could not open the Netflix tab.' };
  }
}

async function handle(message, sender) {
  if (sender.url === popupUrl) {
    if (message.type === 'start') return start(message);
    return {};
  }
  const run = activeRun;
  if (run && sender.url === runWindowUrl && sender.tab?.windowId === run.windowId) {
    if (message.type === 'dismiss-result' && run.done &&
        ['changed', 'save-unconfirmed'].includes(run.phase) &&
        sender.tab.id === ownerPort?.sender.tab?.id) {
      await chrome.windows.remove(run.windowId);
      await discardRun(run);
      return { ok: true };
    }
    if (message.type === 'cancel') {
      if (!run.done && run.phase !== 'saving') await finish(run, 'cancelled');
    }
    return {};
  }
  if (sender.origin !== origin || sender.frameId !== 0 || !sender.tab || !sender.url) return {};
  if (!run || run.tabId !== sender.tab.id) return {};
  if (run.done) {
    if (run.phase === 'manual-password' && message.type === 'manual-password-filled' &&
        message.runId === run.id && accountPath.test(new URL(sender.url).pathname)) {
      await chrome.windows.remove(run.windowId);
    }
    return {};
  }
  if (run.expires <= Date.now()) {
    await finish(run, run.phase === 'saving' ? 'save-unconfirmed' : 'timeout');
    return {};
  }

  const path = new URL(sender.url).pathname;
  const onLogin = loginPath.test(path);
  const onAccount = accountPath.test(path);
  const onExitPage = logoutPath.test(path) || landingPath.test(path);
  const waitingForAccount = accountPending.includes(run.phase);
  if (message.type === 'phase') {
    const page = onLogin ? 'login' : onAccount ? 'account' : onExitPage ? 'landing-or-logout' : 'other';
    const pageKey = `${run.id}:${run.phase}:${page}`;
    if (lastPage !== pageKey) {
      lastPage = pageKey;
      logRun(run, 'page', { phase: run.phase, page });
    }
    if ((onLogin && ['clear', 'region', 'logout'].includes(run.phase)) ||
        (waitingForAccount && (onLogin || (onExitPage && sender.documentId !== run.departureDocumentId)))) {
      await openAccount(run);
      return {};
    }
    // Netflix may choose a different landing region based on the browser's network.
    if (landingPath.test(path)) {
      if (run.phase === 'clear' && !/^\/bd\/?$/.test(path)) {
        saveRun({ ...run, phase: 'region' });
        await chrome.tabs.update(run.tabId, { url: origin + '/bd/' });
      } else if (run.phase === 'clear' || run.phase === 'region') {
        await openAccount(run);
      }
    }
    return { phase: run.phase, runId: run.id };
  }
  if (message.runId !== run.id) return {};
  if (message.type === 'email-diagnostic' && onLogin && emailDiagnostics.has(message.event)) {
    logRun(run, message.event, { phase: run.phase });
    return {};
  }
  if (run.phase === 'logout' || waitingForAccount) {
    if (!onExitPage && !(waitingForAccount && onLogin)) return {};
  } else if (!onLogin && !onAccount && run.phase !== 'saving') {
    return {};
  }
  if (message.type === 'account-ready' && run.phase === 'after-sign-out' && onExitPage) {
    await openAccount(run);
    return {};
  }
  if (message.type === 'stop' && ['challenge', 'page-error'].includes(message.reason)) {
    await finish(run, run.phase === 'saving' ? 'save-unconfirmed' : message.reason);
    return {};
  }
  if (message.type === 'account-opened' && run.phase === 'submitting' && onAccount) {
    if (run.onlyLogin) await finish(run, 'logged-in');
    else saveRun({ ...run, phase: 'account' });
    return {};
  }
  if (message.type === 'login-rejected' && run.phase === 'submitting' && onLogin) {
    await finish(run, 'login-rejected');
    return {};
  }
  if (run.phase === 'saving' && (message.type === 'password-confirmed' || (onAccount && message.type === 'save-rejected'))) {
    await finish(run, message.type === 'password-confirmed' ? 'changed' : 'save-rejected');
    return {};
  }
  const next = message.to;
  if (message.from !== run.phase || !transitions[run.phase]?.includes(next)) return {};
  if (message.type === 'prepare' && onLogin) {
    if (next === 'code') return { ok: true, email: run.email };
    if (next === 'submitting') {
      return { ok: true, password: run.password, ...(run.phase === 'email' && { email: run.email }) };
    }
  }
  if (message.type === 'prepare-change' && onAccount && run.phase === 'change-password') {
    if (run.manualPassword) {
      await finish(run, 'manual-password');
      return { manualPassword: true, currentPassword: run.password };
    }
    const newPassword = run.newPassword ?? generatePassword(run.password);
    if (!run.newPassword) saveRun({ ...run, newPassword });
    return { ok: true, currentPassword: run.password, newPassword, signOutDevices: run.signOutDevices };
  }
  if (message.type !== 'advance') return {};
  if (next === 'submitting') {
    const progress = { ...run, phase: next };
    if (run.onlyLogin) {
      delete progress.email;
      delete progress.password;
    }
    saveRun(progress);
  } else if (next === 'change-password') {
    if (!onAccount || !Array.isArray(message.accountEmails) ||
        message.accountEmails.length !== 1 || message.accountEmails[0] !== run.email.toLowerCase()) {
      await finish(run, 'account-mismatch');
      return {};
    }
    saveRun({ ...run, phase: next });
  } else if (next === 'saving') {
    if (!onAccount || !run.newPassword) return {};
    const { password, ...progress } = run;
    saveRun({ ...progress, phase: next });
  } else if (accountPending.includes(next)) {
    saveRun({ ...run, phase: next, departureDocumentId: sender.documentId });
  } else {
    saveRun({ ...run, phase: next });
  }
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  serialize(() => handle(message, sender))
    .then(sendResponse, () => {
      if (activeRun) logRun(activeRun, 'worker-error', { phase: activeRun.phase });
      sendResponse({ error: 'The sign-in could not continue. Check the Netflix tab.' });
    });
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});
});

// Remove the storage used by earlier builds. Runs in this build exist only in memory.
void chrome.storage.local.remove('issuedPasswords').catch(() => {});
void chrome.storage.session.remove('run').catch(() => {});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'run-window' || port.sender?.url !== runWindowUrl) return;
  port.onMessage.addListener(() => {});
  port.onDisconnect.addListener(() => {
    void serialize(async () => {
      if (ownerPort === port && activeRun) await discardRun(activeRun);
    });
  });
  void serialize(() => {
    if (!activeRun || port.sender.tab?.windowId !== activeRun.windowId || ownerPort) {
      port.disconnect();
      return;
    }
    ownerPort = port;
    saveRun(activeRun);
  });
});

chrome.windows.onRemoved.addListener((windowId) => {
  void serialize(async () => {
    if (activeRun?.windowId === windowId) await discardRun(activeRun);
  });
});

chrome.alarms.onAlarm.addListener(({ name }) => {
  void serialize(async () => {
    const run = activeRun;
    if (run?.id === name && !run.done) {
      await finish(run, run.phase === 'saving' ? 'save-unconfirmed' : run.phase === 'submitting' ? 'check-tab' : 'timeout');
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void serialize(async () => {
    const run = activeRun;
    if (run?.tabId === tabId && !run.done) await finish(run, run.phase === 'saving' ? 'save-unconfirmed' : 'closed');
  });
});
