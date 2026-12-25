"use strict";

// QR Code encoder for byte data: versions 1 to 40, error correction L, M, Q and H.
// It returns the module grid only. Drawing is left to the caller.
const qrCode = (() => {
  const levelNames = "LMQH";
  const levelFormatBits = [1, 0, 3, 2];

  // Error correction codewords per block, then the block count, for versions 1 to 40.
  // Rows follow levelNames. Both tables come from ISO/IEC 18004.
  const ecPerBlock = [
    [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  ];
  const blockCounts = [
    [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
    [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
    [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
  ];

  // A mask flips the data modules where its rule holds. x is the column and y the row.
  const masks = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];

  // Powers of 2 in GF(256) under the QR polynomial x^8 + x^4 + x^3 + x^2 + 1.
  const exp = new Uint8Array(510);
  const log = new Uint8Array(256);
  for (let power = 0, value = 1; power < 255; power++) {
    exp[power] = exp[power + 255] = value;
    log[value] = power;
    value = value & 0x80 ? (value << 1) ^ 0x11d : value << 1;
  }
  const multiply = (a, b) => (a && b ? exp[log[a] + log[b]] : 0);

  // Reed-Solomon divisor with roots 2^0 to 2^(degree - 1), without its leading 1.
  function divisorFor(degree) {
    let polynomial = [1];
    for (let root = 0; root < degree; root++) {
      const next = new Array(polynomial.length + 1).fill(0);
      polynomial.forEach((coefficient, i) => {
        next[i] ^= coefficient;
        next[i + 1] ^= multiply(coefficient, exp[root]);
      });
      polynomial = next;
    }
    return polynomial.slice(1);
  }

  function remainderOf(data, divisor) {
    const remainder = new Uint8Array(divisor.length);
    for (const byte of data) {
      const factor = byte ^ remainder[0];
      remainder.copyWithin(0, 1);
      remainder[remainder.length - 1] = 0;
      divisor.forEach((coefficient, i) => {
        remainder[i] ^= multiply(coefficient, factor);
      });
    }
    return remainder;
  }

  function alignmentCenters(version) {
    if (version === 1) return [];
    const size = version * 4 + 17;
    const count = Math.floor(version / 7) + 2;
    // Centers step back evenly from the far edge on an even spacing.
    // Version 32 is the one size where the standard rounds differently.
    const spacing = version === 32 ? 26 : Math.ceil((size - 13) / (count - 1) / 2) * 2;
    const centers = [6];
    for (let i = count - 2; i >= 0; i--) centers.push(size - 7 - i * spacing);
    return centers;
  }

  // Visits both copies of the 15 format bits, least significant bit first.
  function eachFormatModule(size, visit) {
    for (let bit = 0; bit < 15; bit++) {
      // The first copy wraps the top-left finder and steps over the timing lines.
      if (bit < 6) visit(8, bit, bit);
      else if (bit < 8) visit(8, bit + 1, bit);
      else if (bit === 8) visit(7, 8, bit);
      else visit(14 - bit, 8, bit);
      // The second copy is split between the other two finders.
      if (bit < 8) visit(size - 1 - bit, 8, bit);
      else visit(8, size - 15 + bit, bit);
    }
  }

  function formatBits(level, mask) {
    const data = (levelFormatBits[level] << 3) | mask;
    let remainder = data;
    for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
    return ((data << 10) | remainder) ^ 0x5412;
  }

  // Draws everything that does not depend on the data, and marks those modules as reserved.
  function buildFrame(version) {
    const size = version * 4 + 17;
    const modules = new Uint8Array(size * size);
    const reserved = new Uint8Array(size * size);
    const set = (x, y, dark) => {
      modules[y * size + x] = dark ? 1 : 0;
      reserved[y * size + x] = 1;
    };
    const drawRings = (centerX, centerY, radius, isDark) => {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const x = centerX + dx;
          const y = centerY + dy;
          if (x < 0 || x >= size || y < 0 || y >= size) continue;
          set(x, y, isDark(Math.max(Math.abs(dx), Math.abs(dy))));
        }
      }
    };

    for (let i = 0; i < size; i++) {
      set(i, 6, i % 2 === 0);
      set(6, i, i % 2 === 0);
    }
    // Finders include their light separator, so they overwrite the timing line ends.
    for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      drawRings(x, y, 4, (ring) => ring !== 2 && ring !== 4);
    }
    const centers = alignmentCenters(version);
    const last = centers.length - 1;
    centers.forEach((y, row) => {
      centers.forEach((x, column) => {
        const onFinder = (row === 0 && (column === 0 || column === last)) || (row === last && column === 0);
        if (!onFinder) drawRings(x, y, 2, (ring) => ring !== 1);
      });
    });
    eachFormatModule(size, (x, y) => set(x, y, false));
    set(8, size - 8, true);

    if (version >= 7) {
      let remainder = version;
      for (let i = 0; i < 12; i++) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
      const bits = (version << 12) | remainder;
      for (let bit = 0; bit < 18; bit++) {
        const dark = (bits >>> bit) & 1;
        const far = size - 11 + (bit % 3);
        const near = Math.floor(bit / 3);
        set(far, near, dark);
        set(near, far, dark);
      }
    }
    return { size, modules, reserved };
  }

  // Counting the free modules keeps the capacity tied to the frame that is actually drawn.
  const totals = [];
  function totalCodewords(version) {
    if (!totals[version]) {
      const free = buildFrame(version).reserved.reduce((count, taken) => count + 1 - taken, 0);
      totals[version] = Math.floor(free / 8);
    }
    return totals[version];
  }

  function dataLength(version, level) {
    return totalCodewords(version) - ecPerBlock[level][version - 1] * blockCounts[level][version - 1];
  }

  const countBits = (version) => (version < 10 ? 8 : 16);

  function byteCapacity(version, level) {
    return Math.floor((dataLength(version, level) * 8 - 4 - countBits(version)) / 8);
  }

  function dataCodewords(bytes, version, level) {
    const length = dataLength(version, level);
    const bits = [];
    const push = (value, width) => {
      for (let i = width - 1; i >= 0; i--) bits.push((value >>> i) & 1);
    };
    push(0b0100, 4);
    push(bytes.length, countBits(version));
    for (const byte of bytes) push(byte, 8);
    push(0, Math.min(4, length * 8 - bits.length));
    push(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xec; bits.length < length * 8; pad ^= 0xec ^ 0x11) push(pad, 8);

    const codewords = new Uint8Array(length);
    bits.forEach((bit, i) => {
      codewords[i >>> 3] |= bit << (7 - (i & 7));
    });
    return codewords;
  }

  // Splits the data into blocks, adds error correction to each, and interleaves them.
  function finalCodewords(data, version, level) {
    const blocks = blockCounts[level][version - 1];
    const ecLength = ecPerBlock[level][version - 1];
    const shortLength = Math.floor(data.length / blocks);
    const longBlocks = data.length % blocks;
    const divisor = divisorFor(ecLength);
    const dataBlocks = [];
    const ecBlocks = [];
    for (let block = 0, offset = 0; block < blocks; block++) {
      const length = shortLength + (block >= blocks - longBlocks ? 1 : 0);
      dataBlocks.push(data.subarray(offset, offset + length));
      ecBlocks.push(remainderOf(dataBlocks[block], divisor));
      offset += length;
    }

    const result = [];
    for (let i = 0; i <= shortLength; i++) {
      for (const block of dataBlocks) if (i < block.length) result.push(block[i]);
    }
    for (let i = 0; i < ecLength; i++) {
      for (const block of ecBlocks) result.push(block[i]);
    }
    return result;
  }

  // Lower is better. These are the four penalty rules the standard uses to choose a mask.
  function penalty(modules, size) {
    let score = 0;
    for (let line = 0; line < size; line++) {
      for (const vertical of [false, true]) {
        let run = 0;
        let colour = -1;
        let recent = 0;
        for (let i = 0; i < size; i++) {
          const module = vertical ? modules[i * size + line] : modules[line * size + i];
          if (module === colour) {
            run++;
            if (run === 5) score += 3;
            else if (run > 5) score++;
          } else {
            colour = module;
            run = 1;
          }
          // A finder-like 1:1:3:1:1 run with four light modules on either side.
          recent = ((recent << 1) | module) & 0x7ff;
          if (i >= 10 && (recent === 0b10111010000 || recent === 0b00001011101)) score += 40;
        }
      }
    }

    let dark = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const module = modules[y * size + x];
        dark += module;
        if (x + 1 < size && y + 1 < size
          && module === modules[y * size + x + 1]
          && module === modules[(y + 1) * size + x]
          && module === modules[(y + 1) * size + x + 1]) score += 3;
      }
    }
    const total = size * size;
    return score + Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
  }

  // Returns the smallest code that holds the bytes. forcedMask skips the automatic choice.
  function encode(bytes, levelName = "M", forcedMask) {
    const level = levelName.length === 1 ? levelNames.indexOf(levelName) : -1;
    if (level < 0) throw new RangeError("Unknown error correction level.");
    let version = 1;
    while (bytes.length > byteCapacity(version, level)) {
      if (++version > 40) throw new RangeError("Too many bytes for a QR code.");
    }

    const { size, modules: frame, reserved } = buildFrame(version);
    const codewords = finalCodewords(dataCodewords(bytes, version, level), version, level);
    let placed = 0;
    let upward = true;
    for (let right = size - 1; right > 0; right -= 2) {
      // The vertical timing line is not part of a column pair.
      if (right === 6) right--;
      for (let step = 0; step < size; step++) {
        const y = upward ? size - 1 - step : step;
        for (const x of [right, right - 1]) {
          const cell = y * size + x;
          if (reserved[cell] || placed >= codewords.length * 8) continue;
          frame[cell] = (codewords[placed >>> 3] >>> (7 - (placed & 7))) & 1;
          placed++;
        }
      }
      upward = !upward;
    }

    let best = null;
    for (const mask of forcedMask === undefined ? masks.keys() : [forcedMask]) {
      const modules = frame.slice();
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (!reserved[y * size + x] && masks[mask](x, y)) modules[y * size + x] ^= 1;
        }
      }
      const format = formatBits(level, mask);
      eachFormatModule(size, (x, y, bit) => {
        modules[y * size + x] = (format >>> bit) & 1;
      });
      const score = penalty(modules, size);
      if (!best || score < best.score) best = { mask, modules, score };
    }
    return { version, size, mask: best.mask, modules: best.modules };
  }

  // The most bytes a code can hold at a level. The largest version is the overall limit.
  function capacity(levelName, version = 40) {
    return byteCapacity(version, levelNames.indexOf(levelName));
  }

  return { encode, capacity };
})();
