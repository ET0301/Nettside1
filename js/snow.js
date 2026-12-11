/* Vinteranimasjoner: snøfall i flere lag, snøkrystaller, myke "bokeh"-fnugg,
   snøen viker unna musepekeren og har dybde når man scroller.
   Legger også klassen .winter på <html>, som slår på nordlys, stjerner og
   snø på kortene (se "Vinter" nederst i style.css).
   Aktiv i desember, januar og februar. Respekterer "redusert bevegelse". */
(function () {
  var month = new Date().getMonth(); // 0 = januar
  var winter = month === 11 || month === 0 || month === 1;
  if (!winter) return;

  document.documentElement.classList.add("winter");

  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var canvas = document.createElement("canvas");
  canvas.className = "snow";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  var ctx = canvas.getContext("2d");

  var dpr = 1, W = 0, H = 0, flakes = [], running = true, last = 0, t = 0;
  var mouse = { x: -9999, y: -9999 };
  var lastScroll = window.scrollY || 0;

  function count() {
    return Math.round(Math.min(170, Math.max(50, (W * H) / 11000)));
  }

  // kind: 0 = vanlig fnugg, 1 = krystall, 2 = bokeh (stort, mykt, nærme)
  function makeFlake(anywhere) {
    var roll = Math.random();
    var kind = roll < 0.07 ? 1 : roll < 0.11 ? 2 : 0;
    var z = 0.3 + Math.random() * 0.7; // dybde: 0.3 langt unna, 1 nærme
    var r;
    if (kind === 1) { z = 0.75 + Math.random() * 0.25; r = 5 + Math.random() * 5; }
    else if (kind === 2) { z = 1.2 + Math.random() * 0.4; r = 7 + Math.random() * 8; }
    else r = (0.7 + Math.pow(Math.random(), 2) * 2.6) * (0.6 + z * 0.5);
    return {
      kind: kind, z: z, r: r,
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : -20 - Math.random() * 60,
      vy: (14 + Math.random() * 14) * (0.5 + z),
      sway: 8 + Math.random() * 22,
      phase: Math.random() * Math.PI * 2,
      freq: 0.3 + Math.random() * 0.8,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.8,
      dx: 0, // ekstra dytt fra musepekeren
      a: kind === 2 ? 0.16 + Math.random() * 0.12 : (0.35 + Math.random() * 0.45) * (0.5 + z * 0.5)
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = count();
    while (flakes.length < n) flakes.push(makeFlake(true));
    flakes.length = n;
  }

  function isDark() {
    return document.documentElement.getAttribute("data-theme") === "dark";
  }

  function drawCrystal(f, rgb) {
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.rot);
    ctx.strokeStyle = "rgba(" + rgb + "," + f.a + ")";
    ctx.lineWidth = Math.max(1, f.r / 6);
    ctx.lineCap = "round";
    ctx.beginPath();
    for (var k = 0; k < 6; k++) {
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -f.r);
      // små grener på hver arm
      ctx.moveTo(0, -f.r * 0.55);
      ctx.lineTo(-f.r * 0.28, -f.r * 0.8);
      ctx.moveTo(0, -f.r * 0.55);
      ctx.lineTo(f.r * 0.28, -f.r * 0.8);
      ctx.rotate(Math.PI / 3);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawBokeh(f, rgb) {
    var g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
    g.addColorStop(0, "rgba(" + rgb + "," + f.a + ")");
    g.addColorStop(1, "rgba(" + rgb + ",0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fill();
  }

  function frame(now) {
    if (!running) return;
    var dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
    last = now;
    t += dt;

    // Dybde når man scroller: nære fnugg flytter seg mer enn fjerne
    var sy = window.scrollY || 0;
    var ds = Math.max(-120, Math.min(120, sy - lastScroll));
    lastScroll = sy;

    var wind = Math.sin(t * 0.15) * 14 + Math.sin(t * 0.043) * 8;
    var dark = isDark();
    var rgb = dark ? "255, 255, 255" : "150, 178, 214";
    var rgbCrystal = dark ? "220, 236, 255" : "120, 156, 205";

    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];

      // musepekeren dytter snøen forsiktig unna
      var mx = f.x - mouse.x, my = f.y - mouse.y;
      var d2 = mx * mx + my * my;
      if (d2 < 120 * 120 && d2 > 0.01) {
        var d = Math.sqrt(d2), push = (1 - d / 120) * 260 * dt;
        f.dx += (mx / d) * push;
        f.y += (my / d) * push * 0.4;
      }
      f.dx *= 0.94;

      f.y += f.vy * dt - ds * f.z * 0.35;
      f.x += (wind * f.z + Math.cos(t * f.freq + f.phase) * f.sway) * dt + f.dx * dt * 8;
      f.rot += f.vr * dt;

      if (f.y > H + 20) { flakes[i] = makeFlake(false); continue; }
      if (f.y < -80) f.y = H + 10;
      if (f.x > W + 20) f.x = -20;
      if (f.x < -20) f.x = W + 20;

      if (f.kind === 1) drawCrystal(f, rgbCrystal);
      else if (f.kind === 2) drawBokeh(f, rgb);
      else {
        ctx.beginPath();
        ctx.fillStyle = "rgba(" + rgb + "," + f.a + ")";
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    requestAnimationFrame(frame);
  }

  function start() {
    if (running) return;
    running = true;
    last = 0;
    requestAnimationFrame(frame);
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) running = false;
    else start();
  });
  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", function (e) {
    if (e.pointerType === "mouse") { mouse.x = e.clientX; mouse.y = e.clientY; }
  }, { passive: true });
  document.addEventListener("mouseleave", function () { mouse.x = mouse.y = -9999; });

  resize();
  requestAnimationFrame(frame);
})();
