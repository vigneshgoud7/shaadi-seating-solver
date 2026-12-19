export const EMPTY_RULES = { together: [], distance: [], zones: {}, tableZones: {}, wheelchairSlots: {} };

export function hasStudioRules(rules) {
  return Object.values(rules).some((value) => Object.keys(value).length > 0);
}

export function estimateWarmth(wedding, venue) {
  if (!venue.length) return wedding;
  const tables = wedding.tables.map((table) => {
    let warmth = 60;
    for (const marker of venue) {
      if (!marker.enabled) continue;
      const distance = Math.hypot(table.x - marker.x, table.y - marker.y);
      warmth += (marker.kind === "heater" ? 45 : -45) * Math.max(0, 1 - distance / marker.radius);
    }
    return { ...table, warmth: Math.round(Math.max(0, Math.min(100, warmth))) };
  });
  return { ...wedding, tables };
}

function csvRows(text) {
  const rows = [];
  let row = [], cell = "", quoted = false, closed = false;
  function flush() {
    row.push(cell);
    cell = "";
    closed = false;
  }
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else cell += char;
    } else if (char === "," || char === "\n") {
      flush();
      if (char === "\n") {
        if (row.some((item) => item.trim())) rows.push(row);
        row = [];
      }
    } else if (!closed && char === '"' && !cell) {
      quoted = true;
    } else if (closed || char === '"') {
      throw new Error("Invalid quotes in CSV. Put quoted values in double quotes.");
    } else cell += char;
  }
  if (quoted) throw new Error("The CSV contains an unclosed quoted field.");
  flush();
  if (row.some((item) => item.trim())) rows.push(row);
  return rows;
}

export function importGuests(text, existingIds = []) {
  const [header, ...rows] = csvRows(text);
  const fields = header?.map((value) => value.trim().toLowerCase());
  if (!fields?.includes("name") || !rows.length) throw new Error("Include a name column and at least one guest.");
  if (new Set(fields).size !== fields.length) throw new Error("CSV headers must be unique.");
  const columns = (row) => Object.fromEntries(fields.map((field, index) => [field, row[index]?.trim() || ""]));
  const used = new Set(existingIds);
  const explicit = new Set();
  for (const row of rows) {
    const { id } = columns(row);
    if (id && (used.has(id) || explicit.has(id))) throw new Error(`Duplicate guest ID: ${id}`);
    if (id) explicit.add(id);
  }
  let next = 1;
  return rows.map((row, index) => {
    const line = index + 2;
    if (row.length !== fields.length) throw new Error(`Row ${line} has the wrong number of columns.`);
    const data = columns(row);
    if (!data.name) throw new Error(`Row ${line} needs a name.`);
    const flag = (key) => {
      const value = data[key]?.toLowerCase() || "";
      if (["true", "yes", "1"].includes(value)) return true;
      if (["false", "no", "0", ""].includes(value)) return false;
      throw new Error(`Row ${line} needs a yes or no for ${key}.`);
    };
    while (used.has(`csv-${next}`) || explicit.has(`csv-${next}`)) next++;
    const id = data.id || `csv-${next++}`;
    used.add(id);
    return {
      id, name: data.name, family: data.family || `Guest ${id}`,
      accessible: flag("accessible"), coldSensitive: flag("coldsensitive"),
    };
  });
}

export function importRules(text, wedding, rules) {
  const [header, ...rows] = csvRows(text);
  const fields = header?.map((value) => value.trim().toLowerCase());
  if (!fields?.includes("type") || !fields.includes("a") || !rows.length) {
    throw new Error("Include type and a columns and at least one rule.");
  }
  if (new Set(fields).size !== fields.length) throw new Error("CSV headers must be unique.");
  const ids = new Set(wedding.guests.map((guest) => guest.id));
  const zones = new Set(Object.values(rules.tableZones).map((zone) => zone.trim()));
  const next = { ...rules, together: [...rules.together], distance: [...rules.distance], zones: { ...rules.zones } };
  for (const [index, row] of rows.entries()) {
    const line = index + 2;
    if (row.length !== fields.length) throw new Error(`Row ${line} has the wrong number of columns.`);
    const data = Object.fromEntries(fields.map((field, column) => [field, row[column].trim()]));
    const type = data.type.toLowerCase();
    if (!ids.has(data.a)) throw new Error(`Row ${line} references an unknown guest.`);
    if (type === "zone") {
      if (!zones.has(data.zone)) throw new Error(`Row ${line} references an unknown table zone.`);
      next.zones[data.a] = data.zone;
      continue;
    }
    if (!["together", "distance"].includes(type) || !ids.has(data.b) || data.a === data.b) {
      throw new Error(`Row ${line} needs a together or distance rule with two different guests.`);
    }
    if (next[type].length >= 20) throw new Error(`Use up to 20 ${type} rules.`);
    const pair = { a: data.a, b: data.b };
    if (type === "distance") {
      pair.distance = Number(data.distance);
      if (!(pair.distance >= 1 && pair.distance <= 10000)) throw new Error(`Row ${line} needs a minimum distance from 1 to 10000.`);
    }
    next[type].push(pair);
  }
  return next;
}

export function downloadCsv(filename, rows) {
  const csv = rows.map((row) => row.map((value) => {
    let cell = String(value ?? "");
    // Treat spreadsheet formula-like text as literal data on export.
    if (/^\s*[=+\-@]/.test(cell)) cell = "'" + cell;
    return '"' + cell.replace(/"/g, '""') + '"';
  }).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function affectedTables(beforeWedding, beforePlan, wedding, plan) {
  function groups(assignments) {
    const result = new Map();
    for (const [guest, table] of Object.entries(assignments)) {
      if (!result.has(table)) result.set(table, []);
      result.get(table).push(guest);
    }
    return result;
  }
  const before = groups(beforePlan.assignments);
  const after = groups(plan.assignments);
  const oldTables = new Map(beforeWedding.tables.map((table) => [table.id, table]));
  const newTables = new Map(wedding.tables.map((table) => [table.id, table]));
  const tableIds = new Set([...oldTables.keys(), ...newTables.keys()]);
  return [...tableIds].flatMap((id) => {
    const previous = before.get(id) || [], current = after.get(id) || [];
    const left = previous.filter((guest) => !current.includes(guest));
    const joined = current.filter((guest) => !previous.includes(guest));
    const oldTable = oldTables.get(id), newTable = newTables.get(id);
    if (!left.length && !joined.length && oldTable?.available === newTable?.available
      && oldTable?.warmth === newTable?.warmth) return [];
    return [{ id, previous, current, left, joined, oldTable, newTable }];
  });
}

export function seatIssues(wedding, assignments, locked, rules = EMPTY_RULES) {
  const issues = [];
  const guests = new Map(wedding.guests.map((guest) => [guest.id, guest]));
  const tables = new Map(wedding.tables.map((table) => [table.id, table]));
  const counts = new Map();
  const slots = new Map();
  for (const guest of guests.values()) {
    const id = assignments[guest.id];
    const table = tables.get(id);
    if (!table?.available) issues.push(`${guest.name} needs a seat at an available table.`);
    if (guest.accessible && table && !table.accessible) issues.push(`${guest.name} needs accessible seating.`);
    if (locked[guest.id] && locked[guest.id] !== id) issues.push(`${guest.name} is locked at ${locked[guest.id]}.`);
    if (rules.zones[guest.id] && rules.tableZones[id]?.trim() !== rules.zones[guest.id]) {
      issues.push(`${guest.name} must sit in ${rules.zones[guest.id]}.`);
    }
    counts.set(id, (counts.get(id) || 0) + 1);
    if (guest.accessible) slots.set(id, (slots.get(id) || 0) + 1);
  }
  for (const [id, table] of tables) {
    if ((counts.get(id) || 0) > table.capacity) issues.push(`${id} would exceed its ${table.capacity} seats.`);
    if ((slots.get(id) || 0) > (rules.wheelchairSlots[id] ?? Infinity)) issues.push(`${id} would exceed its wheelchair spaces.`);
  }
  const names = (a, b) => `${guests.get(a)?.name} and ${guests.get(b)?.name}`;
  for (const edge of wedding.edges) {
    if (edge.type === "feud" && edge.severity >= 8 && assignments[edge.a] && assignments[edge.a] === assignments[edge.b]) {
      issues.push(`${names(edge.a, edge.b)} must sit at different tables.`);
    }
  }
  for (const { a, b } of rules.together) {
    if (assignments[a] !== assignments[b]) issues.push(`${names(a, b)} must share a table.`);
  }
  for (const { a, b, distance } of rules.distance) {
    const first = tables.get(assignments[a]), second = tables.get(assignments[b]);
    if (first && second && Math.hypot(first.x - second.x, first.y - second.y) < distance) {
      issues.push(`${names(a, b)} must sit at least ${distance} layout units apart.`);
    }
  }
  return issues;
}

export function moveTogether(assignments, guestId, tableId, pairRules) {
  const group = new Set([guestId]);
  for (const member of group) {
    for (const { a, b } of pairRules) {
      if (a === member) group.add(b);
      if (b === member) group.add(a);
    }
  }
  return { ...assignments, ...Object.fromEntries([...group].map((id) => [id, tableId])) };
}

export function seatingReasons(wedding, plan, guest) {
  const table = wedding.tables.find((item) => item.id === plan.assignments[guest.id]);
  if (!table) return [];
  const mates = wedding.guests.filter((other) => other.id !== guest.id && plan.assignments[other.id] === table.id);
  const related = (other, type) => wedding.edges.some(
    (edge) => edge.type === type && ((edge.a === guest.id && edge.b === other.id) || (edge.b === guest.id && edge.a === other.id)),
  );
  const relatives = mates.filter((other) => other.family === guest.family || related(other, "family")).length;
  const friends = mates.filter((other) => related(other, "friend")).length;
  const result = [];
  if (guest.accessible && table.accessible) result.push("Accessible table for a guest who needs accessible seating");
  if (relatives) result.push(`Seated with ${relatives} family ${relatives === 1 ? "member" : "members"}`);
  if (guest.coldSensitive) result.push(`Table warmth is ${table.warmth}/100 for a cold-sensitive guest`);
  if (friends) result.push(`Seated with ${friends} ${friends === 1 ? "friend" : "friends"}`);
  if (result.length < 2) result.push(`${mates.length + 1} of ${table.capacity} seats are assigned at ${table.id}`);
  if (result.length < 2) result.push(`The assigned table is marked ${table.available ? "available" : "unavailable"}`);
  return result;
}
