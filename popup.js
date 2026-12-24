const form = document.querySelector('#signin');
const fields = form.querySelector('fieldset');
const email = document.querySelector('#email');
const password = document.querySelector('#password');
const clearCookies = document.querySelector('#clear-cookies');
const onlyLogin = document.querySelector('#only-login');
const passwordMode = document.querySelector('#password-mode');
const manual = passwordMode.querySelector('[value="manual"]');
const signOutDevices = document.querySelector('#sign-out-devices');
const startButton = document.querySelector('#start');
const pasteHint = document.querySelector('#paste-hint');
const defaultPasteHint = pasteHint.textContent;
const progress = document.querySelector('#progress');
const status = document.querySelector('#status');
const openTab = document.querySelector('#open-tab');
const cancel = document.querySelector('#cancel');
const resultSection = document.querySelector('#result');
const resultEmail = document.querySelector('#result-email');
const resultPassword = document.querySelector('#result-password');
const resultLabel = document.querySelector('#password-result-label');
const copyStatus = document.querySelector('#copy-status');
let copyAttempt = 0;
const isRunWindow = new URLSearchParams(location.search).get('window') === '1';
const descriptions = {
  clear: 'Clearing the Netflix session…',
  logout: 'Signing out of Netflix…',
  'after-sign-out': 'Waiting for Netflix sign-out to finish…',
  'after-sign-in': 'Opening your Netflix account page…',
  region: 'Opening Netflix Bangladesh…',
  email: 'Opening the account sign-in form…',
  code: 'Looking for the password option…',
  help: 'Opening Netflix sign-in help…',
  password: 'Waiting for the password field…',
  submitting: 'Submitting the password…',
  'logged-in': 'Signed in. The Netflix Account page is open.',
  'manual-password': 'Check the current password on Netflix. Enter your new password twice, review the device sign-out option, then click Save.',
  'login-rejected': 'Netflix did not accept the sign-in. Check the Netflix tab.',
  account: 'Opening Netflix Security…',
  security: 'Checking the account email in Netflix Security…',
  'change-password': 'Opening the password change form…',
  saving: 'Waiting for Netflix to confirm the password change…',
  changed: 'Netflix confirmed the password change.',
  'save-rejected': 'Netflix rejected the password change. Check the Netflix tab.',
  'save-unconfirmed': 'Netflix did not confirm the save. Check your account before using the submitted password.',
  'account-mismatch': 'The email on the Netflix account did not match the supplied email.',
  challenge: 'Netflix needs a verification step. Continue in the Netflix tab.',
  'page-error': 'The page changed before submission. Continue in the Netflix tab.',
  'check-tab': 'Check the Netflix tab to see whether sign-in completed.',
  timeout: 'Sign-in timed out. Continue in the Netflix tab or start again.',
  cancelled: 'Sign-in automation cancelled.',
  closed: 'The Netflix tab was closed.',
  error: 'Chrome could not open the Netflix tab.',
};
let currentRun;
let starting = false;

function buildTemplate(address, currentPassword, today = new Date()) {
  // Clamp to the last day of a shorter month before subtracting one day.
  const nextMonthEnd = new Date(today.getFullYear(), today.getMonth() + 2, 0);
  nextMonthEnd.setDate(Math.min(today.getDate(), nextMonthEnd.getDate()) - 1);
  const renewal = nextMonthEnd.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric',
  });

  return `🔰Please Read The Rules🔰

1. If you are asked for code after entering the email while logging in, please click on *Get Help*, then click *Use Password Instead*.
2. Just sign in and enjoy Netflix. Do NOT edit billing settings
3. If the password is incorrect, try to sign in with Mobile Data. If it doesn't work, then contact me immediately
4. DO NOT SHARE PASSWORD!! DO NOT USE VPN!!
5. DO NOT MESS UP with other profiles. JUST Sign in, then click on your profile and stream peacefully.
6. To lock your profile, click on Manage Profiles > Click on your profile > Profile Lock > Create a Profile Lock > Enter Account Password, then set a PIN for your desired profile. Done!

Email: ${address}
Password: ${currentPassword}
Next renewal: ${renewal}
Profile:

⚠️Breaking Rules will cause Subscription Cancellation, so READ it again if you've skipped⚠️`;
}

document.querySelector('#copy-template').addEventListener('click', async () => {
  if (!form.reportValidity()) return;
  try {
    await navigator.clipboard.writeText(buildTemplate(email.value, password.value));
    pasteHint.textContent = 'Template copied.';
  } catch {
    pasteHint.textContent = 'Could not copy. Try again.';
  }
});

function readCredentialPaste(text) {
  const lines = text.split(/\r\n|\n|\r/).filter((line) => line.trim());
  const hasTabs = text.includes('\t');
  const hasTable = lines.some((line) => /^\s*\|.*\|\s*$/.test(line));
  if (!hasTabs && !hasTable) return null;

  let rows;
  if (hasTabs) {
    rows = lines.map((line) => line.split('\t'));
  } else {
    rows = lines
      .filter((line) => /^\s*\|.*\|\s*$/.test(line))
      .map((line) => line.trim().slice(1, -1).split('|').map((cell) => cell.trim()))
      .filter((cells) => cells.some(Boolean) && !cells.every((cell) => /^:?-{3,}:?$/.test(cell)));
  }

  const pairs = rows.filter((cells) => cells.length === 2 && /^[^\s@]+@[^\s@]+$/.test(cells[0].trim()) && cells[1]);
  if (pairs.length !== 1 || (hasTabs && rows.length !== 1)) return { invalid: true };
  const [[address, currentPassword]] = pairs;
  return { address: address.trim(), currentPassword };
}

form.addEventListener('paste', (event) => {
  if (event.target !== email && event.target !== password) return;
  const pair = readCredentialPaste(event.clipboardData?.getData('text/plain') ?? '');
  if (!pair) return;

  event.preventDefault();
  if (pair.invalid) {
    pasteHint.textContent = 'Copy one row with the email first and password second.';
    return;
  }
  email.value = pair.address;
  password.value = pair.currentPassword;
  pasteHint.textContent = 'Email and password filled.';
});

form.addEventListener('input', ({ target }) => {
  if (target === email || target === password) pasteHint.textContent = defaultPasteHint;
});

function updateOptions() {
  passwordMode.hidden = onlyLogin.checked;
  const manualChange = !onlyLogin.checked && manual.checked;
  signOutDevices.disabled = onlyLogin.checked || manualChange;
  signOutDevices.closest('label').hidden = manualChange;
  if (onlyLogin.checked) startButton.textContent = 'Start fresh sign-in';
  else if (manualChange) startButton.textContent = 'Open password form on Netflix';
  else startButton.textContent = 'Sign in and change password';
}

chrome.storage.local.get(['clearCookies', 'onlyLogin', 'signOutDevices', 'manualPassword']).then((preferences) => {
  if (preferences.manualPassword === true) manual.checked = true;
  clearCookies.checked = preferences.clearCookies !== false;
  onlyLogin.checked = preferences.onlyLogin !== false;
  signOutDevices.checked = preferences.signOutDevices !== false;
  updateOptions();
}).catch(() => {});

for (const option of [clearCookies, onlyLogin, signOutDevices, passwordMode]) {
  option.addEventListener('change', () => {
    updateOptions();
    chrome.storage.local.set({
      manualPassword: manual.checked,
      clearCookies: clearCookies.checked,
      onlyLogin: onlyLogin.checked,
      signOutDevices: signOutDevices.checked,
    }).catch(() => showError('Chrome could not save your preferences.'));
  });
}

function render(run) {
  currentRun = run;
  const active = Boolean(run && !run.done);
  form.hidden = isRunWindow || active || Boolean(run?.result);
  fields.disabled = starting || active;
  progress.hidden = !run;
  progress.dataset.phase = run?.phase ?? '';
  status.textContent = descriptions[run?.phase] || '';
  openTab.hidden = !run?.tabId || run.phase === 'closed';
  cancel.hidden = !active || run.phase === 'saving';
  resultSection.hidden = !run?.result;
  resultEmail.value = run?.result?.email ?? '';
  resultPassword.value = run?.result?.password ?? '';
  resultLabel.textContent = run?.phase === 'save-unconfirmed' ? 'Submitted password' : 'New password';
  copyAttempt++;
  resultSection.classList.remove('password-copied');
  copyStatus.textContent = '';
}

function showError(message) {
  progress.hidden = false;
  progress.dataset.phase = 'error';
  status.textContent = message;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (starting || (currentRun && (!currentRun.done || currentRun.result))) return;
  starting = true;
  fields.disabled = true;
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'start',
      manualPassword: !onlyLogin.checked && manual.checked,
      email: email.value.trim(),
      password: password.value,
      clearCookies: clearCookies.checked,
      onlyLogin: onlyLogin.checked,
      signOutDevices: signOutDevices.checked,
    });
    if (!response.ok) showError(response.error);
  } catch {
    showError('Chrome could not start sign-in. Try opening the extension again.');
  } finally {
    email.value = '';
    password.value = '';
    pasteHint.textContent = defaultPasteHint;
    starting = false;
    fields.disabled = Boolean(currentRun && !currentRun.done);
  }
});

openTab.addEventListener('click', async () => {
  try {
    const tab = await chrome.tabs.update(currentRun.tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch {
    openTab.hidden = true;
    showError('The Netflix tab is no longer available.');
  }
});

cancel.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'cancel' }).catch(() => showError('Could not cancel sign-in.'));
});

resultSection.addEventListener('click', async (event) => {
  const copy = event.target.closest('button[data-copy]')?.dataset.copy;
  if (!copy || !currentRun?.result?.[copy]) return;
  const attempt = ++copyAttempt;
  resultSection.classList.remove('password-copied');
  copyStatus.textContent = '';
  try {
    await navigator.clipboard.writeText(currentRun.result[copy]);
  } catch {
    if (attempt !== copyAttempt) return;
    const field = copy === 'email' ? resultEmail : resultPassword;
    field.select();
    copyStatus.textContent = 'Press Ctrl+C to copy the selected text.';
    return;
  }
  if (attempt !== copyAttempt) return;
  copyStatus.textContent = copy === 'email' ? 'Email copied.' : 'Password copied.';
  if (copy === 'password') {
    resultSection.classList.add('password-copied');
    if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      resultPassword.animate(
        { paddingInlineStart: ['0.875rem', '0.65rem', '1.1rem', '0.75rem', '1rem', '0.875rem'] },
        { duration: 300, easing: 'ease-out' },
      );
    }
  }
});

document.querySelector('#dismiss-result').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const response = await chrome.runtime.sendMessage({ type: 'dismiss-result' });
    if (response?.ok) return;
  } catch {
    // The worker may have disconnected while the result was open.
  }
  button.disabled = false;
  copyStatus.textContent = 'Close this window using the X in the title bar.';
});

if (isRunWindow) {
  document.documentElement.dataset.runWindow = '';
  document.querySelector('h1').textContent = 'NFX Sign-In';
  document.querySelector('#start-description').hidden = true;
  render(undefined);
  progress.hidden = false;
  status.textContent = 'Starting Netflix…';
  const port = chrome.runtime.connect({ name: 'run-window' });
  port.onMessage.addListener(render);
  // Messages keep the worker and its in-memory run alive while this window is open.
  const heartbeat = setInterval(() => port.postMessage({ type: 'heartbeat' }), 15000);
  port.onDisconnect.addListener(() => {
    clearInterval(heartbeat);
    if (currentRun?.done) return;
    render(undefined);
    showError('This run has ended.');
  });
} else {
  render(undefined);
}
