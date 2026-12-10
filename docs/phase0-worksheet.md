# FormFlow Phase 0 Design Worksheet

## 2.1 Tier boundaries
| Tier | Container | Contains | Why separate |
|---|---|---|---|
| Frontend | Nginx (alpine) | Static HTML page; reverse-proxies `/api` to the backend | Only tier exposed publicly (port 80). Can be changed or restarted without touching data. |
| Backend | Node.js + Express | REST API, health and version endpoints | Holds business logic and DB credentials; not reachable from the internet directly. |
| Database | PostgreSQL 16 | Submissions data on a named volume | Data must outlive container redeploys; no public port. |

Separate containers mean each tier is built, versioned, replaced and rolled back independently.

## 2.2 Versioning and tagging strategy
- Every image is tagged `<VERSION>-<short commit SHA>`, e.g. `1.0.0-a1b2c3d`. `VERSION` is a file in the repo. `latest` is never pushed.
- **What is live right now?** Three ways: the footer of the site shows the running tag (from `/api/version`); `docker compose ps` / `docker inspect` on the VM shows the image tag; `~/formflow/deploy-history.log` on the VM records every deploy and rollback.
- **Rollback procedure**
  1. Open `deploy-history.log` (or Docker Hub tags) and pick the last known-good tag.
  2. GitHub, Actions tab, **Rollback** workflow, **Run workflow**, enter that tag.
  3. The workflow sets `TAG` in the VM's `.env`, runs `docker compose pull` and `docker compose up -d`, then checks `/api/health`.
  4. Reload the site and confirm the footer shows the old tag.
- No staging environment: the pipeline's post-deploy health check and the instant tag-based rollback replace it.

## 2.3 Secrets handling plan
| Secret | Where it lives |
|---|---|
| Postgres password | `.env` file on the VM only (gitignored); local `.env` for development |
| Docker Hub token | GitHub Actions secret `DOCKERHUB_TOKEN` |
| Docker Hub username | GitHub Actions secret `DOCKERHUB_USERNAME` |
| VM SSH private key | GitHub Actions secret `VM_SSH_KEY` |
| VM IP and user | GitHub Actions secrets `VM_HOST`, `VM_USER` |

None of these are hardcoded in a Dockerfile, in docker-compose.yml, or committed to the repo. Only `.env.example` (placeholder values) is committed.
