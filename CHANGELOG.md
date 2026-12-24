# Changelog

Record each completed change under **Unreleased**. When a release is requested, choose a version, update `manifest.json`, and move those entries into a dated version section. Keep **Unreleased** at the top for subsequent changes.

## Unreleased

## 0.4.0 - 2026-12-24

### Added

- Copy a rules template with the entered credentials, automatic renewal date and blank profile without starting sign-in.

### Changed

- **Only login** now closes the progress window when the Netflix Account page opens, leaving the tab open.

## 0.3.2 - 2026-12-16

### Added

- Added a © cyanide1337 footer with GitHub and LinkedIn profile links in the popup and run window.

## 0.3.1 - 2026-12-16

### Changed

- A successful password copy highlights the password field, Copy button and confirmation in green. The password text shakes for 300 ms unless reduced motion is enabled.

### Fixed

- **Done** now closes the dedicated NFX result window by its Chrome window ID.

## 0.3.0 - 2026-12-16

### Added

- Choose **Generate** or **Enter manually** when changing a password. The extension remembers your choice.
- Manual mode fills an empty **Current Password** field and closes the extension window once it confirms the fill. The Netflix tab stays open for you to enter the new password, review device sign-out and click **Save**.
- The service-worker console records sign-in steps, email-form detection and reasons for stopping before a click. Logs omit credentials and URLs.

### Changed

- Refreshed the sign-in, progress, and result screens with Segoe UI, clearer form hierarchy, and more distinct action and status styles.

### Fixed

- Continue to the account sign-in step when Netflix redirects straight to login during cookie clearing.
- Retry the email form once if it changes before submission.

## 0.2.0 - 2026-12-16

Adds password changes as an opt-in workflow alongside login-only mode. Results are shown in a temporary extension window and cleared when it closes.

### Added

- Paste the email and current password from the same spreadsheet row into either field. Markdown table rows are also supported, and the password stays masked.
- Added a **Clear Netflix cookies** switch that remembers its setting. With the switch off, the extension opens Netflix’s logout page, clicks **Sign Out** if shown or **Sign In** otherwise, and then opens the account page to start sign-in.
- Added **Only login** and **Sign out of all devices** switches. Password changes verify the signed-in email, generate a random six-digit password different from the current one, and match Netflix’s checkbox to the selected setting before saving.
- Added copy controls for the account email and new password after confirmation. Saves without a confirmation are marked as unconfirmed.

### Changed

- Wait a random 1–2 seconds after filling the email before submitting it. Other automated clicks each use a random 1–3 second delay.
- Recognize Netflix’s confirmation toast on the recovery number screen, close the Netflix tab, and display the plain-text result in a temporary extension window.
- Keep credentials and results in memory and clear the run when the extension window closes. Removed the stored password history.

### Fixed

- Fixed the toolbar popup collapsing into a narrow column when opened from Chrome’s toolbar.

## 0.1.0

- Initial fresh sign-in flow through password submission. Clears the Netflix session, opens the account page, and supports both the combined login form and **Get Help → Use password instead**.
