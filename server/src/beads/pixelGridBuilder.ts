export class PixelGrid {
  readonly width: number;
  readonly height: number;
  private readonly cells: string[][];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.cells = Array.from({ length: height }, () => Array.from({ length: width }, () => '.'));
  }

  set(x: number, y: number, ch: string): this {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix >= 0 && ix < this.width && iy >= 0 && iy < this.height) {
      this.cells[iy][ix] = ch;
    }
    return this;
  }

  get(x: number, y: number): string {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) {
      return '.';
    }
    return this.cells[iy][ix];
  }

  fillRect(x: number, y: number, w: number, h: number, ch: string): this {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let iy = y0; iy < y1; iy += 1) {
      for (let ix = x0; ix < x1; ix += 1) {
        this.cells[iy][ix] = ch;
      }
    }
    return this;
  }

  fillRoundedRect(x: number, y: number, w: number, h: number, r: number, ch: string): this {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.ceil(x + w) - 1;
    const y1 = Math.ceil(y + h) - 1;
    const radius = Math.max(0, r);
    for (let iy = y0; iy <= y1; iy += 1) {
      for (let ix = x0; ix <= x1; ix += 1) {
        const cx = ix < x0 + radius ? x0 + radius : ix > x1 - radius ? x1 - radius : ix;
        const cy = iy < y0 + radius ? y0 + radius : iy > y1 - radius ? y1 - radius : iy;
        const dx = ix - cx;
        const dy = iy - cy;
        if (dx * dx + dy * dy <= radius * radius + 0.35) {
          this.set(ix, iy, ch);
        }
      }
    }
    return this;
  }

  fillCircle(cx: number, cy: number, r: number, ch: string): this {
    return this.fillEllipse(cx, cy, r, r, ch);
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, ch: string): this {
    if (rx <= 0 || ry <= 0) return this;
    const x0 = Math.max(0, Math.floor(cx - rx - 1));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + rx + 1));
    const y0 = Math.max(0, Math.floor(cy - ry - 1));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + ry + 1));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.04) {
          this.cells[y][x] = ch;
        }
      }
    }
    return this;
  }

  fillRing(cx: number, cy: number, rOuter: number, rInner: number, ch: string): this {
    const x0 = Math.max(0, Math.floor(cx - rOuter - 1));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + rOuter + 1));
    const y0 = Math.max(0, Math.floor(cy - rOuter - 1));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + rOuter + 1));
    const o2 = rOuter * rOuter;
    const i2 = rInner * rInner;
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d2 <= o2 && d2 >= i2) {
          this.cells[y][x] = ch;
        }
      }
    }
    return this;
  }

  fillTriangle(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
    ch: string,
  ): this {
    const minX = Math.max(0, Math.floor(Math.min(x1, x2, x3)));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(x1, x2, x3)));
    const minY = Math.max(0, Math.floor(Math.min(y1, y2, y3)));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(y1, y2, y3)));
    const sign = (px: number, py: number, ax: number, ay: number, bx: number, by: number) =>
      (px - bx) * (ay - by) - (ax - bx) * (py - by);
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const d1 = sign(x, y, x1, y1, x2, y2);
        const d2 = sign(x, y, x2, y2, x3, y3);
        const d3 = sign(x, y, x3, y3, x1, y1);
        const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
        const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
        if (!(hasNeg && hasPos)) {
          this.cells[y][x] = ch;
        }
      }
    }
    return this;
  }

  drawLine(x1: number, y1: number, x2: number, y2: number, ch: string, radius = 0): this {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      if (radius > 0) {
        this.fillCircle(x, y, radius, ch);
      } else {
        this.set(x, y, ch);
      }
    }
    return this;
  }

  fillHeart(cx: number, cy: number, scale: number, ch: string): this {
    const r = Math.ceil(scale * 1.4);
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(this.height - 1, Math.ceil(cy + r)); y += 1) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(this.width - 1, Math.ceil(cx + r)); x += 1) {
        const nx = (x - cx) / scale;
        const ny = -(y - cy) / scale;
        const a = nx * nx + ny * ny - 1;
        if (a * a * a - nx * nx * ny * ny * ny <= 0.05) {
          this.cells[y][x] = ch;
        }
      }
    }
    return this;
  }

  fillStar(
    cx: number,
    cy: number,
    rOuter: number,
    rInner: number,
    points: number,
    ch: string,
  ): this {
    const verts: Array<[number, number]> = [];
    for (let i = 0; i < points * 2; i += 1) {
      const angle = (Math.PI * i) / points - Math.PI / 2;
      const rad = i % 2 === 0 ? rOuter : rInner;
      verts.push([cx + Math.cos(angle) * rad, cy + Math.sin(angle) * rad]);
    }
    const minX = Math.max(0, Math.floor(cx - rOuter - 1));
    const maxX = Math.min(this.width - 1, Math.ceil(cx + rOuter + 1));
    const minY = Math.max(0, Math.floor(cy - rOuter - 1));
    const maxY = Math.min(this.height - 1, Math.ceil(cy + rOuter + 1));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        let inside = false;
        for (let i = 0, j = verts.length - 1; i < verts.length; j = i, i += 1) {
          const [xi, yi] = verts[i];
          const [xj, yj] = verts[j];
          const intersect =
            yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
          if (intersect) inside = !inside;
        }
        if (inside) {
          this.cells[y][x] = ch;
        }
      }
    }
    return this;
  }

  outline(ch: string): this {
    const toMark: Array<[number, number]> = [];
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        if (this.cells[y][x] !== '.') continue;
        const hasNeighbor =
          this.get(x - 1, y) !== '.' ||
          this.get(x + 1, y) !== '.' ||
          this.get(x, y - 1) !== '.' ||
          this.get(x, y + 1) !== '.';
        if (hasNeighbor) {
          toMark.push([x, y]);
        }
      }
    }
    for (const [x, y] of toMark) {
      this.cells[y][x] = ch;
    }
    return this;
  }

  countFilled(): number {
    let count = 0;
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        if (this.cells[y][x] !== '.') count += 1;
      }
    }
    return count;
  }

  toRows(): string[] {
    return this.cells.map((row) => row.join(''));
  }
}

export function drawGrid(width: number, height: number, draw: (g: PixelGrid) => void): string[] {
  const g = new PixelGrid(width, height);
  draw(g);
  return g.toRows();
}
