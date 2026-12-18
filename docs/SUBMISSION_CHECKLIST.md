# Shaadi — Submission Checklist

**Submission Deadline:** `__________________________` *(Fill in directly from the official submission page)*  
**Repository URL:** `__________________________`  
**Deployed App URL (Amplify):** `__________________________`  
**Demo Video URL:** `__________________________`

---

## 1. Repository & Hygiene
- [ ] Repository visibility is set to **Public**.
- [ ] Default branch is clean (`git status` clean, no leftover temporary branches, scratch files, or untracked build artifacts).
- [ ] `.gitignore` covers Python, Node, `.env*`, and `.aws-sam/` (no `node_modules/`, `.venv/`, `.aws-sam/`, or `samconfig.toml` committed).
- [ ] All secrets, API keys, AWS account IDs, and credentials are removed from the codebase and git history (`git log -p` / secret scan checked).
- [ ] Root `README.md` folder ownership table and `contract/CONTRACT.md` match the final codebase.

---

## 2. Documentation & Architecture
- [ ] [docs/README.md](./README.md) is complete (problem statement, solution, features, tech stack, local run steps, deploy steps).
- [ ] Architecture diagram in [docs/README.md](./README.md) accurately reflects the deployed flow (`AWS Amplify` → `React` → `Amazon API Gateway` → `AWS Lambda / OR-Tools` ↔ `Amazon DynamoDB`).
- [ ] **Measured Results** table in [docs/README.md](./README.md) is updated with real numbers from testing (no `TBD` values remaining).
- [ ] **AWS Services List** documented and verified against active resources:
  - [ ] AWS Amplify (React frontend hosting)
  - [ ] Amazon API Gateway (`GET /demo-wedding`, `POST /solve`, `POST /chaos`, `GET /plans/{weddingId}`)
  - [ ] AWS Lambda (Python + Google OR-Tools solver)
  - [ ] Amazon DynamoDB (weddings & versioned seating plans)
  - [ ] Amazon CloudWatch (Lambda / API Gateway logs & metrics)

---

## 3. Deployed URL & Incognito Verification
- [ ] Open the deployed AWS Amplify URL in a fresh **Incognito / Private browser window** (no cached state or local cookies).
- [ ] `GET /demo-wedding` loads the 400-guest, 50-table dataset cleanly with zero console or CORS errors.
- [ ] `DramaGraph` renders 400 nodes smoothly, toggles `family` edges, opens guest cards on click, and adds new edges via the two-click popover.
- [ ] `POST /solve` completes and updates `PeaceGauge`, floorplan assignments, and feud edge states.
- [ ] `POST /chaos` (`baraat_early`, `heater_dies`, `extra_guests`, `table_collapse`) returns updated `wedding`, `plan`, and `diff`, and updates `PeaceGauge` + diff summary.
- [ ] `GET /plans/{weddingId}` persists and retrieves plan version history across a hard page refresh.

---

## 4. Demo Video & Screenshots
- [ ] Dry-run [docs/DEMO_SCRIPT.md](./DEMO_SCRIPT.md) and replace every `[TBD: ...]` placeholder with real run numbers.
- [ ] Demo video recorded, audio/screen crisp, and total runtime is **under the required length** (`3:00` max per demo script).
- [ ] Screenshots captured and attached/linked:
  - [ ] Initial 400-guest floorplan + `DramaGraph` (with feud labels)
  - [ ] Solved seating plan + `PeaceGauge` score
  - [ ] Post-chaos state (`table_collapse` / `extra_guests`) + `Diff` summary
  - [ ] AWS Console (API Gateway, Lambda metrics/logs, DynamoDB `Plans` items)

---

## 5. Final End-to-End Test (Pre-Submit Sign-Off)
- [ ] Run solver and backend tests locally with zero failures.
- [ ] Run production frontend build (`npm run build`) with zero errors.
- [ ] Execute one complete end-to-end flow on the **live deployed URL** in Incognito (`Load demo` → `Add edge` → `Solve` → `Trigger chaos` → `Verify diff & version history` → `Reload page`).
- [ ] Confirm submission form links (public repo URL, deployed Amplify URL, demo video URL, screenshots, AWS services list) all open cleanly outside your own session.
