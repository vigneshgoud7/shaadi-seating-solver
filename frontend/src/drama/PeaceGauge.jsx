import React, { useEffect, useId, useMemo, useState } from "react";

const TOOLTIP_TEXT = "Peace Score = 100 x (1 - penalty / max penalty)";

function clampScore(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, value));
}

function formatNumber(value) {
  if (value === null) return "—";
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatDelta(current, prev) {
  if (current === null || prev === null) return null;
  const raw = current - prev;
  const rounded = Math.round(raw * 10) / 10;
  if (Object.is(rounded, -0) || rounded === 0) return "0";
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return rounded > 0 ? `+${text}` : text;
}

function getScoreColor(score) {
  if (score === null) return "#94a3b8";
  const t = score / 100;
  // Interpolate Red (#ef4444) -> Amber (#f59e0b) -> Green (#22c55e)
  let r;
  let g;
  let b;
  if (t <= 0.5) {
    const k = t * 2;
    r = Math.round(239 + (245 - 239) * k);
    g = Math.round(68 + (158 - 68) * k);
    b = Math.round(68 + (11 - 68) * k);
  } else {
    const k = (t - 0.5) * 2;
    r = Math.round(245 + (34 - 245) * k);
    g = Math.round(158 + (197 - 158) * k);
    b = Math.round(11 + (94 - 11) * k);
  }
  return `rgb(${r}, ${g}, ${b})`;
}

function polarPoint(cx, cy, radius, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

export default function PeaceGauge({ score, previous }) {
  const uid = useId().replace(/:/g, "");
  const gradientId = `peace-arc-grad-${uid}`;
  const tooltipId = `peace-tooltip-${uid}`;

  const currentScore = clampScore(
    typeof score === "string" && score.trim() !== "" ? Number(score) : score
  );
  const previousScore = clampScore(
    typeof previous === "string" && previous.trim() !== ""
      ? Number(previous)
      : previous
  );

  // Start needle at previousScore if provided so initial mount sweeps smoothly to currentScore
  const [displayedScore, setDisplayedScore] = useState(() =>
    previousScore !== null ? previousScore : currentScore ?? 0
  );
  const [showTooltip, setShowTooltip] = useState(false);

  useEffect(() => {
    const target = currentScore ?? 0;
    let innerRaf = 0;
    const outerRaf = requestAnimationFrame(() => {
      innerRaf = requestAnimationFrame(() => {
        setDisplayedScore(target);
      });
    });
    return () => {
      cancelAnimationFrame(outerRaf);
      cancelAnimationFrame(innerRaf);
    };
  }, [currentScore]);

  const cx = 120;
  const cy = 112;
  const radius = 84;
  const arcPath = `M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`;

  // Needle points straight up at 0 deg; -90 deg = score 0 (left), +90 deg = score 100 (right)
  const needleAngleDeg = -90 + (displayedScore / 100) * 180;
  const activeColor = getScoreColor(currentScore);
  const deltaText = useMemo(
    () => formatDelta(currentScore, previousScore),
    [currentScore, previousScore]
  );

  const deltaColor =
    deltaText === null
      ? "#94a3b8"
      : deltaText.startsWith("+")
      ? "#4ade80"
      : deltaText.startsWith("-")
      ? "#f87171"
      : "#cbd5e1";

  const ticks = [0, 25, 50, 75, 100];

  return (
    <div
      style={{
        position: "relative",
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "14px 18px 12px",
        borderRadius: 12,
        backgroundColor: "#0f172a",
        border: "1px solid #1e293b",
        color: "#f8fafc",
        fontFamily: "system-ui, -apple-system, sans-serif",
        minWidth: 256,
        userSelect: "none",
      }}
    >
      {/* Header with Formula Tooltip */}
      <div
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 4,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 600, color: "#cbd5e1" }}>
          Peace Score
        </span>

        <button
          type="button"
          title={TOOLTIP_TEXT}
          aria-label={TOOLTIP_TEXT}
          aria-describedby={showTooltip ? tooltipId : undefined}
          onMouseEnter={() => setShowTooltip(true)}
          onMouseLeave={() => setShowTooltip(false)}
          onFocus={() => setShowTooltip(true)}
          onBlur={() => setShowTooltip(false)}
          style={{
            width: 20,
            height: 20,
            borderRadius: "50%",
            border: "1px solid #334155",
            backgroundColor: "#1e293b",
            color: "#94a3b8",
            fontSize: 11,
            fontWeight: 700,
            cursor: "help",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 0,
          }}
        >
          ?
        </button>
      </div>

      {showTooltip && (
        <div
          id={tooltipId}
          role="tooltip"
          style={{
            position: "absolute",
            top: 40,
            right: 12,
            maxWidth: 230,
            padding: "7px 10px",
            borderRadius: 8,
            backgroundColor: "#1e293b",
            border: "1px solid #475569",
            color: "#f8fafc",
            fontSize: 11,
            lineHeight: 1.4,
            boxShadow: "0 8px 20px rgba(0, 0, 0, 0.45)",
            zIndex: 20,
            pointerEvents: "none",
          }}
        >
          {TOOLTIP_TEXT}
        </div>
      )}

      {/* Semi-circle SVG Gauge */}
      <svg
        width="240"
        height="136"
        viewBox="0 0 240 136"
        role="img"
        aria-label={
          currentScore !== null
            ? `Peace Score ${formatNumber(currentScore)} out of 100`
            : "Peace Score unavailable"
        }
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ef4444" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#22c55e" />
          </linearGradient>
        </defs>

        {/* Subtle Track Backdrop */}
        <path
          d={arcPath}
          fill="none"
          stroke="#1e293b"
          strokeWidth="18"
          strokeLinecap="round"
        />

        {/* Red -> Green Spectrum Arc */}
        <path
          d={arcPath}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth="14"
          strokeLinecap="round"
        />

        {/* Scale Ticks (0 to 100) */}
        {ticks.map((tick) => {
          const angle = -180 + (tick / 100) * 180;
          const inner = polarPoint(cx, cy, radius - 13, angle);
          const outer = polarPoint(cx, cy, radius - 7, angle);
          const labelPt = polarPoint(cx, cy, radius - 24, angle);
          return (
            <g key={tick}>
              <line
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke="#64748b"
                strokeWidth="1.5"
              />
              <text
                x={labelPt.x}
                y={labelPt.y + 3}
                textAnchor="middle"
                fontSize="9"
                fill="#94a3b8"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* Animated Needle */}
        <g
          style={{
            transform: `rotate(${needleAngleDeg}deg)`,
            transformOrigin: `${cx}px ${cy}px`,
            transition: "transform 650ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          <polygon
            points={`${cx - 3.5},${cy} ${cx},${cy - 68} ${cx + 3.5},${cy}`}
            fill={activeColor}
          />
        </g>

        {/* Pivot Cap */}
        <circle cx={cx} cy={cy} r="7" fill="#f8fafc" />
        <circle cx={cx} cy={cy} r="3.5" fill={activeColor} />
      </svg>

      {/* Score Readout + Delta */}
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 8,
          marginTop: -4,
        }}
      >
        <span
          style={{
            fontSize: 28,
            fontWeight: 700,
            lineHeight: 1,
            color: activeColor,
            transition: "color 400ms ease",
          }}
        >
          {formatNumber(currentScore)}
        </span>

        {deltaText !== null && (
          <span
            style={{
              padding: "2px 7px",
              borderRadius: 999,
              backgroundColor: "rgba(30, 41, 59, 0.9)",
              border: "1px solid #334155",
              color: deltaColor,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {deltaText}
          </span>
        )}
      </div>
    </div>
  );
}
