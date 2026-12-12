# FormFlow Phase 0 Design Worksheet

**Author:** Akowe Usman Zekeriyah  |  **Course:** Cloud Computing  |  **Student ID:** CLC/2026/TC-9/0121

**Client scenario.** FormFlow is a small SaaS tool with an investor demo in two weeks. The founder wants frequent releases right up to demo day, certainty about which version is running in production, a fast and reliable way back to the last known-good version, and no second (staging) environment.

**Design challenge.** Fast releases and safe releases pull against each other. Because there is no staging environment, the image tagging and versioning strategy, plus a health-gated deploy and a one-step rollback, carry the safety burden. A bare `latest` tag is not enough.

---

## 2.1 Tier boundaries

| Tier | Container | What it contains | Why it is its own container |
|---|---|---|---|
| Frontend | `nginx:alpine` | One static HTML page. Nginx also reverse-proxies `/api/` to the backend. | It is the only tier exposed to the internet (port 80). It can be rebuilt and replaced without touching data or business logic. |
| Backend | `node:20-alpine` (Express) | The REST API (`/api/submissions`), `/api/health` and `/api/version`. | It holds the business logic and the database credentials. It is not published to the host, so it is reachable only from the frontend over the Compose network. |
| Database | `postgres:16-alpine` | PostgreSQL with data on the named volume `dbdata`. | Data must outlive redeployments. It has its own lifecycle and no published port. |

Keeping the tiers separate means each can be built, tagged, deployed, restarted and rolled back independently, and a fault in one is easier to isolate.

## 2.2 Versioning and tagging strategy

**Tag format.** Every image is tagged `<VERSION>-<short commit SHA>`, for example `1.0.0-90ec7ae`. `VERSION` is a plain file in the repository (`1.0.0`). The workflow computes the tag with `echo "tag=$(cat VERSION)-${GITHUB_SHA::7}"`. The same tag is applied to both images. The pipeline never pushes a bare `latest`.

**How I know which tag is live at any moment** (three independent ways):
1. The website footer shows `Running version: <tag>`, read from `/api/version`.
2. On the VM, `docker compose ps` shows the full image reference, including the tag, for every container.
3. `~/formflow/deploy-history.log` on the VM has one line per successful deploy or rollback, with a UTC timestamp and the tag.

**Rollback procedure**
1. Read `deploy-history.log` (or the Docker Hub tag list) and pick the last known-good tag.
2. In GitHub, open **Actions → Rollback → Run workflow**, and enter that tag.
3. The workflow connects to the VM over SSH, sets `TAG` in the VM's `.env`, runs `docker compose pull` and `docker compose up -d`, and then calls `/api/health`.
4. Reload the site and confirm the footer shows the old tag, then confirm a `ROLLBACK to <tag>` line in the log.

**No staging environment.** A staging copy is replaced by (a) the health gate at the end of every deploy, which makes the deploy job fail if `/api/health` does not return success, and (b) an immutable, tag-addressed rollback that takes under a minute.

## 2.3 Secrets handling plan

| Secret | Where it lives |
|---|---|
| Docker Hub username | GitHub Actions secret `DOCKERHUB_USERNAME` |
| Docker Hub access token | GitHub Actions secret `DOCKERHUB_TOKEN` (Read and Write scope) |
| VM public IP | GitHub Actions secret `VM_HOST` |
| VM login user | GitHub Actions secret `VM_USER` |
| VM SSH private key | GitHub Actions secret `VM_SSH_KEY` |
| PostgreSQL database name, user and password | `.env` file on the VM only, and a local `.env` for development |

None of these is hardcoded in a Dockerfile or in `docker-compose.yml` (which reads `${...}` variables). `.env` is listed in `.gitignore` and is not committed. Only `.env.example`, which holds placeholder values, is in the repository.

---

## 2.4 Differences between the design and the build

| Planned | What happened | Why this is fine |
|---|---|---|
| The VM was not specified in the design. | I used a `Standard_F2als_v7` (2 vCPU, 4 GiB) Ubuntu 24.04 VM in UAE North. | My first choice, `Standard_D2s_v3`, failed validation with `SkuNotAvailable`. The newer size has the same capacity and is sufficient for three small containers. |
| Only port 80 is exposed to the public. | Port 80 is open to the public, and port 22 (SSH) is also open. | GitHub-hosted runners have no fixed IP address, so the pipeline needs SSH. This is acceptable for a short-lived demo VM. For production I would use a self-hosted runner or a bastion and restrict port 22. |
| Rollback by pulling an older tag. | Rollback is a `workflow_dispatch` GitHub workflow, run twice. | It performs the same steps as the plan, but with an audit trail in Actions. |
| One Docker Hub access token. | The token was rotated once during the project. | It appeared in a screenshot, so the old token was revoked and the `DOCKERHUB_TOKEN` secret was updated. |
| The health gate would stop a bad release. | The gate failed the deploy job, but the new containers were already running. | See the incident report: the gate detects a bad release but does not undo it. This is the main design improvement I identify. |
