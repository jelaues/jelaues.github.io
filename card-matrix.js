(function () {
  "use strict";

  var KLEIN_BLUE = "#002FA6";
  var PAPER_LIGHT = "#FDFDFC";
  var CELL_TARGET = 8;
  var ENTER_DURATION = 620;
  var LEAVE_DURATION = 460;
  var WAVE_BAND = 0.36;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function hash2d(x, y, seed) {
    var h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  function valueNoise(x, y, seed) {
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var xf = smoothstep(x - xi);
    var yf = smoothstep(y - yi);

    var n00 = hash2d(xi, yi, seed);
    var n10 = hash2d(xi + 1, yi, seed);
    var n01 = hash2d(xi, yi + 1, seed);
    var n11 = hash2d(xi + 1, yi + 1, seed);

    var nx0 = n00 + (n10 - n00) * xf;
    var nx1 = n01 + (n11 - n01) * xf;
    return nx0 + (nx1 - nx0) * yf;
  }

  function fbm(x, y, seed) {
    var v1 = valueNoise(x, y, seed);
    var v2 = valueNoise(x * 2.15 + 17.3, y * 2.15 - 9.1, seed + 31);
    return v1 * 0.68 + v2 * 0.32;
  }

  function easeOutPower(t) {
    return 1 - Math.pow(1 - t, 2.2);
  }

  function easeInOutQuad(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function prefersReducedMotion() {
    return (
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function getTheme() {
    return document.documentElement.dataset.theme === "klein" ? "klein" : "light";
  }

  function initCardMatrix(cardLink, index) {
    var box = cardLink.querySelector(".project-box");
    var artwork = cardLink.querySelector(".project-artwork");
    var lightImg = cardLink.querySelector(".project-image--light");
    var kleinImg = cardLink.querySelector(".project-image--klein");

    if (!box || !artwork || !lightImg || !kleinImg) return null;

    var canvas = document.createElement("canvas");
    canvas.className = "project-matrix-canvas";
    canvas.setAttribute("aria-hidden", "true");
    box.appendChild(canvas);

    var ctx = canvas.getContext("2d");
    if (!ctx) return null;

    var state = {
      box: box,
      artwork: artwork,
      lightImg: lightImg,
      kleinImg: kleinImg,
      canvas: canvas,
      ctx: ctx,
      seed: 101 + index * 97,
      phaseX: index * 3.7,
      phaseY: index * 5.3,
      hovered: false,
      progress: 0,
      fromProgress: 0,
      targetProgress: 0,
      animStart: 0,
      animDuration: ENTER_DURATION,
      rafId: 0,
      width: 0,
      height: 0,
      dpr: 1,
      cols: 0,
      rows: 0,
      cw: 8,
      ch: 8,
      artX: 0,
      artY: 0,
      artW: 0,
      artH: 0,
      thresholds: null,
      glyphBias: null
    };

    function rebuildGrid() {
      var cols = Math.max(20, Math.round(state.width / CELL_TARGET));
      var rows = Math.max(12, Math.round(state.height / CELL_TARGET));
      state.cols = cols;
      state.rows = rows;
      state.cw = state.width / cols;
      state.ch = state.height / rows;

      var total = cols * rows;
      var thresholds = new Float32Array(total);
      var glyphBias = new Float32Array(total);
      var minTh = Infinity;
      var maxTh = -Infinity;

      for (var r = 0; r < rows; r++) {
        var fromBottom = 1 - (r + 0.5) / rows;
        for (var c = 0; c < cols; c++) {
          var idx = r * cols + c;
          var organic = fbm(c * 0.165 + state.phaseX, r * 0.165 + state.phaseY, state.seed);
          var sparkle = hash2d(c, r, state.seed + 13);
          var th = fromBottom * 0.52 + organic * 0.38 + sparkle * 0.10;
          thresholds[idx] = th;
          glyphBias[idx] = hash2d(c, r, state.seed + 59);
          if (th < minTh) minTh = th;
          if (th > maxTh) maxTh = th;
        }
      }

      var span = maxTh - minTh || 1;
      for (var i = 0; i < total; i++) {
        thresholds[i] = (thresholds[i] - minTh) / span;
      }

      state.thresholds = thresholds;
      state.glyphBias = glyphBias;
    }

    function measure() {
      var w = box.clientWidth;
      var h = box.clientHeight;
      if (w <= 0 || h <= 0) return;

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var boxRect = box.getBoundingClientRect();
      var artRect = artwork.getBoundingClientRect();

      state.artX = artRect.left - (boxRect.left + box.clientLeft);
      state.artY = artRect.top - (boxRect.top + box.clientTop);
      state.artW = artRect.width;
      state.artH = artRect.height;

      var sizeChanged =
        Math.abs(w - state.width) > 0.5 ||
        Math.abs(h - state.height) > 0.5 ||
        dpr !== state.dpr;

      if (sizeChanged) {
        state.width = w;
        state.height = h;
        state.dpr = dpr;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        rebuildGrid();
      }
    }

    function draw(progress) {
      var c2d = state.ctx;
      var w = state.width;
      var h = state.height;
      if (w <= 0 || h <= 0) return;

      c2d.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      c2d.clearRect(0, 0, w, h);

      if (progress <= 0.001) {
        return;
      }

      var theme = getTheme();
      var fillColor = theme === "klein" ? PAPER_LIGHT : KLEIN_BLUE;
      var revealImg = theme === "klein" ? state.lightImg : state.kleinImg;

      c2d.globalCompositeOperation = "source-over";
      c2d.fillStyle = fillColor;

      if (progress >= 0.999) {
        c2d.fillRect(0, 0, w, h);
      } else {
        var cols = state.cols;
        var rows = state.rows;
        var cw = state.cw;
        var ch = state.ch;
        var s = Math.min(cw, ch);
        var thresholds = state.thresholds;
        var glyphBias = state.glyphBias;
        var sweep = progress * (1 + WAVE_BAND);
        var invBand = 1 / WAVE_BAND;
        var tau = Math.PI * 2;

        // Subtle live shimmer across the frontier so cells feel digitally alive
        var pulse = progress * 6.0;

        c2d.beginPath();
        for (var r = 0; r < rows; r++) {
          var y0 = r * ch;
          var cy = y0 + ch * 0.5;
          var iy0 = Math.floor(y0);
          var ih = Math.ceil(y0 + ch) - iy0;

          for (var c = 0; c < cols; c++) {
            var idx = r * cols + c;
            var th = thresholds[idx];
            var v = (sweep - th) * invBand;
            if (v <= 0.06) continue;

            var x0 = c * cw;
            var cx = x0 + cw * 0.5;

            if (v >= 0.92) {
              var ix0 = Math.floor(x0);
              var iw = Math.ceil(x0 + cw) - ix0;
              c2d.rect(ix0, iy0, iw, ih);
            } else if (v >= 0.72) {
              // Dense pixel square with crisp micro-gutter (Base grid lock-in)
              var sqLarge = s * 0.86;
              c2d.rect(cx - sqLarge * 0.5, cy - sqLarge * 0.5, sqLarge, sqLarge);
            } else if (v >= 0.52) {
              // Iconic Base pixel square with clean breathing gutter
              var sqMid = s * 0.74;
              c2d.rect(cx - sqMid * 0.5, cy - sqMid * 0.5, sqMid, sqMid);
            } else if (v >= 0.34) {
              // Mixed Base frontier: circles and crisp squares side by side
              if (glyphBias[idx] < 0.52) {
                var rFull = s * 0.39;
                c2d.moveTo(cx + rFull, cy);
                c2d.arc(cx, cy, rFull, 0, tau);
              } else {
                var sqSm = s * 0.64;
                c2d.rect(cx - sqSm * 0.5, cy - sqSm * 0.5, sqSm, sqSm);
              }
            } else if (v >= 0.18) {
              // Medium Base circular dot
              var rMed = s * 0.30;
              c2d.moveTo(cx + rMed, cy);
              c2d.arc(cx, cy, rMed, 0, tau);
            } else {
              // Leading-edge micro-dot / digital spark
              var flicker = Math.sin(pulse + glyphBias[idx] * 12.0);
              if (flicker > -0.35) {
                var rDot = s * 0.17;
                c2d.moveTo(cx + rDot, cy);
                c2d.arc(cx, cy, rDot, 0, tau);
              }
            }
          }
        }
        c2d.fill();
      }

      if (revealImg.complete && revealImg.naturalWidth > 0) {
        c2d.globalCompositeOperation = "source-atop";
        c2d.drawImage(revealImg, state.artX, state.artY, state.artW, state.artH);
        c2d.globalCompositeOperation = "source-over";
      }
    }

    function step(now) {
      var elapsed = now - state.animStart;
      var rawT = state.animDuration > 0 ? clamp(elapsed / state.animDuration, 0, 1) : 1;
      var eased =
        state.targetProgress > state.fromProgress
          ? easeOutPower(rawT)
          : easeInOutQuad(rawT);

      state.progress =
        state.fromProgress + (state.targetProgress - state.fromProgress) * eased;

      draw(state.progress);

      if (rawT < 1) {
        state.rafId = window.requestAnimationFrame(step);
      } else {
        state.progress = state.targetProgress;
        state.rafId = 0;
        draw(state.progress);
      }
    }

    function animateTo(target) {
      measure();

      if (prefersReducedMotion()) {
        if (state.rafId) {
          window.cancelAnimationFrame(state.rafId);
          state.rafId = 0;
        }
        state.progress = target;
        state.targetProgress = target;
        draw(target);
        return;
      }

      var distance = Math.abs(target - state.progress);
      if (distance < 0.001) {
        state.progress = target;
        draw(target);
        return;
      }

      // Gently refresh the organic noise phase when starting from rest
      if (target === 1 && state.progress <= 0.01) {
        state.phaseX += 1.37;
        state.phaseY += 0.91;
        rebuildGrid();
      }

      state.fromProgress = state.progress;
      state.targetProgress = target;
      state.animStart = performance.now();
      var fullDuration = target > state.fromProgress ? ENTER_DURATION : LEAVE_DURATION;
      state.animDuration = Math.max(140, fullDuration * distance);

      if (!state.rafId) {
        state.rafId = window.requestAnimationFrame(step);
      }
    }

    function setActive(active) {
      if (state.hovered === active) return;
      state.hovered = active;
      cardLink.classList.toggle("is-matrix-active", active);
      animateTo(active ? 1 : 0);
    }

    cardLink.addEventListener("pointerenter", function (e) {
      if (e.pointerType === "touch") return;
      setActive(true);
    });

    cardLink.addEventListener("pointerleave", function (e) {
      if (e.pointerType === "touch") return;
      setActive(false);
    });

    cardLink.addEventListener("focusin", function () {
      if (cardLink.matches(":focus-visible")) {
        setActive(true);
      }
    });

    cardLink.addEventListener("focusout", function () {
      setActive(false);
    });

    [lightImg, kleinImg].forEach(function (img) {
      if (!img.complete) {
        img.addEventListener("load", function () {
          if (state.progress > 0) {
            measure();
            draw(state.progress);
          }
        });
      }
    });

    if (typeof ResizeObserver !== "undefined") {
      var ro = new ResizeObserver(function () {
        measure();
        if (state.progress > 0) {
          draw(state.progress);
        }
      });
      ro.observe(box);
    }

    measure();

    return {
      refresh: function () {
        measure();
        draw(state.progress);
      }
    };
  }

  var links = document.querySelectorAll(".project-card-link");
  var controllers = [];
  links.forEach(function (link, idx) {
    var ctrl = initCardMatrix(link, idx);
    if (ctrl) controllers.push(ctrl);
  });

  var themeObserver = new MutationObserver(function () {
    controllers.forEach(function (ctrl) {
      ctrl.refresh();
    });
  });

  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"]
  });
})();
