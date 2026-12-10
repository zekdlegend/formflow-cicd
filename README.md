# FormFlow: Dockerized 3-Tier App with CI/CD

Frontend (Nginx), backend (Node/Express), database (PostgreSQL), run with Docker Compose and deployed by GitHub Actions.

## Run locally
1. `cp .env.example .env` and edit the password.
2. `docker compose up --build`
3. Open http://localhost

## Deploy
Push to `main`: the pipeline builds, tags (`VERSION-shortSHA`), pushes to Docker Hub and deploys to the VM over SSH.

## Rollback
Actions tab, Rollback workflow, Run workflow, enter a previous tag.

See `docs/phase0-worksheet.md` for the design decisions.
