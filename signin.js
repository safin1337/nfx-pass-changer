(() => {
  const send = (type, options) => chrome.runtime.sendMessage({ type, ...options });
  const loginPath = /^\/(?:[a-z]{2}\/)?login\/?$/i;
  const logoutPath = /^\/(?:[a-z]{2}\/)?(?:logout|sign-?out)\/?$/i;
  const landingPath = /^\/(?:[a-z]{2}\/?)?$/i;
  const accountPath = /^\/(?:[a-z]{2}\/)?(?:youraccount|account(?:\/(?:overview|security|password(?:\/change)?))?|(?:change)?password)\/?$/i;
  const loginPhases = ['email', 'code', 'help', 'password', 'submitting'];
  const accountPhases = ['submitting', 'account', 'security', 'change-password'];
  const exitPhases = ['logout', 'after-sign-out', 'after-sign-in'];
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const normalize = (text) => text.trim().replace(/\s+/g, ' ').toLowerCase();
  const disabled = (element) => element.matches(':disabled, [aria-disabled="true"]');
  const reportedEmailDiagnostics = new Set();

  function reportEmail(run, event) {
    const key = `${run.runId}:${event}`;
    if (reportedEmailDiagnostics.has(key)) return;
    reportedEmailDiagnostics.add(key);
    void send('email-diagnostic', { runId: run.runId, event }).catch(() => {});
  }

  function visible(element) {
    if (!element?.isConnected || !element.getClientRects().length || element.closest('[inert], [aria-hidden="true"]')) {
      return false;
    }
    const style = getComputedStyle(element);
    return style.visibility === 'visible' && style.opacity !== '0';
  }

  function controls(selector, root = document) {
    return [...root.querySelectorAll(selector)].filter((node) =>
      visible(node) && !disabled(node));
  }

  function action(pattern, root = document, selector = 'button, a[href], [role="button"], input[type="submit"]') {
    const matches = [...root.querySelectorAll(selector)].filter(visible)
      .filter((node) => pattern.test(normalize(node.getAttribute('aria-label') || node.value || node.textContent)));
    return matches.length === 1 ? matches[0] : undefined;
  }

  function input(selector) {
    const matches = controls(selector).filter((node) => !node.readOnly);
    return matches.length === 1 ? matches[0] : undefined;
  }

  function fill(field, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function challengeVisible() {
    return controls('iframe[src*="/bframe"], iframe[src*="hcaptcha.com/captcha"], iframe[src*="challenges.cloudflare.com"]').length > 0;
  }

  async function clickAfter(run, to, button, {
    emailEntered = false, inputsMatch = () => true, accountEmails, onBlocked = () => {},
  } = {}) {
    const startPath = location.pathname;
    const blocker = () => {
      if (location.pathname !== startPath) return 'path-changed';
      if (!visible(button)) return 'button-replaced-or-hidden';
      if (disabled(button)) return 'button-disabled';
      if (!inputsMatch()) return 'fields-changed';
    };
    await wait(1000 + Math.random() * (emailEntered ? 1000 : 2000));
    if (challengeVisible()) {
      onBlocked('verification');
      await send('stop', { runId: run.runId, reason: 'challenge' });
      return false;
    }
    const reason = blocker();
    if (reason) {
      onBlocked(reason);
      return false;
    }
    const grant = await send('advance', { runId: run.runId, from: run.phase, to, accountEmails });
    if (!grant.ok) {
      onBlocked('advance-denied');
      return false;
    }
    if (challengeVisible()) {
      onBlocked('verification');
      await send('stop', { runId: run.runId, reason: 'challenge' });
      return false;
    }
    if (blocker()) {
      onBlocked('changed-after-advance');
      await send('stop', { runId: run.runId, reason: 'page-error' });
      return false;
    }
    button.click();
    return true;
  }

  async function submit(run, emailField, passwordField, button, { allowRetry = false, isRetry = false } = {}) {
    const to = passwordField ? 'submitting' : 'code';
    const grant = await send('prepare', { runId: run.runId, from: run.phase, to });
    if (!grant.ok) {
      if (emailField) reportEmail(run, 'email-prepare-denied');
      return;
    }
    if (challengeVisible()) {
      if (emailField) reportEmail(run, 'verification');
      await send('stop', { runId: run.runId, reason: 'challenge' });
      return;
    }
    const fields = [[emailField, grant.email], [passwordField, grant.password]].filter(([field]) => field);
    const form = (emailField ?? passwordField).form;
    const editable = (field) => visible(field) && !disabled(field) && !field.readOnly && field.form === form;
    const sameForm = () => form?.contains(button) && (!button.form || button.form === form);
    if (!sameForm() || !fields.every(([field, value]) => editable(field) && (!isRetry || !field.value || field.value === value))) {
      if (emailField) reportEmail(run, 'fields-changed');
      if (allowRetry) return true;
      await send('stop', { runId: run.runId, reason: 'page-error' });
      return;
    }
    let clicked = false;
    let reason;
    try {
      for (const [field, value] of fields) {
        if (field.value !== value) fill(field, value);
      }
      clicked = await clickAfter(run, to, button, {
        emailEntered: Boolean(emailField),
        inputsMatch: () => sameForm() && fields.every(([field, value]) => editable(field) && field.value === value),
        onBlocked: (blocker) => { reason = blocker; },
      });
      if (emailField) reportEmail(run, clicked ? 'email-clicked' : reason);
      if (allowRetry && ['button-replaced-or-hidden', 'button-disabled', 'fields-changed'].includes(reason)) return true;
      if (!clicked && !['verification', 'changed-after-advance'].includes(reason)) {
        await send('stop', { runId: run.runId, reason: 'page-error' });
      }
    } finally {
      if (!clicked && passwordField?.isConnected && passwordField.value === grant.password) fill(passwordField, '');
    }
  }

  function fieldLabel(field) {
    const namedBy = (field.getAttribute('aria-labelledby') ?? '').split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
    return normalize(field.getAttribute('aria-label') ||
      namedBy ||
      [...(field.labels ?? [])].map((label) => label.textContent).join(' ') ||
      field.getAttribute('placeholder') || '');
  }

  function passwordForm() {
    const fields = controls('input[type="password"]').filter((field) => !field.readOnly);
    const current = fields.find((field) => /^current password$/.test(fieldLabel(field)));
    const next = fields.find((field) => /^new password(?:\s|$)/.test(fieldLabel(field)));
    const confirm = fields.find((field) => /^(re-enter|confirm)(?: your)? new password$/.test(fieldLabel(field)));
    const form = current?.form;
    if (!form || fields.length !== 3 || next?.form !== form || confirm?.form !== form) return;
    const boxes = controls('input[type="checkbox"], [role="checkbox"]', form).filter((box) =>
      /^sign out (?:of )?all devices$/.test(fieldLabel(box) || normalize(box.textContent)));
    const save = action(/^save$/, form, 'button, input[type="submit"], [role="button"]');
    if (boxes.length === 1 && save) return { current, next, confirm, box: boxes[0], save };
  }

  function checked(box) {
    return box instanceof HTMLInputElement ? box.checked : box.getAttribute('aria-checked') === 'true';
  }

  async function changePassword(run, form) {
    const { current, next, confirm, box, save } = form;
    const { runId, phase } = run;
    const grant = await send('prepare-change', { runId, from: phase, to: 'saving' });
    if (grant.manualPassword) {
      if (accountPath.test(location.pathname) && !challengeVisible() &&
          passwordForm()?.current === current && !current.value && grant.currentPassword) {
        fill(current, grant.currentPassword);
        await wait(250);
        if (accountPath.test(location.pathname) && !challengeVisible() &&
            passwordForm()?.current === current && current.value === grant.currentPassword) {
          await send('manual-password-filled', { runId });
        }
      }
      return;
    }
    if (!grant.ok) return;
    const stop = (reason = 'page-error') => send('stop', { runId, reason });
    if (checked(box) !== grant.signOutDevices) {
      await wait(1000 + Math.random() * 2000);
      if (challengeVisible()) return stop('challenge');
      const state = await send('phase');
      if (state.runId !== runId || state.phase !== phase) return;
      if (!visible(box) || disabled(box)) return stop();
      if (checked(box) !== grant.signOutDevices) box.click();
    }
    if (!accountPath.test(location.pathname) || checked(box) !== grant.signOutDevices) return stop();
    const values = [[current, grant.currentPassword], [next, grant.newPassword], [confirm, grant.newPassword]];
    let clicked = false;
    try {
      if (!values.every(([field]) => visible(field) && !disabled(field))) return stop();
      for (const [field, value] of values) fill(field, value);
      clicked = await clickAfter(run, 'saving', save, {
        inputsMatch: () => visible(box) && checked(box) === grant.signOutDevices &&
          values.every(([field, value]) => visible(field) && field.value === value),
      });
      if (!clicked) await stop();
    } finally {
      if (!clicked) {
        for (const [field, value] of values) {
          if (field.isConnected && field.value === value) fill(field, '');
        }
      }
    }
  }

  function accountEmails() {
    return [...new Set(controls('a[href], button, [role="button"], [role="link"]')
      .flatMap((node) => {
        const text = `${node.getAttribute('aria-label') ?? ''} ${node.innerText ?? ''}`;
        return /\bemail\b/i.test(text) ? text.toLowerCase().match(/[\w.!#$%&'*+/=?^`{|}~-]+@[\w.-]+\.[a-z]{2,}/g) ?? [] : [];
      }))];
  }

  async function accountStep(run) {
    const { phase, runId } = run;
    const headings = controls('h1, h2').map((heading) => normalize(heading.textContent));
    if (phase === 'submitting' || phase === 'account') {
      const security = action(/^security$/);
      if (!headings.includes('account') || !security) return;
      if (phase === 'submitting') await send('account-opened', { runId });
      else await clickAfter(run, 'security', security, {
        inputsMatch: () => !security.matches('a[href]') || (security.origin === location.origin && accountPath.test(security.pathname)),
      });
    } else if (phase === 'security' && headings.includes('security')) {
      const password = action(/^(?:change )?password$/);
      const emails = accountEmails();
      if (password && emails.length) {
        await clickAfter(run, 'change-password', password, {
          accountEmails: emails,
          inputsMatch: () => (!password.matches('a[href]') || (password.origin === location.origin && accountPath.test(password.pathname))) &&
            accountEmails().join('\n') === emails.join('\n'),
        });
      }
    } else if (phase === 'change-password' && headings.includes('change password')) {
      const form = passwordForm();
      if (form) await changePassword(run, form);
    }
  }

  async function checkSave(runId) {
    const confirmed = /^(?:your )?password (?:has been |was )?(?:successfully )?(?:changed|updated)(?: successfully)?[.!]?$/;
    const messages = controls('[role="status"], [role="alert"], [aria-live], p, span')
      .map((node) => normalize(node.innerText ?? ''));
    const lines = (document.body?.innerText ?? '').split('\n').map(normalize);
    if ([...messages, ...lines].some((line) => confirmed.test(line))) {
      await send('password-confirmed', { runId });
    } else if (accountPath.test(location.pathname) &&
        controls('h1, h2').some((heading) => normalize(heading.textContent) === 'change password') &&
        controls('input[type="password"][aria-invalid="true"], form [role="alert"]').some((node) =>
          node.matches('input') || /incorrect|invalid|try again|can.t|must|unable|error/i.test(node.textContent))) {
      await send('save-rejected', { runId });
    } else if (challengeVisible()) {
      await send('stop', { runId, reason: 'challenge' });
    }
  }

  async function step(run) {
    const { phase, runId } = run;
    if (phase === 'saving') return checkSave(runId);
    if (challengeVisible()) {
      await send('stop', { runId, reason: 'challenge' });
      return;
    }
    if (accountPath.test(location.pathname)) return accountStep(run);
    if (phase === 'submitting') {
      if (controls('[role="alert"], input[aria-invalid="true"]').length) await send('login-rejected', { runId });
      return;
    }
    if (exitPhases.includes(phase)) {
      const signOut = action(/^sign out(?: of netflix)?$/);
      const link = action(/^sign in$/, document, 'a[data-uia="header-login-link"]') ||
        action(/^sign in$/, document, 'a[href]');
      const validLogin = () => link && link.origin === location.origin && loginPath.test(link.pathname);
      if (phase === 'after-sign-out' && !signOut && validLogin()) {
        await send('account-ready', { runId });
        return;
      }
      if (phase !== 'logout') return;
      if (signOut) {
        const validTarget = () => !signOut.matches('a[href]') ||
          (signOut.origin === location.origin && logoutPath.test(signOut.pathname));
        if (validTarget()) await clickAfter(run, 'after-sign-out', signOut, { inputsMatch: validTarget });
        return;
      }
      if (validLogin()) {
        await clickAfter(run, 'after-sign-in', link, { inputsMatch: validLogin });
      }
      return;
    }

    const passwordSelector = 'input[type="password"][name="password"], input[type="password"][autocomplete="current-password"], input[data-uia="field-password"][type="password"]';
    if (phase === 'email') {
      for (const isRetry of [false, true]) {
        const email = input('input[name="userLoginId"], input[type="email"], input[autocomplete="username"]');
        const password = input(passwordSelector);
        const combined = email?.form && password?.form === email.form ? password : undefined;
        const button = email?.form && action(combined ? /^(continue|sign in)$/ : /^continue$/, email.form);
        if (!button) {
          reportEmail(run, !email ? 'email-field-not-found' : !email.form ? 'email-field-has-no-form' : 'continue-not-found');
          if (isRetry) await send('stop', { runId, reason: 'page-error' });
          return;
        }
        reportEmail(run, isRetry ? 'email-form-retry' : 'email-submit-ready');
        if (!await submit(run, email, combined, button, { allowRetry: !isRetry, isRetry })) return;
      }
      return;
    }
    const password = input(passwordSelector);
    if (['code', 'help', 'password'].includes(phase) && password?.form) {
      const button = action(/^(sign in|continue)$/, password.form);
      if (button) await submit(run, undefined, password, button);
      return;
    }
    const heading = [...document.querySelectorAll('h1, h2')].filter(visible).map((node) => normalize(node.textContent));
    if (!heading.some((value) => /enter (the |your )?(sign-in )?code|check your email/.test(value)) &&
        !input('input[autocomplete="one-time-code"]')) return;

    const alternative = action(/^use password instead$/);
    const help = !alternative && phase === 'code' && action(/^get help$/);
    if (alternative && ['code', 'help'].includes(phase)) {
      await clickAfter(run, 'password', alternative);
    } else if (help && help.getAttribute('aria-expanded') !== 'true') {
      await clickAfter(run, 'help', help, { inputsMatch: () => help.getAttribute('aria-expanded') !== 'true' });
    }
  }

  async function run() {
    while (true) {
      const state = await send('phase');
      const onLogin = loginPath.test(location.pathname);
      const phases = onLogin ? loginPhases : accountPath.test(location.pathname) ? accountPhases : exitPhases;
      const onExit = logoutPath.test(location.pathname) || landingPath.test(location.pathname);
      if (state.phase !== 'saving' && (!phases.includes(state.phase) || (phases === exitPhases && !onExit))) return;
      // Netflix can replace the form in the same document after a button click.
      let observer;
      let timer;
      const nextUpdate = new Promise((resolve) => {
        observer = new MutationObserver(resolve);
        observer.observe(document, { childList: true, subtree: true, attributes: true });
        timer = setTimeout(resolve, 500);
      });
      try {
        await step(state);
        await nextUpdate;
      } finally {
        observer.disconnect();
        clearTimeout(timer);
      }
    }
  }

  // A document may disappear immediately after a legitimate form submit.
  void run().catch(() => console.warn('[NFX Sign-In] The content script stopped. Check the extension service-worker console for the last recorded step.'));
})();
