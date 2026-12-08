/* 보정판 화면: 흰 바탕에 ArUco 마커 6개·표적 9개, 누르면 터치 QR (앱 ArucoBoardScreen.kt 와 같은 모양). */
(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $("board"), ctx = canvas.getContext("2d");
  const TARGET_COLOR = "#555555", PRESSED_COLOR = "#d32f2f";
  const TARGET_STROKE_RATIO = 0.12, MIN_STROKE_PX = 2, PRESSED_DOT_RATIO = 0.3;

  let W = 0, H = 0, cssW = 1, cssH = 1, exact = null, board = null;
  let seq = 0, shown = null, big = false, bigTimer = null, pressed = [];
  let open = false, wakeLock = null;

  const installed = () => navigator.standalone === true
    || matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches;
  const portrait = () => H >= W;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    cssW = rect.width || innerWidth;
    cssH = rect.height || innerHeight;
    [W, H] = BoardCore.deviceSize(cssW, cssH, window.devicePixelRatio || 1, exact);
    canvas.width = W;
    canvas.height = H;
    board = BoardCore.layout(W, H);
    draw();
  }

  function draw() {
    if (!open) return;
    $("rotate").hidden = portrait();
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);
    if (!portrait()) return;
    board.markers.forEach(drawMarker);
    board.targets.forEach(([x, y]) => drawTarget(x, y, board.targetArm));
    pressed.forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x, y, board.targetArm * PRESSED_DOT_RATIO, 0, Math.PI * 2);
      ctx.fillStyle = PRESSED_COLOR;
      ctx.fill();
    });
    const text = BoardCore.payload(seq, shown && shown[0], shown && shown[1], W, H);
    const matrix = BoardCore.qrMatrix(text);
    drawQr(matrix, big ? BoardCore.bigQr(W, H, matrix.length, shown && shown[1]) : BoardCore.idleQr(board, matrix.length));
    if (!installed() && !document.fullscreenElement) {  // 주소창이 가리면 화면 크기가 달라진다
      // 왼쪽 위 띠: 마커·표적·QR·[닫기] 모서리 어디와도 겹치지 않는다 (1행 표적은 높이 8% 아래)
      const band = Math.min(Math.round(28 * W / cssW), Math.floor(board.targets[0][1] - 2 * board.targetArm));
      ctx.fillStyle = "#c42b2b";
      ctx.fillRect(0, 0, W / 2, band);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.font = `${Math.round(band * 0.45)}px system-ui, sans-serif`;
      ctx.fillText("홈 화면 아이콘으로 여세요", W / 4, band * 0.65);
    }
  }

  // 마커: 정수 px 칸이라 경계가 번지지 않는다. 비트 1 = 흰색이라 검은 칸만 칠한다
  function drawMarker(m) {
    const cells = BoardCore.CELLS, cell = m.side / cells, rows = BoardCore.MARKER_ROWS[m.id];
    ctx.fillStyle = "#000";
    for (let r = 0; r < cells; r++) for (let c = 0; c < cells; c++) {
      if (((rows[r] >> (cells - 1 - c)) & 1) === 0) ctx.fillRect(m.left + c * cell, m.top + r * cell, cell, cell);
    }
  }

  // 표적: 회색 고리 + 십자 (마커로 잘못 읽히지 않게 검정을 쓰지 않는다)
  function drawTarget(x, y, arm) {
    ctx.strokeStyle = TARGET_COLOR;
    ctx.lineWidth = Math.max(arm * TARGET_STROKE_RATIO, MIN_STROKE_PX);
    ctx.beginPath();
    ctx.arc(x, y, arm, 0, Math.PI * 2);
    ctx.moveTo(x - arm, y); ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm); ctx.lineTo(x, y + arm);
    ctx.stroke();
  }

  function drawQr(matrix, p) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(p.left, p.top, p.side, p.side);
    ctx.fillStyle = "#000";
    const origin = p.quiet * p.module;
    matrix.forEach((row, r) => row.forEach((dark, c) => {
      if (dark) ctx.fillRect(p.left + origin + c * p.module, p.top + origin + r * p.module, p.module, p.module);
    }));
  }

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (!portrait()) return;
    const [x, y] = BoardCore.cssToDevice(e.clientX, e.clientY, [cssW, cssH], [W, H]);
    if (BoardCore.isUiTouch(x, y, W, H)) return;  // [닫기] 모서리는 화면 조작이라 세지 않는다
    seq = BoardCore.nextSeq(seq);
    shown = [x, y];
    pressed = pressed.concat([[x, y]]).slice(-board.targets.length);
    big = true;
    clearTimeout(bigTimer);
    bigTimer = setTimeout(() => { big = false; draw(); }, BoardCore.BIG_SHOW_MS);
    draw();
  });

  function reset() {
    seq = 0; shown = null; big = false; pressed = [];
    clearTimeout(bigTimer);
  }

  // 화면 꺼짐 방지. 안 되는 기기는 첫 화면 안내(자동 잠금 끄기)에 맡긴다
  async function keepAwake() {
    try { wakeLock = await navigator.wakeLock.request("screen"); } catch (_) { wakeLock = null; }
  }

  $("go").addEventListener("click", async () => {
    keepAwake();
    if (!installed()) {  // Android 브라우저는 전체 화면이 된다. iPhone 은 지원하지 않아 아래 빨간 띠로 알린다
      try { await document.documentElement.requestFullscreen({navigationUI: "hide"}); } catch (_) { /* 띠로 알린다 */ }
    }
    try { await screen.orientation.lock("portrait"); } catch (_) { /* iPhone 등: 가로면 '세로로 돌려 주세요' */ }
    reset();
    open = true;
    $("start").hidden = true;
    canvas.hidden = false;
    $("tools").hidden = false;
    resize();
  });
  $("refresh").addEventListener("click", () => { reset(); draw(); });
  $("close").addEventListener("click", () => {
    open = false;
    reset();
    canvas.hidden = true;
    $("tools").hidden = true;
    $("rotate").hidden = true;
    $("start").hidden = false;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (wakeLock) wakeLock.release().catch(() => {});
  });
  document.addEventListener("visibilitychange", () => {
    if (open && document.visibilityState === "visible") keepAwake();
  });

  // 기기 px 크기를 정확히 알려 주는 브라우저(Android Chrome)는 그 값을 쓴다. Safari 는 CSS × 배율(정수 3)로 충분하다
  if (typeof ResizeObserver !== "undefined") {
    try {
      new ResizeObserver((entries) => {
        const box = entries[0].devicePixelContentBoxSize && entries[0].devicePixelContentBoxSize[0];
        if (box) { exact = [box.inlineSize, box.blockSize]; resize(); }
      }).observe(canvas, {box: "device-pixel-content-box"});
    } catch (_) { /* 지원하지 않는 브라우저 */ }
  }
  addEventListener("resize", resize);
  document.addEventListener("fullscreenchange", resize);

  $("install").hidden = installed();
  fetch("version.json", {cache: "no-store"})
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((v) => { $("version").textContent = `버전 ${v.date} (${v.commit})`; })
    .catch(() => { $("version").textContent = "버전 정보 없음 (개발판)"; });
})();
