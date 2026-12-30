
## 6. Added after the first push
- **Report visibility is configurable:** `activity.viewer-roles=SUPERUSER` (comma separated role names). Add `ROOT` to let each client's ROOT
  open the report (the READ grant on USER_ACTIVITY is still needed). Enforced in `ActivityVisibility.scopeFor`; `/start` returns `canView`
  so the DOP menu follows the same setting.
- **Row breakdowns** on the By user, By module and By IP tabs (computed from the sign-ins loaded in the page; a note appears while more can be loaded).
- **Logout race fixed (frontend):** logout now waits (max 2 s) for the last activity report before calling `logout-time`; before, the server closed
  the session first and rejected the last report, losing that time/visit.
- **Visits:** a new module row never starts below 1 visit (`GREATEST(:vis,1)` in `ActivityRepository.addPageTime`).
- **Location before sign-in (frontend):** the login screen reads the device location first and does not send the password without it
  (`core/device-location.service.ts`, `features/login/login.page.ts`). Blocked site and blocked-by-the-computer (macOS/Windows Location Services)
  are told apart and show matching steps; "Reload and try again" reloads the page. Demo accounts skip the check. Needs https (or localhost).
  The position is recorded with the sign-in. Playwright config now grants geolocation.
- Local test note: client 115 (DopAdmin) has only 2 users (DopAdmin ROOT, DopAdministrator Administrator) and 3 roles without users.
