// A procedural illustration. It never receives mailbox data.
export function initMailSculpture() {
  try { startSculpture(); } catch {
    // Some privacy-focused browsers disable canvas. Analysis remains available.
    const art = document.querySelector('.signal-art');
    if (art) art.hidden = true;
  }
}

function startSculpture() {
  if (!window.ResizeObserver || !window.IntersectionObserver) return;
  const canvas = document.getElementById('mail-sculpture');
  const toggle = document.getElementById('motion-toggle');
  const ctx = canvas?.getContext('2d');
  if (!ctx || !toggle) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const cols = 112, rows = 76, count = cols * rows;
  const depth = new Float32Array(count), light = new Float32Array(count);
  const ink = new Uint8Array(count), symbols = new Array(count);
  const ramp = ' .·:+*%#@';
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  let manuallyPaused = false;
  let paused = motion.matches, visible = true, frame = 0, last = 0, time = 2.4;
  let pointerX = 0, pointerY = 0, tiltX = 0, tiltY = 0;
  const palette = ['#566b46', '#bce783', '#e8f5d8', '#86b9a5'];

  function project([x, y, z]) {
    const yaw = -.4 + Math.sin(time * .28) * .2 + tiltX;
    const pitch = -.17 + tiltY;
    const roll = -.18 + Math.sin(time * .21) * .045;
    let a = x * Math.cos(yaw) + z * Math.sin(yaw);
    let c = -x * Math.sin(yaw) + z * Math.cos(yaw);
    let b = y * Math.cos(pitch) - c * Math.sin(pitch);
    c = y * Math.sin(pitch) + c * Math.cos(pitch);
    const scale = 4.8 / (4.8 - c);
    return [(a * Math.cos(roll) - b * Math.sin(roll)) * scale * 22 + cols * .49,
      (a * Math.sin(roll) + b * Math.cos(roll)) * scale * 15.4 + rows * .55, c];
  }
  function dot(x, y, z, value, color, symbol) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= cols || y >= rows) return;
    const i = y * cols + x;
    if (z < depth[i]) return;
    depth[i] = z; light[i] = value; ink[i] = color; symbols[i] = symbol;
  }
  function line(a, b, value, color, symbol) {
    const steps = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * 1.5);
    for (let n = 0; n <= steps; n++) {
      const t = steps ? n / steps : 0;
      dot(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t + .015, value, color, symbol);
    }
  }
  function face(points, value, color) {
    const p = points.map(project);
    for (let n = 1; n < p.length - 1; n++) {
      const [a, b, c] = [p[0], p[n], p[n + 1]];
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < .001) continue;
      for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(rows - 1, Math.ceil(Math.max(a[1], b[1], c[1]))); y++) {
        for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(cols - 1, Math.ceil(Math.max(a[0], b[0], c[0]))); x++) {
          const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
          const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
          if (u >= 0 && v >= 0 && u + v <= 1) {
            const dither = (bayer[(y % 4) * 4 + x % 4] / 16 - .5) * .3;
            dot(x, y, a[2] * u + b[2] * v + c[2] * (1 - u - v), value + dither, color);
          }
        }
      }
    }
    p.forEach((a, i) => line(a, p[(i + 1) % p.length], .8, color));
  }
  function render() {
    depth.fill(-100); light.fill(0); ink.fill(0); symbols.fill(undefined);
    // Thin orbital traces frame the object without implying real analysis.
    for (let orbit = 0; orbit < 2; orbit++) {
      for (let n = 0; n < 160; n++) {
        const a = n / 160 * Math.PI * 2;
        const x = Math.cos(a) * 2.05, z = Math.sin(a) * 1.5;
        const p = project([x, .48 + z * (.25 + orbit * .28), z]);
        dot(...p, .18, 0, n % 5 === 0 ? '+' : '·');
      }
    }
    const open = .72 + Math.sin(time * .55) * .22;
    const flap = open * Math.PI;
    const left = [-1.42, -.5, 0], right = [1.42, -.5, 0];
    face([left, right, [1.42, .98, 0], [-1.42, .98, 0]], .25, 0);
    face([left, right, [0, -.5 + Math.cos(flap) * 1.5, -Math.sin(flap) * 1.5]], .36, 1);
    const rise = .3 + open * .6;
    face([[-1.12, -.5 - rise, .07], [1.12, -.5 - rise, .07], [1.12, .8, .07], [-1.12, .8, .07]], .52, 2);
    // Typeset marks on the letter are fixed decoration, never imported text.
    for (let n = 0; n < 4; n++) {
      const y = -.5 - rise + .24 + n * .15;
      line(project([-.83, y, .09]), project([n === 3 ? .1 : .72, y, .09]), .2, 3, '─');
    }
    face([[-1.42, -.5, .16], [0, .36, .24], [-1.42, .98, .16]], .37, 1);
    face([[1.42, -.5, .16], [1.42, .98, .16], [0, .36, .24]], .55, 1);
    face([[-1.42, .98, .16], [0, -.04, .3], [1.42, .98, .16]], .63, 1);
    // A slow stream of glyphs leaves the illustrated letter.
    for (let n = 0; n < 52; n++) {
      const t = (n / 52 + time * .045) % 1;
      const spread = Math.sin(n * 127.1) * .4;
      const p = project([.4 + t * 1.8 + spread * t, -1.25 - t * 1.25 + Math.sin(t * 5 + n) * .15, -.25 + spread]);
      dot(...p, (1 - t) * .6, n % 3 === 0 ? 2 : 1, '·:+01'[n % 5]);
    }
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const cw = w / cols, ch = h / rows;
    ctx.font = `${ch * .94}px "SFMono-Regular", Consolas, monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < count; i++) {
      if (light[i] <= .03) continue;
      const char = symbols[i] ?? ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(light[i] * ramp.length)))];
      ctx.fillStyle = palette[ink[i]];
      ctx.globalAlpha = symbols[i] ? Math.min(1, light[i] * 1.8 + .15) : 1;
      ctx.fillText(char, (i % cols + .5) * cw, (Math.floor(i / cols) + .5) * ch);
    }
    ctx.globalAlpha = 1;
  }
  function tick(now) {
    if (now - last >= 50) {
      time += Math.min((now - last) / 1000, .08); last = now;
      tiltX += (pointerX - tiltX) * .08; tiltY += (pointerY - tiltY) * .08;
      render();
    }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame); frame = 0; last = performance.now();
    toggle.textContent = paused ? 'Play animation' : 'Pause animation';
    if (!paused && visible && !document.hidden) frame = requestAnimationFrame(tick);
    else render();
  }
  toggle.hidden = false;
  toggle.addEventListener('click', () => { paused = !paused; manuallyPaused = paused; sync(); });
  motion.addEventListener('change', () => { paused = motion.matches || manuallyPaused; pointerX = pointerY = tiltX = tiltY = 0; sync(); });
  document.addEventListener('visibilitychange', sync);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(canvas);
  canvas.addEventListener('pointermove', event => {
    if (paused || motion.matches || event.pointerType === 'touch') return;
    const rect = canvas.getBoundingClientRect();
    pointerX = ((event.clientX - rect.left) / rect.width - .5) * .5;
    pointerY = ((event.clientY - rect.top) / rect.height - .5) * .25;
  });
  canvas.addEventListener('pointerleave', () => { pointerX = pointerY = 0; });
  new ResizeObserver(() => {
    const width = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 2));
    if (width && width !== canvas.width) { canvas.width = width; canvas.height = Math.round(width / 1.09); render(); }
  }).observe(canvas);
  render(); sync();
}
