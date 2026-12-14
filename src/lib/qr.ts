/**
 * A small QR code encoder for links (byte mode, error correction M, versions 1–10, up to 213 bytes),
 * so a salesperson can show their link on screen. Follows ISO/IEC 18004; no dependencies.
 */

// Per version: [error-correction codewords per block, blocks in group 1, data codewords each, blocks in group 2, data codewords each].
const BLOCKS: [number, number, number, number, number][] = [
  [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
  [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44],
];
const ALIGN: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// GF(256) arithmetic with the QR polynomial 0x11D.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
}
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);

function ecc(data: number[], n: number): number[] {
  // Generator polynomial (x - α^0)(x - α^1)…(x - α^(n-1)), highest degree first without the leading 1.
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j]!;
      next[j + 1] ^= mul(gen[j]!, EXP[i]!);
    }
    gen = next;
  }
  const rem = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ rem.shift()!;
    rem.push(0);
    for (let j = 0; j < n; j++) rem[j] ^= mul(gen[j + 1]!, f);
  }
  return rem;
}

/** The QR matrix for text (true = dark), or null when it is too long. */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 0;
  for (; v < 10; v++) {
    const [, b1, d1, b2, d2] = BLOCKS[v]!;
    const capacity = (b1 * d1 + b2 * d2) * 8;
    if (4 + (v < 9 ? 8 : 16) + bytes.length * 8 <= capacity) break;
  }
  if (v === 10) return null;
  const version = v + 1;
  const [ecLen, b1, d1, b2, d2] = BLOCKS[v]!;
  const dataLen = b1 * d1 + b2 * d2;

  // Bit stream: mode 0100, length, bytes, terminator, padding.
  const bits: number[] = [];
  const put = (val: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, dataLen * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < dataLen; pad ^= 0xec ^ 0x11) data.push(pad);

  // Split into blocks, add error correction, interleave.
  const blocks: number[][] = [];
  let at = 0;
  for (let i = 0; i < b1 + b2; i++) {
    const len = i < b1 ? d1 : d2;
    blocks.push(data.slice(at, at + len));
    at += len;
  }
  const ecs = blocks.map((b) => ecc(b, ecLen));
  const out: number[] = [];
  for (let i = 0; i < Math.max(d1, d2); i++) for (const b of blocks) if (i < b.length) out.push(b[i]!);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) out.push(e[i]!);

  const size = version * 4 + 17;
  const m: boolean[][] = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed: boolean[][] = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => { m[y]![x] = dark; fixed[y]![x] = true; };

  // Finder patterns with separators, timing patterns, alignment patterns, dark module.
  for (const [fx, fy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = fx + dx, y = fy + dy;
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(x, y, d !== 2 && d !== 4);
    }
  }
  for (let i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  const al = ALIGN[v]!;
  for (const ay of al) for (const ax of al) {
    if ((ax === 6 && ay === 6) || (ax === 6 && ay === al[al.length - 1]) || (ay === 6 && ax === al[al.length - 1])) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  set(8, size - 8, true);
  // Reserve format and version areas (written after masking).
  for (let i = 0; i < 9; i++) { fixed[8]![i] = true; fixed[i]![8] = true; }
  for (let i = 0; i < 8; i++) { fixed[8]![size - 1 - i] = true; fixed[size - 1 - i]![8] = true; }
  if (version >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { fixed[i]![size - 11 + j] = true; fixed[size - 11 + j]![i] = true; }

  // Data in the zigzag order, right to left in column pairs.
  let bit = 0;
  const total = out.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (fixed[y]![x]) continue;
        if (bit < total) m[y]![x] = ((out[bit >>> 3]! >>> (7 - (bit & 7))) & 1) === 1;
        bit++;
      }
    }
  }

  const MASKS = [
    (x: number, y: number) => (x + y) % 2 === 0, (_x: number, y: number) => y % 2 === 0, (x: number) => x % 3 === 0,
    (x: number, y: number) => (x + y) % 3 === 0, (x: number, y: number) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
    (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0, (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];

  const withFormat = (grid: boolean[][], mask: number) => {
    // Error correction M is 00; BCH(15,5) with 0x537, masked with 0x5412.
    let rem = mask;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const f = ((mask << 10) | rem) ^ 0x5412;
    const b = (i: number) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) grid[i]![8] = b(i);
    grid[7]![8] = b(6); grid[8]![8] = b(7); grid[8]![7] = b(8);
    for (let i = 9; i < 15; i++) grid[8]![14 - i] = b(i);
    for (let i = 0; i < 8; i++) grid[8]![size - 1 - i] = b(i);
    for (let i = 8; i < 15; i++) grid[size - 15 + i]![8] = b(i);
    grid[size - 8]![8] = true;
    if (version >= 7) {
      let r = version;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const vb = (version << 12) | r;
      for (let i = 0; i < 18; i++) {
        const d = ((vb >>> i) & 1) === 1;
        const a = size - 11 + (i % 3), c = Math.floor(i / 3);
        grid[c]![a] = d;
        grid[a]![c] = d;
      }
    }
    return grid;
  };

  const penalty = (g: boolean[][]) => {
    let p = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < size; i++) {
        let run = 1;
        const line: boolean[] = [];
        for (let j = 0; j < size; j++) line.push(pass ? g[j]![i]! : g[i]![j]!);
        for (let j = 1; j <= size; j++) {
          if (j < size && line[j] === line[j - 1]) run++;
          else { if (run >= 5) p += run - 2; run = 1; }
        }
        const s = line.map((d) => (d ? '1' : '0')).join('');
        for (const pat of ['10111010000', '00001011101']) for (let k = s.indexOf(pat); k >= 0; k = s.indexOf(pat, k + 1)) p += 40;
      }
    }
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      const c = g[y]![x];
      if (c === g[y]![x + 1] && c === g[y + 1]![x] && c === g[y + 1]![x + 1]) p += 3;
    }
    const dark = g.flat().filter(Boolean).length;
    p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    return p;
  };

  let best: boolean[][] | null = null;
  let bestScore = Infinity;
  for (let k = 0; k < 8; k++) {
    const g = m.map((row, y) => row.map((d, x) => (fixed[y]![x] ? d : d !== MASKS[k]!(x, y))));
    withFormat(g, k);
    const score = penalty(g);
    if (score < bestScore) { bestScore = score; best = g; }
  }
  return best;
}

/** The QR code as an SVG image (dark on white, with the quiet zone), or '' when the text is too long. */
export function qrSvg(text: string, px = 4): string {
  const m = qrMatrix(text);
  if (!m) return '';
  const n = m.length + 8;
  let d = '';
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * px}" height="${n * px}" shape-rendering="crispEdges" role="img"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
