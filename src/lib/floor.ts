// Where a table is drawn on its area's plan, in percent. Tables not placed yet are lined up in a grid.
export function tableSpot(t: { pos_x: number | string | null; pos_y: number | string | null }, index: number) {
  if (t.pos_x !== null && t.pos_y !== null) return { x: Number(t.pos_x), y: Number(t.pos_y) };
  return { x: 3 + (index % 6) * 16, y: 4 + Math.floor(index / 6) * 24 };
}
