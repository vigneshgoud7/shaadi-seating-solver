# Shaadi — 3-Minute Live Demo Script

> **Pre-Demo Setup Checklist**
> - Open the deployed AWS Amplify app URL in Chrome (or local dev server) with the `shaadi-demo-400` wedding loaded.
> - Have the AWS Console open in a second browser tab (API Gateway, Lambda Monitor/CloudWatch logs, and DynamoDB `Plans` table).
> - Replace every `[TBD: ...]` placeholder below with observed numbers from your dry run before presenting.

---

## Segment 1: Problem (`0:00 – 0:20`)

**UI Action**
- Keep the browser on the Shaadi landing/overview screen showing the unloaded venue floorplan and empty Peace Gauge (`—`).

**Exact Words to Say**
> "Planning seating for a 400-guest Indian wedding across 50 tables breaks spreadsheets fast. You're juggling `[TBD: family_count]` families, `[TBD: accessible_guest_count]` accessibility needs, `[TBD: cold_sensitive_count]` cold-sensitive elders, and `[TBD: feud_count]` active family feuds—plus day-of chaos like collapsing tables or surprise guests. We built **Shaadi**, an OR-Tools constraint solver on AWS that plans and re-plans seating in real time."

---

## Segment 2: Venue and Graph (`0:20 – 0:45`)

**UI Action**
1. Pan over the **Venue Floorplan** showing the 10×5 grid of tables, stage at the top, warmth gradient (`[TBD: min_warmth]`–`[TBD: max_warmth]`), and `[TBD: accessible_table_count]` accessible tables.
2. Switch to (or focus on) **Drama Graph (`DramaGraph.jsx`)**.
3. Hover over a red feud edge (`"A vs B: severity N"`), toggle **Family** edges on briefly to show the full `[TBD: total_edge_count]`-edge network, then toggle **Family** back off.
4. Click one guest node to open the **Guest Details Card** showing their name, family, and relationships.
5. *(Optional quick interaction)* Click **+ Add Edge**, click two guests, pick `feud` and severity `[TBD: severity]`, and click **Add Edge** in the popover.

**Exact Words to Say**
> "On the left is our 50-table hall—warmest near the stage, cooler toward the back, with marked accessible tables. On the right is the **Drama Graph**: 400 guest nodes with green friend links and red feud edges labeled by severity. By default we hide the `[TBD: family_edge_count]` intra-family edges so planners focus on drama, and we can toggle them back on anytime. Clicking any guest shows their relationships, and clicking two guests lets us add a brand-new feud on the fly."

---

## Segment 3: Solve (`0:45 – 1:15`)

**UI Action**
1. Click the **Solve Seating** button (triggers `POST /solve`).
2. Watch the **Peace Gauge (`PeaceGauge.jsx`)** needle animate from `0` to the solved Peace Score.
3. Point to the **Status** badge (`OPTIMAL` or `FEASIBLE`), the dimmed satisfied feud edges in `DramaGraph`, and the populated tables on the **Floorplan**.

**Exact Words to Say**
> "Let's hit **Solve**. That calls API Gateway and our Python OR-Tools Lambda. In `[TBD: initial_solve_ms]` milliseconds, it assigns all `[TBD: guest_count]` guests across 50 tables with status **`[TBD: initial_status]`** and a Peace Score of **`[TBD: initial_peace_score]`** out of 100. Hovering the `?` icon shows the exact formula: `Peace Score = 100 x (1 - penalty / max penalty)`. Notice all red feud lines in the Drama Graph just dimmed—every rival pair is seated at separate tables."

---

## Segment 4: Chaos Events (`1:15 – 2:00`)

**UI Action**
1. Click the **Chaos** control panel and trigger **`baraat_early`** (`count: [TBD: locked_count]`) to lock the first `[TBD: locked_count]` guests in their current seats.
2. Trigger **`table_collapse`** on a busy table (e.g., `[TBD: collapsed_table_id]`)—or **`heater_dies`** on `[TBD: cold_table_ids]` (`POST /chaos`).
3. Point out the updated floorplan (collapsed table marked unavailable) and any bold red clashing feud edge or violation alert if triggered before/during re-solve.
4. *(If demonstrating a second disruption)* Trigger **`extra_guests`** (`count: [TBD: extra_count]`, `family: "[TBD: family_name]"`).

**Exact Words to Say**
> "Now wedding-day chaos hits. First, the **baraat arrives early**, so we lock `[TBD: locked_count]` guests who are already seated. Next, table **`[TBD: collapsed_table_id]`** collapses—zero capacity, `available = false`—and `[TBD: extra_count]` surprise cousins show up. Instead of starting from scratch and moving hundreds of people, `POST /chaos` re-solves around the locked guests in `[TBD: chaos_solve_ms]` milliseconds."

---

## Segment 5: Diff and Recovery (`2:00 – 2:30`)

**UI Action**
1. Focus on the **Diff Summary** panel (`moved`, `keptCount`, `addedCount`, `peaceBefore`, `peaceAfter`).
2. Highlight the **Peace Gauge** showing the new score (`[TBD: post_chaos_peace_score]`) and delta badge (`[TBD: peace_delta]`, e.g., `-[TBD]` or `+[TBD]`).
3. Click through 1–2 rows in `moved` (`guestId: from -> to`) to show those exact table transitions on the Floorplan, then inspect the **Plan Version** history (`v1` → `v[TBD: latest_version]`).

**Exact Words to Say**
> "Here's the recovery diff: out of `[TBD: total_guests_after]` guests, **`[TBD: kept_count]`** stayed in their exact seats and only **`[TBD: moved_count]`** guests had to move, while **`[TBD: added_count]`** new guests were accommodated. Our Peace Gauge smoothly updates from **`[TBD: peace_before]`** to **`[TBD: peace_after]`** (`[TBD: peace_delta]`), and zero same-table feuds slip through—or any remaining comfort tradeoff is flagged clearly in `violations`."

---

## Segment 6: AWS Console and Impact (`2:30 – 3:00`)

**UI Action**
1. Switch to the **AWS Console** browser tab.
2. Show **API Gateway** routes (`GET /demo-wedding`, `POST /solve`, `POST /chaos`, `GET /plans/{weddingId}`).
3. Show **AWS Lambda** recent invocation metrics/logs (`Duration: [TBD: lambda_duration_ms] ms`, `Memory Used: [TBD: lambda_memory_mb] MB`).
4. Show **DynamoDB** `Plans` table with the stored versioned plan items for `shaadi-demo-400`, and note the frontend is hosted on **AWS Amplify**.

**Exact Words to Say**
> "Under the hood, the React frontend runs on **AWS Amplify** and talks through **API Gateway** to a Python **AWS Lambda** running Google OR-Tools, with every plan version persisted in **DynamoDB**—you can see version `1` through version `[TBD: latest_version]` right here, executing in `[TBD: lambda_duration_ms]` milliseconds. By combining combinatorial optimization with real-time visualization, Shaadi turns hours of stressful seating rework into a `[TBD: total_demo_solve_time]`-second recovery with minimal guest disruption. Thank you!"
