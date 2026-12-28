import { useEffect, useRef } from 'react';
import { isLowPowerDevice, prefersReducedMotion } from '../lib/motion';

function buildProteinBackbone(pointCount) {
  const points = [];
  // Generate a 4-helix folded globular protein ribbon in 3D space
  for (let i = 0; i < pointCount; i++) {
    const t = i / (pointCount - 1);
    const phase = t * Math.PI * 2;
    // Macro 4-lobe fold path
    const macroX = Math.sin(phase * 2) * 1.15 + Math.cos(phase) * 0.55;
    const macroY = (t - 0.5) * 2.5 + Math.sin(phase * 3) * 0.35;
    const macroZ = Math.cos(phase * 2) * 1.05 + Math.sin(phase) * 0.45;

    // Alpha-helical coil around the fold
    const helixAngle = t * Math.PI * 22;
    const helixRadius = 0.28 + 0.08 * Math.sin(phase * 4);
    const x = macroX + Math.cos(helixAngle) * helixRadius;
    const y = macroY + Math.sin(helixAngle * 0.5) * 0.12;
    const z = macroZ + Math.sin(helixAngle) * helixRadius;

    points.push({ x, y, z, t });
  }
  return points;
}

export default function LoginProteinBackdrop() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      return;
    }
    if (!ctx) return;

    const reduced = prefersReducedMotion();
    const lowPower = isLowPowerDevice();
    const pointCount = lowPower ? 72 : 128;
    const backbone = buildProteinBackbone(pointCount);

    let width = 0;
    let height = 0;
    let animId = null;
    let angleY = 0.55;
    let angleX = 0.28;
    let lastFrameTime = 0;

    const resize = () => {
      const dpr = lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth || 1024;
      height = window.innerHeight || 768;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const renderFrame = (timestamp) => {
      if (!reduced && lowPower && timestamp - lastFrameTime < 33) {
        animId = requestAnimationFrame(renderFrame);
        return;
      }
      lastFrameTime = timestamp;

      ctx.clearRect(0, 0, width, height);

      // Soft studio depth glow behind the protein
      const cx = width * 0.5;
      const cy = height * 0.5;
      const scale = Math.min(width, height) * (width > 1600 ? 0.25 : 0.27);

      const bgGlow = ctx.createRadialGradient(cx, cy, scale * 0.08, cx, cy, scale * 2.1);
      bgGlow.addColorStop(0, 'rgba(99, 102, 241, 0.22)');
      bgGlow.addColorStop(0.45, 'rgba(6, 182, 212, 0.09)');
      bgGlow.addColorStop(1, 'rgba(10, 10, 14, 0)');
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, width, height);

      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const cosX = Math.cos(angleX);
      const sinX = Math.sin(angleX);

      // Transform and project all backbone vertices
      const projected = backbone.map((p) => {
        const rx = p.x * cosY - p.z * sinY;
        const rz1 = p.x * sinY + p.z * cosY;
        const ry = p.y * cosX - rz1 * sinX;
        const rz = p.y * sinX + rz1 * cosX;

        const cameraDist = 5.4;
        const perspective = cameraDist / (cameraDist + rz);
        return {
          sx: cx + rx * scale * perspective,
          sy: cy + ry * scale * perspective,
          z: rz,
          perspective,
          t: p.t,
        };
      });

      // Build depth-sorted ribbon segments
      const segments = [];
      for (let i = 0; i < projected.length - 1; i++) {
        const a = projected[i];
        const b = projected[i + 1];
        segments.push({
          a,
          b,
          avgZ: (a.z + b.z) * 0.5,
          idx: i,
        });
      }
      segments.sort((u, v) => v.avgZ - u.avgZ);

      for (const seg of segments) {
        const { a, b, avgZ, idx } = seg;
        // Depth factor: 0 (far back) to 1 (closest to camera)
        const depth = Math.max(0.15, Math.min(1, (2.2 - avgZ) / 4.2));
        const hue = 190 + a.t * 85; // Cyan -> Indigo -> Violet
        const lightness = 42 + depth * 28;
        const alpha = 0.14 + depth * 0.52;

        // Main smooth ribbon stroke
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(2, (lowPower ? 7 : 10) * a.perspective * (0.55 + depth * 0.6));
        ctx.strokeStyle = `hsla(${hue}, 82%, ${lightness}%, ${alpha})`;
        ctx.stroke();

        // Soft studio specular highlight along ribbon edge
        if (!lowPower && depth > 0.45) {
          ctx.beginPath();
          ctx.moveTo(a.sx - 1.5, a.sy - 1.5);
          ctx.lineTo(b.sx - 1.5, b.sy - 1.5);
          ctx.lineWidth = Math.max(1, 2.2 * a.perspective);
          ctx.strokeStyle = `rgba(224, 242, 254, ${alpha * 0.45})`;
          ctx.stroke();
        }

        // Periodic alpha-carbon spheres for structural depth
        if (idx % (lowPower ? 6 : 4) === 0) {
          const r = Math.max(2, (lowPower ? 4.5 : 6.2) * a.perspective * (0.6 + depth * 0.5));
          const sphereGrad = ctx.createRadialGradient(
            a.sx - r * 0.35,
            a.sy - r * 0.35,
            r * 0.1,
            a.sx,
            a.sy,
            r
          );
          sphereGrad.addColorStop(0, `hsla(${hue}, 95%, 86%, ${Math.min(0.85, alpha + 0.18)})`);
          sphereGrad.addColorStop(0.55, `hsla(${hue}, 82%, 56%, ${alpha})`);
          sphereGrad.addColorStop(1, `hsla(${hue}, 75%, 24%, ${alpha * 0.35})`);

          ctx.beginPath();
          ctx.arc(a.sx, a.sy, r, 0, Math.PI * 2);
          ctx.fillStyle = sphereGrad;
          ctx.fill();
        }
      }

      if (!reduced) {
        angleY += lowPower ? 0.004 : 0.0028;
        angleX = 0.28 + Math.sin(angleY * 0.5) * 0.12;
        animId = requestAnimationFrame(renderFrame);
      }
    };

    if (reduced) {
      renderFrame(0);
    } else {
      animId = requestAnimationFrame(renderFrame);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (animId !== null) {
        cancelAnimationFrame(animId);
      }
    };
  }, []);

  return (
    <div className="login-protein-backdrop" aria-hidden="true" data-testid="login-protein-backdrop">
      <canvas ref={canvasRef} className="login-protein-canvas" />
    </div>
  );
}
