# Live QA stack (local only)

The `e2e/specs/live-*.spec.ts` specs run the real Angular app in a real browser against a **local copy of the real backend** (cog-core-api) with a
**fake fleet of 300 vehicles**. Nothing is mocked. They are the proof for what the mocked specs cannot show: that the screens work with the real API.

- Run: `npm run qa:e2e:live` (checks the stack is up first, then runs every `live-*` spec). Without `LIVE_QA=1` the live specs skip themselves, so `npm run qa:e2e` is unaffected.
- **Safety rules**: the schema is `cog_dop_qa` (never `cog`); AWS keys are dummies; DynamoDB is a local container; e-mail alerts are off; no WhatsApp/SMS; Boson runs
  from Jitesh's committed code with **no cloud credentials**. Do not point any of this at a shared or production database.
- Every row/user is marked `ZZ-TEST` / `zz_`. The specs create uniquely named data and clean up most of it; they never touch the seed users' passwords.

## What the specs cover

| Spec | Needs | Covers |
|---|---|---|
| live-01 | backend | contacts add/validate/edit/delete, breakdown report + update |
| live-02 | backend | tickets lifecycle, shift log + hand-over, alert acknowledge (uses up to 3 open alerts per run) |
| live-03 | backend | report schedules + Run & send, archive CSV/PDF, MIS builder (BUG-39), alert rules, privacy, audit log labels (BUG-38) |
| live-04 | backend | permission matrix, role create/rename/duplicate/delete, add user (BUG-37), disable/reactivate (BUG-28), roles in user list (BUG-36), audit rows |
| live-05 | backend + DynamoDB + sim | Device Health on real data (BUG-33), Control Room list; **open findings BUG-34/35/01 as documented expected-failures** |
| live-06 | + Boson ws_live + sim | handshake contract, ticket replay/forgery refused, Control Room streams over one socket, reconnect after Boson restart (opt-in `LIVE_BOSON_RESTART=1`) |

A `test.fail()` test passes while its bug is open and turns red the day the bug is fixed: that is the cue to turn it into a normal test. `AUDIT_RAW=1` shows the raw failure.

## One-time / per-session setup (Windows, PowerShell)

1. **Database** (local MySQL 8): `CREATE DATABASE cog_dop_qa CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`
2. **Backend classpath** (offline Maven is enough): in `cog-core-api` run `mvn -o -q dependency:build-classpath "-Dmdep.outputFile=target\qa-classpath.txt"`.
3. **Start the QA backend** (creates the tables on first start through Hibernate `ddl-auto=update`): `e2e\live-env\start-qa-backend.ps1` (port 8081; add `-Overlay <dir>` to put freshly compiled `.class` files in front of `target\classes` without touching an IDE session).
4. **DynamoDB Local**: `docker run -d --name zz-dynamodb-local -p 127.0.0.1:8002:8000 amazon/dynamodb-local:latest -jar DynamoDBLocal.jar -sharedDb -inMemory` (in-memory: it is empty again after a container restart; the simulator refills it).
5. **Seed**: make the password hash `java -cp "<jars from qa-classpath.txt>" e2e\live-env\Hash.java "QaTest#2026"` and run `seed.sql` with `__HASH__` replaced by it (use `|` as the sed delimiter: the hash contains `/`).
   `mysql -uroot cog_dop_qa < seed.sql`. The seed copies menu/permission reference rows from `cog` **read-only** and builds the fake fleet. It was validated on an empty schema: 7 users, 6 roles, 300 vehicles, 90 alerts.
6. **Dev server**: `npm start` (port 4300). The spec fixture re-points the app's `localhost:8080` calls to the QA backend on 8081; the app itself is unchanged.
7. **Fake devices**: `node e2e\live-env\sim.js` keeps the DynamoDB "latest state" fresh (without it every vehicle ages into "offline" after 15 minutes) and, when Boson is up, streams a packet every 10 s per online vehicle.

### Optional: Boson live tracking (live-06)
```
docker network create zz-qa-net
docker run -d --name zz-qa-redis --network zz-qa-net -p 127.0.0.1:6390:6379 redis:7-alpine
# Jitesh's committed code, extracted so uncommitted work in the repo does not leak in:
#   git -C <V2BosonListener> archive 58c8c30 backend | tar -x -C <dir>
docker run -d --name zz-qa-ws-live --network zz-qa-net -p 127.0.0.1:8092:8000 `
  -e REDIS_URL=redis://zz-qa-redis:6379/0 -e BETA_BOSON_SHARED_SECRET=<the same value the backend gets: BOSON_TICKET_SHARED_SECRET, default in start-qa-backend.ps1 is the QA-only value, override with QA_BOSON_SECRET> `
  -e CORS_ALLOWED_ORIGINS=http://localhost:4300 -e PROMETHEUS_ENABLED=false -v <dir>\backend:/app `
  v2bosonlistener-backend uvicorn app.ws_live_main:app --host 0.0.0.0 --port 8000 --workers 1
```
Pass **no** AWS/Twilio variables to this container. Do not use the `boson_*` containers from the project's own docker-compose for this: their `.env` holds cloud credentials.

## Users (password: `LIVE_QA_PASSWORD`, default `QaTest#2026`)
`zz_super` (SUPERUSER, all permissions), `zz_root2` (ROOT; can list all users), `zz_admin` (ROOT, the real DoP admin role as copied), `zz_manager` (non-super manager),
`zz_operator` (read+write), `zz_viewer` (read), `zz_noaccess` (nothing).

## Known limits
- Alert tests consume the seeded open alerts; when fewer than 5 are left they skip. Re-seed (drop and recreate `cog_dop_qa`, restart the backend, run `seed.sql`) to reset.
- Trips, hub board and replay are not covered: nothing writes the backend's `trip` tables yet (see the Cortex review in `DOP_AI_HANDOVER.md`).
- The real device packet path (TCP -> codec -> Timestream) is not covered; the simulator publishes straight to Boson's Redis channels.
- Never run the 4,000-user load (TR-28) from here.
