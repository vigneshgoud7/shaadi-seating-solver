import { useEffect, useRef, useState } from "react";
import { affectedTables, downloadCsv, estimateWarmth, importGuests, importRules, seatingReasons } from "./data";
import "./planner.css";

const LABELS = { balanced: "Balanced", family: "Family first", comfort: "Comfort first", stability: "Fewest changes" };
const number = (value, suffix = "") => value == null ? "—" : `${value}${suffix}`;

export function RecoveryImpact({ comparison, wedding, plan }) {
  if (!comparison || plan.status === "INFEASIBLE") return null;
  const changes = affectedTables(comparison.wedding, comparison.plan, wedding, plan);
  const names = new Map([...comparison.wedding.guests, ...wedding.guests].map((g) => [g.id, g.name]));
  const moved = Object.entries(plan.assignments).filter(([id, table]) => (
    comparison.plan.assignments[id] && comparison.plan.assignments[id] !== table
  )).length;
  return (
    <section className="planner-card">
      <h3>Seating impact</h3>
      <p>Compared with {comparison.label || `plan v${comparison.plan.version}`}</p>
      <div className="planner-stats">
        <span><strong>{moved}</strong> guests moved</span>
        <span><strong>{changes.length}</strong> tables changed</span>
        <span><strong>{Math.max(0, wedding.tables.length - changes.filter((item) => item.newTable).length)}</strong> tables unchanged</span>
      </div>
      {changes.length === 0 && <p>All table assignments, availability, and warmth stayed the same.</p>}
      {changes.length > 0 && <div className="planner-table-wrap"><table>
        <thead><tr><th>Table</th><th>Before</th><th>After</th></tr></thead>
        <tbody>{changes.map(({ id, previous, current, joined, left, oldTable, newTable }) => (
          <tr key={id}><th>{id}</th>
            <td>{previous.length} seated{oldTable ? ` · ${oldTable.warmth}/100` : ""}
              {left.length > 0 && <small>Left: {left.map((guest) => names.get(guest) || guest).join(", ")}</small>}</td>
            <td>{newTable?.available ? `${current.length} seated · ${newTable.warmth}/100` : "Unavailable"}
              {joined.length > 0 && <small>Joined: {joined.map((guest) => names.get(guest) || guest).join(", ")}</small>}</td>
          </tr>
        ))}</tbody>
      </table></div>}
    </section>
  );
}

export function SeatReview({ wedding, plan, guest, inspect, move, busy }) {
  const [target, setTarget] = useState("");
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(false);
  const [liveReasons, setLiveReasons] = useState(null);
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);
  useEffect(() => {
    let current = true;
    setLiveReasons(null);
    if (plan.assignments[guest.id]) {
      inspect(guest.id).then((data) => {
        if (current && data.reasons?.length) setLiveReasons(data.reasons);
      }).catch(() => {});
    }
    return () => { current = false; };
  }, [inspect, guest.id, plan]);
  const reasons = liveReasons || seatingReasons(wedding, plan, guest);
  async function review(apply) {
    setPending(true);
    const token = ++request.current;
    try {
      const data = await (apply ? move(guest.id, target) : inspect(guest.id, target));
      if (token === request.current) {
        setResult(data);
        if (data.saved) setTarget("");
      }
    } catch (error) {
      if (token === request.current) setResult({ issues: [error.message] });
    } finally {
      if (token === request.current) setPending(false);
    }
  }
  return <section className="planner-seat">
    {reasons.length > 0 && <><h4>Why this table?</h4><ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></>}
    <label>Try another table
      <select value={target} onChange={(event) => { setTarget(event.target.value); setResult(null); }}>
        <option value="">Choose a table</option>
        {wedding.tables.filter((table) => table.available && table.id !== plan.assignments[guest.id])
          .map((table) => <option key={table.id}>{table.id}</option>)}
      </select>
    </label>
    <div className="planner-actions">
      <button disabled={!target || pending || busy} onClick={() => review(false)}>Check seat</button>
      <button disabled={!target || pending || busy} onClick={() => review(true)}>Move guest</button>
    </div>
    {result && <div role="status">
      {result.issues?.length ? <ul>{result.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
        : <p>{result.saved ? "Seat updated." : "This move satisfies the hard rules with the other seats held in place."}</p>}
    </div>}
  </section>;
}

function VenueEditor({ wedding, rules, venue, onRules, onVenue, onTable, run, busy }) {
  const [selected, setSelected] = useState(wedding.tables[0]?.id || "");
  const [routeTable, setRouteTable] = useState("");
  const [aisle, setAisle] = useState(null);
  const drag = useRef(null);
  const svg = useRef(null);
  const table = wedding.tables.find((item) => item.id === selected);
  const destination = wedding.tables.find((item) => item.id === routeTable);
  const doors = venue.filter((marker) => marker.kind === "door" && marker.enabled);
  const entrance = doors[0];
  const preview = estimateWarmth(wedding, venue);
  const direction = aisle ?? entrance?.x ?? 0;
  const xMax = Math.max(900, ...wedding.tables.map((item) => item.x + 50), ...venue.map((item) => item.x + 50));
  const yMax = Math.max(500, ...wedding.tables.map((item) => item.y + 50), ...venue.map((item) => item.y + 50));
  function marker(kind) {
    if (venue.length >= 30) return;
    onVenue([...venue, { kind, x: Math.round(xMax / 2), y: 75, radius: 220, enabled: true }]);
  }
  function position(event) {
    if (!drag.current || !svg.current) return;
    const matrix = svg.current.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const coords = { x: Math.max(0, Math.round(point.x)), y: Math.max(0, Math.round(point.y)) };
    if (drag.current.type === "table") onTable(drag.current.key, coords);
    else onVenue(venue.map((item, index) => index === drag.current.key ? { ...item, ...coords } : item));
  }
  function begin(event, type, key) {
    if (busy) return;
    drag.current = { type, key };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (type === "table") setSelected(key);
  }
  return <>
    <p>Place tables, heaters, and doors on the map. Apply the warmth estimate to reseat around venue changes.</p>
    <div className="planner-actions">
      <button disabled={busy} onClick={() => onTable(null, { x: 80, y: 80 })}>Add table</button>
      <button disabled={busy || venue.length >= 30} onClick={() => marker("heater")}>Add heater</button>
      <button disabled={busy || venue.length >= 30} onClick={() => marker("door")}>Add door</button>
      <button disabled={busy || !venue.length} onClick={() => run("venue")}>Apply warmth and recover</button>
    </div>
    <svg className="planner-map" ref={svg} viewBox={`0 0 ${xMax} ${yMax}`}
      onPointerMove={position} onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }} aria-label="Editable hall layout">
      {entrance && destination && <polyline points={`${entrance.x},${entrance.y} ${direction},${entrance.y} ${direction},${destination.y} ${destination.x},${destination.y}`}
        fill="none" stroke="#267883" strokeWidth="5" strokeDasharray="10 6" />}
      {preview.tables.map((item) => <g key={item.id} transform={`translate(${item.x},${item.y})`}
        onPointerDown={(event) => begin(event, "table", item.id)}>
        <title>{item.id} · estimated warmth {item.warmth}/100</title>
        <circle r="23" fill={item.available ? item.warmth > 65 ? "#edd6a7" : "#cfdee7" : "#e5e2dc"}
          stroke={item.id === selected ? "#7a3922" : "#a99a81"} strokeWidth="2" />
        <text textAnchor="middle" dy="5" fontSize="12">{item.id}</text>
      </g>)}
      {venue.map((item, index) => <g key={index} transform={`translate(${item.x},${item.y})`}
        onPointerDown={(event) => begin(event, "marker", index)} opacity={item.enabled ? 1 : .4}>
        <rect x="-12" y="-12" width="24" height="24" rx="4" fill={item.kind === "heater" ? "#a84428" : "#267883"} />
        <text fill="white" textAnchor="middle" dy="5" fontSize="13">{item.kind === "heater" ? "H" : "D"}</text>
      </g>)}
    </svg>
    <div className="planner-fields">
      <label>Table<select value={selected} onChange={(event) => setSelected(event.target.value)}>
        {wedding.tables.map((item) => <option key={item.id}>{item.id}</option>)}
      </select></label>
      {table && <>
        {["x", "y"].map((axis) => <label key={axis}>{axis.toUpperCase()} coordinate
          <input type="number" min="0" max="10000" value={table[axis]} onChange={(event) => {
            const value = event.target.valueAsNumber;
            if (Number.isInteger(value) && value >= 0 && value <= 10000) onTable(table.id, { [axis]: value });
          }} /></label>)}
        <label>Capacity<input type="number" min="1" max="100" key={table.id} defaultValue={table.capacity}
          onBlur={(event) => {
            const value = event.target.valueAsNumber;
            if (Number.isInteger(value) && value >= 1 && value <= 100) onTable(table.id, { capacity: value });
          }} /></label>
        <label>Warmth<input type="number" min="0" max="100" key={`warmth-${table.id}`} defaultValue={table.warmth}
          onBlur={(event) => {
            const value = event.target.valueAsNumber;
            if (value >= 0 && value <= 100) onTable(table.id, { warmth: value });
          }} /></label>
        <label>Zone<input value={rules.tableZones[table.id] || ""} maxLength="50" onChange={(event) => {
          const tableZones = { ...rules.tableZones };
          if (event.target.value.trim()) tableZones[table.id] = event.target.value;
          else delete tableZones[table.id];
          onRules({ ...rules, tableZones });
        }} /></label>
        <label>Wheelchair spaces<input type="number" min="0" max="100" value={rules.wheelchairSlots[table.id] ?? ""}
          onChange={(event) => {
            const wheelchairSlots = { ...rules.wheelchairSlots };
            if (!event.target.value) delete wheelchairSlots[table.id];
            else if (Number.isInteger(event.target.valueAsNumber) && event.target.valueAsNumber >= 0 && event.target.valueAsNumber <= 100) {
              wheelchairSlots[table.id] = event.target.valueAsNumber;
            }
            onRules({ ...rules, wheelchairSlots });
          }} /></label>
        <label className="planner-check"><input type="checkbox" checked={table.accessible}
          onChange={(event) => onTable(table.id, { accessible: event.target.checked })} /> Accessible</label>
        <label className="planner-check"><input type="checkbox" checked={table.available}
          onChange={(event) => onTable(table.id, { available: event.target.checked })} /> Available</label>
      </>}
    </div>
    {venue.map((item, index) => <div className="planner-marker" key={index}>
      <label className="planner-check"><input type="checkbox" checked={item.enabled} onChange={(event) => {
        onVenue(venue.map((entry, i) => i === index ? { ...entry, enabled: event.target.checked } : entry));
      }} /> {item.kind === "heater" ? "Heater" : "Door"} {index + 1}</label>
      <label>Range<input type="number" min="1" max="10000" defaultValue={item.radius} onBlur={(event) => {
        const radius = event.target.valueAsNumber;
        if (radius >= 1 && radius <= 10000) onVenue(venue.map((entry, i) => i === index ? { ...entry, radius } : entry));
      }} /></label>
      <button onClick={() => onVenue(venue.filter((_, i) => i !== index))}>Remove marker</button>
    </div>)}
    <div className="planner-fields">
      <label>Accessible route destination
        <select value={routeTable} onChange={(event) => setRouteTable(event.target.value)}>
          <option value="">Choose accessible table</option>
          {wedding.tables.filter((item) => item.available && item.accessible).map((item) => <option key={item.id}>{item.id}</option>)}
        </select>
      </label>
      <label>Aisle x-coordinate<input type="number" min="0" value={aisle ?? ""} placeholder={String(entrance?.x ?? "")}
        onChange={(event) => setAisle(event.target.value === "" ? null : event.target.valueAsNumber)} /></label>
    </div>
    <p>The route sketch starts at the first enabled door. Verify clearances and step-free access at the venue.</p>
  </>;
}

function RuleEditor({ wedding, rules, onRules }) {
  const [kind, setKind] = useState("together");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [value, setValue] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const idToName = new Map(wedding.guests.map((guest) => [guest.id, guest.name]));
  const zones = [...new Set(Object.values(rules.tableZones).map((zone) => zone.trim()))];
  function add(event) {
    event.preventDefault();
    if (!idToName.has(a)) return;
    if (kind === "zones") {
      if (zones.includes(value)) onRules({ ...rules, zones: { ...rules.zones, [a]: value } });
    } else if (a !== b && idToName.has(b) && rules[kind].length < 20) {
      const pair = { a, b };
      if (kind === "distance") {
        pair.distance = Number(value);
        if (!(pair.distance >= 1 && pair.distance <= 10000)) return;
      }
      onRules({ ...rules, [kind]: [...rules[kind], pair] });
    }
    setB("");
    setValue("");
  }
  const options = wedding.guests.map((guest) => <option key={guest.id} value={guest.id}>{guest.name} ({guest.id})</option>);
  return <>
    <div className="planner-fields">
      <label>Import rule CSV<input type="file" accept=".csv,text/csv" onChange={async (event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        try {
          if (file.size > 100_000) throw new Error("Choose a rule CSV smaller than 100 KB.");
          onRules(importRules(await file.text(), wedding, rules));
          setImportMessage("Rules imported.");
        } catch (error) { setImportMessage(error.message); }
      }} /></label>
      <button onClick={() => downloadCsv("shaadi-rules-template.csv", [
        ["type", "a", "b", "distance", "zone"],
        ["together", wedding.guests[0]?.id, wedding.guests[1]?.id, "", ""],
      ])}>Download rule template</button>
    </div>
    {importMessage && <p role="status">{importMessage}</p>}
    <form className="planner-fields" onSubmit={add}>
      <label>Rule<select value={kind} onChange={(event) => { setKind(event.target.value); setValue(""); }}>
        <option value="together">Must sit together</option><option value="distance">Minimum distance</option>
        <option value="zones">Must sit in a zone</option>
      </select></label>
      <label>Guest<select required value={a} onChange={(event) => setA(event.target.value)}><option value="">Choose guest</option>{options}</select></label>
      {kind !== "zones" && <label>Other guest<select required value={b} onChange={(event) => setB(event.target.value)}><option value="">Choose guest</option>{options}</select></label>}
      {kind === "distance" && <label>Distance in layout units<input required type="number" min="1" max="10000" value={value} onChange={(event) => setValue(event.target.value)} /></label>}
      {kind === "zones" && <label>Zone<select required value={value} onChange={(event) => setValue(event.target.value)}>
        <option value="">Choose a table zone</option>{zones.map((zone) => <option key={zone}>{zone}</option>)}
      </select></label>}
      <button>Add rule</button>
    </form>
    {!zones.length && kind === "zones" && <p>Label one or more tables with a zone in the venue editor first.</p>}
    <ul className="planner-rules">
      {["together", "distance"].flatMap((name) => rules[name].map((pair, index) => <li key={`${name}-${index}`}>
        <span>{idToName.get(pair.a)} and {idToName.get(pair.b)} {name === "together" ? "must sit together" : `must sit ${pair.distance} units apart`}</span>
        <button onClick={() => onRules({ ...rules, [name]: rules[name].filter((_, i) => i !== index) })}>Remove</button>
      </li>))}
      {Object.entries(rules.zones).map(([id, zone]) => <li key={id}>
        <span>{idToName.get(id)} must sit in {zone}</span>
        <button onClick={() => { const next = { ...rules.zones }; delete next[id]; onRules({ ...rules, zones: next }); }}>Remove</button>
      </li>)}
    </ul>
  </>;
}

export default function Planner({
  wedding, plan, baseline, comparison, rules, venue, onRules, onVenue, onTable, onRoster,
  onPublish, run, options, applyOption, job, busy, connected, workspaces, onSaveWorkspace, onOpenWorkspace,
}) {
  const [importMode, setImportMode] = useState("append");
  const [notice, setNotice] = useState(null);
  const [pending, setPending] = useState(null);
  const [editId, setEditId] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const header = ["id", "name", "family", "accessible", "coldSensitive"];
  const [guestDraft, setGuestDraft] = useState({ name: "", family: "", accessible: false, coldSensitive: false });
  const ready = plan.status !== "INFEASIBLE" && Object.keys(plan.assignments).length === wedding.guests.length && wedding.guests.length > 0;
  async function readFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setNotice(null);
    if (!file) return;
    setPending(null);
    try {
      if (file.size > 1_000_000) throw new Error("Choose a CSV smaller than 1 MB.");
      const guests = importGuests(await file.text(), importMode === "append" ? wedding.guests.map((g) => g.id) : []);
      if (guests.length + (importMode === "append" ? wedding.guests.length : 0) > 600) throw new Error("Use up to 600 guests.");
      setPending({ guests, mode: importMode });
    } catch (error) { setNotice(error.message); }
  }
  function edit(id) {
    setEditId(id);
    setGuestDraft(wedding.guests.find((guest) => guest.id === id) || {
      name: "", family: "", accessible: false, coldSensitive: false,
    });
  }
  function saveGuest(event) {
    event.preventDefault();
    const name = guestDraft.name.trim(), family = guestDraft.family.trim();
    if (!name || !family) return;
    if (!editId && wedding.guests.length >= 600) {
      setNotice("Use up to 600 guests.");
      return;
    }
    let id = editId;
    if (!id) {
      let n = wedding.guests.length + 1;
      while (wedding.guests.some((guest) => guest.id === `guest-${n}`)) n++;
      id = `guest-${n}`;
    }
    const guest = { ...guestDraft, id, name, family };
    onRoster(editId ? wedding.guests.map((item) => item.id === id ? guest : item) : [...wedding.guests, guest]);
    edit("");
  }
  return <div className="planner">
    <section className="planner-card">
      <h2>Seating planner</h2>
      <p>{connected ? "Solver connected" : "Local preview. Connect the planner API to solve venue rules and compare CP-SAT plans."}</p>
      <div className="planner-actions">
        <button disabled={busy} onClick={() => run("solve")}>Solve with planner rules</button>
        <button disabled={busy || !ready} onClick={onPublish}>Publish current plan</button>
        <button disabled={busy || !connected || !wedding.guests.length} onClick={() => run("compare")}>Compare plans</button>
        <button disabled={busy || !baseline} onClick={() => run("recover")}>Recover from published plan</button>
      </div>
      {baseline && <p>Published baseline · v{baseline.plan.version} · {Object.keys(baseline.plan.assignments).length} seats</p>}
      {job && <div role="status"><p>Planner run {job.status}</p><ol>{job.trace.map((step, index) =>
        <li key={index}>{step.step} · {step.durationMs} ms</li>)}</ol></div>}
    </section>
    <details className="planner-card">
      <summary>Saved wedding drafts</summary>
      <p>Keep separate guest lists, layouts, and rules for different celebrations in this browser.</p>
      <form className="planner-fields" onSubmit={(event) => {
        event.preventDefault();
        if (workspaceName.trim()) onSaveWorkspace(workspaceName.trim(), false);
      }}>
        <label>Draft name<input required maxLength="100" value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} /></label>
        <button disabled={busy}>Save draft</button>
        <button type="button" disabled={busy || !workspaceName.trim()}
          onClick={() => onSaveWorkspace(workspaceName.trim(), true)}>Copy to new event</button>
        <label>Saved draft<select value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
          <option value="">Choose draft</option>
          {workspaces.map((item) => <option key={item.wedding.weddingId} value={item.wedding.weddingId}>{item.name}</option>)}
        </select></label>
        <button type="button" disabled={busy || !workspaceId} onClick={() => onOpenWorkspace(workspaceId)}>Open draft</button>
      </form>
    </details>
    {options.length > 0 && <section className="planner-card">
      <h3>Plan alternatives</h3>
      <div className="planner-table-wrap"><table><thead><tr><th>Plan</th><th>Peace</th><th>Family pairs together</th>
        <th>Warmth for cold-sensitive guests</th><th>Guests moved</th><th>Action</th></tr></thead>
        <tbody>{options.map((option) => <tr key={option.profile}>
          <th>{LABELS[option.profile]}<small>{option.diagnostics.outcome}</small></th>
          <td>{number(option.metrics ? Math.round(option.plan.peaceScore) : null, "/100")}</td>
          <td>{number(option.metrics?.familyTogetherPct, "%")}</td><td>{number(option.metrics?.meanWarmth, "/100")}</td>
          <td>{number(option.metrics?.moved)}</td><td><button disabled={busy || !option.metrics}
            onClick={() => applyOption(option)}>Apply</button></td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    <RecoveryImpact comparison={comparison} wedding={wedding} plan={plan} />
    <details className="planner-card">
      <summary>Guest roster and CSV</summary>
      <div className="planner-actions">
        <button onClick={() => downloadCsv("shaadi-roster-template.csv", [header, ["", "Asha Mehta", "Mehta", false, true]])}>Download template</button>
        <button onClick={() => downloadCsv("shaadi-guests.csv", [header, ...wedding.guests.map((guest) => header.map((key) => guest[key]))])}>Export roster</button>
        <button disabled={!ready} onClick={() => downloadCsv("shaadi-seating.csv", [
          [...header, "tableId"], ...wedding.guests.map((guest) => [...header.map((key) => guest[key]), plan.assignments[guest.id]]),
        ])}>Export seating plan</button>
      </div>
      <div className="planner-fields">
        <label>Import mode<select value={importMode} onChange={(event) => { setImportMode(event.target.value); setPending(null); }}>
          <option value="append">Append guests</option><option value="replace">Replace roster</option>
        </select></label>
        <label>Roster CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={readFile} /></label>
      </div>
      {notice && <p role="alert">{notice}</p>}
      {pending && <div className="planner-actions"><span>{pending.guests.length} guests ready to {pending.mode === "append" ? "append" : "replace the roster"}.</span>
        <button disabled={busy} onClick={() => {
          onRoster(pending.mode === "append" ? [...wedding.guests, ...pending.guests] : pending.guests);
          setPending(null); setNotice("Roster updated. Solve to update the seating plan.");
        }}>Apply import</button><button onClick={() => setPending(null)}>Cancel</button></div>}
      <form className="planner-fields" onSubmit={saveGuest}>
        <label>Guest<select value={editId} onChange={(event) => edit(event.target.value)}>
          <option value="">New guest</option>
          {wedding.guests.map((guest) => <option key={guest.id} value={guest.id}>{guest.name} ({guest.id})</option>)}
        </select></label>
        <label>Name<input required maxLength="150" value={guestDraft.name} onChange={(event) => setGuestDraft({ ...guestDraft, name: event.target.value })} /></label>
        <label>Family<input required maxLength="100" value={guestDraft.family} onChange={(event) => setGuestDraft({ ...guestDraft, family: event.target.value })} /></label>
        <label className="planner-check"><input type="checkbox" checked={guestDraft.accessible} onChange={(event) => setGuestDraft({ ...guestDraft, accessible: event.target.checked })} /> Accessible seating</label>
        <label className="planner-check"><input type="checkbox" checked={guestDraft.coldSensitive} onChange={(event) => setGuestDraft({ ...guestDraft, coldSensitive: event.target.checked })} /> Cold-sensitive</label>
        <button disabled={busy}>{editId ? "Save guest" : "Add guest"}</button>
        {editId && <button type="button" disabled={busy} onClick={() => {
          if (window.confirm(`Remove ${guestDraft.name} from the roster?`)) {
            onRoster(wedding.guests.filter((guest) => guest.id !== editId));
            edit("");
          }
        }}>Remove guest</button>}
      </form>
    </details>
    <details className="planner-card"><summary>Hard seating rules</summary>
      <fieldset disabled={busy}><RuleEditor wedding={wedding} rules={rules} onRules={onRules} /></fieldset>
    </details>
    <details className="planner-card"><summary>Venue layout and winter comfort</summary>
      <fieldset disabled={busy}><VenueEditor wedding={wedding} rules={rules} venue={venue} onRules={onRules}
        onVenue={onVenue} onTable={onTable} run={run} busy={busy} /></fieldset>
    </details>
  </div>;
}
