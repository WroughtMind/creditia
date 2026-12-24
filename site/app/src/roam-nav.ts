export interface RoamColumnSpan {
  col: number;
  top: number;
  bottom: number;
}

export interface RoamNavInput {
  x: number;
  y: number;
  vw: number;
  vh: number;
  originX: number;
  originY: number;
  pitch: number;
  colWidth: number;
  columns: RoamColumnSpan[];
}

export interface RoamWorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface RoamBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RoamNavSnapshot {
  bounds: RoamWorldBounds;
  viewport: RoamBox;
  origin: { left: number; top: number };
  columns: (RoamBox & { col: number })[];
  dx: number;
  dy: number;
  colRange: [number, number] | null;
}

/** 计算漫游小地图的世界边界与归一化坐标（百分比 0–100）。 */
export function roamNavSnapshot(input: RoamNavInput): RoamNavSnapshot {
  const { x, y, vw, vh, originX, originY, pitch, colWidth, columns } = input;
  let minX = Math.min(originX, x);
  let maxX = Math.max(originX + vw, x + vw);
  let minY = Math.min(originY, y);
  let maxY = Math.max(originY + vh, y + vh);

  let minCol = Infinity;
  let maxCol = -Infinity;
  for (const c of columns) {
    const cx0 = c.col * pitch;
    const cx1 = cx0 + colWidth;
    if (cx0 < minX) minX = cx0;
    if (cx1 > maxX) maxX = cx1;
    if (c.top < minY) minY = c.top;
    if (c.bottom > maxY) maxY = c.bottom;
    if (c.col < minCol) minCol = c.col;
    if (c.col > maxCol) maxCol = c.col;
  }

  const minSpanX = Math.max(pitch * 4, vw * 2.4);
  const minSpanY = Math.max(vh * 2.8, 2200);
  const padX = Math.max(pitch * 0.6, (minSpanX - (maxX - minX)) / 2);
  const padY = Math.max(vh * 0.35, (minSpanY - (maxY - minY)) / 2);
  minX -= padX;
  maxX += padX;
  minY -= padY;
  maxY += padY;

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const pctX = (wx: number) => ((wx - minX) / spanX) * 100;
  const pctY = (wy: number) => ((wy - minY) / spanY) * 100;

  return {
    bounds: { minX, maxX, minY, maxY },
    viewport: {
      left: pctX(x),
      top: pctY(y),
      width: Math.max(6, (vw / spanX) * 100),
      height: Math.max(6, (vh / spanY) * 100),
    },
    origin: {
      left: pctX(originX + vw / 2),
      top: pctY(originY + vh / 2),
    },
    columns: columns.map((c) => ({
      col: c.col,
      left: pctX(c.col * pitch),
      top: pctY(c.top),
      width: Math.max(1.5, (colWidth / spanX) * 100),
      height: Math.max(3, ((c.bottom - c.top) / spanY) * 100),
    })),
    dx: Math.round((x - originX) / Math.max(1, pitch)),
    dy: Math.round((y - originY) / Math.max(1, vh)),
    colRange: Number.isFinite(minCol) ? [minCol, maxCol] : null,
  };
}

/** 将小地图上的归一化点击位置 [0..1, 0..1] 转换为视口左上角目标坐标。 */
export function mapPointToWorld(
  nx: number,
  ny: number,
  bounds: RoamWorldBounds,
  vw: number,
  vh: number,
): [number, number] {
  const cx = Math.max(0, Math.min(1, nx));
  const cy = Math.max(0, Math.min(1, ny));
  const worldX = bounds.minX + cx * (bounds.maxX - bounds.minX);
  const worldY = bounds.minY + cy * (bounds.maxY - bounds.minY);
  return [worldX - vw / 2, worldY - vh / 2];
}

/** 计算漫游画布中指定作品（位于第 pieceIndex 栏第 0 行）的居中滑行目标坐标。 */
export function pieceJumpTarget(
  pieceIndex: number,
  pitch: number,
  colWidth: number,
  colOffsetY: number,
  vw: number,
): [number, number] {
  const tx = Math.round(pieceIndex * pitch + colWidth / 2 - vw / 2);
  const ty = Math.round(colOffsetY - 96);
  return [tx, ty];
}
