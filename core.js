/*
 * 웹 보정판의 계산 부분 (화면 없이 node 로 시험한다: web/test/core.test.js).
 *
 * 앱과 같은 규칙을 옮긴 것이다. 규칙을 바꾸려면 앱과 gateway 를 먼저 바꾸고 여기를 맞춘다 (CLAUDE.md 절대 규칙 1).
 *  - 배치: app/.../ui/aruco/ArucoLayout.kt   (기대값 app/src/test/resources/aruco_layout_golden.json)
 *  - 터치 QR: app/.../ui/aruco/TouchBeacon.kt (기대값 qr_golden.json 의 payloads)
 *  - 마커 비트: app/.../ui/aruco/ArucoMarkerBits.kt (시험이 Kotlin 파일과 대조한다)
 *  - QR 칸 배열: nh-dave-gateway touchcal/static/pad.html 의 PadCore.qrMatrix (기대값 qr_golden.json 의 qr)
 * 좌표는 모두 화면 좌상단 (0, 0) 기준 기기 px 다.
 */
const BoardCore = (() => {
  // ---- 마커 비트표 (DICT_4X4_50, id 1~6). 줄마다 6비트, 왼쪽 셀이 최상위 비트, 1 = 흰색 · 0 = 검정 ----
  const CELLS = 6;
  const MARKER_ROWS = {
    1: [0b000000, 0b000000, 0b011110, 0b010010, 0b010100, 0b000000],
    2: [0b000000, 0b000110, 0b000110, 0b000100, 0b011010, 0b000000],
    3: [0b000000, 0b010010, 0b010010, 0b001000, 0b001100, 0b000000],
    4: [0b000000, 0b001010, 0b001000, 0b010010, 0b011100, 0b000000],
    5: [0b000000, 0b001110, 0b010010, 0b011000, 0b011010, 0b000000],
    6: [0b000000, 0b010010, 0b011100, 0b000100, 0b011100, 0b000000],
  };

  // ---- 배치 (ArucoLayout.kt) ----
  const SIDE_FRACTION = 0.28, TARGET_ARM_FRACTION = 0.02;
  const COL_FRACTIONS = [0.32, 0.68], ROW_FRACTIONS = [0.25, 0.5, 0.75];
  const TARGET_X = [0.15, 0.5, 0.85], TARGET_Y = [0.08, 0.5, 0.92];
  const CLOSE_LEFT_FRACTION = 0.5, CLOSE_BOTTOM_FRACTION = 0.04;
  const round = (x) => Math.floor(x + 0.5);  // 0.5 는 올린다 (Kotlin·파이썬과 같다)

  function layout(w, h) {
    if (!(w > 0 && h > 0)) throw new Error(`창 크기는 0보다 커야 한다: ${w}x${h}`);
    const side = CELLS * round(SIDE_FRACTION * w / CELLS);
    const markers = [];
    let id = 1;
    for (const row of ROW_FRACTIONS) {
      for (const col of COL_FRACTIONS) {
        const left = round(col * w - side / 2), top = round(row * h - side / 2);
        markers.push({id: id++, left, top, side, right: left + side, bottom: top + side});
      }
    }
    const targets = TARGET_Y.flatMap((ny) => TARGET_X.map((nx) => [nx * w, ny * h]));
    return {width: w, height: h, side, markers, targets, targetArm: TARGET_ARM_FRACTION * w};
  }

  // [새로고침]·[닫기] 버튼을 두는 오른쪽 위 영역. 여기 닿은 터치는 보정 터치로 세지 않는다
  function closeCorner(w, h) {
    return {left: Math.trunc(w * CLOSE_LEFT_FRACTION), top: 0, right: w, bottom: Math.trunc(h * CLOSE_BOTTOM_FRACTION)};
  }

  // ---- 터치 QR (TouchBeacon.kt) ----
  //   T;<순번>;<x>;<y>;<W>;<H>   순번 1~999 (넘으면 1 부터), x·y 는 마지막 DOWN 의 정수 px
  //   T;0;-;-;<W>;<H>           아직 터치 없음
  const MAX_SEQ = 999, BIG_WIDTH_FRACTION = 0.8, BIG_QUIET = 4, IDLE_QUIET = 3, IDLE_MARGIN_PX = 10;
  const BIG_SHOW_MS = 4000;

  const nextSeq = (seq) => (seq >= MAX_SEQ ? 1 : seq + 1);

  function payload(seq, x, y, w, h) {
    if (!(seq >= 0 && seq <= MAX_SEQ)) throw new Error(`순번은 0~${MAX_SEQ}: ${seq}`);
    return seq === 0 || x == null || y == null ? `T;0;-;-;${w};${h}` : `T;${seq};${x};${y};${w};${h}`;
  }

  function isUiTouch(x, y, w, h) {
    const c = closeCorner(w, h);
    return x >= c.left && x <= c.right && y >= c.top && y <= c.bottom;
  }

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const placement = (left, top, module, cells, quiet) => {
    const side = (cells + 2 * quiet) * module;
    return {left, top, module, cells, quiet, side, right: left + side, bottom: top + side};
  };

  // 터치 직후의 큰 QR: 방금 누른 곳이 위쪽 절반이면 아래쪽 절반에, 아니면 위쪽 절반에. [닫기] 아래로만 놓는다
  function bigQr(w, h, cells, touchY) {
    const modules = cells + 2 * BIG_QUIET;
    const module = Math.max(1, Math.trunc(w * BIG_WIDTH_FRACTION / modules));
    const side = modules * module;
    const centerY = touchY != null && touchY < Math.trunc(h / 2) ? Math.trunc(h * 3 / 4) : Math.trunc(h / 4);
    const belowClose = closeCorner(w, h).bottom;
    const hi = Math.max(0, h - side);
    const top = clamp(centerY - Math.trunc(side / 2), Math.min(belowClose, hi), hi);
    return placement(Math.trunc((w - side) / 2), top, module, cells, BIG_QUIET);
  }

  // 평소의 작은 QR: 가장 아래 마커 밑 띠에 가운데 맞춤
  function idleQr(board, cells) {
    const markersBottom = Math.max(...board.markers.map((m) => m.bottom));
    const band = board.height - markersBottom - 2 * IDLE_MARGIN_PX;
    const modules = cells + 2 * IDLE_QUIET;
    const module = Math.max(1, Math.min(Math.trunc(band / modules), Math.trunc(board.width * 0.9 / modules)));
    const side = modules * module;
    return placement(Math.trunc((board.width - side) / 2), markersBottom + IDLE_MARGIN_PX + Math.trunc((band - side) / 2),
      module, cells, IDLE_QUIET);
  }

  // ---- 화면 크기 (pad.html 과 같다) ----
  // 기기 px. 정수 CSS 크기 × 소수 배율(412 × 2.625 = 1081.5)은 1~2 px 어긋나므로 ResizeObserver 의 기기 px 크기(exact)를 먼저 쓴다
  // 정확한 값은 CSS × 배율과 2 px 안쪽으로만 다르다. 더 다르면 믿지 않는다 (배율 흉내 낸 Chromium 은 CSS 크기를 준다)
  function deviceSize(cssW, cssH, dpr, exact) {
    const near = exact && Math.abs(exact[0] - cssW * dpr) <= 2 && Math.abs(exact[1] - cssH * dpr) <= 2;
    if (near) return [Math.round(exact[0]), Math.round(exact[1])];
    return [Math.round(cssW * dpr), Math.round(cssH * dpr)];
  }
  // 터치 CSS 좌표 → 기기 px. 화면 크기와 같은 배율(기기 px ÷ CSS 크기)을 쓴다
  function cssToDevice(x, y, cssSize, size) {
    return [Math.round((x * size[0]) / cssSize[0]), Math.round((y * size[1]) / cssSize[1])];
  }

  // ---- QR 칸 배열: 바이트 모드, 오류 정정 M, 버전 1~6 (pad.html PadCore.qrMatrix 그대로) ----
  const VERSIONS = [null, [26, 10, 1], [44, 16, 1], [70, 26, 1], [100, 18, 2], [134, 24, 2], [172, 16, 4]];
  const ECL_M = 0;

  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function rsDivisor(degree) {
    const result = new Array(degree).fill(0);
    result[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < degree) result[j] ^= result[j + 1];
      }
      root = gfMul(root, 0x02);
    }
    return result;
  }
  function rsRemainder(data, divisor) {
    const result = divisor.map(() => 0);
    for (const b of data) {
      const factor = b ^ result.shift();
      result.push(0);
      divisor.forEach((coef, i) => { result[i] ^= gfMul(coef, factor); });
    }
    return result;
  }
  function chooseVersion(text) {
    for (let v = 1; v < VERSIONS.length; v++) {
      const [total, ecLen, blocks] = VERSIONS[v];
      if (12 + text.length * 8 <= (total - ecLen * blocks) * 8) return v;
    }
    throw new Error("QR 에 넣기에 너무 깁니다: " + text.length + "자");
  }
  function dataCodewords(text, version) {
    const [total, ecLen, blocks] = VERSIONS[version];
    const capacity = total - ecLen * blocks;
    const bits = [];
    const push = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
    push(0b0100, 4);
    push(text.length, 8);
    for (const ch of text) push(ch.charCodeAt(0), 8);
    push(0, Math.min(4, capacity * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const bytes = [];
    for (let i = 0; i < bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    for (let pad = 0xec; bytes.length < capacity; pad ^= 0xec ^ 0x11) bytes.push(pad);
    return bytes;
  }
  function interleave(data, version) {
    const [, ecLen, blocks] = VERSIONS[version];
    const size = data.length / blocks;
    const divisor = rsDivisor(ecLen);
    const parts = [], ecc = [];
    for (let b = 0; b < blocks; b++) {
      const part = data.slice(b * size, (b + 1) * size);
      parts.push(part);
      ecc.push(rsRemainder(part, divisor));
    }
    const out = [];
    for (let i = 0; i < size; i++) for (const part of parts) out.push(part[i]);
    for (let i = 0; i < ecLen; i++) for (const e of ecc) out.push(e[i]);
    return out;
  }
  const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
    (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
  ];
  function build(text, version, mask) {
    const n = version * 4 + 17;
    const m = Array.from({length: n}, () => new Array(n).fill(false));
    const fn = Array.from({length: n}, () => new Array(n).fill(false));
    const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };
    for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
      }
    };
    finder(3, 3); finder(n - 4, 3); finder(3, n - 4);
    if (version >= 2) {
      const c = n - 7;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        set(c + dx, c + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
    const format = (maskNo) => {
      const data = (ECL_M << 3) | maskNo;
      let rem = data;
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const bits = ((data << 10) | rem) ^ 0x5412;
      const bit = (i) => ((bits >>> i) & 1) === 1;
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
      set(8, n - 8, true);
    };
    format(0);
    const codewords = interleave(dataCodewords(text, version), version);
    let i = 0;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
        const x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? n - 1 - vert : vert;
        if (!fn[y][x] && i < codewords.length * 8) {
          m[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (!fn[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x];
    }
    format(mask);
    return m;
  }
  function penalty(m) {
    const n = m.length;
    const cell = (pass, a, b) => (pass === 0 ? m[a][b] : m[b][a]);
    const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = pat1.slice().reverse();
    let p = 0;
    for (let pass = 0; pass < 2; pass++) for (let a = 0; a < n; a++) {
      let run = 1;
      for (let b = 1; b <= n; b++) {
        if (b < n && cell(pass, a, b) === cell(pass, a, b - 1)) { run++; continue; }
        if (run >= 5) p += run - 2;
        run = 1;
      }
      for (let b = 0; b + 11 <= n; b++) {
        const seg = [];
        for (let k = 0; k < 11; k++) seg.push(cell(pass, a, b + k) ? 1 : 0);
        if (seg.every((v, k) => v === pat1[k]) || seg.every((v, k) => v === pat2[k])) p += 40;
      }
    }
    for (let y = 0; y + 1 < n; y++) for (let x = 0; x + 1 < n; x++) {
      const c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
    }
    let dark = 0;
    for (const row of m) for (const v of row) if (v) dark++;
    p += Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5) * 10;
    return p;
  }
  // text → 칸 배열 (true = 검정, 둘레 여백 없음). mask 를 주면 그 마스크로 (시험용)
  function qrMatrix(text, mask) {
    for (const ch of text) if (ch.charCodeAt(0) > 126) throw new Error("QR 에는 ASCII 만 넣습니다");
    const version = chooseVersion(text);
    if (mask !== undefined) return build(text, version, mask);
    let best = null, bestScore = Infinity;
    for (let k = 0; k < 8; k++) {
      const candidate = build(text, version, k), score = penalty(candidate);
      if (score < bestScore) { best = candidate; bestScore = score; }
    }
    return best;
  }

  return {CELLS, MARKER_ROWS, BIG_SHOW_MS, layout, closeCorner, nextSeq, payload, isUiTouch, bigQr, idleQr,
    deviceSize, cssToDevice, qrMatrix};
})();
if (typeof module !== "undefined") module.exports = BoardCore;
