'use strict';
// Simple canvas confetti for the "all done" celebration.
(function () {
  const COLORS = ['#22c55e', '#6d5dfc', '#ffb547', '#ff5a7e', '#38bdf8', '#a3e635', '#f472b6', '#ffffff'];
  let raf = 0;
  let pieces = [];
  let canvas = null;
  let ctx = null;

  function resize() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function spawn(count, fromX, fromY, spread, power) {
    for (let i = 0; i < count; i++) {
      const angle = (-Math.PI / 2) + (Math.random() - 0.5) * spread;
      const speed = power * (0.45 + Math.random() * 0.75);
      pieces.push({
        x: fromX, y: fromY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        w: 6 + Math.random() * 7,
        h: 9 + Math.random() * 9,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.35,
        tilt: Math.random() * Math.PI * 2,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        shape: Math.random() < 0.25 ? 'circle' : 'rect',
        life: 0,
      });
    }
  }

  function frame() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    pieces.forEach((p) => {
      p.life++;
      p.vy += 0.32;
      p.vx *= 0.985;
      p.vy *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.tilt += 0.12;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.w / 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.scale(1, Math.cos(p.tilt));
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    });
    pieces = pieces.filter((p) => p.y < h + 40);
    if (pieces.length) raf = requestAnimationFrame(frame);
    else raf = 0;
  }

  window.Confetti = {
    start(el) {
      canvas = el;
      ctx = canvas.getContext('2d');
      resize();
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      pieces = [];
      spawn(140, w * 0.15, h + 10, 0.9, Math.max(18, h / 28));
      spawn(140, w * 0.85, h + 10, 0.9, Math.max(18, h / 28));
      spawn(80, w * 0.5, h * 0.42, Math.PI * 2, 13);
      setTimeout(() => { if (canvas) spawn(90, w * 0.5, h + 10, 1.2, Math.max(17, h / 30)); }, 650);
      if (!raf) raf = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      pieces = [];
      if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
  window.addEventListener('resize', resize);
})();
