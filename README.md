# NFX Sign-In

NFX Sign-In is a Chrome extension for starting a fresh Netflix session and optionally changing your password. It runs in your browser and remembers your preferences.

**Starting a run signs you out of Netflix across tabs in the same Chrome profile.** Use the extension only with your own account.

## Install

1. Download the extension ZIP from the [latest release](https://github.com/safin1337/nfx-pass-changer/releases/latest) and extract it.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.

To update, replace the files in the same folder and click **Reload** on the NFX Sign-In card.

## Sign in

Open **NFX Sign-In** and enter your email and current password. You can also paste two cells from one spreadsheet row into either field, with the email first and password second.

Click **Copy template** to copy the rules, entered email and password, renewal date and blank profile directly to the clipboard without signing in. The purchase date is today on this device. Renewal is one calendar month later (capped at month end), minus one day. The clipboard contains the password in plain text.

**Only login** is on by default. Click **Start fresh sign-in** to open Netflix in a new tab. Complete any verification Netflix requests there. Once the Account page opens, the progress window closes automatically and the Netflix tab stays open.

With **Clear Netflix cookies** enabled, the extension uses the Netflix cookie-clearing page and Bangladesh landing page. With it disabled, the extension uses the Netflix sign-out flow.

## Password options

Turn off **Only login** to choose a password mode. The extension checks the signed-in account email before opening the password form.

- **Enter manually** fills the empty current password field and closes the progress window after confirming the fill. Enter and confirm your new password on Netflix, review the device sign-out option and click **Save**.
- **Generate** creates a six-digit numeric password different from your current password and applies your **Sign out of all devices** preference. A six-digit number has a limited range. Choose manual entry for a longer, unique password.

After Netflix confirms a generated password change, the extension closes the Netflix tab and displays the result. Copy the password before clicking **Done**. If the result says **Submitted password**, verify the change with Netflix before relying on it.

## Data and troubleshooting

The extension saves preferences locally. It keeps credentials and results in memory during the run and stores no password history. Copied text goes to your system clipboard. The active run times out after 90 seconds.

For diagnostics, open `chrome://extensions`, inspect the **NFX Sign-In** service worker, and filter the Console for `[NFX Sign-In]`. The extension logs run stages and form checks without recording credentials or URLs.

See the [changelog](CHANGELOG.md) for release history.
