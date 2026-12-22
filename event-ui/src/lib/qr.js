// Vendored zero-dependency QR code generator (ISO/IEC 18004, byte mode, ECC Level L).
// Supports versions 1 through 10 (up to 271 bytes). Treated as a black box by pages.

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x = x << 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function rsGenerator(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGenerator(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// [version, dataCodewords, ecPerBlock, blocksGroup1, dataPerBlock1, blocksGroup2, dataPerBlock2, alignmentCenters]
const VERSIONS_L = [
  null,
  { totalData: 19, ec: 7, b1: 1, d1: 19, b2: 0, d2: 0, align: [] },
  { totalData: 34, ec: 10, b1: 1, d1: 34, b2: 0, d2: 0, align: [6, 18] },
  { totalData: 55, ec: 15, b1: 1, d1: 55, b2: 0, d2: 0, align: [6, 22] },
  { totalData: 80, ec: 20, b1: 1, d1: 80, b2: 0, d2: 0, align: [6, 26] },
  { totalData: 108, ec: 26, b1: 1, d1: 108, b2: 0, d2: 0, align: [6, 30] },
  { totalData: 136, ec: 18, b1: 2, d1: 68, b2: 0, d2: 0, align: [6, 34] },
  { totalData: 156, ec: 20, b1: 2, d1: 78, b2: 0, d2: 0, align: [6, 22, 38] },
  { totalData: 194, ec: 24, b1: 2, d1: 97, b2: 0, d2: 0, align: [6, 24, 42] },
  { totalData: 232, ec: 30, b1: 2, d1: 116, b2: 0, d2: 0, align: [6, 26, 46] },
  { totalData: 274, ec: 18, b1: 2, d1: 68, b2: 2, d2: 69, align: [6, 28, 50] },
];

function chooseVersion(byteLength) {
  for (let v = 1; v < VERSIONS_L.length; v += 1) {
    const countBits = v <= 9 ? 8 : 16;
    const capacityBits = VERSIONS_L[v].totalData * 8;
    if (4 + countBits + byteLength * 8 <= capacityBits) return v;
  }
  throw new RangeError(`Text too long for QR encoder (${byteLength} bytes; max 271)`);
}

function buildCodewords(bytes, version) {
  const spec = VERSIONS_L[version];
  const bits = [];
  const pushBits = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };

  pushBits(0b0100, 4); // byte mode
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.totalData * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  pushBits(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
    data.push(byte);
  }
  let padToggle = true;
  while (data.length < spec.totalData) {
    data.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }

  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < spec.b1; i += 1) {
    const block = new Uint8Array(data.slice(offset, offset + spec.d1));
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, spec.ec));
    offset += spec.d1;
  }
  for (let i = 0; i < spec.b2; i += 1) {
    const block = new Uint8Array(data.slice(offset, offset + spec.d2));
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, spec.ec));
    offset += spec.d2;
  }

  const interleaved = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const b of dataBlocks) if (i < b.length) interleaved.push(b[i]);
  }
  for (let i = 0; i < spec.ec; i += 1) {
    for (const b of ecBlocks) interleaved.push(b[i]);
  }
  return interleaved;
}

function bchFormat(formatBits) {
  let d = formatBits << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i -= 1) {
    if ((d >>> i) & 1) d ^= poly << (i - 10);
  }
  return ((formatBits << 10) | d) ^ 0b101010000010010;
}

function bchVersion(version) {
  let d = version << 12;
  const poly = 0b1111100100101;
  for (let i = 17; i >= 12; i -= 1) {
    if ((d >>> i) & 1) d ^= poly << (i - 12);
  }
  return (version << 12) | d;
}

function createMatrix(size) {
  return Array.from({ length: size }, () => Array(size).fill(null));
}

function placeFinder(modules, reserved, r, c) {
  const size = modules.length;
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const y = r + dy;
      const x = c + dx;
      if (y < 0 || y >= size || x < 0 || x >= size) continue;
      const inOuter = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
      const isDark = inOuter && (
        dx === 0 || dx === 6 || dy === 0 || dy === 6 ||
        (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4)
      );
      modules[y][x] = isDark;
      reserved[y][x] = true;
    }
  }
}

function placeAlignment(modules, reserved, r, c) {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const y = r + dy;
      const x = c + dx;
      if (reserved[y][x]) return;
    }
  }
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const isDark = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
      modules[r + dy][c + dx] = isDark;
      reserved[r + dy][c + dx] = true;
    }
  }
}

function drawFormatBits(modules, maskId) {
  const size = modules.length;
  // ECC level L indicator = 01
  const bits = bchFormat((0b01 << 3) | maskId);
  for (let i = 0; i < 15; i += 1) {
    const dark = ((bits >>> i) & 1) === 1;
    // Vertical copy
    if (i < 6) modules[i][8] = dark;
    else if (i < 8) modules[i + 1][8] = dark;
    else modules[size - 15 + i][8] = dark;
    // Horizontal copy
    if (i < 8) modules[8][size - i - 1] = dark;
    else if (i < 9) modules[8][15 - i - 1 + 1] = dark;
    else modules[8][15 - i - 1] = dark;
  }
  modules[size - 8][8] = true;
}

function reserveFormatAndVersion(modules, reserved, version) {
  const size = modules.length;
  for (let i = 0; i < 9; i += 1) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }
  modules[size - 8][8] = true;
  reserved[size - 8][8] = true;

  if (version >= 7) {
    const vBits = bchVersion(version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      modules[a][b] = dark;
      reserved[a][b] = true;
      modules[b][a] = dark;
      reserved[b][a] = true;
    }
  }
}

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text));
  const version = chooseVersion(bytes.length);
  const spec = VERSIONS_L[version];
  const size = 17 + 4 * version;

  const modules = createMatrix(size);
  const reserved = Array.from({ length: size }, () => Array(size).fill(false));

  placeFinder(modules, reserved, 0, 0);
  placeFinder(modules, reserved, 0, size - 7);
  placeFinder(modules, reserved, size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    if (!reserved[6][i]) {
      modules[6][i] = i % 2 === 0;
      reserved[6][i] = true;
    }
    if (!reserved[i][6]) {
      modules[i][6] = i % 2 === 0;
      reserved[i][6] = true;
    }
  }

  for (const r of spec.align) {
    for (const c of spec.align) {
      placeAlignment(modules, reserved, r, c);
    }
  }

  reserveFormatAndVersion(modules, reserved, version);

  const codewords = buildCodewords(bytes, version);
  const dataBits = [];
  for (const byte of codewords) {
    for (let i = 7; i >= 0; i -= 1) dataBits.push((byte >>> i) & 1);
  }

  // Mask pattern 0: (r + c) % 2 === 0
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (reserved[row][c]) continue;
        const rawBit = bitIdx < dataBits.length ? dataBits[bitIdx] : 0;
        bitIdx += 1;
        const masked = (row + c) % 2 === 0 ? rawBit ^ 1 : rawBit;
        modules[row][c] = masked === 1;
      }
    }
    upward = !upward;
  }

  drawFormatBits(modules, 0);
  return modules;
}

// Builds an SVG DOM node with no innerHTML (safe under strict CSP).
export function renderQrSvg(text, { sizePx = 180, margin = 2 } = {}) {
  const matrix = encodeQrMatrix(text);
  const count = matrix.length;
  const total = count + margin * 2;
  const svgNS = 'http://www.w3.org/2000/svg';

  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${total} ${total}`);
  svg.setAttribute('width', String(sizePx));
  svg.setAttribute('height', String(sizePx));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ticket QR code');
  svg.classList.add('qr-svg');

  const bg = document.createElementNS(svgNS, 'rect');
  bg.setAttribute('width', String(total));
  bg.setAttribute('height', String(total));
  bg.setAttribute('fill', '#ffffff');
  svg.appendChild(bg);

  let d = '';
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (matrix[r][c]) {
        d += `M${c + margin},${r + margin}h1v1h-1z`;
      }
    }
  }
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#161a1c');
  svg.appendChild(path);

  return svg;
}
