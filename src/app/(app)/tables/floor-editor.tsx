"use client";

import { useRef, useState } from "react";
import { tableSpot } from "@/lib/floor";

type T = { id: string; name: string; seats: number; shape: string; pos_x: number | string | null; pos_y: number | string | null };

// Drag tables (or focus one and use the arrow keys) to where they stand in the room. Saved when you let go.
export function FloorEditor({ tables, move, hint }: { tables: T[]; move: (id: string, x: number, y: number) => Promise<void>; hint: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [spots, setSpots] = useState(() => Object.fromEntries(tables.map((t, i) => [t.id, tableSpot(t, i)])));
  const [dragging, setDragging] = useState<string | null>(null);
  const clamp = (v: number) => Math.round(Math.min(88, Math.max(0, v)) * 100) / 100;

  const place = (id: string, clientX: number, clientY: number) => {
    const r = box.current!.getBoundingClientRect();
    setSpots((s) => ({ ...s, [id]: { x: clamp(((clientX - r.left) / r.width) * 100 - 6), y: clamp(((clientY - r.top) / r.height) * 100 - 8) } }));
  };
  const save = (id: string) => move(id, spots[id].x, spots[id].y);

  return (
    <div>
      <p className="mb-2 text-sm text-slate-500">{hint}</p>
      <div ref={box} data-testid="floor-editor" className="relative aspect-[16/10] w-full touch-none select-none rounded-xl bg-slate-100 ring-1 ring-slate-300"
        onPointerMove={(e) => dragging && place(dragging, e.clientX, e.clientY)}
        onPointerUp={() => { if (dragging) { save(dragging); setDragging(null); } }}>
        {tables.map((t) => (
          <button key={t.id} type="button" aria-label={`${t.name}, ${t.seats}`}
            className={`absolute flex aspect-square w-[12%] cursor-grab flex-col items-center justify-center bg-white font-semibold shadow ring-2 ring-slate-400 focus:ring-sky-600 ${t.shape === "round" ? "rounded-full" : "rounded-lg"} ${dragging === t.id ? "cursor-grabbing ring-sky-600" : ""}`}
            style={{ left: `${spots[t.id].x}%`, top: `${spots[t.id].y}%` }}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(t.id); }}
            onPointerMove={(e) => dragging === t.id && place(t.id, e.clientX, e.clientY)}
            onPointerUp={() => { save(t.id); setDragging(null); }}
            onKeyDown={(e) => {
              const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
              if (!d) return;
              e.preventDefault();
              const next = { x: clamp(spots[t.id].x + d[0]), y: clamp(spots[t.id].y + d[1]) };
              setSpots((s) => ({ ...s, [t.id]: next }));
              move(t.id, next.x, next.y);
            }}>
            {t.name}<span className="text-xs font-normal text-slate-500">{t.seats}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
