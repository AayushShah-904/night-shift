# Night Shift — Autonomous Repo Janitor & SonarQube Remediation Crew

Built with **Tirion** (Sonar's coding agent) and **Omega** (Future AGI's long-running agent framework) for the [WeMakeDevs Night Shift Hackathon](https://www.wemakedevs.org/hackathons/nightshift).

## What the Agents Do

Night Shift runs a crash-safe, 4-agent crew overnight while you sleep:

1. **Scout Agent** — Queries **SonarQube Cloud** (`/api/issues/search`, `/api/hotspots/search`, `/api/qualitygates/project_status`) and runs local TypeScript/Omega validation checks to build a prioritized backlog.
2. **Fixer Agent** — Inspects flagged files and uses **Azure OpenAI (`gpt-4.1-mini`)** (or offline fallback) to diagnose root causes and prepare minimal remediations.
3. **Verifier Agent** — Runs `npm run typecheck` and `npm test`, tracks retries (up to 3 attempts), and escalates unresolved items honestly as `needs_human`.
4. **Morning Reporter Agent** — Writes `runs/MORNING_REPORT.md` with a TL;DR, SonarQube Quality Gate delta, crash-recovery history, and escalations.

All progress is persisted atomically after every step to `runs/night-shift-state.json` and Omega's `FileMemoryStore` (`runs/omega-memory.json`), so killing the process mid-run and restarting it resumes from the exact last step (**Pull-the-Plug Test**).

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your credentials (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
   Required/optional variables:
   - `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION`, `AZURE_OPENAI_DEPLOYMENT_NAME`
   - `SONAR_PROJECT_KEY` (default: `AayushShah-904_night-shift`), `SONAR_HOST_URL` (`https://sonarcloud.io`), optional `SONAR_TOKEN`

## Running Night Shift

- **Run a 6-hour overnight shift (default):**
  ```bash
  npm start
  ```
- **Run a single quick cycle (for testing):**
  ```bash
  npm run start:once
  ```
- **Start a fresh shift (ignoring previous state):**
  ```bash
  npm start -- --reset
  ```
- **Run tests, typecheck, and Omega validation:**
  ```bash
  npm run typecheck
  npm test
  npm run validate
  ```

## Pull-the-Plug Recovery Test

1. Start a shift: `npm start -- --hours 6 --interval-sec 5`
2. Interrupt the process mid-run (`Ctrl+C` or kill the terminal).
3. Start it again: `npm start -- --hours 6 --interval-sec 5`
4. Observe `RESUMED_FROM_CHECKPOINT` in `runs/night-shift-*.jsonl` and the recovery entry in `runs/MORNING_REPORT.md`.

## AI Tools Used

- **Tirion** (Sonar) — Used to plan, scaffold, and validate the initial Omega project structure.
- **Google Antigravity** — Used for architecture planning, debugging Windows-specific Omega memory persistence, and test verification.
- **Azure OpenAI (`gpt-4.1-mini`)** — Used at runtime by the Fixer agent to analyze SonarQube Cloud issues and prepare remediations.

## License

MIT — see [LICENSE](LICENSE).
