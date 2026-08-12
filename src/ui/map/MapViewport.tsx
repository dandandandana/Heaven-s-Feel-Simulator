import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { districtId, nodeId } from "../../core/base";
import type { DistrictId, NodeId } from "../../core/base";
import {
  ALL_NODES,
  FUYUKI_DISTRICTS,
  MAP_CANVAS,
  NODE_BY_ID,
  RIVER_PATH,
} from "../../data/map/fuyuki";
import { mapNameKey } from "./mapNameKey";
import "./mapPalette.css";

// T12 — MapViewport. Presentational only: all game data arrives via props,
// nothing here reads GameState/FactionState directly (that's the
// integration task's job — see frontend.md §1 "지도는 뷰포트로 해결" and
// plan §7).

export type MapSegment = "day" | "night";

export interface MapEnemyMarker {
  factionId: number;
  node: NodeId;
  /** true = last-known position only (고스트), false = confirmed live position. */
  ghost: boolean;
}

export interface MapViewportProps {
  segment: MapSegment;
  playerServantNode: NodeId;
  playerMasterNode: NodeId;
  enemyMarkers: MapEnemyMarker[];
  /** When provided, only these nodes are tappable and get a persistent pulse (movement-target UX). */
  selectableNodes?: NodeId[];
  onNodeSelect?: (node: NodeId) => void;
  onDistrictSelect?: (id: DistrictId) => void;
  className?: string;
}

const { width: CANVAS_W, height: CANVAS_H } = MAP_CANVAS;
const MIN_SCALE = 1; // "fit"
const MAX_SCALE = 5; // fit × 5
const NODE_LABEL_ZOOM = 2.2;
const TAP_MOVE_THRESHOLD_PX = 8;
const TAP_MAX_DURATION_MS = 600;
const DOUBLE_TAP_WINDOW_MS = 350;
const FIT_ANIM_MS = 420;

interface Transform {
  tx: number;
  ty: number;
  scale: number;
}

const IDENTITY: Transform = { tx: 0, ty: 0, scale: 1 };

function clampTransform(t: Transform): Transform {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, t.scale));
  const minTx = CANVAS_W * (1 - scale);
  const minTy = CANVAS_H * (1 - scale);
  return {
    scale,
    tx: Math.min(0, Math.max(minTx, t.tx)),
    ty: Math.min(0, Math.max(minTy, t.ty)),
  };
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function diamondPath(cx: number, cy: number, r: number): string {
  return `M ${cx} ${cy - r} L ${cx + r} ${cy} L ${cx} ${cy + r} L ${cx - r} ${cy} Z`;
}

type GestureMode = "none" | "pan" | "pinch";

interface GestureState {
  mode: GestureMode;
  downClient: { x: number; y: number } | null;
  downTarget: Element | null;
  downTime: number;
  moved: number;
  lastSvgPoint: { x: number; y: number } | null;
  lastPinchDist: number | null;
}

export default function MapViewport({
  segment,
  playerServantNode,
  playerMasterNode,
  enemyMarkers,
  selectableNodes,
  onNodeSelect,
  onDistrictSelect,
  className,
}: MapViewportProps) {
  const { t } = useTranslation("trpg");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [transform, setTransform] = useState<Transform>(IDENTITY);
  const [selectedDistrict, setSelectedDistrict] = useState<DistrictId | null>(null);
  const [tappedNode, setTappedNode] = useState<NodeId | null>(null);

  const transformRef = useRef<Transform>(IDENTITY);
  useEffect(() => {
    transformRef.current = transform;
  }, [transform]);

  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gesture = useRef<GestureState>({
    mode: "none",
    downClient: null,
    downTarget: null,
    downTime: 0,
    moved: 0,
    lastSvgPoint: null,
    lastPinchDist: null,
  });
  const lastTap = useRef<{ time: number; background: boolean } | null>(null);
  const animFrame = useRef<number | null>(null);
  const tapClearTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (animFrame.current !== null) cancelAnimationFrame(animFrame.current);
      if (tapClearTimer.current !== null) window.clearTimeout(tapClearTimer.current);
    },
    [],
  );

  const selectableSet = useMemo(
    () => (selectableNodes ? new Set(selectableNodes.map((n) => String(n))) : null),
    [selectableNodes],
  );

  function getSvgPoint(clientX: number, clientY: number): { x: number; y: number } {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }

  function animateTo(target: Transform, duration = FIT_ANIM_MS): void {
    if (animFrame.current !== null) cancelAnimationFrame(animFrame.current);
    const start = transformRef.current;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      const next: Transform = {
        tx: start.tx + (target.tx - start.tx) * eased,
        ty: start.ty + (target.ty - start.ty) * eased,
        scale: start.scale + (target.scale - start.scale) * eased,
      };
      transformRef.current = next;
      setTransform(next);
      if (k < 1) {
        animFrame.current = requestAnimationFrame(step);
      } else {
        animFrame.current = null;
      }
    };
    animFrame.current = requestAnimationFrame(step);
  }

  // Wheel zoom needs a non-passive listener to preventDefault (stop page
  // scroll while zooming). React's synthetic onWheel is passive by default.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = getSvgPoint(e.clientX, e.clientY);
      const factor = Math.exp(-e.deltaY * 0.0015);
      setTransform((prev) => {
        const targetScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, prev.scale * factor));
        const k = targetScale / prev.scale;
        const tx = p.x - k * (p.x - prev.tx);
        const ty = p.y - k * (p.y - prev.ty);
        return clampTransform({ scale: targetScale, tx, ty });
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleTap(target: Element | null): void {
    const now = performance.now();
    if (!target) return;

    const nodeEl = target.closest("[data-node-id]");
    if (nodeEl) {
      const raw = nodeEl.getAttribute("data-node-id");
      if (raw) {
        const id = nodeId(raw);
        if (!selectableSet || selectableSet.has(raw)) {
          setTappedNode(id);
          if (tapClearTimer.current !== null) window.clearTimeout(tapClearTimer.current);
          tapClearTimer.current = window.setTimeout(() => {
            setTappedNode((prev) => (prev === id ? null : prev));
          }, 650);
          onNodeSelect?.(id);
        }
      }
      lastTap.current = { time: now, background: false };
      return;
    }

    const districtEl = target.closest("[data-district-id]");
    if (districtEl) {
      const raw = districtEl.getAttribute("data-district-id");
      if (raw) {
        const id = districtId(raw);
        setSelectedDistrict(id);
        onDistrictSelect?.(id);
      }
      lastTap.current = { time: now, background: false };
      return;
    }

    // Background tap — double tap (touch) fits to viewport.
    const prev = lastTap.current;
    if (prev && prev.background && now - prev.time < DOUBLE_TAP_WINDOW_MS) {
      animateTo(IDENTITY);
      lastTap.current = null;
    } else {
      lastTap.current = { time: now, background: true };
    }
  }

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>): void {
    svgRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 1) {
      gesture.current.mode = "pan";
      gesture.current.downClient = { x: e.clientX, y: e.clientY };
      gesture.current.downTarget = e.target as Element;
      gesture.current.downTime = performance.now();
      gesture.current.moved = 0;
      gesture.current.lastSvgPoint = getSvgPoint(e.clientX, e.clientY);
    } else if (pointers.current.size === 2) {
      gesture.current.mode = "pinch";
      const pts = Array.from(pointers.current.values());
      gesture.current.lastPinchDist = dist(pts[0], pts[1]);
      gesture.current.lastSvgPoint = null;
    }
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>): void {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (gesture.current.mode === "pan" && pointers.current.size === 1) {
      const p = getSvgPoint(e.clientX, e.clientY);
      const last = gesture.current.lastSvgPoint;
      if (last) {
        const dx = p.x - last.x;
        const dy = p.y - last.y;
        setTransform((prev) => clampTransform({ ...prev, tx: prev.tx + dx, ty: prev.ty + dy }));
      }
      gesture.current.lastSvgPoint = p;
      if (gesture.current.downClient) {
        gesture.current.moved = dist(gesture.current.downClient, { x: e.clientX, y: e.clientY });
      }
    } else if (gesture.current.mode === "pinch" && pointers.current.size === 2) {
      const pts = Array.from(pointers.current.values());
      const d = dist(pts[0], pts[1]);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const svgMid = getSvgPoint(mid.x, mid.y);
      const prevDist = gesture.current.lastPinchDist;
      if (prevDist && prevDist > 0) {
        const factor = d / prevDist;
        setTransform((prev) => {
          const targetScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, prev.scale * factor));
          const k = targetScale / prev.scale;
          const tx = svgMid.x - k * (svgMid.x - prev.tx);
          const ty = svgMid.y - k * (svgMid.y - prev.ty);
          return clampTransform({ scale: targetScale, tx, ty });
        });
      }
      gesture.current.lastPinchDist = d;
    }
  }

  function handlePointerUp(e: React.PointerEvent<SVGSVGElement>): void {
    pointers.current.delete(e.pointerId);
    try {
      svgRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // pointer may already be released by the browser — safe to ignore.
    }

    if (pointers.current.size === 0) {
      const wasPan = gesture.current.mode === "pan";
      const moved = gesture.current.moved;
      const duration = performance.now() - gesture.current.downTime;
      const downTarget = gesture.current.downTarget;
      gesture.current.mode = "none";
      gesture.current.lastPinchDist = null;
      gesture.current.lastSvgPoint = null;

      if (wasPan && moved < TAP_MOVE_THRESHOLD_PX && duration < TAP_MAX_DURATION_MS) {
        handleTap(downTarget);
      }
    } else if (pointers.current.size === 1) {
      // Pinch collapsing back to a single finger — resume panning from here.
      gesture.current.mode = "pan";
      const remaining = Array.from(pointers.current.values())[0];
      gesture.current.lastSvgPoint = getSvgPoint(remaining.x, remaining.y);
    }
  }

  function handleDoubleClick(e: React.MouseEvent<SVGSVGElement>): void {
    const target = e.target as Element;
    if (target.closest("[data-node-id]") || target.closest("[data-district-id]")) return;
    animateTo(IDENTITY);
  }

  const showNodeLabels = transform.scale >= NODE_LABEL_ZOOM;
  const rootClass = [
    "map-viewport-root",
    segment === "day" ? "map-day" : "map-night",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const servantPos = NODE_BY_ID.get(playerServantNode);
  const masterPos = NODE_BY_ID.get(playerMasterNode);
  const showMasterMarker = Boolean(masterPos) && playerMasterNode !== playerServantNode;

  return (
    <div className={rootClass}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
        preserveAspectRatio="xMidYMid meet"
        className="map-viewport-svg"
        role="img"
        aria-label={t("map.title")}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
      >
        <g transform={`translate(${transform.tx} ${transform.ty}) scale(${transform.scale})`}>
          <path d={RIVER_PATH} className="map-river" />

          {FUYUKI_DISTRICTS.map((d) => (
            <path
              key={String(d.id)}
              d={d.svgPath}
              data-district-id={String(d.id)}
              className={[
                "map-district",
                `map-district--${d.side}`,
                selectedDistrict === d.id ? "map-district--selected" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            />
          ))}

          {FUYUKI_DISTRICTS.map((d) => {
            const cx = d.nodes.reduce((sum, n) => sum + n.x, 0) / d.nodes.length;
            const cy = d.nodes.reduce((sum, n) => sum + n.y, 0) / d.nodes.length;
            return (
              <text
                key={`label-${String(d.id)}`}
                x={cx}
                y={cy}
                textAnchor="middle"
                className="map-district-label"
              >
                {t(mapNameKey(d.nameKey))}
              </text>
            );
          })}

          {ALL_NODES.map((n) => {
            const idStr = String(n.id);
            const tappable = !selectableSet || selectableSet.has(idStr);
            const pulsing = Boolean(selectableSet && selectableSet.has(idStr));
            const isTapped = tappedNode === n.id;
            const radius = n.kind === "landmark" ? 7 : n.kind === "slot" ? 6 : 4.5;
            return (
              <g
                key={idStr}
                data-node-id={idStr}
                className={[
                  "map-node",
                  `map-node--${n.kind}`,
                  tappable ? "map-node--tappable" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {n.leyline !== undefined && (
                  <circle cx={n.x} cy={n.y} r={16} className="map-node-leyline-ring" />
                )}
                <circle cx={n.x} cy={n.y} r={radius} className="map-node-dot" />
                {n.kind !== "slot" && (
                  <circle cx={n.x} cy={n.y} r={2} className="map-node-light" />
                )}
                {pulsing && <circle cx={n.x} cy={n.y} r={10} className="map-node-pulse-ring" />}
                {isTapped && <circle cx={n.x} cy={n.y} r={12} className="map-node-tap-ring" />}
                {showNodeLabels && (
                  <text x={n.x} y={n.y - 12} textAnchor="middle" className="map-node-label">
                    {t(mapNameKey(n.nameKey))}
                  </text>
                )}
              </g>
            );
          })}

          {servantPos && (
            <path
              d={diamondPath(servantPos.x, servantPos.y, 11)}
              className="map-marker-player-servant"
            />
          )}
          {showMasterMarker && masterPos && (
            <circle cx={masterPos.x} cy={masterPos.y} r={5.5} className="map-marker-player-master" />
          )}

          {enemyMarkers.map((m) => {
            const pos = NODE_BY_ID.get(m.node);
            if (!pos) return null;
            return (
              <g
                key={`enemy-${m.factionId}`}
                className={
                  m.ghost
                    ? "map-marker-enemy map-marker-enemy--ghost"
                    : "map-marker-enemy map-marker-enemy--solid"
                }
              >
                <path d={diamondPath(pos.x, pos.y, 9.5)} className="map-marker-enemy-shape" />
                {m.ghost && (
                  <text x={pos.x} y={pos.y + 3.5} textAnchor="middle" className="map-marker-enemy-ghost-mark">
                    ?
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
