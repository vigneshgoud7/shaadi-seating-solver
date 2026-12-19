# Shaadi — AI Wedding Seating Optimizer & Chaos Simulator

## Problem Statement

Seating 400 guests across 50 tables at a large Indian wedding is a high-stakes constraint satisfaction problem. Planners must simultaneously balance:

- **Social dynamics**: keeping feuding relatives apart, seating families together, and honoring cross-family friendships.
- **Physical & comfort constraints**: matching table capacities, placing accessibility-needs guests at accessible tables, and seating cold-sensitive guests at warm tables near the stage.
- **Day-of chaos**: last-minute disruptions—an early baraat locking seated guests, heaters failing, surprise extra relatives arriving, or a table collapsing—force rapid re-seating without triggering fresh drama or moving everyone needlessly.

Manual spreadsheets break down at 400 guests and cannot compute minimal-disruption reassignments in real time.

---

## Solution

Shaadi models wedding seating as a constrained optimization problem solved by **Google OR-Tools** behind a serverless **AWS** API and visualized in an interactive **React** web app:

1. **Initial Solve**: Computes an optimal or feasible seating plan (`assignments`) and a `0–100` **Peace Score** while reporting any unavoidable constraint violations.
2. **Interactive Drama & Floorplan Views**: Lets planners inspect the 400-node relationship network (`DramaGraph.jsx`), add new feud/friend/family edges, and monitor overall harmony with an animated `PeaceGauge.jsx`.
3. **Live Chaos Re-Solving**: Applies real-time disruption events (`baraat_early`, `heater_dies`, `extra_guests`, `table_collapse`), re-optimizes around locked seats, and returns a seat-by-seat `Diff` (`moved`, `keptCount`, `addedCount`, `peaceBefore`, `peaceAfter`).

---

## Features

- **Constraint-Based Seating Solver (`solver/api.py`)**: Enforces table capacity, availability, accessibility, warmth preferences, family clustering, friend bonuses, and feud separation.
- **400-Node Drama Graph ([DramaGraph.jsx](../frontend/src/drama/DramaGraph.jsx))**:
  - Force-directed canvas graph responsive for 400 guests.
  - Red `feud` edges (`"A vs B: severity N"`), green `friend` edges, and toggleable grey `family` edges scaled by severity (`1–10`).
  - Highlights active same-table feud conflicts in bold red and dims satisfied feuds.
  - Guest details card on click and two-click popover to add new edges without mutating state.
- **Animated Peace Gauge ([PeaceGauge.jsx](../frontend/src/drama/PeaceGauge.jsx))**: Semi-circle SVG gauge (`0–100`) with smooth needle animation, red-to-green color shift, score delta badge (`+12` / `-3`), and formula tooltip (`Peace Score = 100 x (1 - penalty / max penalty)`).
- **Chaos Event Engine**: Supports `baraat_early`, `heater_dies`, `extra_guests`, and `table_collapse` per [CONTRACT.md](../contract/CONTRACT.md).
- **Plan Versioning**: Persists seating plan versions per `weddingId` in Amazon DynamoDB (`GET /plans/{weddingId}`).
- **Deterministic 400-Guest Demo Dataset**: [generate_demo.py](../data/generate_demo.py) produces [demo_wedding.json](../data/demo_wedding.json) (400 guests, 70 families, 50 tables, 8 high-severity feuds, 150 friend edges, and intra-family edges).

---

## Architecture

```mermaid
flowchart LR
    User["Planner Browser"] --> Amplify["AWS Amplify (Static Hosting)"]
    Amplify --> React["React Frontend (Floorplan + DramaGraph + PeaceGauge)"]
    React -->|"GET /demo-wedding, POST /solve, POST /chaos, GET /plans/{weddingId}"| APIGW["Amazon API Gateway"]
    APIGW --> Lambda["AWS Lambda (Python + OR-Tools Solver)"]
    Lambda <-->|"Read/Write Weddings & Versioned Plans"| DDB["Amazon DynamoDB"]
```

### API Contract ([CONTRACT.md](../contract/CONTRACT.md))

| Endpoint | Request | Response |
| --- | --- | --- |
| `GET /demo-wedding` | — | `Wedding` |
| `POST /solve` | `{wedding, locked?}` | `{plan}` |
| `POST /chaos` | `{wedding, plan, event}` | `{wedding, plan, diff}` |
| `GET /plans/{weddingId}` | — | `[Plan]` |

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React, `react-force-graph-2d` (`d3-force`), SVG, AWS Amplify |
| **API & Compute** | Amazon API Gateway, AWS Lambda (Python), AWS SAM |
| **Optimization** | Google OR-Tools (`solver/api.py`) |
| **Persistence** | Amazon DynamoDB |
| **Data & Contract** | JSON Schema ([CONTRACT.md](../contract/CONTRACT.md)), Python data generator ([generate_demo.py](../data/generate_demo.py)) |

---

## How to Run Locally

### Planner workspace

The **Planner** screen supports roster CSV import and seating export, saved browser
drafts, published versions, hard rules, venue editing, and side-by-side plan
alternatives. Select a guest on the floor plan to read their seating reasons,
check another table, or move them after validating the assignment. You can also
drag a guest from the table inspector onto a destination table.

To run the full planner without an AWS stack, use two terminals from the repository
root. The local API holds published plans and runs in memory while it is running.

```powershell
python -m pip install -r solver/requirements.txt
python -m backend.dev_server --port 3001
```

```powershell
Set-Location frontend
npm ci
$env:VITE_API_URL = 'http://127.0.0.1:3001'
npm run dev
```

The SAM stack includes a Standard Step Functions worker for the additive
`POST /studio` endpoint. The frontend starts and polls background runs and reports
measured stage durations. The existing contract endpoints still return their
original response shapes. Saved wedding drafts live in the current browser.

> **Note:** Check component directories as M1 (`solver`), M2 (`backend`/`infra`), and M3 (`frontend`) finalize their package manifests.

### 1. Generate the Demo Wedding Dataset

```bash
python data/generate_demo.py
```

This writes `data/demo_wedding.json` with 400 guests, 50 tables, and 1,171 relationship edges.

### 2. Run the Backend & Solver Locally (AWS SAM)

```bash
cd infra
sam build
sam local start-api --port 3001
```

*(Requires Docker and the AWS SAM CLI for local Lambda emulation.)*

### 3. Run the Frontend Locally

```bash
cd frontend
npm install
npm run dev
```

Configure the frontend API base URL (e.g., `VITE_API_URL=http://localhost:3001`) to point at the local SAM API or mock examples in `contract/examples/`.

---

## How to Deploy

### 1. Deploy Backend & Database (AWS SAM)

From `/infra`:

```bash
sam build
sam deploy --guided
```

Note the output **API Gateway endpoint URL** after stack creation.

### 2. Deploy Frontend (AWS Amplify)

1. Connect this repository to **AWS Amplify Hosting** and set the app root to `/frontend`.
2. Add the environment variable for the deployed API Gateway URL (pointing to the `sam deploy` output).
3. Trigger a build from `main` / `master` to publish the static bundle.

---

## Measured Results

> **Status: Pending Verification** — Replace all `TBD` values below with real measurements collected from local and deployed runs.

| Metric | Target / Workload | Measured Result | Notes / Date |
| --- | --- | --- | --- |
| Initial solve latency (`POST /solve`) | 400 guests, 50 tables (`demo_wedding.json`) | `TBD` | — |
| Chaos re-solve latency (`POST /chaos`) | `table_collapse` / `heater_dies` / `extra_guests` / `baraat_early` | `TBD` | — |
| Lambda cold-start latency | API Gateway → Lambda (OR-Tools) | `TBD` | — |
| End-to-end API response time (warm) | Deployed API Gateway + DynamoDB | `TBD` | — |
| Peace Score (initial vs. post-chaos) | `shaadi-demo-400` | `TBD` | — |
| Guests displaced on `table_collapse` | `moved` vs. `keptCount` | `TBD` | — |
| `DramaGraph` frame rate | 400 nodes (feud+friend vs. +family toggle) | `TBD` | — |
