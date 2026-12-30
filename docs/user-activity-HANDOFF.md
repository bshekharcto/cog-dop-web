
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

## 7. Modules are stored by id (replaces the fixed module list)
- `user_activity_page` is now `(session_id, module_id, module_name, seconds, visits, last_at)`, PK `(session_id, module_id)`.
  `module_id` = Beta `module.id`; `0` = a screen with no module ("Other"). `user_activity_session` got `current_module_id`.
- The web apps send `moduleId` + `moduleName` taken from `GET /auth/modules` (never hard-coded; ids may differ between databases).
- The server keeps the `module` table in memory (`ActivityModuleCatalog`, 5 min refresh): a known id is stored with the table's
  name; an unknown id becomes Other. No DB read per report. If the table could not be read at all, the browser's id/name are used.
- Visibility compares module ids the viewer can read (plus Other). `ActivityModules` (the hard-coded 7 keys) is removed.
- API: report body `{ pages:[{moduleId, moduleName, seconds, visits}], moduleId, moduleName, end }`; filter param `moduleId`
  (was `page`); every `PageTime` now carries `moduleId`.
- DOP: `core/activity/module-key.ts` maps a route to its module path (e.g. `/trips` -> `dop-trips`); the tracker turns the
  path into id + name from `AuthService.moduleCatalog` (loaded from `/auth/modules`, also for SUPERUSER).
- Note: a role whose `/auth/modules` lacks a module it can still open (e.g. client 115 roles have no READ on module 13 "Report",
  yet ROOT/Admin open DOP Reports) records that time as Other. The right fix is the role's module mapping, not code.
