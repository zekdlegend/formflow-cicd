# Incident Report: Health endpoint returns 503 after a deploy

**Author:** Akowe Usman Zekeriyah  |  **Course:** Cloud Computing  |  **Student ID:** CLC/2026/TC-9/0121

**Nature of the incident.** This was a controlled failure drill. After the system was deployed and the rollback had been tested, I deliberately introduced a one-letter typo into the SQL query of the health endpoint, pushed it through the normal pipeline, and then diagnosed it as if the cause were unknown. The evidence below is real command output and real pipeline logs.

**Timeline (UTC, 11 Dec 2026)**

| Time | Event |
|---|---|
| 10:06:19 | First good deploy: `1.0.0-90ec7ae` |
| 10:14:18 | `1.0.0-0951839` deployed ("FormFlow v2") |
| 10:31:38 | Rollback #1 to `1.0.0-90ec7ae` (rollback test) |
| about 11:01 | Commit `80acb3a` ("Update health query") pushed with the typo |
| 11:02:56 | Deploy job fails at the health check (`curl` exit status 22). The first `SELEC` error appears in the database log at the same second. |
| 11:14 to 11:20 | Investigation on the VM |
| 11:26:27 | Rollback #2 to `1.0.0-90ec7ae` restores service |
| 11:33:11 | Fix commit `dfaeb9d` ("Update server.js") deployed |

## 1. Symptom

- The GitHub Actions run for commit `80acb3a` showed `build-and-push` green and `deploy` red. The failing step, **Deploy over SSH**, ended with `curl: (22) The requested URL returned error: 503` and `Process exited with status 22`.
- The website footer showed `Running version: 1.0.0-80acb3a | Health: error`.
- `http://20.203.120.231/api/health` returned `{"status":"error","database":"unreachable"}`.

![Failed deploy run](screenshots/gh-run3-summary.png)
![Deploy log tail](screenshots/gh-run3-log.png)
![Footer showing Health: error](screenshots/site-error.png)
![/api/health response](screenshots/api-health-error.png)

## 2. Investigation trail

| # | Check | Result | What it ruled in or out |
|---|---|---|---|
| 1 | GitHub Actions run and deploy log | Build and push green. In the deploy step the images pulled, containers were recreated, `db` was Healthy, and backend and frontend started. Then `curl` got HTTP 503. | Rules out a failed build, a failed push, an SSH or authentication problem, and a failed image pull. The failure is after startup, at the health check. |
| 2 | Browser: footer and `/api/health` | The page loads, and the footer shows the new tag with `Health: error`. | Confirms the new version is live and unhealthy. Nginx is serving the page. |
| 3 | VM: `docker compose ps` | All three containers `Up`, and `db` is `(healthy)`. | Rules out a crashed container and a DB that is down. |
| 4 | VM: `docker compose logs backend --tail 50` | Only `Database ready` and `Backend listening on 3000`. | The backend connected to the database at startup. No error was logged by the backend (the `catch` block swallows the error). |
| 5 | VM: `docker compose logs db --tail 20` | Repeated `ERROR: syntax error at or near "SELEC" at character 1` with `STATEMENT: SELEC 1`. | Points to a malformed query, not a connection failure. The first one (11:02:56) matches the failed deploy's health check. |
| 6 | VM: `curl -i http://localhost/api/health` | `HTTP/1.1 503 Service Unavailable` with the error JSON. | Confirms the failure comes from the backend through Nginx. |
| 7 | VM: `cat deploy-history.log` | No line for `80acb3a`. | Consistent with a failed deploy (the log is written only after the health check passes). Last known-good tag: `1.0.0-90ec7ae`. |

I then searched `backend/server.js` for `SELEC` and found it in the `/api/health` route.

![docker compose ps](screenshots/gb-ps-bad.png)
![backend and db logs](screenshots/gb-logs.png)
![curl -i to /api/health](screenshots/gb-curl.png)
![deploy-history.log](screenshots/gb-log-three.png)

## 3. Root cause

A typo in `backend/server.js` (`pool.query("SELEC 1")` instead of `"SELECT 1"`, commit `80acb3a`) made PostgreSQL reject the health query with a syntax error. The endpoint's `catch` block reports any error as `database: unreachable`, so `/api/health` returned 503 even though the database was up.

## 4. Fix

1. **Recovery (restore service):** ran **Rollback #2** with tag `1.0.0-90ec7ae` (11:26:27 UTC). The footer returned to `1.0.0-90ec7ae | Health: ok`.
2. **Permanent fix:** restored `"SELECT 1"` in `backend/server.js` and pushed commit `dfaeb9d` ("Update server.js"). Pipeline run #4 was green and deployed `1.0.0-dfaeb9d` at 11:33:11 UTC.

**Before:** `Health: error`, `/api/health` returns 503, deploy red.
**After:** `Health: ok`, version `1.0.0-dfaeb9d`, all three containers up, and a test submission saved and displayed (this shows the database path works end to end).

![Workflow runs: failed run, rollback, fix](screenshots/gh-all-workflows.png)
![After the fix: Health ok, version dfaeb9d](screenshots/site-final.png)
![Final log and container status](screenshots/gb-final.png)

## 5. Design reflection

My Phase 0 design made the failure easier to catch and faster to recover from, but it did not prevent the bad version from reaching users. Because the health endpoint really queries the database, the gate failed the deploy job within seconds, and the version in the footer, the tag in `docker compose ps` and the deploy log let me identify exactly what was live and what was last good; a tag-addressed rollback restored service in under a minute. Three design weaknesses made it worse than it needed to be. First, `docker compose up -d` replaces the running containers before the health check runs, so the broken release served traffic until I rolled it back by hand. Second, the `catch` block hides the real error and returns "unreachable", which sent my first investigation steps towards connectivity instead of the query, and it also left the backend log empty. Third, `deploy-history.log` records only successes, so the failed deploy left no trace in the log. If I redesigned it, I would (1) record the current tag before deploying and automatically roll back to it when the health check fails, (2) log the caught error with `console.error` and return a distinct status for query errors, (3) log failed deploys as well, and (4) run the same health check in CI against a throwaway Compose stack before the deploy job starts, which acts as a cheap substitute for the staging environment the client cannot afford.
