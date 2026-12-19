import React, { lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import PeaceGauge from './drama/PeaceGauge';
import Planner, { RecoveryImpact, SeatReview } from './planner/Planner';
import { EMPTY_RULES, estimateWarmth, hasStudioRules, moveTogether, seatIssues } from './planner/data';
import { listWorkspaces, saveWorkspace } from './planner/workspaces';
import {
  applyChaos as apiApplyChaos,
  getDemoWedding as apiGetDemoWedding,
  getPlans as apiGetPlans,
  isApiConfigured,
  plannerAction,
  runPlanner,
  solveWedding as apiSolveWedding,
} from './api/client';
import {
  LayoutDashboard,
  Users,
  Map,
  GitBranch,
  Flame,
  Zap,
  History,
  Search,
  Lock,
  Unlock,
  AlertTriangle,
  CheckCircle2,
  Snowflake,
  Sun,
  Accessibility,
  ArrowRight,
  RotateCcw,
  Sparkles,
  X,
  Menu,
  QrCode,
  ShieldAlert,
  TrendingUp,
  Info,
  RefreshCw,
} from 'lucide-react';

const DramaGraph = lazy(() => import('./drama/DramaGraph'));

/* ============================================================================
   1. DESIGN TOKENS & SEEDED MOCK DATA (Matches /contract/CONTRACT.md exactly)
   ============================================================================ */

const COLORS = {
  sidebarBg: '#EFE0BE',
  sidebarAlt: '#E8D5AA',
  sidebarBorder: '#D5BC84',
  canvas: '#FBF8F1',
  card: '#FFFFFF',
  cardBorder: '#E5D3A8',
  gold: '#B8862D',
  goldDark: '#9A6F22',
  goldLight: '#F6EBD2',
  ink: '#2C261E',
  inkMuted: '#6E6353',
  warm: '#2E7D5B',      // Emerald
  cold: '#5C7FA3',      // Slate blue
  conflict: '#C84B4B',  // Muted crimson
  unavailable: '#A3A09A',
};

const FAMILIES = [
  'Sharma',
  'Kapoor',
  'Verma',
  'Mehta',
  'Patel',
  'Nair',
  'Iyer',
  'Joshi',
];

const FIRST_NAMES = [
  'Aarav', 'Ananya', 'Rohan', 'Meera', 'Vikram', 'Priya', 'Kabir', 'Neha',
  'Aditya', 'Kavita', 'Siddharth', 'Pooja', 'Rahul', 'Divya', 'Karan', 'Sneha',
  'Arjun', 'Riya', 'Nikhil', 'Sunita', 'Rajesh', 'Rekha', 'Suresh', 'Anita',
  'Amit', 'Manish', 'Seema', 'Deepak', 'Shweta', 'Sanjay',
];

const LAST_NAMES_BY_FAMILY = {
  Sharma: 'Sharma',
  Kapoor: 'Kapoor',
  Verma: 'Verma',
  Mehta: 'Mehta',
  Patel: 'Patel',
  Nair: 'Nair',
  Iyer: 'Iyer',
  Joshi: 'Joshi',
};

/**
 * Generates the rich seeded demo wedding dataset strictly following:
 * Guest: { id, name, family, accessible, coldSensitive }
 * Table: { id, capacity, warmth, accessible, available, x, y }
 * Edge:  { a, b, type: "feud"|"friend"|"family", severity: 1-10 }
 */
function createSeededDemoWedding() {
  const guests = [];
  // Named VIPs for memorable feuds and demo storytelling
  const namedVIPs = [
    { id: 'G001', name: 'Phupha Ji (Ramesh)', family: 'Sharma', accessible: false, coldSensitive: true },
    { id: 'G002', name: 'Mama Ji (Harish)', family: 'Kapoor', accessible: false, coldSensitive: false },
    { id: 'G003', name: 'Aunt Rekha', family: 'Sharma', accessible: true, coldSensitive: true },
    { id: 'G004', name: 'Uncle Suresh', family: 'Verma', accessible: false, coldSensitive: true },
    { id: 'G005', name: 'Dadi (Savitri Devi)', family: 'Sharma', accessible: true, coldSensitive: true },
    { id: 'G006', name: 'Nanaji (Gopal Das)', family: 'Kapoor', accessible: true, coldSensitive: true },
    { id: 'G007', name: 'Chacha Ji (Mahesh)', family: 'Mehta', accessible: false, coldSensitive: false },
    { id: 'G008', name: 'Tau Ji (Devendra)', family: 'Mehta', accessible: false, coldSensitive: true },
    { id: 'G009', name: 'Bua Ji (Kamla)', family: 'Patel', accessible: true, coldSensitive: true },
    { id: 'G010', name: 'Mami Ji (Sushma)', family: 'Patel', accessible: false, coldSensitive: false },
    { id: 'G011', name: 'Rohan Kapoor', family: 'Kapoor', accessible: false, coldSensitive: false },
    { id: 'G012', name: 'Meera Sharma', family: 'Sharma', accessible: false, coldSensitive: false },
    { id: 'G013', name: 'Vikram Nair', family: 'Nair', accessible: false, coldSensitive: false },
    { id: 'G014', name: 'Ananya Iyer', family: 'Iyer', accessible: false, coldSensitive: false },
    { id: 'G015', name: 'Karan Joshi', family: 'Joshi', accessible: false, coldSensitive: false },
    { id: 'G016', name: 'Neha Verma', family: 'Verma', accessible: false, coldSensitive: false },
  ];
  guests.push(...namedVIPs);

  // Fill up to 120 guests deterministically
  for (let i = 17; i <= 120; i++) {
    const family = FAMILIES[(i * 7) % FAMILIES.length];
    const first = FIRST_NAMES[(i * 11 + family.length) % FIRST_NAMES.length];
    const id = `G${String(i).padStart(3, '0')}`;
    const accessible = i % 11 === 0; // ~10-12% accessible
    const coldSensitive = i % 4 === 0 || i % 9 === 0; // ~28% cold sensitive
    guests.push({
      id,
      name: `${first} ${LAST_NAMES_BY_FAMILY[family]}`,
      family,
      accessible,
      coldSensitive,
    });
  }

  // 16 tables arranged in a 4x4 grid around "MAIN STAGE & HEATERS"
  // Coordinates designed for SVG viewBox="0 0 920 560"
  const tables = [
    // Row 1 - Closest to Stage & Heaters (warmest)
    { id: 'T1', capacity: 10, warmth: 95, accessible: true,  available: true, x: 150, y: 170 },
    { id: 'T2', capacity: 10, warmth: 92, accessible: true,  available: true, x: 355, y: 170 },
    { id: 'T3', capacity: 10, warmth: 90, accessible: false, available: true, x: 565, y: 170 },
    { id: 'T4', capacity: 10, warmth: 88, accessible: true,  available: true, x: 770, y: 170 },
    // Row 2 - Upper Mid Hall
    { id: 'T5', capacity: 10, warmth: 82, accessible: false, available: true, x: 150, y: 280 },
    { id: 'T6', capacity: 10, warmth: 84, accessible: true,  available: true, x: 355, y: 280 },
    { id: 'T7', capacity: 10, warmth: 78, accessible: false, available: true, x: 565, y: 280 },
    { id: 'T8', capacity: 10, warmth: 72, accessible: false, available: true, x: 770, y: 280 },
    // Row 3 - Lower Mid Hall
    { id: 'T9',  capacity: 10, warmth: 64, accessible: false, available: true, x: 150, y: 390 },
    { id: 'T10', capacity: 10, warmth: 68, accessible: false, available: true, x: 355, y: 390 },
    { id: 'T11', capacity: 10, warmth: 62, accessible: false, available: true, x: 565, y: 390 },
    { id: 'T12', capacity: 10, warmth: 55, accessible: false, available: true, x: 770, y: 390 },
    // Row 4 - Near Entrance (cooler)
    { id: 'T13', capacity: 10, warmth: 40, accessible: false, available: true, x: 150, y: 495 },
    { id: 'T14', capacity: 10, warmth: 36, accessible: false, available: true, x: 355, y: 495 },
    { id: 'T15', capacity: 10, warmth: 30, accessible: false, available: true, x: 565, y: 495 },
    { id: 'T16', capacity: 10, warmth: 25, accessible: false, available: true, x: 770, y: 495 },
  ];

  // 8 memorable feuds + friendships + family edges
  const edges = [
    // Memorable Feuds
    { a: 'G001', b: 'G002', type: 'feud', severity: 9 }, // Phupha Ji vs Mama Ji
    { a: 'G003', b: 'G004', type: 'feud', severity: 8 }, // Aunt Rekha vs Uncle Suresh
    { a: 'G007', b: 'G008', type: 'feud', severity: 7 }, // Chacha Ji vs Tau Ji
    { a: 'G009', b: 'G010', type: 'feud', severity: 8 }, // Bua Ji vs Mami Ji
    { a: 'G001', b: 'G004', type: 'feud', severity: 6 }, // Phupha Ji vs Uncle Suresh
    { a: 'G002', b: 'G007', type: 'feud', severity: 7 }, // Mama Ji vs Chacha Ji
    { a: 'G013', b: 'G015', type: 'feud', severity: 6 }, // Vikram Nair vs Karan Joshi
    { a: 'G003', b: 'G008', type: 'feud', severity: 8 }, // Aunt Rekha vs Tau Ji

    // Strong Friendships
    { a: 'G011', b: 'G012', type: 'friend', severity: 9 },
    { a: 'G011', b: 'G014', type: 'friend', severity: 8 },
    { a: 'G012', b: 'G016', type: 'friend', severity: 8 },
    { a: 'G005', b: 'G006', type: 'friend', severity: 9 },
    { a: 'G013', b: 'G016', type: 'friend', severity: 7 },
    { a: 'G014', b: 'G015', type: 'friend', severity: 6 },

    // Core Family bonds
    { a: 'G001', b: 'G003', type: 'family', severity: 8 },
    { a: 'G003', b: 'G005', type: 'family', severity: 10 },
    { a: 'G002', b: 'G006', type: 'family', severity: 9 },
    { a: 'G002', b: 'G011', type: 'family', severity: 8 },
    { a: 'G001', b: 'G012', type: 'family', severity: 8 },
    { a: 'G004', b: 'G016', type: 'family', severity: 7 },
    { a: 'G007', b: 'G009', type: 'family', severity: 6 },
  ];

  // Add a few family edges across groups
  for (let i = 17; i < 60; i += 4) {
    edges.push({
      a: guests[i].id,
      b: guests[i + 1].id,
      type: 'family',
      severity: 7,
    });
  }

  return {
    weddingId: 'shaadisync-royal-2026',
    guests,
    tables,
    edges,
  };
}

/* ============================================================================
   2. BUILT-IN SOLVER & API CLIENT (Matches /frontend/src/api/client.js)
   ============================================================================ */

/**
 * Evaluates Peace Score (0-100) using the contract formula:
 * 100 * (1 - penalty / max_penalty)
 */
function evaluatePlanScore(wedding, assignments) {
  const tableMap = Object.fromEntries(wedding.tables.map((t) => [t.id, t]));
  const guestMap = Object.fromEntries(wedding.guests.map((g) => [g.id, g]));

  let penalty = 0;
  let maxPenalty = 0;
  const conflicts = [];

  // Use the same cost budget as the API for the local preview.
  wedding.edges.forEach((edge) => {
    const ta = assignments[edge.a];
    const tb = assignments[edge.b];
    if (!ta || !tb) return;

    if (edge.type === 'feud') {
      if (edge.severity >= 8) return;
      maxPenalty += edge.severity;
      if (ta === tb) {
        penalty += edge.severity;
        const ga = guestMap[edge.a]?.name || edge.a;
        const gb = guestMap[edge.b]?.name || edge.b;
        conflicts.push(`Feud ${ga} vs ${gb} (severity ${edge.severity}) share table ${ta}`);
      }
    } else if (edge.type === 'friend' || edge.type === 'family') {
      maxPenalty += 5;
      if (ta !== tb) {
        penalty += 5;
        conflicts.push(`${guestMap[edge.a].name} and ${guestMap[edge.b].name} sit apart at tables ${ta} and ${tb} (${edge.type})`);
      }
    }
  });

  // Warmth penalty for cold-sensitive guests
  wedding.guests.forEach((g) => {
    if (!g.coldSensitive) return;
    maxPenalty += 100;
    const t = tableMap[assignments[g.id]];
    if (t && t.warmth < 100) {
      penalty += 100 - t.warmth;
      conflicts.push(`Cold-sensitive ${g.name} has warmth ${t.warmth}/100 at ${t.id}`);
    }
  });

  const rawScore = 100 * (1 - penalty / Math.max(maxPenalty, 1));
  const peaceScore = Math.max(0, Math.min(100, rawScore));
  return { peaceScore, conflicts };
}

/**
 * Constraint-aware mock solver with minimum-disruption recovery.
 * Respects locked guests, table availability, capacity, accessible seats,
 * high-severity feuds (>= 8), and warmth preference.
 */
function runMockSolve(wedding, locked = {}, previous = null, version = 1) {
  const availableTables = wedding.tables.filter((t) => t.available);
  const totalCap = availableTables.reduce((sum, t) => sum + t.capacity, 0);
  const violations = [];

  if (wedding.guests.length > totalCap) {
    violations.push(
      `Insufficient capacity: ${wedding.guests.length} guests need seats, but only ${totalCap} available seats remain.`
    );
  }

  const accessibleGuests = wedding.guests.filter((g) => g.accessible);
  const accessibleCap = availableTables
    .filter((t) => t.accessible)
    .reduce((sum, t) => sum + t.capacity, 0);
  if (accessibleGuests.length > accessibleCap) {
    violations.push(
      `${accessibleGuests.length} guests need accessible seats, but only ${accessibleCap} accessible seats are available.`
    );
  }

  if (violations.length > 0) {
    return {
      version,
      assignments: {},
      peaceScore: 0,
      status: 'INFEASIBLE',
      violations,
    };
  }

  // Build adjacency for feuds & friends
  const feudsByGuest = {};
  wedding.edges.forEach((e) => {
    if (e.type !== 'feud') return;
    feudsByGuest[e.a] = feudsByGuest[e.a] || [];
    feudsByGuest[e.a].push({ other: e.b, severity: e.severity });
    feudsByGuest[e.b] = feudsByGuest[e.b] || [];
    feudsByGuest[e.b].push({ other: e.a, severity: e.severity });
  });

  const assignments = {};
  const occupancy = {};
  availableTables.forEach((t) => {
    occupancy[t.id] = [];
  });
  const tableMap = Object.fromEntries(availableTables.map((t) => [t.id, t]));

  const assignGuest = (guestId, tableId) => {
    assignments[guestId] = tableId;
    occupancy[tableId].push(guestId);
  };

  // 1. Place locked guests first
  Object.entries(locked || {}).forEach(([gId, tId]) => {
    if (tableMap[tId] && occupancy[tId].length < tableMap[tId].capacity) {
      assignGuest(gId, tId);
    }
  });

  // 2. Minimum-disruption: try keeping previous assignments where still valid
  if (previous && previous.assignments) {
    wedding.guests.forEach((g) => {
      if (assignments[g.id]) return;
      const prevTid = previous.assignments[g.id];
      const t = tableMap[prevTid];
      if (!t || !t.available) return;
      if (occupancy[prevTid].length >= t.capacity) return;
      if (g.accessible && !t.accessible) return;
      if (g.coldSensitive && t.warmth < 60) return;
      const hasHardFeud = (feudsByGuest[g.id] || []).some(
        (f) => f.severity >= 8 && occupancy[prevTid].includes(f.other)
      );
      if (hasHardFeud) return;
      assignGuest(g.id, prevTid);
    });
  }

  // 3. Place remaining guests (prioritizing accessible & coldSensitive)
  const remaining = wedding.guests
    .filter((g) => !assignments[g.id])
    .sort((a, b) => {
      if (a.accessible !== b.accessible) return a.accessible ? -1 : 1;
      if (a.coldSensitive !== b.coldSensitive) return a.coldSensitive ? -1 : 1;
      return a.family.localeCompare(b.family);
    });

  for (const guest of remaining) {
    const candidates = availableTables.filter((t) => {
      if (occupancy[t.id].length >= t.capacity) return false;
      if (guest.accessible && !t.accessible) return false;
      return true;
    });

    let bestTable = null;
    let bestScore = -Infinity;

    for (const t of candidates) {
      let score = 0;
      const occupants = occupancy[t.id];

      // Avoid feuds strongly
      (feudsByGuest[guest.id] || []).forEach((f) => {
        if (occupants.includes(f.other)) {
          score -= f.severity >= 8 ? 10000 : f.severity * 40;
        }
      });

      // Warmth bonus for cold-sensitive
      if (guest.coldSensitive) {
        score += t.warmth * 1.5;
      }

      // Slight preference for same family already at table
      const sameFamily = occupants.filter((id) => {
        const gObj = wedding.guests.find((x) => x.id === id);
        return gObj && gObj.family === guest.family;
      }).length;
      score += sameFamily * 10;

      // Slight preference to stay near previous table
      if (previous?.assignments?.[guest.id] === t.id) {
        score += 35;
      }

      // Balance load slightly
      score -= occupants.length * 1.2;

      if (score > bestScore) {
        bestScore = score;
        bestTable = t;
      }
    }

    if (bestTable) {
      assignGuest(guest.id, bestTable.id);
    }
  }

  const { peaceScore, conflicts } = evaluatePlanScore(wedding, assignments);
  const status = 'FEASIBLE';

  return {
    version,
    assignments,
    peaceScore,
    status,
    violations: conflicts,
  };
}

/**
 * Applies a chaos event following CONTRACT.md:
 * baraat_early | heater_dies | extra_guests | table_collapse
 */
function runMockChaos(wedding, plan, event, locked = {}, previous = plan) {
  const nextWedding = JSON.parse(JSON.stringify(wedding));
  const nextLocked = { ...locked };
  let addedCount = 0;

  if (event.type === 'baraat_early') {
    const count = event.params.count;
    const firstN = nextWedding.guests.slice(0, count);
    firstN.forEach((g) => {
      if (plan.assignments[g.id]) {
        nextLocked[g.id] = plan.assignments[g.id];
      }
    });
  } else if (event.type === 'heater_dies') {
    const ids = event.params?.tableIds || [];
    nextWedding.tables = nextWedding.tables.map((t) =>
      ids.includes(t.id) ? { ...t, warmth: Math.max(0, t.warmth - 50) } : t
    );
  } else if (event.type === 'extra_guests') {
    const { count, family } = event.params;
    const usedIds = new Set(nextWedding.guests.map((g) => g.id));
    let seq = nextWedding.guests.length + 1;
    const relatives = nextWedding.guests.filter((g) => g.family === family);
    for (let i = 1; i <= count; i++) {
      let id = `G${String(seq).padStart(3, '0')}`;
      while (usedIds.has(id)) {
        seq += 1;
        id = `G${String(seq).padStart(3, '0')}`;
      }
      usedIds.add(id);
      seq += 1;
      nextWedding.guests.push({
        id,
        name: `Cousin ${FIRST_NAMES[(i * 3) % FIRST_NAMES.length]} ${family}`,
        family,
        accessible: false,
        coldSensitive: false,
      });
      for (const relative of relatives) {
        nextWedding.edges.push({ a: relative.id, b: id, type: 'family', severity: 1 });
      }
    }
    addedCount = count;
  } else if (event.type === 'table_collapse') {
    const tableId = event.params?.tableId;
    nextWedding.tables = nextWedding.tables.map((t) =>
      t.id === tableId ? { ...t, available: false } : t
    );
    if (Object.values(nextLocked).includes(tableId)) {
      throw new Error(`Unlock guests at ${tableId} before closing that table.`);
    }
  }

  const nextPlan = runMockSolve(
    nextWedding,
    nextLocked,
    previous,
    (plan.version || 1) + 1
  );

  // Compute exact Diff
  const moved = [];
  let keptCount = 0;

  Object.entries(plan.assignments || {}).forEach(([guestId, from]) => {
    const to = nextPlan.assignments[guestId];
    if (to && to !== from) {
      moved.push({ guestId, from, to });
    } else if (to === from) {
      keptCount++;
    }
  });

  const diff = {
    moved,
    keptCount,
    addedCount,
    peaceBefore: plan.peaceScore,
    peaceAfter: nextPlan.peaceScore,
  };

  return { wedding: nextWedding, plan: nextPlan, diff, locked: nextLocked };
}

/* ============================================================================
   3. REUSABLE COMPONENTS (Including Member 4's <PeaceGauge /> & <DramaGraph />)
   ============================================================================ */

function getWarmthColor(warmth, available = true) {
  if (!available) return COLORS.unavailable;
  if (warmth >= 75) return COLORS.warm;
  if (warmth >= 50) return COLORS.gold;
  return COLORS.cold;
}

function getWarmthLabel(warmth, available = true) {
  if (!available) return 'Unavailable';
  if (warmth >= 75) return 'Warm';
  if (warmth >= 50) return 'Moderate';
  return 'Cold';
}

/**
 * Interactive SVG Floor Plan (Reusable across Floor Plan, Overview Mini-Map, Chaos Lab, Winter Comfort)
 */
function VenueFloorPlanSVG({
  wedding,
  plan,
  selectedTableId,
  onSelectTable,
  onDropGuest,
  onSelectGuest,
  filter = 'all',
  movedIds = new Set(),
  highlightTableId = null,
  heatmapMode = false,
  compact = false,
}) {
  const guestMap = useMemo(
    () => Object.fromEntries(wedding.guests.map((g) => [g.id, g])),
    [wedding.guests]
  );

  // Group assignments by table
  const guestsByTable = useMemo(() => {
    const map = {};
    wedding.tables.forEach((t) => {
      map[t.id] = [];
    });
    Object.entries(plan.assignments || {}).forEach(([gId, tId]) => {
      if (map[tId]) map[tId].push(gId);
    });
    return map;
  }, [wedding.tables, plan.assignments]);

  // Detect feud conflicts per table
  const conflictTables = useMemo(() => {
    const set = new Set();
    wedding.edges.forEach((e) => {
      if (e.type !== 'feud') return;
      const ta = plan.assignments[e.a];
      const tb = plan.assignments[e.b];
      if (ta && ta === tb) set.add(ta);
    });
    return set;
  }, [wedding.edges, plan.assignments]);

  const svgBounds = useMemo(() => {
    const xs = wedding.tables.map((t) => Number(t.x) || 0);
    const ys = wedding.tables.map((t) => Number(t.y) || 0);
    const width = Math.max(920, (xs.length ? Math.max(...xs) : 820) + 95);
    const height = Math.max(560, (ys.length ? Math.max(...ys) : 495) + 95);
    const stageWidth = Math.min(440, Math.round(width * 0.44));
    return {
      width,
      height,
      stageX: Math.round((width - stageWidth) / 2),
      stageWidth,
      centerX: Math.round(width / 2),
    };
  }, [wedding.tables]);

  return (
    <svg
      viewBox={`0 0 ${svgBounds.width} ${svgBounds.height}`}
      className={`w-full select-none ${compact ? 'h-[240px]' : 'h-[360px] sm:h-[420px] xl:h-[470px]'}`}
    >
      {/* Background & Thermal Heatmap */}
      <defs>
        <linearGradient id="thermalHeat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.22" />
          <stop offset="45%" stopColor="#E8D5AA" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#5C7FA3" stopOpacity="0.20" />
        </linearGradient>
        <filter id="softGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="2" stdDeviation="4" floodColor="#B8862D" floodOpacity="0.28" />
        </filter>
      </defs>

      <rect
        x="16"
        y="16"
        width={svgBounds.width - 32}
        height={svgBounds.height - 32}
        rx="24"
        fill={heatmapMode ? 'url(#thermalHeat)' : '#FBF8F1'}
        stroke="#E5D3A8"
        strokeWidth="1.5"
      />

      {/* Main Stage & Heaters */}
      <g transform={`translate(${svgBounds.stageX}, 34)`}>
        <rect
          width={svgBounds.stageWidth}
          height="58"
          rx="16"
          fill="#EFE0BE"
          stroke="#B8862D"
          strokeWidth="1.5"
        />
        <text
          x={svgBounds.stageWidth / 2}
          y="27"
          textAnchor="middle"
          fontSize="13"
          fontWeight="700"
          letterSpacing="1.6"
          fill="#2C261E"
          style={{ fontFamily: 'Playfair Display, serif' }}
        >
          MAIN STAGE &amp; HEATERS
        </text>
        <text
          x={svgBounds.stageWidth / 2}
          y="45"
          textAnchor="middle"
          fontSize="10"
          fill="#6E6353"
        >
          Warmest Seating Zone (88–95°)
        </text>
      </g>

      {/* Entrance indicator at bottom */}
      <text
        x={svgBounds.centerX}
        y={svgBounds.height - 24}
        textAnchor="middle"
        fontSize="10"
        fontWeight="600"
        letterSpacing="1.4"
        fill="#8A7B63"
      >
        GRAND ENTRANCE · COOLER ZONE
      </text>

      {/* Tables */}
      {wedding.tables.map((table) => {
        const assigned = guestsByTable[table.id] || [];
        const hasConflict = conflictTables.has(table.id);
        const isSelected = selectedTableId === table.id;
        const isHighlighted = highlightTableId === table.id;

        // Filter dimming
        let dimmed = false;
        if (filter === 'warm' && table.warmth < 75) dimmed = true;
        if (filter === 'accessible' && !table.accessible) dimmed = true;
        if (filter === 'conflicts' && !hasConflict) dimmed = true;

        const baseColor = getWarmthColor(table.warmth, table.available);
        const strokeColor = hasConflict
          ? COLORS.conflict
          : isSelected || isHighlighted
          ? COLORS.gold
          : baseColor;

        return (
          <g
            key={table.id}
            transform={`translate(${table.x}, ${table.y})`}
            opacity={dimmed ? 0.28 : 1}
            className="cursor-pointer transition-opacity duration-300"
            onClick={() => onSelectTable?.(table)}
            onDragOver={(event) => { if (onDropGuest && table.available) event.preventDefault(); }}
            onDrop={(event) => {
              if (!onDropGuest || !table.available) return;
              event.preventDefault();
              const guestId = event.dataTransfer.getData('application/x-shaadi-guest');
              if (guestId) onDropGuest(guestId, table.id);
            }}
          >
            {/* Selection / Highlight Halo */}
            {(isSelected || isHighlighted || hasConflict) && (
              <circle
                r="45"
                fill="none"
                stroke={hasConflict ? COLORS.conflict : COLORS.gold}
                strokeWidth="2.5"
                strokeDasharray={hasConflict ? '5 3' : undefined}
                opacity="0.7"
              />
            )}

            {/* Table circle */}
            <circle
              r="30"
              fill={table.available ? '#FFFFFF' : '#EAE8E4'}
              stroke={strokeColor}
              strokeWidth={isSelected ? '3.2' : '2.2'}
              filter={isSelected || isHighlighted ? 'url(#softGlow)' : undefined}
            />

            {/* Table ID */}
            <text
              textAnchor="middle"
              y="-3"
              fontSize="12"
              fontWeight="700"
              fill={table.available ? COLORS.ink : '#7A7670'}
            >
              {table.id}
            </text>

            {/* Occupancy / Warmth */}
            <text
              textAnchor="middle"
              y="12"
              fontSize="9.5"
              fontWeight="600"
              fill={table.available ? baseColor : '#8E8A84'}
            >
              {table.available ? `${assigned.length}/${table.capacity}` : 'OFF'}
            </text>

            {/* Warmth mini pill */}
            {!compact && table.available && (
              <g transform="translate(0, 26)">
                <rect
                  x="-18"
                  y="-7"
                  width="36"
                  height="14"
                  rx="7"
                  fill={baseColor}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="8"
                  fontWeight="700"
                  fill="#FFFFFF"
                >
                  {table.warmth}°
                </text>
              </g>
            )}

            {/* Accessible indicator badge */}
            {table.accessible && table.available && !compact && (
              <g transform="translate(26, -24)">
                <circle r="9" fill="#5C7FA3" stroke="#FFFFFF" strokeWidth="1.5" />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="8"
                  fontWeight="700"
                  fill="#FFFFFF"
                >
                  A
                </text>
              </g>
            )}

            {/* Seated Guest Dots around the table */}
            {assigned.slice(0, table.capacity).map((gId, idx) => {
              const angle = (idx / table.capacity) * Math.PI * 2 - Math.PI / 2;
              const gx = Math.cos(angle) * 40;
              const gy = Math.sin(angle) * 40;
              const gObj = guestMap[gId];
              const isMoved = movedIds.has(gId);
              return (
                <circle
                  key={gId}
                  cx={gx}
                  cy={gy}
                  r={isMoved ? 5.8 : compact ? 3.5 : 4.6}
                  fill={isMoved ? COLORS.conflict : gObj?.coldSensitive ? COLORS.gold : baseColor}
                  stroke={isMoved ? '#FFFFFF' : '#FFFFFF'}
                  strokeWidth={isMoved ? 2 : 1.2}
                  className="transition-all duration-700 ease-out"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (gObj) onSelectGuest?.(gObj);
                  }}
                >
                  <title>{gObj ? `${gObj.name} (${gObj.family}) — ${table.id}` : gId}</title>
                </circle>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

/* ============================================================================
   4. MAIN APPLICATION
   ============================================================================ */

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'planner', label: 'Planner', icon: Sparkles },
  { id: 'guests', label: 'Guests', icon: Users },
  { id: 'floorplan', label: 'Floor Plan', icon: Map },
  { id: 'drama', label: 'Drama Graph', icon: GitBranch },
  { id: 'winter', label: 'Winter Comfort', icon: Flame },
  { id: 'chaos', label: 'Chaos Lab', icon: Zap },
  { id: 'history', label: 'History', icon: History },
  { id: 'seatfinder', label: 'Seat Finder', icon: Search },
];

export default function App() {
  const [route, setRoute] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Core Shared Contract State
  const [wedding, setWedding] = useState(() => createSeededDemoWedding());
  const [locked, setLocked] = useState({});
  const [plan, setPlan] = useState(() =>
    runMockSolve(createSeededDemoWedding(), {}, null, 1)
  );
  const [history, setHistory] = useState([]);
  const [lastDiff, setLastDiff] = useState(null);
  const [activeChaosLabel, setActiveChaosLabel] = useState(null);
  const [isSolving, setIsSolving] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [movedHighlightIds, setMovedHighlightIds] = useState(new Set());
  const [rules, setRules] = useState(EMPTY_RULES);
  const [venue, setVenue] = useState([]);
  const [baseline, setBaseline] = useState(null);
  const [comparison, setComparison] = useState(null);
  const [options, setOptions] = useState([]);
  const [job, setJob] = useState(null);
  const [workspaces, setWorkspaces] = useState(listWorkspaces);
  const movedTimerRef = useRef(null);
  const solveTimerRef = useRef(null);
  const chaosTimerRef = useRef(null);

  // UI Selection & Filters
  const [selectedTableId, setSelectedTableId] = useState('T6');
  const [selectedGuest, setSelectedGuest] = useState(null);
  const [floorFilter, setFloorFilter] = useState('all');
  const [floorSearch, setFloorSearch] = useState('');
  const [guestSearch, setGuestSearch] = useState('');
  const [guestFilter, setGuestFilter] = useState('all');
  const [seatFinderQuery, setSeatFinderQuery] = useState('Meera Sharma');
  const [activityLog, setActivityLog] = useState([
    { id: 1, text: 'Initial demo seating plan generated', badge: 'Preview', tone: 'green' },
    { id: 2, text: 'Phupha Ji & Mama Ji separated automatically', badge: 'Resolved', tone: 'green' },
    { id: 3, text: 'Cold-sensitive guests prioritized to Stage Zone', badge: 'Optimal', tone: 'gold' },
  ]);

  const apiEnabled = isApiConfigured();
  const advanced = hasStudioRules(rules) || venue.length > 0;

  useEffect(() => {
    let current = true;
    setBaseline(null);
    if (apiEnabled) {
      plannerAction('baseline', { weddingId: wedding.weddingId })
        .then((result) => { if (current) setBaseline(result.baseline); })
        .catch(() => {});
    } else {
      try {
        const saved = JSON.parse(localStorage.getItem(`shaadi:baseline:${wedding.weddingId}`));
        if (saved?.plan?.assignments && Array.isArray(saved.tables)) setBaseline(saved);
      } catch {
        // Storage is optional for a local preview.
      }
    }
    return () => { current = false; };
  }, [apiEnabled, wedding.weddingId]);

  // Seed initial history & hydrate from Live API when VITE_API_URL is configured
  useEffect(() => {
    setHistory([plan]);
    // Inject Google Fonts for Playfair Display & Inter
    const id = 'shaadisync-fonts';
    if (!document.getElementById(id)) {
      const link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      link.href =
        'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Playfair+Display:wght@500;600;700&display=swap';
      document.head.appendChild(link);
    }

    let cancelled = false;
    if (apiEnabled) {
      (async () => {
        setIsSolving(true);
        setActionError(null);
        try {
          const demo = await apiGetDemoWedding();
          if (cancelled) return;
          const [solveRes, priorPlans] = await Promise.all([
            apiSolveWedding(demo),
            apiGetPlans(demo.weddingId).catch(() => []),
          ]);
          if (cancelled) return;
          const nextPlan = solveRes?.plan || solveRes;
          setWedding(demo);
          setLocked({});
          setPlan(nextPlan);
          setSelectedTableId(demo.tables?.[5]?.id || demo.tables?.[0]?.id || 't1');
          const combined = Array.isArray(priorPlans) && priorPlans.length
            ? [nextPlan, ...priorPlans.filter((p) => p.version !== nextPlan.version).reverse()]
            : [nextPlan];
          setHistory(combined);
          addLog(
            `Loaded ${demo.weddingId} (${demo.guests.length} guests) & solved v${nextPlan.version}`,
            nextPlan.status,
            nextPlan.status === 'OPTIMAL' ? 'green' : nextPlan.status === 'INFEASIBLE' ? 'red' : 'gold'
          );
        } catch (err) {
          if (!cancelled) {
            setActionError(`Live API load failed (${err?.message || 'error'}). Showing local demo.`);
          }
        } finally {
          if (!cancelled) setIsSolving(false);
        }
      })();
    }

    return () => {
      cancelled = true;
      if (movedTimerRef.current) clearTimeout(movedTimerRef.current);
      if (solveTimerRef.current) clearTimeout(solveTimerRef.current);
      if (chaosTimerRef.current) clearTimeout(chaosTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const guestMap = useMemo(
    () => Object.fromEntries(wedding.guests.map((g) => [g.id, g])),
    [wedding.guests]
  );

  // Computed stats (always derived from actual solver state)
  const stats = useMemo(() => {
    const totalGuests = wedding.guests.length;
    const totalTables = wedding.tables.length;
    const assignedCount = Object.keys(plan.assignments || {}).length;
    const coldSensitiveGuests = wedding.guests.filter((g) => g.coldSensitive);
    const coldWarmCount = coldSensitiveGuests.filter((g) => {
      const t = wedding.tables.find((tb) => tb.id === plan.assignments[g.id]);
      return t && t.warmth >= 65;
    }).length;
    const warmthCoverage = coldSensitiveGuests.length
      ? Math.round((coldWarmCount / coldSensitiveGuests.length) * 100)
      : 100;

    const feudViolations = wedding.edges.filter(
      (e) =>
        e.type === 'feud' &&
        plan.assignments[e.a] &&
        plan.assignments[e.a] === plan.assignments[e.b]
    ).length;

    const accessibleTables = wedding.tables.filter((t) => t.accessible && t.available).length;
    return {
      totalGuests,
      totalTables,
      assignedCount,
      warmthCoverage,
      coldSensitiveCount: coldSensitiveGuests.length,
      coldWarmCount,
      feudViolations,
      accessibleTables,
    };
  }, [wedding, plan]);

  const addLog = useCallback((text, badge, tone = 'gold') => {
    setActivityLog((prev) => [{ id: Date.now() + Math.random(), text, badge, tone }, ...prev.slice(0, 7)]);
  }, []);

  const studioContext = { wedding, locked, rules, venue, plan };
  const baselineComparison = baseline && {
    wedding: { ...wedding, tables: baseline.tables }, plan: baseline.plan,
    label: `published plan v${baseline.plan.version}`,
  };

  function rememberPlan(next) {
    setPlan(next);
    setHistory((previous) => [next, ...previous]);
    setOptions([]);
  }

  function localPlan(assignments) {
    const { peaceScore, conflicts } = evaluatePlanScore(wedding, assignments);
    return { version: plan.version + 1, assignments, status: 'FEASIBLE', peaceScore, violations: conflicts };
  }

  async function publishPlan() {
    if (isSolving) return;
    setActionError(null);
    setIsSolving(true);
    try {
      const issues = seatIssues(wedding, plan.assignments, locked, rules);
      if (issues.length) throw new Error(issues[0]);
      if (apiEnabled) {
        const result = await plannerAction('publish', studioContext);
        if (result.issues.length) throw new Error(result.issues[0].message);
        setBaseline(result.baseline);
        rememberPlan(result.plan);
      } else {
        const next = { plan, tables: wedding.tables, publishedAt: Math.floor(Date.now() / 1000) };
        localStorage.setItem(`shaadi:baseline:${wedding.weddingId}`, JSON.stringify(next));
        setBaseline(next);
      }
      addLog('Published the current seating plan', 'Published', 'green');
    } catch (error) {
      setActionError(error.message);
    } finally {
      setIsSolving(false);
    }
  }

  async function runStudio(mode) {
    if (isSolving) return;
    setActionError(null);
    setIsSolving(true);
    setOptions([]);
    setJob(null);
    try {
      const usePublished = Boolean(baseline) && mode !== 'solve';
      let result;
      if (apiEnabled) {
        result = await runPlanner({ ...studioContext, compare: mode === 'compare', usePublished }, setJob);
      } else {
        if (mode === 'compare' || hasStudioRules(rules)) throw new Error('Connect the planner API to solve advanced rules and compare plans.');
        const changed = estimateWarmth(wedding, venue);
        result = { wedding: changed, plan: runMockSolve(changed, locked, usePublished ? baseline.plan : plan, plan.version + 1) };
      }
      if (result.options) {
        setOptions(result.options.map((option) => ({ ...option, wedding: result.wedding })));
        return;
      }
      if (result.plan.status === 'INFEASIBLE') throw new Error(result.plan.violations.join(' ') || 'No valid plan found.');
      const fallbackIssues = !apiEnabled && seatIssues(result.wedding, result.plan.assignments, locked, rules);
      if (fallbackIssues?.length) throw new Error(fallbackIssues[0]);
      setComparison(usePublished ? baselineComparison : { wedding, plan });
      setWedding(result.wedding);
      rememberPlan(result.plan);
      setLastDiff(result.diff || null);
      addLog(`Planner generated plan v${result.plan.version}`, result.plan.status, 'green');
    } catch (error) {
      setActionError(error.message);
    } finally {
      setIsSolving(false);
    }
  }

  async function applyAlternative(option) {
    if (isSolving || !option.metrics) return;
    setIsSolving(true);
    setActionError(null);
    try {
      const result = await plannerAction('save', { ...studioContext, wedding: option.wedding, plan: option.plan });
      if (result.issues.length) throw new Error(result.issues[0].message);
      setComparison(baselineComparison || { wedding, plan });
      setWedding(option.wedding);
      rememberPlan(result.plan);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setIsSolving(false);
    }
  }

  const inspectSeat = useCallback(async (guestId, tableId) => {
    if (apiEnabled) {
      const result = await plannerAction('inspect', { ...studioContext, guestId, tableId });
      return { reasons: result.reasons, issues: result.issues.map((issue) => issue.message) };
    }
    const assignments = tableId ? moveTogether(plan.assignments, guestId, tableId, rules.together) : plan.assignments;
    return { issues: seatIssues(wedding, assignments, locked, rules) };
  }, [apiEnabled, wedding, plan, locked, rules, venue]);

  async function moveSeat(guestId, tableId) {
    if (isSolving) return { issues: ['Wait for the current planner run to finish.'] };
    if (!wedding.guests.some((guest) => guest.id === guestId)) return { issues: ['Unknown guest.'] };
    if (plan.assignments[guestId] === tableId) return { issues: ['The guest is already at this table.'] };
    setIsSolving(true);
    setActionError(null);
    try {
      const assignments = moveTogether(plan.assignments, guestId, tableId, rules.together);
      const checked = seatIssues(wedding, assignments, locked, rules);
      if (checked.length) return { issues: checked };
      let next = localPlan(assignments);
      if (apiEnabled) {
        const result = await plannerAction('save', { ...studioContext, plan: next });
        if (result.issues.length) return { issues: result.issues.map((issue) => issue.message) };
        next = result.plan;
      }
      setComparison({ wedding, plan });
      rememberPlan(next);
      return { saved: true, issues: [] };
    } finally {
      setIsSolving(false);
    }
  }

  function openWorkspace(snapshot) {
    setWedding(snapshot.wedding);
    setPlan(snapshot.plan);
    setLocked(snapshot.locked || {});
    setRules(snapshot.rules || EMPTY_RULES);
    setVenue(snapshot.venue || []);
    setHistory([snapshot.plan]);
    setOptions([]);
    setJob(null);
    setSelectedGuest(null);
    setSelectedTableId(snapshot.wedding.tables[0]?.id);
    setComparison(null);
    setLastDiff(null);
    setActiveChaosLabel(null);
  }

  function saveDraft(name, copy) {
    setActionError(null);
    try {
      const snapshot = { name, wedding, plan, locked, rules, venue };
      if (copy) {
        snapshot.wedding = { ...wedding, weddingId: `event-${crypto.randomUUID()}` };
        snapshot.plan = { ...plan, version: 1 };
      }
      setWorkspaces(saveWorkspace(snapshot));
      if (copy) openWorkspace(snapshot);
      addLog(`Saved draft: ${name}`, 'Draft', 'green');
    } catch (error) {
      setActionError(`Could not save the draft: ${error.message}`);
    }
  }

  function editRoster(guests) {
    if (isSolving) return;
    const ids = new Set(guests.map((guest) => guest.id));
    const existing = new Set(wedding.guests.map((guest) => guest.id));
    const retain = (map) => Object.fromEntries(Object.entries(map).filter(([id]) => ids.has(id) && existing.has(id)));
    setWedding({ ...wedding, guests, edges: wedding.edges.filter((edge) => ids.has(edge.a) && ids.has(edge.b)) });
    setLocked(retain(locked));
    setRules({
      ...rules, zones: retain(rules.zones),
      together: rules.together.filter(({ a, b }) => ids.has(a) && ids.has(b)),
      distance: rules.distance.filter(({ a, b }) => ids.has(a) && ids.has(b)),
    });
    setPlan({ ...plan, status: 'INFEASIBLE', assignments: retain(plan.assignments), peaceScore: 0,
      violations: ['The roster changed. Solve to refresh the seating plan.'] });
    setSelectedGuest(null);
    setOptions([]);
    setComparison(null);
    setLastDiff(null);
  }

  function editTable(id, patch) {
    if (isSolving || (!id && wedding.tables.length >= 80)) return;
    if (id) {
      setWedding((previous) => ({ ...previous, tables: previous.tables.map((table) => table.id === id ? { ...table, ...patch } : table) }));
    } else {
      let index = wedding.tables.length + 1;
      while (wedding.tables.some((table) => table.id === `T${index}`)) index++;
      const next = { id: `T${index}`, capacity: 8, accessible: false, available: true, warmth: 60, ...patch };
      setWedding((previous) => ({ ...previous, tables: [...previous.tables, next] }));
    }
    setOptions([]);
  }

  // API Action: Generate / Re-solve Seating
  const handleSolve = useCallback(async () => {
    if (isSolving) return;
    if (advanced || baseline) {
      await runStudio(baseline ? 'recover' : 'solve');
      return;
    }
    setActionError(null);
    setIsSolving(true);

    if (apiEnabled) {
      try {
        const res = await apiSolveWedding(wedding, locked);
        const nextPlan = res?.plan || res;
        setPlan(nextPlan);
        setHistory((prev) => [nextPlan, ...prev]);
        addLog(
          `Solver generated Plan v${nextPlan.version} (${nextPlan.status}, Peace ${nextPlan.peaceScore})`,
          nextPlan.status,
          nextPlan.status === 'OPTIMAL' ? 'green' : nextPlan.status === 'INFEASIBLE' ? 'red' : 'gold'
        );
      } catch (err) {
        setActionError(err?.message || 'Failed to solve seating plan.');
      } finally {
        setIsSolving(false);
      }
      return;
    }

    if (solveTimerRef.current) clearTimeout(solveTimerRef.current);
    solveTimerRef.current = setTimeout(() => {
      try {
        const nextPlan = runMockSolve(wedding, locked, plan, (plan.version || 1) + 1);
        setPlan(nextPlan);
        setHistory((prev) => [nextPlan, ...prev]);
        addLog(
          `Solver generated Plan v${nextPlan.version} (${nextPlan.status}, Peace ${nextPlan.peaceScore})`,
          nextPlan.status,
          nextPlan.status === 'OPTIMAL' ? 'green' : nextPlan.status === 'INFEASIBLE' ? 'red' : 'gold'
        );
      } catch (err) {
        setActionError(err?.message || 'Failed to solve seating plan.');
      } finally {
        setIsSolving(false);
        solveTimerRef.current = null;
      }
    }, 450);
  }, [apiEnabled, isSolving, wedding, locked, plan, addLog, advanced, baseline, rules, venue]);

  // API Action: Trigger Chaos Event & Animate diff.moved
  const handleChaos = useCallback(
    async (label, event) => {
      if (isSolving) return;
      setActionError(null);
      setIsSolving(true);
      setActiveChaosLabel(label);

      const applyResult = (res) => {
        setComparison(baselineComparison || { wedding, plan });
        setOptions([]);
        setWedding(res.wedding);
        setPlan(res.plan);
        if (res.locked) {
          setLocked(res.locked);
        } else if (event.type === 'baraat_early') {
          const count = event.params.count;
          const nextLocked = { ...locked };
          res.wedding.guests.slice(0, count).forEach((g) => {
            if (res.plan.assignments?.[g.id]) {
              nextLocked[g.id] = res.plan.assignments[g.id];
            }
          });
          setLocked(nextLocked);
        } else if (event.type === 'table_collapse') {
          const collapsedId = event.params?.tableId;
          setLocked((prev) => {
            const next = { ...prev };
            Object.keys(next).forEach((gid) => {
              if (next[gid] === collapsedId) delete next[gid];
            });
            return next;
          });
        }
        setLastDiff(res.diff);
        setHistory((prev) => [res.plan, ...prev]);

        // Highlight ONLY guests in diff.moved for 3 seconds
        const movedSet = new Set(res.diff.moved.map((m) => m.guestId));
        setMovedHighlightIds(movedSet);
        if (movedTimerRef.current) clearTimeout(movedTimerRef.current);
        movedTimerRef.current = setTimeout(() => {
          setMovedHighlightIds(new Set());
        }, 3000);

        addLog(
          `${label}: Kept ${res.diff.keptCount}, Moved ${res.diff.moved.length}`,
          res.plan.status === 'INFEASIBLE' ? 'Infeasible' : 'Recovered',
          res.plan.status === 'INFEASIBLE' ? 'red' : 'gold'
        );
      };

      if (apiEnabled) {
        try {
          const res = advanced || baseline || Object.keys(locked).length
            ? await runPlanner({ ...studioContext, event, usePublished: Boolean(baseline) }, setJob)
            : await apiApplyChaos(wedding, plan, event);
          if (res.plan.status === 'INFEASIBLE') throw new Error(res.plan.violations.join(' '));
          applyResult(res);
        } catch (err) {
          setActionError(err?.message || 'Failed to apply chaos event.');
        } finally {
          setIsSolving(false);
        }
        return;
      }

      if (hasStudioRules(rules)) {
        setActionError('Connect the planner API to recover with advanced seating rules.');
        setIsSolving(false);
        return;
      }

      if (chaosTimerRef.current) clearTimeout(chaosTimerRef.current);
      chaosTimerRef.current = setTimeout(() => {
        try {
          const res = runMockChaos(wedding, plan, event, locked, baseline?.plan || plan);
          if (res.plan.status === 'INFEASIBLE') throw new Error(res.plan.violations.join(' '));
          applyResult(res);
        } catch (err) {
          setActionError(err?.message || 'Failed to apply chaos event.');
        } finally {
          setIsSolving(false);
          chaosTimerRef.current = null;
        }
      }, 600);
    },
    [apiEnabled, isSolving, wedding, plan, locked, addLog, advanced, baseline, rules, venue]
  );

  const handleAddEdge = useCallback(
    async (edge) => {
      if (isSolving) return;
      if (!apiEnabled && hasStudioRules(rules)) {
        setActionError('Connect the planner API to re-solve advanced seating rules.');
        return;
      }
      const nextWedding = {
        ...wedding,
        edges: [...wedding.edges, edge],
      };

      if (apiEnabled) {
        try {
          setIsSolving(true);
          const res = advanced || baseline
            ? await runPlanner({ ...studioContext, wedding: nextWedding, usePublished: Boolean(baseline) }, setJob)
            : await apiSolveWedding(nextWedding, locked);
          const nextPlan = res?.plan || res;
          if (nextPlan.status === 'INFEASIBLE') throw new Error(nextPlan.violations.join(' '));
          setWedding(nextWedding);
          setPlan(nextPlan);
          setOptions([]);
          setHistory((prev) => [nextPlan, ...prev]);
        } catch (err) {
          setActionError(err?.message || 'The new relationship could not be applied.');
          return;
        } finally {
          setIsSolving(false);
        }
      } else {
        const nextPlan = runMockSolve(nextWedding, locked, plan, (plan.version || 1) + 1);
        if (nextPlan.status === 'INFEASIBLE') {
          setActionError(nextPlan.violations.join(' '));
          return;
        }
        setWedding(nextWedding);
        setPlan(nextPlan);
        setOptions([]);
        setHistory((prev) => [nextPlan, ...prev]);
      }
      addLog(`Added ${edge.type} edge (${edge.a} ↔ ${edge.b}, sev ${edge.severity})`, 'Edge', 'gold');
    },
    [apiEnabled, wedding, locked, plan, addLog, isSolving, advanced, baseline, rules, venue]
  );

  const handleToggleLock = (guestId) => {
    if (isSolving) return;
    setOptions([]);
    setLocked((prev) => {
      const next = { ...prev };
      if (next[guestId]) {
        delete next[guestId];
      } else if (plan.assignments[guestId]) {
        next[guestId] = plan.assignments[guestId];
      }
      return next;
    });
  };

  const handleResetDemo = async () => {
    if (isSolving) return;
    if (solveTimerRef.current) {
      clearTimeout(solveTimerRef.current);
      solveTimerRef.current = null;
    }
    if (chaosTimerRef.current) {
      clearTimeout(chaosTimerRef.current);
      chaosTimerRef.current = null;
    }
    if (movedTimerRef.current) {
      clearTimeout(movedTimerRef.current);
      movedTimerRef.current = null;
    }
    setActionError(null);
    setSelectedGuest(null);
    setLastDiff(null);
    setActiveChaosLabel(null);
    setMovedHighlightIds(new Set());
    setOptions([]);
    setComparison(null);
    setRules(EMPTY_RULES);
    setVenue([]);
    setJob(null);

    if (apiEnabled) {
      try {
        setIsSolving(true);
        const fresh = await apiGetDemoWedding();
        const solveRes = await apiSolveWedding(fresh);
        const freshPlan = solveRes?.plan || solveRes;
        setWedding(fresh);
        setLocked({});
        setPlan(freshPlan);
        setHistory([freshPlan]);
        setSelectedTableId(fresh.tables?.[5]?.id || fresh.tables?.[0]?.id || 't1');
        addLog(`Demo wedding reset (${fresh.weddingId})`, 'Reset', 'gold');
      } catch (err) {
        setActionError(err?.message || 'Failed to reset demo from API.');
      } finally {
        setIsSolving(false);
      }
      return;
    }

    const fresh = createSeededDemoWedding();
    const freshPlan = runMockSolve(fresh, {}, null, 1);
    setIsSolving(false);
    setSelectedTableId('T6');
    setWedding(fresh);
    setLocked({});
    setPlan(freshPlan);
    setHistory([freshPlan]);
    addLog('Demo wedding reset to baseline v1', 'Reset', 'gold');
  };

  // Filtered guests for Guest Management
  const filteredGuests = useMemo(() => {
    return wedding.guests.filter((g) => {
      const q = guestSearch.trim().toLowerCase();
      if (q && !g.name.toLowerCase().includes(q) && !g.family.toLowerCase().includes(q) && !g.id.toLowerCase().includes(q)) {
        return false;
      }
      if (guestFilter === 'accessible') return g.accessible;
      if (guestFilter === 'cold') return g.coldSensitive;
      if (FAMILIES.includes(guestFilter)) return g.family === guestFilter;
      return true;
    });
  }, [wedding.guests, guestSearch, guestFilter]);

  const selectedTable = useMemo(
    () => wedding.tables.find((t) => t.id === selectedTableId) || wedding.tables[0],
    [wedding.tables, selectedTableId]
  );

  const seatFinderMatch = useMemo(() => {
    const q = seatFinderQuery.trim().toLowerCase();
    if (!q) return null;
    return (
      wedding.guests.find((g) => g.name.toLowerCase().includes(q) || g.id.toLowerCase() === q) ||
      null
    );
  }, [wedding.guests, seatFinderQuery]);

  /* ==========================================================================
     ROUTE RENDERERS
     ========================================================================== */

  const renderOverview = () => (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="rounded-2xl border border-[#E5D3A8] bg-white p-6 shadow-[0_8px_30px_-12px_rgba(184,134,45,0.18)]">
        <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F6EBD2] px-3 py-1 text-xs font-semibold text-[#9A6F22]">
              <Sparkles className="h-3.5 w-3.5" /> Plan v{plan.version} · {plan.status}
            </span>
            <h2 className="font-serif text-3xl font-semibold tracking-tight text-[#2C261E]">
              {plan.status === 'INFEASIBLE'
                ? 'Seating plan needs attention.'
                : 'Your seating plan is ready.'}
            </h2>
            <div className="flex flex-wrap items-center gap-4 text-sm text-[#6E6353]">
              <span>
                <strong className="text-[#2C261E]">{stats.totalGuests}</strong> Guests
              </span>
              <span>•</span>
              <span>
                <strong className="text-[#2C261E]">{stats.totalTables}</strong> Tables
              </span>
              <span>•</span>
              <span className={stats.feudViolations > 0 ? 'text-[#C84B4B] font-semibold' : 'text-[#2E7D5B] font-semibold'}>
                {stats.feudViolations} Conflicts
              </span>
            </div>
            <div className="flex flex-wrap gap-3 pt-1">
              <button
                onClick={handleSolve}
                disabled={isSolving}
                className="inline-flex items-center gap-2 rounded-full bg-[#B8862D] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#9A6F22] disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" />
                {isSolving ? 'Optimizing...' : 'Generate Plan'}
              </button>
              <button
                onClick={() => setRoute('chaos')}
                className="inline-flex items-center gap-2 rounded-full border border-[#D5BC84] bg-[#FBF8F1] px-5 py-2.5 text-sm font-semibold text-[#2C261E] transition-all hover:bg-[#F6EBD2]"
              >
                <Zap className="h-4 w-4 text-[#B8862D]" />
                Simulate Chaos
              </button>
            </div>
          </div>

          <div className="flex items-center gap-6 self-center lg:self-auto">
            <PeaceGauge score={plan.peaceScore} previous={lastDiff?.peaceBefore} />
          </div>
        </div>
      </div>

      {/* 3-Card Bento Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {/* Card 1: Interactive Mini-Map */}
        <div
          onClick={() => setRoute('floorplan')}
          className="cursor-pointer rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-[0_6px_24px_-12px_rgba(184,134,45,0.16)] transition-all hover:border-[#B8862D]"
        >
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#2C261E]">
                Interactive Venue Preview
              </h3>
              <p className="text-xs text-[#6E6353]">Click to open full floor plan</p>
            </div>
            <ArrowRight className="h-4 w-4 text-[#B8862D]" />
          </div>
          <div className="overflow-hidden rounded-xl border border-[#EFE4CB]">
            <VenueFloorPlanSVG
              wedding={wedding}
              plan={plan}
              selectedTableId={selectedTableId}
              compact
            />
          </div>
        </div>

        {/* Card 2: Winter Comfort Warmth Bars */}
        <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-[0_6px_24px_-12px_rgba(184,134,45,0.16)]">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#2C261E]">
                Winter Comfort
              </h3>
              <p className="text-xs text-[#6E6353]">
                {stats.coldWarmCount} / {stats.coldSensitiveCount} cold-sensitive seated warm
              </p>
            </div>
            <span className="rounded-full bg-[#E8F4EE] px-2.5 py-1 text-xs font-bold text-[#2E7D5B]">
              {stats.warmthCoverage}%
            </span>
          </div>

          <div className="space-y-4">
            {[
              {
                label: 'Warm Tables (Stage Zone)',
                icon: Sun,
                color: COLORS.warm,
                pct: Math.round(
                  (wedding.tables.filter((t) => t.warmth >= 75 && t.available).length /
                    wedding.tables.length) *
                    100
                ),
              },
              {
                label: 'Moderate Tables (Mid Hall)',
                icon: Flame,
                color: COLORS.gold,
                pct: Math.round(
                  (wedding.tables.filter((t) => t.warmth >= 50 && t.warmth < 75 && t.available)
                    .length /
                    wedding.tables.length) *
                    100
                ),
              },
              {
                label: 'Cool Zone (Entrance)',
                icon: Snowflake,
                color: COLORS.cold,
                pct: Math.round(
                  (wedding.tables.filter((t) => t.warmth < 50 && t.available).length /
                    wedding.tables.length) *
                    100
                ),
              },
            ].map((row) => (
              <div key={row.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#2C261E]">
                    <row.icon className="h-3.5 w-3.5" style={{ color: row.color }} />
                    {row.label}
                  </span>
                  <span className="font-semibold text-[#6E6353]">{row.pct}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F5EFE0]">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${row.pct}%`, backgroundColor: row.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Card 3: Live Activity & Chaos Feed */}
        <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-[0_6px_24px_-12px_rgba(184,134,45,0.16)]">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-serif text-lg font-semibold text-[#2C261E]">
              Live Activity Feed
            </h3>
            <button
              onClick={() => setRoute('history')}
              className="text-xs font-semibold text-[#B8862D] hover:underline"
            >
              History
            </button>
          </div>
          <div className="space-y-2.5">
            {activityLog.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#F3E9D2] bg-[#FBF8F1] px-3 py-2.5 text-xs"
              >
                <span className="text-[#2C261E]">{item.text}</span>
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 font-semibold"
                  style={{
                    backgroundColor:
                      item.tone === 'green'
                        ? '#E8F4EE'
                        : item.tone === 'red'
                        ? '#FCEAEA'
                        : '#F6EBD2',
                    color:
                      item.tone === 'green'
                        ? COLORS.warm
                        : item.tone === 'red'
                        ? COLORS.conflict
                        : '#9A6F22',
                  }}
                >
                  {item.badge}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  const renderGuests = () => (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Total Guests', value: stats.totalGuests, tone: COLORS.ink },
          { label: 'Accessible Needs', value: wedding.guests.filter((g) => g.accessible).length, tone: COLORS.cold },
          { label: 'Cold-Sensitive', value: stats.coldSensitiveCount, tone: COLORS.gold },
          { label: 'Locked Seats', value: Object.keys(locked).length, tone: COLORS.warm },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-[#E5D3A8] bg-white p-4 shadow-sm"
          >
            <p className="text-xs font-medium text-[#6E6353]">{kpi.label}</p>
            <p className="mt-1 font-serif text-3xl font-bold" style={{ color: kpi.tone }}>
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Controls */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E5D3A8] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8A7B63]" />
          <input
            value={guestSearch}
            onChange={(e) => setGuestSearch(e.target.value)}
            placeholder="Search by name, ID, or family..."
            className="w-full rounded-full border border-[#E5D3A8] bg-[#FBF8F1] py-2 pl-9 pr-4 text-sm text-[#2C261E] focus:border-[#B8862D] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['all', 'accessible', 'cold', ...FAMILIES.slice(0, 4)].map((f) => (
            <button
              key={f}
              onClick={() => setGuestFilter(f)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium capitalize transition-all ${
                guestFilter === f
                  ? 'bg-[#B8862D] text-white'
                  : 'border border-[#E5D3A8] bg-[#FBF8F1] text-[#6E6353] hover:text-[#2C261E]'
              }`}
            >
              {f === 'cold' ? 'Cold-Sensitive' : f}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-[#E5D3A8] bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#EFE4CB] bg-[#FBF8F1] text-xs font-semibold uppercase tracking-wider text-[#6E6353]">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Guest</th>
                <th className="px-4 py-3">Family</th>
                <th className="px-4 py-3">Requirements</th>
                <th className="px-4 py-3">Table</th>
                <th className="px-4 py-3 text-right">Lock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4ECD9]">
              {filteredGuests.slice(0, 35).map((g) => {
                const isLocked = Boolean(locked[g.id]);
                const tableId = plan.assignments[g.id] || '—';
                return (
                  <tr key={g.id} className="hover:bg-[#FBF8F1]/70">
                    <td className="px-4 py-3 font-mono text-xs text-[#6E6353]">{g.id}</td>
                    <td className="px-4 py-3 font-medium text-[#2C261E]">{g.name}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-[#F6EBD2] px-2.5 py-0.5 text-xs font-medium text-[#9A6F22]">
                        {g.family}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {g.accessible && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F0F7] px-2 py-0.5 text-xs font-medium text-[#5C7FA3]">
                            <Accessibility className="h-3 w-3" /> Accessible
                          </span>
                        )}
                        {g.coldSensitive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF3E3] px-2 py-0.5 text-xs font-medium text-[#B8862D]">
                            <Snowflake className="h-3 w-3" /> Cold-Sens
                          </span>
                        )}
                        {!g.accessible && !g.coldSensitive && (
                          <span className="text-xs text-[#A3A09A]">Standard</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#2C261E]">{tableId}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handleToggleLock(g.id)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-all ${
                          isLocked
                            ? 'bg-[#B8862D] text-white'
                            : 'border border-[#E5D3A8] bg-white text-[#6E6353] hover:border-[#B8862D]'
                        }`}
                      >
                        {isLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                        {isLocked ? 'Locked' : 'Lock'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-[#EFE4CB] bg-[#FBF8F1] px-4 py-2.5 text-xs text-[#6E6353]">
          Showing {Math.min(35, filteredGuests.length)} of {filteredGuests.length} matching guests
        </div>
      </div>
    </div>
  );

  const renderFloorPlan = () => {
    const tableGuests = Object.entries(plan.assignments || {})
      .filter(([, tId]) => tId === selectedTable?.id)
      .map(([gId]) => guestMap[gId])
      .filter(Boolean);

    const searchMatch = floorSearch.trim()
      ? wedding.guests.find((g) => g.name.toLowerCase().includes(floorSearch.trim().toLowerCase()))
      : null;

    return (
      <div className="space-y-4">
        {/* Top Floating Pill Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5D3A8] bg-white px-4 py-3 shadow-sm">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8A7B63]" />
            <input
              value={floorSearch}
              onChange={(e) => {
                setFloorSearch(e.target.value);
                const found = wedding.guests.find((g) =>
                  g.name.toLowerCase().includes(e.target.value.trim().toLowerCase())
                );
                if (found && plan.assignments[found.id]) {
                  setSelectedTableId(plan.assignments[found.id]);
                }
              }}
              placeholder="Find guest or table..."
              className="w-full rounded-full border border-[#E5D3A8] bg-[#FBF8F1] py-1.5 pl-9 pr-3 text-sm focus:border-[#B8862D] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: 'All' },
              { id: 'warm', label: 'Warm' },
              { id: 'accessible', label: 'Accessible' },
              { id: 'conflicts', label: 'Conflicts' },
            ].map((chip) => (
              <button
                key={chip.id}
                onClick={() => setFloorFilter(chip.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-all ${
                  floorFilter === chip.id
                    ? 'bg-[#B8862D] text-white'
                    : 'bg-[#FBF8F1] text-[#6E6353] border border-[#E5D3A8]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <button
            onClick={handleSolve}
            disabled={isSolving}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#B8862D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#9A6F22]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSolving ? 'animate-spin' : ''}`} />
            {isSolving ? 'Solving...' : 'Recover / Solve'}
          </button>
        </div>

        {/* Main SVG + Right Inspector Drawer */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-4 shadow-sm lg:col-span-7 xl:col-span-8">
            <VenueFloorPlanSVG
              wedding={wedding}
              plan={plan}
              selectedTableId={selectedTableId}
              onSelectTable={(t) => setSelectedTableId(t.id)}
              onSelectGuest={(g) => setSelectedGuest(g)}
              filter={floorFilter}
              movedIds={movedHighlightIds}
              highlightTableId={searchMatch ? plan.assignments[searchMatch.id] : null}
              onDropGuest={async (guestId, tableId) => {
                try {
                  const result = await moveSeat(guestId, tableId);
                  if (result.issues.length) setActionError(result.issues.join(' '));
                } catch (error) {
                  setActionError(error.message);
                }
              }}
            />
            {/* Legend */}
            <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-[#EFE4CB] pt-3 text-xs text-[#6E6353]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#2E7D5B]" /> Warm (75+)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#B8862D]" /> Moderate (50-74)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#5C7FA3]" /> Cold (&lt;50)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#C84B4B]" /> Conflict / Moved
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#A3A09A]" /> Unavailable
              </span>
            </div>
          </div>

          {/* Right Table Inspector Drawer */}
          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-sm lg:col-span-5 xl:col-span-4">
            {selectedTable && (
              <>
                <div className="flex items-start justify-between border-b border-[#EFE4CB] pb-4">
                  <div>
                    <h3 className="font-serif text-2xl font-bold text-[#2C261E]">
                      Table {selectedTable.id}
                    </h3>
                    <p className="text-xs text-[#6E6353]">
                      {tableGuests.length} / {selectedTable.capacity} seats occupied
                    </p>
                  </div>
                  <span
                    className="rounded-full px-3 py-1 text-xs font-bold text-white"
                    style={{
                      backgroundColor: getWarmthColor(
                        selectedTable.warmth,
                        selectedTable.available
                      ),
                    }}
                  >
                    {selectedTable.available
                      ? `${selectedTable.warmth}° ${getWarmthLabel(selectedTable.warmth)}`
                      : 'Unavailable'}
                  </span>
                </div>

                <div className="my-4 flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FBF8F1] px-2.5 py-1 text-xs font-medium text-[#2C261E] border border-[#E5D3A8]">
                    <Accessibility className="h-3.5 w-3.5 text-[#5C7FA3]" />
                    {selectedTable.accessible ? 'Accessible' : 'Standard'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FBF8F1] px-2.5 py-1 text-xs font-medium text-[#2C261E] border border-[#E5D3A8]">
                    Coords: ({selectedTable.x}, {selectedTable.y})
                  </span>
                </div>

                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#6E6353]">
                  Assigned Guests ({tableGuests.length})
                </p>
                <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
                  {tableGuests.map((g) => (
                    <button
                      key={g.id}
                      onClick={() => setSelectedGuest(g)}
                      draggable={!isSolving}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('application/x-shaadi-guest', g.id);
                      }}
                      className="flex w-full items-center justify-between rounded-xl border border-[#F3E9D2] bg-[#FBF8F1] px-3 py-2 text-left text-xs transition-colors hover:border-[#B8862D]"
                    >
                      <div>
                        <p className="font-semibold text-[#2C261E]">{g.name}</p>
                        <p className="text-[11px] text-[#6E6353]">{g.family}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        {g.coldSensitive && <Snowflake className="h-3.5 w-3.5 text-[#B8862D]" />}
                        {g.accessible && <Accessibility className="h-3.5 w-3.5 text-[#5C7FA3]" />}
                        {locked[g.id] && <Lock className="h-3.5 w-3.5 text-[#2E7D5B]" />}
                      </div>
                    </button>
                  ))}
                  {tableGuests.length === 0 && (
                    <p className="py-6 text-center text-xs text-[#8A7B63]">
                      No guests currently assigned to this table.
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderDrama = () => {
    const feuds = wedding.edges.filter((e) => e.type === 'feud');
    return (
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8 min-h-[540px]">
          <DramaGraph
            guests={wedding.guests}
            edges={wedding.edges}
            assignments={plan.assignments}
            onAddEdge={handleAddEdge}
          />
        </div>
        <div className="space-y-5 xl:col-span-4">
          <div className="flex flex-col items-center rounded-2xl border border-[#E5D3A8] bg-white p-6 shadow-sm">
            <PeaceGauge score={plan.peaceScore} previous={lastDiff?.peaceBefore} />
            <p className="mt-3 text-center text-xs text-[#6E6353]">
              Real-time optimization score computed by the backend constraint solver.
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-sm">
            <h3 className="mb-3 font-serif text-lg font-semibold text-[#2C261E]">
              Active Feud Constraints
            </h3>
            <div className="space-y-2.5">
              {feuds.map((f, idx) => {
                const ta = plan.assignments[f.a];
                const tb = plan.assignments[f.b];
                const clash = ta && ta === tb;
                return (
                  <div
                    key={idx}
                    className={`rounded-xl border px-3 py-2.5 text-xs ${
                      clash
                        ? 'border-[#C84B4B] bg-[#FCEAEA]'
                        : 'border-[#EFE4CB] bg-[#FBF8F1]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold text-[#2C261E]">
                      <span>
                        {guestMap[f.a]?.name.split(' ')[0]} vs{' '}
                        {guestMap[f.b]?.name.split(' ')[0]}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          clash ? 'bg-[#C84B4B] text-white' : 'bg-[#E8F4EE] text-[#2E7D5B]'
                        }`}
                      >
                        {f.severity}/10 {clash ? 'CLASH' : 'SAFE'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#6E6353]">
                      Assigned: {ta || '—'} / {tb || '—'}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderWinter = () => {
    const coldGuests = wedding.guests.filter((g) => g.coldSensitive);
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-sm">
            <p className="text-xs font-medium text-[#6E6353]">Warmth Coverage</p>
            <p className="mt-1 font-serif text-4xl font-bold text-[#2E7D5B]">
              {stats.warmthCoverage}%
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-sm">
            <p className="text-xs font-medium text-[#6E6353]">Cold-Sensitive Seated Warm</p>
            <p className="mt-1 font-serif text-4xl font-bold text-[#B8862D]">
              {stats.coldWarmCount} / {stats.coldSensitiveCount}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-sm">
            <p className="text-xs font-medium text-[#6E6353]">Accessible Tables Active</p>
            <p className="mt-1 font-serif text-4xl font-bold text-[#5C7FA3]">
              {stats.accessibleTables}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-4 shadow-sm xl:col-span-8">
            <h3 className="mb-2 font-serif text-lg font-semibold text-[#2C261E]">
              Thermal Heatmap Floor Plan
            </h3>
            <VenueFloorPlanSVG
              wedding={wedding}
              plan={plan}
              heatmapMode
              selectedTableId={selectedTableId}
              onSelectTable={(t) => setSelectedTableId(t.id)}
            />
          </div>

          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-sm xl:col-span-4">
            <h3 className="mb-3 font-serif text-lg font-semibold text-[#2C261E]">
              Cold-Sensitive VIPs
            </h3>
            <div className="max-h-[450px] space-y-2 overflow-y-auto pr-1">
              {coldGuests.slice(0, 20).map((g) => {
                const t = wedding.tables.find((tb) => tb.id === plan.assignments[g.id]);
                return (
                  <div
                    key={g.id}
                    className="flex items-center justify-between rounded-xl border border-[#F3E9D2] bg-[#FBF8F1] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#2C261E]">{g.name}</p>
                      <p className="text-[11px] text-[#6E6353]">{g.family}</p>
                    </div>
                    <span
                      className="rounded-full px-2.5 py-0.5 font-bold text-white"
                      style={{ backgroundColor: t ? getWarmthColor(t.warmth, t.available) : COLORS.unavailable }}
                    >
                      {t ? `${t.id} · ${t.warmth}°` : 'Unassigned'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderChaos = () => {
    const heaterTableIds = wedding.tables
      .filter((t) => t.available !== false)
      .slice(0, 2)
      .map((t) => t.id);
    const collapseTarget =
      wedding.tables.find((t) => !t.accessible && t.available !== false) ||
      wedding.tables[5] ||
      wedding.tables[0];
    const collapseId = collapseTarget?.id || 'T6';
    const collapseAlreadyDone = collapseTarget ? collapseTarget.available === false : true;
    const defaultFamily = wedding.guests[0]?.family || 'Sharma';

    return (
    <div className="space-y-5">
      {/* Error Banner if INFEASIBLE */}
      {plan.status === 'INFEASIBLE' && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#C84B4B] bg-[#FCEAEA] p-4 text-sm text-[#7A2323]">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#C84B4B]" />
          <div>
            <p className="font-bold">Plan INFEASIBLE — Constraints Violated</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {plan.violations.map((v, i) => (
                <li key={i}>{v}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 4 Exact Chaos Buttons */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: 'Baraat arrives early',
            desc: 'Lock first 20 guests already seated',
            event: { type: 'baraat_early', params: { count: 20 } },
            icon: Lock,
          },
          {
            label: 'Heater dies',
            desc: `Tables ${heaterTableIds.join(' & ')} lose 50° warmth`,
            event: { type: 'heater_dies', params: { tableIds: heaterTableIds } },
            disabled: heaterTableIds.length === 0,
            icon: Snowflake,
          },
          {
            label: '20 uninvited cousins',
            desc: `Add 20 ${defaultFamily} family guests`,
            event: { type: 'extra_guests', params: { count: 20, family: defaultFamily } },
            icon: Users,
          },
          {
            label: `Table ${collapseId} collapses`,
            desc: collapseAlreadyDone
              ? `Table ${collapseId} already collapsed`
              : `Table ${collapseId} becomes unavailable`,
            event: { type: 'table_collapse', params: { tableId: collapseId } },
            disabled: collapseAlreadyDone,
            icon: AlertTriangle,
          },
        ].map((btn) => (
          <button
            key={btn.label}
            disabled={isSolving || btn.disabled}
            onClick={() => handleChaos(btn.label, btn.event)}
            className={`group rounded-2xl border p-4 text-left transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
              activeChaosLabel === btn.label
                ? 'border-[#C84B4B] bg-[#FCEAEA]/60 shadow-md'
                : 'border-[#E5D3A8] bg-white hover:border-[#B8862D] hover:shadow-md'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#F6EBD2] text-[#9A6F22] group-hover:bg-[#B8862D] group-hover:text-white transition-colors">
                <btn.icon className="h-4 w-4" />
              </span>
              <span className="rounded-full bg-[#FBF8F1] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#6E6353] border border-[#E5D3A8]">
                Trigger
              </span>
            </div>
            <p className="mt-3 font-serif text-base font-bold text-[#2C261E]">{btn.label}</p>
            <p className="mt-0.5 text-xs text-[#6E6353]">{btn.desc}</p>
          </button>
        ))}
      </div>

      {/* Recovery Map + Diff Summary */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-[#E5D3A8] bg-white p-4 shadow-sm lg:col-span-7 xl:col-span-8">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-serif text-lg font-semibold text-[#2C261E]">
              Live Recovery Map {isSolving ? '· Calculating...' : ''}
            </h3>
            <button
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1 rounded-full border border-[#E5D3A8] bg-[#FBF8F1] px-3 py-1 text-xs font-medium text-[#6E6353] hover:text-[#2C261E]"
            >
              <RotateCcw className="h-3 w-3" /> Reset Demo
            </button>
          </div>
          <VenueFloorPlanSVG
            wedding={wedding}
            plan={plan}
            selectedTableId={selectedTableId}
            onSelectTable={(t) => setSelectedTableId(t.id)}
            onSelectGuest={(g) => setSelectedGuest(g)}
            movedIds={movedHighlightIds}
          />
          {movedHighlightIds.size > 0 && (
            <p className="mt-2 text-center text-xs font-semibold text-[#C84B4B]">
              Highlighting {movedHighlightIds.size} moved guest(s) in crimson
            </p>
          )}
        </div>

        <div className="space-y-4 lg:col-span-5 xl:col-span-4">
          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-sm">
            <h3 className="font-serif text-lg font-semibold text-[#2C261E]">
              Recovery Diff Summary
            </h3>
            {lastDiff ? (
              <>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-[#E8F4EE] p-4 text-center">
                    <p className="font-serif text-3xl font-bold text-[#2E7D5B]">
                      {lastDiff.keptCount}
                    </p>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#2E7D5B]">
                      Kept
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#FCEAEA] p-4 text-center">
                    <p className="font-serif text-3xl font-bold text-[#C84B4B]">
                      {lastDiff.moved.length}
                    </p>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#C84B4B]">
                      Moved
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between rounded-xl border border-[#EFE4CB] bg-[#FBF8F1] px-4 py-3 text-sm">
                  <span className="text-[#6E6353]">Peace Score</span>
                  <span className="font-bold text-[#2C261E]">
                    {Math.round(lastDiff.peaceBefore)} → {Math.round(lastDiff.peaceAfter)}
                  </span>
                </div>

                {lastDiff.addedCount > 0 && (
                  <div className="mt-2 rounded-xl bg-[#F6EBD2] px-4 py-2 text-xs font-semibold text-[#9A6F22]">
                    +{lastDiff.addedCount} new guests added &amp; seated
                  </div>
                )}

                <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wider text-[#6E6353]">
                  Moved Guests ({lastDiff.moved.length})
                </p>
                <div className="max-h-[220px] space-y-1.5 overflow-y-auto pr-1">
                  {lastDiff.moved.map((m) => (
                    <div
                      key={m.guestId}
                      className="flex items-center justify-between rounded-lg border border-[#F3E9D2] bg-[#FBF8F1] px-3 py-1.5 text-xs"
                    >
                      <span className="font-medium text-[#2C261E]">
                        {guestMap[m.guestId]?.name || m.guestId}
                      </span>
                      <span className="font-mono font-bold text-[#C84B4B]">
                        {m.from} → {m.to}
                      </span>
                    </div>
                  ))}
                  {lastDiff.moved.length === 0 && (
                    <p className="text-xs text-[#6E6353]">
                      No guests needed to move. Zero disruption!
                    </p>
                  )}
                </div>
              </>
            ) : (
              <p className="mt-3 text-xs text-[#6E6353]">
                Trigger any of the 4 chaos events above to run minimum-disruption recovery and inspect the exact diff.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
    );
  };

  const renderHistory = () => {
    const ordered = [...history].reverse();
    const maxScore = 100;
    return (
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-7">
          {history.map((h) => (
            <div
              key={`${h.version}-${h.peaceScore}`}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5D3A8] bg-white p-4 shadow-sm"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-serif text-lg font-bold text-[#2C261E]">
                    Version {h.version}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      h.status === 'OPTIMAL'
                        ? 'bg-[#E8F4EE] text-[#2E7D5B]'
                        : h.status === 'INFEASIBLE'
                        ? 'bg-[#FCEAEA] text-[#C84B4B]'
                        : 'bg-[#F6EBD2] text-[#9A6F22]'
                    }`}
                  >
                    {h.status}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[#6E6353]">
                  Peace Score: <strong>{h.peaceScore}</strong> · Violations:{' '}
                  {h.violations.length}
                </p>
              </div>
              <button
                onClick={() => {
                  setPlan(h);
                  setRoute('floorplan');
                }}
                className="rounded-full border border-[#D5BC84] bg-[#FBF8F1] px-4 py-1.5 text-xs font-semibold text-[#2C261E] hover:bg-[#F6EBD2]"
              >
                Inspect Plan
              </button>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-[#E5D3A8] bg-white p-5 shadow-sm xl:col-span-5">
          <div className="mb-3 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#B8862D]" />
            <h3 className="font-serif text-lg font-semibold text-[#2C261E]">
              Peace Score Trend
            </h3>
          </div>
          <svg viewBox="0 0 360 180" className="h-48 w-full">
            <line x1="30" y1="20" x2="30" y2="150" stroke="#E5D3A8" strokeWidth="1" />
            <line x1="30" y1="150" x2="340" y2="150" stroke="#E5D3A8" strokeWidth="1" />
            {ordered.length > 1 && (
              <polyline
                fill="none"
                stroke="#B8862D"
                strokeWidth="3"
                points={ordered
                  .map((p, i) => {
                    const x = 40 + (i / (ordered.length - 1)) * 280;
                    const y = 145 - (p.peaceScore / maxScore) * 115;
                    return `${x},${y}`;
                  })
                  .join(' ')}
              />
            )}
            {ordered.map((p, i) => {
              const x = ordered.length === 1 ? 180 : 40 + (i / (ordered.length - 1)) * 280;
              const y = 145 - (p.peaceScore / maxScore) * 115;
              return (
                <g key={i}>
                  <circle cx={x} cy={y} r="5" fill="#B8862D" stroke="#FFFFFF" strokeWidth="2" />
                  <text x={x} y={y - 10} textAnchor="middle" fontSize="10" fontWeight="700" fill="#2C261E">
                    {p.peaceScore}
                  </text>
                  <text x={x} y="168" textAnchor="middle" fontSize="9" fill="#6E6353">
                    v{p.version}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  };

  const renderSeatFinder = () => {
    const t = seatFinderMatch
      ? wedding.tables.find((tb) => tb.id === plan.assignments[seatFinderMatch.id])
      : null;

    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="rounded-2xl border border-[#E5D3A8] bg-white p-6 text-center shadow-sm">
          <h2 className="font-serif text-2xl font-bold text-[#2C261E]">
            Guest Seat Finder
          </h2>
          <p className="mt-1 text-sm text-[#6E6353]">
            Search your name to view your Digital Seat Pass
          </p>
          <div className="relative mx-auto mt-4 max-w-md">
            <Search className="absolute left-4 top-3 h-4 w-4 text-[#B8862D]" />
            <input
              value={seatFinderQuery}
              onChange={(e) => setSeatFinderQuery(e.target.value)}
              placeholder="e.g. Meera Sharma, Phupha Ji, G003..."
              className="w-full rounded-full border border-[#D5BC84] bg-[#FBF8F1] py-2.5 pl-11 pr-4 text-sm text-[#2C261E] focus:border-[#B8862D] focus:outline-none"
            />
          </div>
        </div>

        {seatFinderMatch && t ? (
          <div className="overflow-hidden rounded-3xl border-2 border-[#D5BC84] bg-white shadow-[0_12px_40px_-14px_rgba(184,134,45,0.28)]">
            <div className="bg-gradient-to-r from-[#EFE0BE] via-[#F6EBD2] to-[#E8D5AA] px-6 py-4 flex items-center justify-between border-b border-[#D5BC84]">
              <span className="font-serif text-sm font-bold uppercase tracking-widest text-[#9A6F22]">
                ShaadiSync · Digital Seat Pass
              </span>
              <span className="rounded-full bg-[#2E7D5B] px-3 py-0.5 text-[10px] font-bold text-white">
                Confirmed
              </span>
            </div>

            <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-3 md:items-center">
              <div className="space-y-2 md:col-span-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#6E6353]">
                  {seatFinderMatch.family} Family · {seatFinderMatch.id}
                </p>
                <h3 className="font-serif text-3xl font-bold text-[#2C261E]">
                  {seatFinderMatch.name}
                </h3>
                <div className="pt-2">
                  <span className="font-serif text-5xl font-bold text-[#B8862D]">
                    Table {t.id}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <span
                    className="rounded-full px-3 py-1 text-xs font-semibold text-white"
                    style={{ backgroundColor: getWarmthColor(t.warmth, t.available) }}
                  >
                    {t.warmth}° {getWarmthLabel(t.warmth)}
                  </span>
                  {t.accessible && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F0F7] px-3 py-1 text-xs font-semibold text-[#5C7FA3]">
                      <Accessibility className="h-3.5 w-3.5" /> Accessible
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-center justify-center rounded-2xl border border-[#EFE4CB] bg-[#FBF8F1] p-4">
                <QrCode className="h-24 w-24 text-[#2C261E]" />
                <span className="mt-2 font-mono text-[10px] font-semibold text-[#6E6353]">
                  {seatFinderMatch.id} · {t.id}
                </span>
              </div>
            </div>

            <div className="border-t border-[#EFE4CB] bg-[#FBF8F1] p-4">
              <VenueFloorPlanSVG
                wedding={wedding}
                plan={plan}
                highlightTableId={t.id}
                compact
              />
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#E5D3A8] bg-white p-8 text-center text-sm text-[#6E6353]">
            No matching guest found. Try searching &ldquo;Meera Sharma&rdquo; or &ldquo;Aunt Rekha&rdquo;.
          </div>
        )}
      </div>
    );
  };

  /* ==========================================================================
     LAYOUT SHELL
     ========================================================================== */

  return (
    <div
      className="flex min-h-screen w-full"
      style={{
        backgroundColor: COLORS.canvas,
        color: COLORS.ink,
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      {/* Desktop Sidebar */}
      <aside
        className="hidden w-64 shrink-0 flex-col justify-between border-r lg:sticky lg:top-0 lg:flex lg:h-screen"
        style={{
          background: `linear-gradient(180deg, ${COLORS.sidebarBg} 0%, ${COLORS.sidebarAlt} 100%)`,
          borderColor: COLORS.sidebarBorder,
        }}
      >
        <div>
          {/* Brand Logo */}
          <div className="flex items-center gap-3 border-b border-[#D5BC84] px-5 py-5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#B8862D] text-white shadow-md">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="9.5" cy="12" r="5" />
                <circle cx="14.5" cy="12" r="5" />
              </svg>
            </div>
            <div>
              <h1 className="font-serif text-xl font-bold leading-none text-[#2C261E]">
                ShaadiSync
              </h1>
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-widest text-[#7E6434]">
                Wedding Seating
              </p>
            </div>
          </div>

          {/* Nav Items */}
          <nav className="space-y-1 p-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setRoute(item.id)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                    active
                      ? 'bg-[#B8862D] text-white shadow-[0_6px_16px_-4px_rgba(184,134,45,0.55)]'
                      : 'text-[#4B3D24] hover:bg-[#E5D09E]/70'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Organizer Badge */}
        <div className="border-t border-[#D5BC84] p-4">
          <div className="flex items-center gap-3 rounded-xl bg-[#FBF8F1]/80 p-2.5 border border-[#D5BC84]">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#B8862D] font-serif text-sm font-bold text-white">
              AK
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-[#2C261E]">Arjun K. • Planner</p>
              <p className="truncate text-[10px] text-[#6E6353]">
                Dec 2026 · {apiEnabled ? 'Live API' : 'Mock Mode'}
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col justify-between bg-[#EFE0BE] p-4 shadow-xl">
            <div>
              <div className="mb-4 flex items-center justify-between border-b border-[#D5BC84] pb-3">
                <span className="font-serif text-xl font-bold text-[#2C261E]">ShaadiSync</span>
                <button onClick={() => setMobileMenuOpen(false)}>
                  <X className="h-5 w-5 text-[#2C261E]" />
                </button>
              </div>
              <nav className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = route === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setRoute(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                        active ? 'bg-[#B8862D] text-white' : 'text-[#4B3D24]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </button>
                  );
                })}
              </nav>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        {/* Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[#E5D3A8] bg-[#FBF8F1]/90 px-4 py-3.5 backdrop-blur-md sm:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-[#D5BC84] bg-white p-2 lg:hidden"
            >
              <Menu className="h-4 w-4 text-[#2C261E]" />
            </button>
            <div>
              <h2 className="font-serif text-xl font-bold text-[#2C261E] sm:text-2xl">
                {NAV_ITEMS.find((n) => n.id === route)?.label}
              </h2>
              <p className="hidden text-xs text-[#6E6353] sm:block">
                ShaadiSync Intelligent Wedding Seating &amp; Recovery
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-[#E5D3A8] bg-white px-3 py-1 text-xs font-medium text-[#6E6353] sm:inline-flex">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#2E7D5B]" />
              v{plan.version} · {stats.assignedCount}/{stats.totalGuests} seated
            </span>
            <button
              onClick={handleResetDemo}
              className="rounded-full border border-[#D5BC84] bg-white p-2 text-[#6E6353] hover:text-[#B8862D]"
              title="Reset demo wedding"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Active Route Content */}
        <div className="mx-auto max-w-7xl p-4 sm:p-6">
          {actionError && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[#C84B4B] bg-[#FCEAEA] px-4 py-3 text-xs font-medium text-[#7A2323]">
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="rounded p-1 hover:bg-white/60"
                aria-label="Dismiss error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {route === 'overview' && renderOverview()}
          {route === 'planner' && <Planner wedding={wedding} plan={plan} baseline={baseline}
            comparison={comparison} rules={rules} venue={venue} busy={isSolving} connected={apiEnabled}
            onRules={(next) => { setRules(next); setOptions([]); }}
            onVenue={(next) => { setVenue(next); setOptions([]); }}
            onTable={editTable} onRoster={editRoster} onPublish={publishPlan} run={runStudio}
            options={options} applyOption={applyAlternative} job={job}
            workspaces={workspaces} onSaveWorkspace={saveDraft}
            onOpenWorkspace={(id) => {
              const snapshot = workspaces.find((item) => item.wedding.weddingId === id);
              if (snapshot && window.confirm(`Open ${snapshot.name} and replace the current draft?`)) openWorkspace(snapshot);
            }} />}
          {route === 'guests' && renderGuests()}
          {route === 'floorplan' && renderFloorPlan()}
          {route === 'drama' && <Suspense fallback={<p>Loading the relationship graph…</p>}>{renderDrama()}</Suspense>}
          {route === 'winter' && renderWinter()}
          {route === 'chaos' && <>{renderChaos()}<RecoveryImpact comparison={comparison} wedding={wedding} plan={plan} /></>}
          {route === 'history' && renderHistory()}
          {route === 'seatfinder' && renderSeatFinder()}
        </div>
      </main>

      {/* Guest Quick-Info Modal */}
      {selectedGuest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm max-h-[90vh] overflow-auto rounded-2xl border border-[#D5BC84] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-mono text-[#6E6353]">{selectedGuest.id}</p>
                <h3 className="font-serif text-xl font-bold text-[#2C261E]">
                  {selectedGuest.name}
                </h3>
                <p className="text-xs font-medium text-[#9A6F22]">
                  {selectedGuest.family} Family
                </p>
              </div>
              <button
                onClick={() => setSelectedGuest(null)}
                className="rounded-full p-1 text-[#6E6353] hover:bg-[#FBF8F1]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2 rounded-xl border border-[#EFE4CB] bg-[#FBF8F1] p-3 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6E6353]">Assigned Table</span>
                <span className="font-bold text-[#2C261E]">
                  {plan.assignments[selectedGuest.id] || 'Unassigned'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6E6353]">Accessible Needed</span>
                <span className="font-semibold text-[#2C261E]">
                  {selectedGuest.accessible ? 'Yes' : 'No'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6E6353]">Cold Sensitive</span>
                <span className="font-semibold text-[#2C261E]">
                  {selectedGuest.coldSensitive ? 'Yes' : 'No'}
                </span>
              </div>
            </div>
            <SeatReview key={selectedGuest.id} wedding={wedding} plan={plan} guest={selectedGuest}
              inspect={inspectSeat} move={moveSeat} busy={isSolving} />
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => {
                  handleToggleLock(selectedGuest.id);
                }}
                className="flex-1 rounded-full bg-[#B8862D] py-2 text-xs font-semibold text-white hover:bg-[#9A6F22]"
              >
                {locked[selectedGuest.id] ? 'Unlock Seat' : 'Lock Seat'}
              </button>
              <button
                onClick={() => setSelectedGuest(null)}
                className="rounded-full border border-[#E5D3A8] px-4 py-2 text-xs font-semibold text-[#6E6353]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
