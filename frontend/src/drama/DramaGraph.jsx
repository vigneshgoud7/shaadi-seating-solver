import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";

const EDGE_COLORS = {
  feud: "#ef4444",
  feudConflict: "#ff1f1f",
  feudSatisfied: "rgba(239, 68, 68, 0.25)",
  friend: "#22c55e",
  family: "rgba(148, 163, 184, 0.55)",
};

const FAMILY_PALETTE = [
  "#6366f1",
  "#0ea5e9",
  "#14b8a6",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#10b981",
  "#f97316",
  "#06b6d4",
  "#84cc16",
];

function getFamilyColor(family = "") {
  let hash = 0;
  for (let i = 0; i < family.length; i += 1) {
    hash = (hash * 31 + family.charCodeAt(i)) | 0;
  }
  return FAMILY_PALETTE[Math.abs(hash) % FAMILY_PALETTE.length];
}

function getLinkWidth(link) {
  const severity = Number(link?.severity) || 1;
  return 0.8 + Math.min(10, Math.max(1, severity)) * 0.45;
}

function getNodeId(ref) {
  return typeof ref === "object" && ref !== null ? ref.id : ref;
}

function getFeudState(link, assignments) {
  if (link?.type !== "feud") return "none";
  const aId = getNodeId(link.source ?? link.a);
  const bId = getNodeId(link.target ?? link.b);
  const tA = assignments?.[aId];
  const tB = assignments?.[bId];
  if (!tA || !tB) return "unassigned";
  return tA === tB ? "conflict" : "satisfied";
}

function getFeudLabel(aName, bName, severity) {
  return `${aName} vs ${bName}: severity ${severity}`;
}

export default function DramaGraph({
  guests = [],
  edges = [],
  assignments = {},
  onAddEdge,
}) {
  const containerRef = useRef(null);
  const graphRef = useRef(null);

  const [dimensions, setDimensions] = useState({ width: 800, height: 560 });
  const [showFamilyEdges, setShowFamilyEdges] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState(null);
  const [selectedGuestId, setSelectedGuestId] = useState(null);

  // Two-click edge creation state
  const [connectMode, setConnectMode] = useState(false);
  const [sourceGuestId, setSourceGuestId] = useState(null);
  const [targetGuestId, setTargetGuestId] = useState(null);
  const [newEdgeType, setNewEdgeType] = useState("feud");
  const [newEdgeSeverity, setNewEdgeSeverity] = useState(8);
  const [popoverPos, setPopoverPos] = useState(null);
  const [connectNotice, setConnectNotice] = useState("");

  // Keep canvas sized responsively to its parent container
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setDimensions({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    };

    updateSize();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  // Clone guest objects once per guests array change so d3-force coordinates
  // persist across edge-toggle updates without mutating caller props.
  const nodes = useMemo(
    () =>
      guests.map((guest) => ({
        ...guest,
        color: getFamilyColor(guest.family),
      })),
    [guests]
  );

  const guestMap = useMemo(() => {
    const map = new Map();
    for (const guest of guests) {
      map.set(guest.id, guest);
    }
    return map;
  }, [guests]);

  const edgeCounts = useMemo(() => {
    let feud = 0;
    let friend = 0;
    let family = 0;
    let activeFeudClashes = 0;

    for (const edge of edges) {
      if (edge.type === "feud") {
        feud += 1;
        const tA = assignments?.[edge.a];
        const tB = assignments?.[edge.b];
        if (tA && tB && tA === tB) {
          activeFeudClashes += 1;
        }
      } else if (edge.type === "friend") {
        friend += 1;
      } else if (edge.type === "family") {
        family += 1;
      }
    }

    return { feud, friend, family, activeFeudClashes };
  }, [edges, assignments]);

  const links = useMemo(() => {
    const filtered = [];
    for (const edge of edges) {
      if (!showFamilyEdges && edge.type === "family") continue;
      if (!guestMap.has(edge.a) || !guestMap.has(edge.b)) continue;
      filtered.push({
        source: edge.a,
        target: edge.b,
        type: edge.type,
        severity: edge.severity,
      });
    }
    return filtered;
  }, [edges, showFamilyEdges, guestMap]);

  const graphData = useMemo(() => ({ nodes, links }), [nodes, links]);

  // Tune force parameters so 400 nodes spread cleanly without lag
  useEffect(() => {
    const fg = graphRef.current;
    if (!fg) return;

    const charge = fg.d3Force("charge");
    if (charge) {
      charge.strength(nodes.length > 150 ? -45 : -90);
      charge.distanceMax(260);
    }

    const linkForce = fg.d3Force("link");
    if (linkForce) {
      linkForce.distance((link) => {
        if (link.type === "feud") return 110;
        if (link.type === "family") return 28;
        return 48;
      });
      linkForce.strength((link) => (link.type === "feud" ? 0.08 : 0.45));
    }
  }, [nodes.length, showFamilyEdges]);

  const handleFitView = useCallback(() => {
    graphRef.current?.zoomToFit(350, 32);
  }, []);

  const computePopoverPos = useCallback(
    (node) => {
      const popoverW = 268;
      const popoverH = 225;
      let left = Math.max(12, Math.floor((dimensions.width - popoverW) / 2));
      let top = Math.max(12, Math.floor((dimensions.height - popoverH) / 2));

      if (
        node &&
        node.x != null &&
        node.y != null &&
        typeof graphRef.current?.graph2ScreenCoords === "function"
      ) {
        const pt = graphRef.current.graph2ScreenCoords(node.x, node.y);
        if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          left = Math.min(
            Math.max(12, Math.round(pt.x + 14)),
            Math.max(12, dimensions.width - popoverW - 12)
          );
          top = Math.min(
            Math.max(12, Math.round(pt.y - 20)),
            Math.max(12, dimensions.height - popoverH - 12)
          );
        }
      }

      return { left, top };
    },
    [dimensions.width, dimensions.height]
  );

  const resetEdgeSelection = useCallback(() => {
    setSourceGuestId(null);
    setTargetGuestId(null);
    setPopoverPos(null);
    setConnectNotice("");
  }, []);

  const handleNodeClick = useCallback(
    (node, event) => {
      if (!node?.id) return;

      // Shift+click from an open guest card starts connecting directly to the 2nd guest
      if (!connectMode) {
        if (
          event?.shiftKey &&
          selectedGuestId &&
          selectedGuestId !== node.id &&
          typeof onAddEdge === "function"
        ) {
          setConnectMode(true);
          setSourceGuestId(selectedGuestId);
          setTargetGuestId(node.id);
          setSelectedGuestId(null);
          setPopoverPos(computePopoverPos(node));
          setConnectNotice("");
          return;
        }
        setSelectedGuestId((prev) => (prev === node.id ? null : node.id));
        return;
      }

      if (!sourceGuestId || (sourceGuestId && targetGuestId)) {
        setSourceGuestId(node.id);
        setTargetGuestId(null);
        setPopoverPos(null);
        setConnectNotice("");
        return;
      }

      if (node.id === sourceGuestId) {
        setConnectNotice("Select a different guest (self-edges are not allowed).");
        return;
      }

      setTargetGuestId(node.id);
      setPopoverPos(computePopoverPos(node));
      setConnectNotice("");
    },
    [
      connectMode,
      selectedGuestId,
      sourceGuestId,
      targetGuestId,
      onAddEdge,
      computePopoverPos,
    ]
  );

  const duplicateConflict = useMemo(() => {
    if (!sourceGuestId || !targetGuestId) return null;
    if (sourceGuestId === targetGuestId) {
      return "Cannot connect a guest to themselves.";
    }
    const existing = edges.filter(
      (edge) =>
        (edge.a === sourceGuestId && edge.b === targetGuestId) ||
        (edge.a === targetGuestId && edge.b === sourceGuestId)
    );
    if (existing.some((edge) => edge.type === newEdgeType)) {
      return `A ${newEdgeType} edge between these guests already exists.`;
    }
    const opposite = existing.find(
      (edge) =>
        (edge.type === "feud" && newEdgeType === "friend") ||
        (edge.type === "friend" && newEdgeType === "feud")
    );
    if (opposite) {
      return `Guests already have a ${opposite.type} edge.`;
    }
    return null;
  }, [edges, sourceGuestId, targetGuestId, newEdgeType]);

  const handleCreateEdge = useCallback(
    (e) => {
      e.preventDefault();
      if (
        !sourceGuestId ||
        !targetGuestId ||
        sourceGuestId === targetGuestId ||
        duplicateConflict
      ) {
        return;
      }

      const clampedSeverity = Math.min(
        10,
        Math.max(1, Math.round(Number(newEdgeSeverity) || 1))
      );

      onAddEdge?.({
        a: sourceGuestId,
        b: targetGuestId,
        type: newEdgeType,
        severity: clampedSeverity,
      });

      resetEdgeSelection();
    },
    [
      sourceGuestId,
      targetGuestId,
      duplicateConflict,
      newEdgeType,
      newEdgeSeverity,
      onAddEdge,
      resetEdgeSelection,
    ]
  );

  const toggleConnectMode = useCallback(() => {
    setConnectMode((prev) => {
      const next = !prev;
      if (next) {
        setSelectedGuestId(null);
      } else {
        resetEdgeSelection();
      }
      return next;
    });
  }, [resetEdgeSelection]);

  const getNodeLabel = useCallback(
    (node) => {
      const tableId = assignments?.[node.id];
      const flags = [];
      if (node.accessible) flags.push("Accessible");
      if (node.coldSensitive) flags.push("Cold-sensitive");
      const meta = flags.length ? ` • ${flags.join(", ")}` : "";
      const seat = tableId ? `Table ${tableId}` : "Unassigned";
      return `${node.name} (${node.family}) — ${seat}${meta}`;
    },
    [assignments]
  );

  const getLinkColor = useCallback(
    (link) => {
      if (link.type === "feud") {
        const feudState = getFeudState(link, assignments);
        if (feudState === "conflict") return EDGE_COLORS.feudConflict;
        if (feudState === "satisfied") return EDGE_COLORS.feudSatisfied;
        return EDGE_COLORS.feud;
      }
      return EDGE_COLORS[link.type] || EDGE_COLORS.family;
    },
    [assignments]
  );

  const getDynamicLinkWidth = useCallback(
    (link) => {
      const base = getLinkWidth(link);
      if (link.type === "feud") {
        const feudState = getFeudState(link, assignments);
        if (feudState === "conflict") return Math.max(4.5, base * 1.75);
        if (feudState === "satisfied") return Math.max(1, base * 0.65);
      }
      return base;
    },
    [assignments]
  );

  const getLinkLabel = useCallback(
    (link) => {
      const aId = getNodeId(link.source);
      const bId = getNodeId(link.target);
      const a = guestMap.get(aId);
      const b = guestMap.get(bId);
      const aName = a ? a.name : aId;
      const bName = b ? b.name : bId;

      if (link.type === "feud") {
        return getFeudLabel(aName, bName, link.severity);
      }

      return `${aName} ↔ ${bName} (${link.type}, severity ${link.severity})`;
    },
    [guestMap]
  );

  const drawFeudLinkLabel = useCallback(
    (link, ctx, globalScale) => {
      if (link.type !== "feud") return;
      const start = link.source;
      const end = link.target;
      if (!start || !end || start.x == null || end.x == null) return;

      const feudState = getFeudState(link, assignments);
      if (feudState === "satisfied" && globalScale < 1.2) return;

      const a = guestMap.get(start.id);
      const b = guestMap.get(end.id);
      const label = getFeudLabel(
        a ? a.name : start.id,
        b ? b.name : end.id,
        link.severity
      );

      const midX = (start.x + end.x) / 2;
      const midY = (start.y + end.y) / 2;
      const fontSize = Math.max(3.5, Math.min(11, 10 / globalScale));

      ctx.save();
      ctx.font = `${feudState === "conflict" ? "700" : "600"} ${fontSize}px sans-serif`;
      const textWidth = ctx.measureText(label).width;
      const padX = fontSize * 0.45;
      const padY = fontSize * 0.28;

      ctx.fillStyle =
        feudState === "conflict"
          ? "rgba(185, 28, 28, 0.92)"
          : feudState === "satisfied"
          ? "rgba(15, 23, 42, 0.55)"
          : "rgba(127, 29, 29, 0.8)";
      ctx.fillRect(
        midX - textWidth / 2 - padX,
        midY - fontSize / 2 - padY,
        textWidth + padX * 2,
        fontSize + padY * 2
      );

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle =
        feudState === "satisfied" ? "rgba(252, 165, 165, 0.55)" : "#ffffff";
      ctx.fillText(label, midX, midY);
      ctx.restore();
    },
    [assignments, guestMap]
  );

  const drawNode = useCallback(
    (node, ctx, globalScale) => {
      const isSelected =
        node.id === selectedGuestId ||
        node.id === sourceGuestId ||
        node.id === targetGuestId;
      const isHovered = node.id === hoveredNodeId;
      const radius = isSelected ? 5.5 : isHovered ? 4.8 : 3.4;

      ctx.beginPath();
      ctx.arc(node.x, node.y, radius, 0, 2 * Math.PI, false);
      ctx.fillStyle = node.color || "#6366f1";
      ctx.fill();

      if (isSelected) {
        ctx.lineWidth = 2 / globalScale;
        ctx.strokeStyle = "#facc15";
        ctx.stroke();
      } else if (node.accessible) {
        ctx.lineWidth = 1.1 / globalScale;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }

      // Render labels only when zoomed in or focused to keep 400-node pan/zoom smooth
      if (globalScale >= 2.2 || isSelected || isHovered) {
        const fontSize = Math.max(3, 11 / globalScale);
        ctx.font = `${fontSize}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(node.name, node.x, node.y + radius + 1.5);
      }
    },
    [selectedGuestId, sourceGuestId, targetGuestId, hoveredNodeId]
  );

  const selectedGuest = selectedGuestId ? guestMap.get(selectedGuestId) : null;
  const selectedRelationships = useMemo(() => {
    if (!selectedGuestId) return [];
    const rels = [];
    for (const edge of edges) {
      if (edge.a !== selectedGuestId && edge.b !== selectedGuestId) continue;
      const otherId = edge.a === selectedGuestId ? edge.b : edge.a;
      const other = guestMap.get(otherId);
      const feudState =
        edge.type === "feud" ? getFeudState(edge, assignments) : "none";
      rels.push({
        otherId,
        otherName: other ? other.name : otherId,
        otherFamily: other ? other.family : "",
        type: edge.type,
        severity: edge.severity,
        feudState,
        label:
          edge.type === "feud"
            ? getFeudLabel(
                guestMap.get(edge.a)?.name || edge.a,
                guestMap.get(edge.b)?.name || edge.b,
                edge.severity
              )
            : null,
      });
    }
    const order = { feud: 0, friend: 1, family: 2 };
    rels.sort(
      (x, y) =>
        (order[x.type] ?? 3) - (order[y.type] ?? 3) || y.severity - x.severity
    );
    return rels;
  }, [selectedGuestId, edges, guestMap, assignments]);

  const sourceGuest = sourceGuestId ? guestMap.get(sourceGuestId) : null;
  const targetGuest = targetGuestId ? guestMap.get(targetGuestId) : null;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        minHeight: 460,
        backgroundColor: "#0f172a",
        color: "#e2e8f0",
        borderRadius: 10,
        overflow: "hidden",
        border: "1px solid #1e293b",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top Toolbar */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "10px 14px",
          backgroundColor: "#111c33",
          borderBottom: "1px solid #1e293b",
          fontSize: 13,
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14 }}>
          <strong style={{ fontSize: 14, color: "#f8fafc" }}>
            Drama Graph ({guests.length} guests)
          </strong>

          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span
              style={{
                width: 12,
                height: 3,
                backgroundColor: EDGE_COLORS.feud,
                display: "inline-block",
              }}
            />
            Feuds ({edgeCounts.feud})
          </span>

          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span
              style={{
                width: 12,
                height: 3,
                backgroundColor: EDGE_COLORS.friend,
                display: "inline-block",
              }}
            />
            Friends ({edgeCounts.friend})
          </span>

          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              cursor: "pointer",
              userSelect: "none",
            }}
          >
            <input
              type="checkbox"
              checked={showFamilyEdges}
              onChange={(e) => setShowFamilyEdges(e.target.checked)}
            />
            <span
              style={{
                width: 12,
                height: 3,
                backgroundColor: "#94a3b8",
                display: "inline-block",
              }}
            />
            Family ({edgeCounts.family})
          </label>

          {edgeCounts.activeFeudClashes > 0 && (
            <span
              style={{
                padding: "2px 8px",
                borderRadius: 999,
                backgroundColor: "rgba(239, 68, 68, 0.2)",
                color: "#fca5a5",
                fontWeight: 600,
                fontSize: 12,
              }}
            >
              {edgeCounts.activeFeudClashes} same-table feud
              {edgeCounts.activeFeudClashes === 1 ? "" : "s"}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            onClick={handleFitView}
            style={{
              padding: "5px 10px",
              borderRadius: 6,
              border: "1px solid #334155",
              backgroundColor: "#1e293b",
              color: "#e2e8f0",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            Fit View
          </button>

          {typeof onAddEdge === "function" && (
            <button
              type="button"
              onClick={toggleConnectMode}
              style={{
                padding: "5px 10px",
                borderRadius: 6,
                border: "1px solid",
                borderColor: connectMode ? "#eab308" : "#334155",
                backgroundColor: connectMode ? "rgba(234, 179, 8, 0.16)" : "#1e293b",
                color: connectMode ? "#fde047" : "#e2e8f0",
                cursor: "pointer",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {connectMode ? "Cancel Add Edge" : "+ Add Edge"}
            </button>
          )}
        </div>
      </div>

      {/* Connect Mode Prompt Strip */}
      {connectMode && typeof onAddEdge === "function" && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            padding: "6px 14px",
            backgroundColor: "#17233d",
            borderBottom: "1px solid #1e293b",
            fontSize: 12,
          }}
        >
          <span style={{ color: connectNotice ? "#fca5a5" : "#cbd5e1" }}>
            {connectNotice
              ? connectNotice
              : !sourceGuest
              ? "Click the first guest node to connect."
              : !targetGuest
              ? `Selected ${sourceGuest.name} — click a second guest node.`
              : `Connecting ${sourceGuest.name} ↔ ${targetGuest.name}`}
          </span>
          {sourceGuest && (
            <button
              type="button"
              onClick={resetEdgeSelection}
              style={{
                border: "none",
                background: "transparent",
                color: "#94a3b8",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Responsive Canvas Wrapper */}
      <div
        ref={containerRef}
        style={{
          position: "relative",
          flex: 1,
          width: "100%",
          minHeight: 400,
        }}
      >
        <ForceGraph2D
          ref={graphRef}
          width={dimensions.width}
          height={dimensions.height}
          graphData={graphData}
          nodeId="id"
          nodeLabel={getNodeLabel}
          nodeCanvasObject={drawNode}
          nodePointerAreaPaint={(node, color, ctx) => {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(node.x, node.y, 6, 0, 2 * Math.PI, false);
            ctx.fill();
          }}
          linkColor={getLinkColor}
          linkWidth={getDynamicLinkWidth}
          linkLabel={getLinkLabel}
          linkCanvasObjectMode={(link) =>
            link.type === "feud" ? "after" : undefined
          }
          linkCanvasObject={drawFeudLinkLabel}
          linkLineDash={(link) => {
            if (link.type !== "feud") return null;
            return getFeudState(link, assignments) === "conflict" ? null : [4, 3];
          }}
          cooldownTicks={100}
          warmupTicks={40}
          d3AlphaDecay={0.04}
          d3VelocityDecay={0.35}
          enableNodeDrag={!connectMode}
          onNodeHover={(node) => setHoveredNodeId(node ? node.id : null)}
          onNodeClick={handleNodeClick}
          onBackgroundClick={() => {
            if (connectMode) {
              resetEdgeSelection();
            } else {
              setSelectedGuestId(null);
            }
          }}
        />

        {/* Small Add-Edge Popover after clicking two guests */}
        {sourceGuest && targetGuest && typeof onAddEdge === "function" && (
          <form
            role="dialog"
            aria-label="Add relationship popover"
            onSubmit={handleCreateEdge}
            style={{
              position: "absolute",
              left: popoverPos?.left ?? 16,
              top: popoverPos?.top ?? 16,
              width: 268,
              backgroundColor: "rgba(15, 23, 42, 0.98)",
              border: "1px solid #475569",
              borderRadius: 10,
              padding: 12,
              boxShadow: "0 12px 28px rgba(0, 0, 0, 0.55)",
              fontSize: 12,
              zIndex: 20,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 8,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, color: "#f8fafc", fontSize: 13 }}>
                  Add Relationship
                </div>
                <div style={{ color: "#94a3b8", marginTop: 2 }}>
                  {sourceGuest.name} ↔ {targetGuest.name}
                </div>
              </div>
              <button
                type="button"
                aria-label="Cancel add relationship"
                onClick={resetEdgeSelection}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#94a3b8",
                  cursor: "pointer",
                  fontSize: 16,
                  lineHeight: 1,
                  padding: 2,
                }}
              >
                ×
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
              {["feud", "friend", "family"].map((typeOpt) => {
                const active = newEdgeType === typeOpt;
                const accent =
                  typeOpt === "feud"
                    ? "#ef4444"
                    : typeOpt === "friend"
                    ? "#22c55e"
                    : "#94a3b8";
                return (
                  <button
                    key={typeOpt}
                    type="button"
                    onClick={() => setNewEdgeType(typeOpt)}
                    style={{
                      padding: "5px 6px",
                      borderRadius: 6,
                      border: "1px solid",
                      borderColor: active ? accent : "#334155",
                      backgroundColor: active ? "rgba(255, 255, 255, 0.08)" : "#1e293b",
                      color: active ? "#f8fafc" : "#94a3b8",
                      fontWeight: active ? 700 : 500,
                      textTransform: "capitalize",
                      cursor: "pointer",
                      fontSize: 12,
                    }}
                  >
                    {typeOpt}
                  </button>
                );
              })}
            </div>

            <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ display: "flex", justifyContent: "space-between", color: "#cbd5e1" }}>
                <span>Severity</span>
                <strong>{newEdgeSeverity} / 10</strong>
              </span>
              <input
                type="range"
                min={1}
                max={10}
                value={newEdgeSeverity}
                onChange={(e) => setNewEdgeSeverity(Number(e.target.value))}
              />
            </label>

            {duplicateConflict && (
              <div
                style={{
                  padding: "6px 8px",
                  borderRadius: 6,
                  backgroundColor: "rgba(239, 68, 68, 0.16)",
                  border: "1px solid rgba(239, 68, 68, 0.45)",
                  color: "#fca5a5",
                  fontSize: 11,
                }}
              >
                {duplicateConflict}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={resetEdgeSelection}
                style={{
                  padding: "5px 10px",
                  borderRadius: 6,
                  border: "1px solid #334155",
                  backgroundColor: "#1e293b",
                  color: "#cbd5e1",
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(duplicateConflict)}
                style={{
                  padding: "5px 12px",
                  borderRadius: 6,
                  border: "none",
                  backgroundColor: duplicateConflict ? "#334155" : "#2563eb",
                  color: "#ffffff",
                  cursor: duplicateConflict ? "not-allowed" : "pointer",
                  fontWeight: 600,
                  fontSize: 12,
                }}
              >
                Add Edge
              </button>
            </div>
          </form>
        )}

        {/* Selected Guest Card */}
        {selectedGuest && !connectMode && (
          <div
            role="dialog"
            aria-label={`Guest details for ${selectedGuest.name}`}
            style={{
              position: "absolute",
              top: 12,
              right: 12,
              width: 300,
              maxHeight: "calc(100% - 24px)",
              overflowY: "auto",
              backgroundColor: "rgba(15, 23, 42, 0.96)",
              border: "1px solid #334155",
              borderRadius: 10,
              padding: 12,
              boxShadow: "0 10px 25px rgba(0, 0, 0, 0.45)",
              fontSize: 12,
              zIndex: 10,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: 8,
                marginBottom: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#f8fafc" }}>
                  {selectedGuest.name}
                </div>
                <div style={{ color: "#94a3b8", marginTop: 2 }}>
                  Family: {selectedGuest.family} •{" "}
                  {assignments?.[selectedGuest.id]
                    ? `Table ${assignments[selectedGuest.id]}`
                    : "Unassigned"}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close guest card"
                onClick={() => setSelectedGuestId(null)}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#94a3b8",
                  cursor: "pointer",
                  fontSize: 16,
                  lineHeight: 1,
                  padding: 2,
                }}
              >
                ×
              </button>
            </div>

            {(selectedGuest.accessible || selectedGuest.coldSensitive) && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                {selectedGuest.accessible && (
                  <span
                    style={{
                      padding: "2px 7px",
                      borderRadius: 999,
                      backgroundColor: "rgba(56, 189, 248, 0.16)",
                      color: "#7dd3fc",
                      fontSize: 11,
                    }}
                  >
                    Accessible
                  </span>
                )}
                {selectedGuest.coldSensitive && (
                  <span
                    style={{
                      padding: "2px 7px",
                      borderRadius: 999,
                      backgroundColor: "rgba(251, 146, 60, 0.18)",
                      color: "#fdba74",
                      fontSize: 11,
                    }}
                  >
                    Cold-sensitive
                  </span>
                )}
              </div>
            )}

            {typeof onAddEdge === "function" && (
              <button
                type="button"
                onClick={() => {
                  setConnectMode(true);
                  setSourceGuestId(selectedGuest.id);
                  setTargetGuestId(null);
                  setPopoverPos(null);
                  setConnectNotice("");
                  setSelectedGuestId(null);
                }}
                style={{
                  width: "100%",
                  marginBottom: 10,
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: "1px solid #334155",
                  backgroundColor: "#1e293b",
                  color: "#f8fafc",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                + Connect to another guest
              </button>
            )}

            <div style={{ fontWeight: 600, color: "#cbd5e1", marginBottom: 6 }}>
              Relationships ({selectedRelationships.length})
            </div>

            {selectedRelationships.length === 0 ? (
              <div style={{ color: "#64748b" }}>No recorded relationships.</div>
            ) : (
              <ul
                style={{
                  listStyle: "none",
                  margin: 0,
                  padding: 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                {selectedRelationships.map((rel) => {
                  const isConflict = rel.feudState === "conflict";
                  const isSatisfied = rel.feudState === "satisfied";
                  return (
                    <li
                      key={`${rel.type}-${rel.otherId}`}
                      style={{
                        padding: "6px 8px",
                        borderRadius: 6,
                        backgroundColor: isConflict
                          ? "rgba(239, 68, 68, 0.18)"
                          : "#1e293b",
                        border: "1px solid",
                        borderColor: isConflict
                          ? "#ef4444"
                          : "#334155",
                        opacity: isSatisfied ? 0.6 : 1,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <span style={{ fontWeight: 600, color: "#f1f5f9" }}>
                          {rel.otherName}
                        </span>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            color:
                              rel.type === "feud"
                                ? "#f87171"
                                : rel.type === "friend"
                                ? "#4ade80"
                                : "#94a3b8",
                            textTransform: "capitalize",
                          }}
                        >
                          {rel.type} · {rel.severity}
                        </span>
                      </div>
                      {rel.type === "feud" && (
                        <div
                          style={{
                            marginTop: 3,
                            fontSize: 11,
                            color: isConflict ? "#fca5a5" : "#94a3b8",
                          }}
                        >
                          {rel.label}
                          {isConflict
                            ? " (same table!)"
                            : isSatisfied
                            ? " (separated)"
                            : ""}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
