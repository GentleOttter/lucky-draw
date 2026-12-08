(function (root) {
  'use strict';

  const L = root.LuckyLogic;

  const PALETTE = [
    'hsl(14 48% 40%)',
    'hsl(38 52% 36%)',
    'hsl(84 40% 33%)',
    'hsl(150 40% 30%)',
    'hsl(178 48% 28%)',
    'hsl(204 44% 34%)'
  ];
  const BLANK_COLOR = '#2a2d2b';
  const REARRANGE_DURATION = 300;

  function assignColors(segments) {
    const colors = [];
    let paletteIndex = -1;
    for (const segment of segments) {
      if (segment.blank) {
        colors.push(BLANK_COLOR);
      } else {
        paletteIndex = (paletteIndex + 1) % PALETTE.length;
        colors.push(PALETTE[paletteIndex]);
      }
    }
    const last = colors.length - 1;
    if (last > 1 && colors[0] === colors[last]) {
      colors[last] = PALETTE.find((color) => color !== colors[0] && color !== colors[last - 1]);
    }
    return colors;
  }

  function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    const chars = Array.from(text);
    let low = 0;
    let high = chars.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= maxWidth) low = mid;
      else high = mid - 1;
    }
    return chars.slice(0, low).join('') + '…';
  }

  function easeOut(progress) {
    return 1 - Math.pow(1 - progress, 3);
  }

  function createWheel(canvas, { onPointerSegment }) {
    const ctx = canvas.getContext('2d');
    const buffer = document.createElement('canvas');
    const bufferCtx = buffer.getContext('2d');
    const styles = getComputedStyle(document.documentElement);
    const fontFamily = styles.getPropertyValue('--font-display').trim();
    const lineColor = styles.getPropertyValue('--bg').trim();
    const inkColor = styles.getPropertyValue('--ink').trim();
    const pointerColor = styles.getPropertyValue('--alert').trim();

    let segments = [];
    let colors = [];
    let theta = 0;
    let size = 0;
    let ratio = 1;
    let pointerIndex = -1;
    let busy = false;

    function radius() {
      return (size / 2) * 0.93;
    }

    function drawLabel(c, segment, mid, segmentAngle, r) {
      const text = segment.blank ? '꽝' : segment.label;
      const suffix = segment.blank ? '' : ` ×${segment.quantity}`;
      const fontSize = Math.max(11, Math.min(r * 0.11, segmentAngle * r * 0.7 * 0.45));
      // 중심에 가까울수록 칸이 좁아지므로 글자 높이가 들어가는 지점까지만 쓴다.
      const innerRadius = Math.max(r * 0.2, (fontSize * 1.2) / segmentAngle);
      const maxWidth = r * 0.92 - innerRadius;
      const onLeftHalf = Math.cos(mid) < 0;

      c.save();
      // 왼쪽 절반은 글자가 거꾸로 서므로 180도 돌려서 항상 바르게 읽히게 한다.
      c.rotate(onLeftHalf ? mid + Math.PI : mid);
      c.font = `700 ${fontSize}px ${fontFamily}`;
      c.textAlign = onLeftHalf ? 'left' : 'right';
      c.textBaseline = 'middle';
      c.fillStyle = '#ffffff';
      const suffixWidth = c.measureText(suffix).width;
      const shown = fitText(c, text, Math.max(maxWidth - suffixWidth, fontSize * 2));
      c.fillText(shown + suffix, onLeftHalf ? -r * 0.92 : r * 0.92, 0);
      c.restore();
    }

    function renderBuffer() {
      const c = bufferCtx;
      const center = size / 2;
      const r = radius();
      const count = segments.length;
      const segmentAngle = L.TWO_PI / count;
      const showLabels = count <= L.MAX_LABELED_SEGMENTS;

      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, size, size);
      c.translate(center, center);

      segments.forEach((segment, i) => {
        const start = i * segmentAngle;
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, r, start, start + segmentAngle);
        c.closePath();
        c.fillStyle = colors[i];
        c.fill();
        c.lineWidth = 2;
        c.strokeStyle = lineColor;
        c.stroke();
        if (showLabels) drawLabel(c, segment, start + segmentAngle / 2, segmentAngle, r);
      });

      c.beginPath();
      c.arc(0, 0, r, 0, L.TWO_PI);
      c.lineWidth = Math.max(4, r * 0.025);
      c.strokeStyle = inkColor;
      c.stroke();
    }

    function draw(scale = 1, alpha = 1) {
      if (size === 0) return;
      const center = size / 2;
      const r = radius();

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, size, size);

      ctx.save();
      ctx.translate(center, center);
      ctx.rotate(theta);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.drawImage(buffer, -center, -center, size, size);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(center, center, r * 0.07, 0, L.TWO_PI);
      ctx.fillStyle = inkColor;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(center, center - r + r * 0.06);
      ctx.lineTo(center - r * 0.065, center - r - r * 0.05);
      ctx.lineTo(center + r * 0.065, center - r - r * 0.05);
      ctx.closePath();
      ctx.fillStyle = pointerColor;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = lineColor;
      ctx.stroke();
    }

    function notifyPointer() {
      if (segments.length === 0) return;
      const index = L.segmentAtPointer(theta, segments.length);
      if (index !== pointerIndex) {
        pointerIndex = index;
        onPointerSegment(index);
      }
    }

    function resize(cssSize) {
      size = Math.max(0, Math.floor(cssSize));
      ratio = window.devicePixelRatio || 1;
      for (const target of [canvas, buffer]) {
        target.width = Math.round(size * ratio);
        target.height = Math.round(size * ratio);
      }
      canvas.style.width = `${size}px`;
      canvas.style.height = `${size}px`;
      if (segments.length > 0 && size > 0) renderBuffer();
      draw();
    }

    function setSegments(nextSegments, { animate = false } = {}) {
      segments = nextSegments;
      colors = assignColors(segments);
      pointerIndex = -1;
      if (size > 0) renderBuffer();
      notifyPointer();
      if (!animate) {
        draw();
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        let startTime = null;
        function frame(now) {
          startTime = startTime ?? now;
          const progress = Math.min((now - startTime) / REARRANGE_DURATION, 1);
          const eased = easeOut(progress);
          draw(0.9 + 0.1 * eased, 0.4 + 0.6 * eased);
          if (progress < 1) requestAnimationFrame(frame);
          else resolve();
        }
        requestAnimationFrame(frame);
      });
    }

    function spin(targetTheta, duration) {
      if (busy) return Promise.resolve();
      busy = true;
      const startTheta = theta;
      return new Promise((resolve) => {
        let startTime = null;
        function frame(now) {
          startTime = startTime ?? now;
          const progress = Math.min((now - startTime) / duration, 1);
          theta = startTheta + (targetTheta - startTheta) * easeOut(progress);
          if (progress >= 1) theta = L.normalizeAngle(targetTheta);
          draw();
          notifyPointer();
          if (progress < 1) {
            requestAnimationFrame(frame);
          } else {
            busy = false;
            resolve();
          }
        }
        requestAnimationFrame(frame);
      });
    }

    return {
      resize,
      setSegments,
      spin,
      getTheta: () => theta
    };
  }

  root.LuckyWheel = { createWheel };
})(window);
