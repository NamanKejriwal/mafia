import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, ArrowLeft, Settings2, Square } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot, type Role } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

export interface GameOverScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onLeaveRoom: () => Promise<void>;
}

type EndMode = 'CITY_WIN' | 'CITY_LOSE' | 'MAFIA_WIN' | 'MAFIA_LOSE' | 'HOST_ENDED';

function formatDuration(durationSec: number): string {
  const safe = Math.max(0, Math.floor(durationSec));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

const ROLE_STYLES: Record<Role, { label: string; avatar: string; pill: string }> = {
  KILLER: {
    label: 'Killer',
    avatar: 'border-[#9e3f35]/70 bg-[#2c1411] text-[#ef8d82]',
    pill: 'border-[#9e3f35]/55 bg-[#2a1310] text-[#ef8d82]',
  },
  DOCTOR: {
    label: 'Doctor',
    avatar: 'border-[#3b6a9e]/70 bg-[#111e2c] text-[#7eb8f7]',
    pill: 'border-[#3b6a9e]/50 bg-[#101c29] text-[#7eb8f7]',
  },
  POLICE: {
    label: 'Police',
    avatar: 'border-[#8c703b]/70 bg-[#241c10] text-[#eac88a]',
    pill: 'border-ochre/40 bg-[#221b10] text-[#eac88a]',
  },
  VILLAGER: {
    label: 'Villager',
    avatar: 'border-hairline bg-surface/80 text-stone',
    pill: 'border-hairline bg-black/35 text-stone',
  },
};

function drawFourPointStar(ctx: CanvasRenderingContext2D, s: number) {
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s * 0.28, -s * 0.28);
  ctx.lineTo(s, 0);
  ctx.lineTo(s * 0.28, s * 0.28);
  ctx.lineTo(0, s);
  ctx.lineTo(-s * 0.28, s * 0.28);
  ctx.lineTo(-s, 0);
  ctx.lineTo(-s * 0.28, -s * 0.28);
  ctx.closePath();
  ctx.fill();
}

export function GameOverScreen({ snapshot, onOpenHostMenu, onLeaveRoom }: GameOverScreenProps) {
  const { me, gameOver } = snapshot;
  const scopeRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeTab, setActiveTab] = useState<'cast' | 'timeline'>('cast');
  const [restarting, setRestarting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const winner = gameOver?.winner ?? 'HOST_ENDED';
  const mode: EndMode =
    winner === 'HOST_ENDED'
      ? 'HOST_ENDED'
      : winner === 'CITY'
        ? me.team === 'MAFIA'
          ? 'CITY_LOSE'
          : 'CITY_WIN'
        : me.team === 'MAFIA'
          ? 'MAFIA_WIN'
          : 'MAFIA_LOSE';

  const isWin = mode === 'CITY_WIN' || mode === 'MAFIA_WIN';
  const isLose = mode === 'CITY_LOSE' || mode === 'MAFIA_LOSE';
  const hasTimeline = Boolean(
    gameOver && (gameOver.nightRecords.length > 0 || gameOver.voteHistory.length > 0),
  );

  // Full-screen DPR-scaled Canvas 2D physics engine (zero confetti on losing modes)
  useEffect(() => {
    if (!gameOver || mode === 'HOST_ENDED' || prefersReducedMotion()) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let width = 390;
    let height = 844;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width || 390);
      height = Math.max(1, rect.height || 844);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    const timers: number[] = [];

    if (mode === 'CITY_WIN' || mode === 'MAFIA_WIN') {
      type WinParticle =
        | {
            kind: 'mote' | 'ember';
            x: number;
            y: number;
            vx: number;
            vy: number;
            r: number;
            phase: number;
            color: string;
          }
        | {
            kind: 'ribbon' | 'star';
            x: number;
            y: number;
            vx: number;
            vy: number;
            w: number;
            h: number;
            rot: number;
            vr: number;
            tilt: number;
            vt: number;
            gravity: number;
            drag: number;
            color: string;
            alpha: number;
            decay: number;
          };

      const particles: WinParticle[] = [];
      const colors =
        mode === 'CITY_WIN'
          ? ['#7ef0a6', '#f5d07a', '#fff6dc', '#4fd188', '#e5b95c']
          : ['#f5d07a', '#ef5345', '#ffe6b8', '#c43227', '#ffd166'];

      const spawnBurst = (
        cx: number,
        cy: number,
        count: number,
        power: number,
        spread: number,
        baseAngle: number,
      ) => {
        for (let i = 0; i < count; i++) {
          const a = baseAngle + (Math.random() - 0.5) * spread;
          const sp = power * (0.45 + Math.random() * 0.78);
          const isStar = Math.random() < 0.24;
          particles.push({
            kind: isStar ? 'star' : 'ribbon',
            x: cx,
            y: cy,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp - (isStar ? 1.2 : 2.1),
            w: isStar ? 4 + Math.random() * 4 : 5 + Math.random() * 7,
            h: isStar ? 4 : 2.8 + Math.random() * 3.2,
            rot: Math.random() * Math.PI * 2,
            vr: (Math.random() - 0.5) * 0.26,
            tilt: Math.random() * Math.PI * 2,
            vt: 0.1 + Math.random() * 0.18,
            gravity: isStar ? 0.13 : 0.17 + Math.random() * 0.06,
            drag: 0.985,
            color: colors[i % colors.length] ?? '#f5d07a',
            alpha: 1,
            decay: (mode === 'CITY_WIN' ? 0.0045 : 0.0046) + Math.random() * 0.004,
          });
        }
      };

      const ambientCount = mode === 'CITY_WIN' ? 20 : 24;
      for (let i = 0; i < ambientCount; i++) {
        particles.push({
          kind: mode === 'CITY_WIN' ? 'mote' : 'ember',
          x: Math.random() * width,
          y: 120 + Math.random() * Math.max(120, height - 160),
          vx: (Math.random() - 0.5) * (mode === 'CITY_WIN' ? 0.35 : 0.45),
          vy: mode === 'CITY_WIN' ? -0.35 - Math.random() * 0.65 : -0.7 - Math.random() * 1.15,
          r: 1.5 + Math.random() * (mode === 'CITY_WIN' ? 2.2 : 2.4),
          phase: Math.random() * Math.PI * 2,
          color:
            mode === 'CITY_WIN'
              ? i % 2 === 0
                ? '#7ef0a6'
                : '#f5d07a'
              : i % 3 === 0
                ? '#f5d07a'
                : '#ef5345',
        });
      }

      // Wave 1: center supernova
      spawnBurst(width / 2, 168, mode === 'CITY_WIN' ? 90 : 85, 9.6, Math.PI * 2, 0);
      // Wave 2: twin side cannons
      timers.push(
        window.setTimeout(() => {
          spawnBurst(18, height * 0.62, mode === 'CITY_WIN' ? 38 : 36, 12.2, 0.72, -Math.PI * 0.34);
          spawnBurst(
            width - 18,
            height * 0.62,
            mode === 'CITY_WIN' ? 38 : 36,
            12.2,
            0.72,
            -Math.PI * 0.66,
          );
        }, 520),
      );
      // Wave 3: high-altitude sparklers
      timers.push(
        window.setTimeout(
          () => {
            const count = mode === 'CITY_WIN' ? 28 : 26;
            spawnBurst(width * 0.28, 108, count, 6.8, Math.PI * 2, 0);
            spawnBurst(width * 0.72, 100, count, 6.8, Math.PI * 2, 0);
          },
          mode === 'CITY_WIN' ? 980 : 960,
        ),
      );

      const tick = () => {
        ctx.clearRect(0, 0, width, height);
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i]!;
          if (p.kind === 'mote' || p.kind === 'ember') {
            p.x += p.vx + (p.kind === 'ember' ? Math.sin(p.phase) * 0.22 : 0);
            p.y += p.vy;
            p.phase += p.kind === 'ember' ? 0.045 : 0.04;
            if (p.y < -12) {
              p.y = height - 28;
              p.x = Math.random() * width;
            }
            ctx.save();
            ctx.globalAlpha =
              (p.kind === 'ember' ? 0.28 : 0.22) + (Math.sin(p.phase) * 0.5 + 0.5) * 0.5;
            ctx.fillStyle = p.color;
            ctx.shadowColor = p.color;
            ctx.shadowBlur = p.kind === 'ember' ? 10 : 8;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            continue;
          }

          if (p.kind !== 'ribbon' && p.kind !== 'star') continue;

          p.vx *= p.drag;
          p.vy = p.vy * p.drag + p.gravity;
          p.x += p.vx;
          p.y += p.vy;
          p.rot += p.vr;
          p.tilt += p.vt;
          p.alpha -= p.decay;
          if (p.alpha <= 0 || p.y > height + 30) {
            particles.splice(i, 1);
            continue;
          }
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          if (p.kind === 'star') {
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 10;
            drawFourPointStar(ctx, p.w);
          } else {
            ctx.scale(1, Math.max(0.18, Math.abs(Math.cos(p.tilt))));
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          }
          ctx.restore();
        }
        rafId = window.requestAnimationFrame(tick);
      };
      tick();
    } else {
      // Losing modes: strictly slow downward rain streaks + subtle dark-grey falling ash
      const rainCount = mode === 'MAFIA_LOSE' ? 48 : 42;
      const ashCount = mode === 'MAFIA_LOSE' ? 30 : 28;
      const rainColor = mode === 'MAFIA_LOSE' ? '#9aa8ba' : '#9aa0a8';
      const ashColor = mode === 'MAFIA_LOSE' ? '#6c737d' : '#6e6862';

      const rain = Array.from({ length: rainCount }, () => ({
        x: Math.random() * (width + 60) - 30,
        y: Math.random() * height,
        len: 18 + Math.random() * 28,
        vy: 4.5 + Math.random() * 4.5,
        vx: -0.85 - Math.random() * 0.5,
        alpha: 0.08 + Math.random() * 0.14,
      }));
      const ash = Array.from({ length: ashCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.34,
        vy: 0.45 + Math.random() * 0.85,
        r: 1.1 + Math.random() * 1.8,
        alpha: 0.14 + Math.random() * 0.24,
        wobble: Math.random() * Math.PI * 2,
      }));

      const tick = () => {
        ctx.clearRect(0, 0, width, height);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineWidth = 1;
        ctx.strokeStyle = rainColor;
        for (const r of rain) {
          r.x += r.vx;
          r.y += r.vy;
          if (r.y > height + 40) {
            r.y = -40;
            r.x = Math.random() * (width + 60) - 30;
          }
          ctx.globalAlpha = r.alpha;
          ctx.beginPath();
          ctx.moveTo(r.x, r.y);
          ctx.lineTo(r.x - r.vx * 2.2, r.y - r.len);
          ctx.stroke();
        }
        ctx.restore();

        ctx.fillStyle = ashColor;
        for (const a of ash) {
          a.wobble += 0.025;
          a.x += a.vx + Math.sin(a.wobble) * 0.2;
          a.y += a.vy;
          if (a.y > height + 10) {
            a.y = -10;
            a.x = Math.random() * width;
          }
          ctx.save();
          ctx.globalAlpha = a.alpha;
          ctx.beginPath();
          ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        rafId = window.requestAnimationFrame(tick);
      };
      tick();
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener('resize', resize);
    };
  }, [mode, Boolean(gameOver)]);

  // GSAP Compositor Choreography
  useGSAP(
    () => {
      if (!gameOver || prefersReducedMotion()) return;
      const scope = scopeRef.current;
      if (!scope) return;

      const tl = gsap.timeline();

      if (mode === 'CITY_WIN' || mode === 'MAFIA_WIN') {
        const strokes = scope.querySelectorAll<SVGGeometryElement>('.go-draw-stroke');
        strokes.forEach((s) => {
          const len = s.getTotalLength();
          gsap.set(s, { strokeDasharray: len, strokeDashoffset: len });
        });

        tl.fromTo(
          '.go-flash',
          { opacity: 0.9, scale: 0.4 },
          { opacity: 0, scale: 1.5, duration: 0.65, ease: 'power2.out' },
          0,
        ).fromTo(
          '.go-rays',
          { opacity: 0, scale: 0.42, rotation: 0 },
          { opacity: 0.85, scale: 1, duration: 0.78, ease: 'power3.out' },
          0.02,
        );

        if (mode === 'MAFIA_WIN') {
          tl.fromTo(
            '.go-slash-1',
            { scaleX: 0, opacity: 0 },
            { scaleX: 1, opacity: 0.96, duration: 0.22, ease: 'power4.inOut' },
            0.04,
          )
            .fromTo(
              '.go-slash-2',
              { scaleX: 0, opacity: 0 },
              { scaleX: 1, opacity: 0.96, duration: 0.22, ease: 'power4.inOut' },
              0.14,
            )
            .to('.go-slash-1, .go-slash-2', { opacity: 0, duration: 0.56, ease: 'power2.out' }, 0.42);
        }

        tl.fromTo(
          '.go-wave',
          { scale: 0.4, opacity: 0.92 },
          { scale: 3.1, opacity: 0, duration: 0.92, stagger: 0.11, ease: 'power2.out' },
          0.04,
        )
          .fromTo(
            '.go-crest-wrap',
            { scale: 0.32, rotation: -14, opacity: 0 },
            { scale: 1, rotation: 0, opacity: 1, duration: 0.62, ease: 'back.out(2.2)' },
            0.05,
          )
          .to(strokes, { strokeDashoffset: 0, duration: 0.7, stagger: 0.11, ease: 'power2.out' }, 0.1)
          .fromTo(
            '.go-ribbon',
            { scale: 0.6, y: 12, opacity: 0 },
            { scale: 1, y: 0, opacity: 1, duration: 0.42, ease: 'back.out(2)' },
            0.22,
          )
          .fromTo(
            '.go-ch',
            { y: 34, rotationX: -85, opacity: 0 },
            { y: 0, rotationX: 0, opacity: 1, duration: 0.56, stagger: 0.038, ease: 'back.out(1.7)' },
            0.24,
          )
          .fromTo(
            '.go-meta',
            { y: 12, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.4, stagger: 0.08, ease: 'power2.out' },
            0.48,
          );

        gsap.to('.go-rays', { rotation: 360, duration: 26, repeat: -1, ease: 'none' });
        gsap.to('.go-crest-wrap', {
          y: -4,
          duration: 2.1,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
          delay: 0.85,
        });
      } else if (mode === 'CITY_LOSE') {
        const crack = scope.querySelector<SVGGeometryElement>('.go-crack');
        if (crack) {
          const len = crack.getTotalLength();
          gsap.set(crack, { strokeDasharray: len, strokeDashoffset: len, opacity: 1 });
        }

        tl.fromTo(
          '.go-light-left',
          { rotation: -26, opacity: 0 },
          { rotation: 18, opacity: 0.9, duration: 0.28, ease: 'power3.out' },
          0,
        )
          .fromTo(
            '.go-light-right',
            { rotation: 26, opacity: 0 },
            { rotation: -18, opacity: 0.9, duration: 0.28, ease: 'power3.out' },
            0,
          )
          .fromTo(
            '.go-crest-wrap',
            { scale: 0.86, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.22, ease: 'power2.out' },
            0,
          );
        if (crack) {
          tl.to(crack, { strokeDashoffset: 0, duration: 0.16, ease: 'power4.in' }, 0.12);
        }
        tl.fromTo('.go-lose-flash', { opacity: 0.88 }, { opacity: 0, duration: 0.56, ease: 'power2.out' }, 0.24)
          .fromTo('.go-vignette', { opacity: 0.95 }, { opacity: 0.58, duration: 1.05, ease: 'power2.out' }, 0.24)
          .to(
            '.go-mask-left',
            { x: -24, y: 12, rotation: -22, opacity: 0.72, transformOrigin: 'center center', duration: 0.72, ease: 'power3.out' },
            0.24,
          )
          .to(
            '.go-mask-right',
            { x: 24, y: 16, rotation: 20, opacity: 0.72, transformOrigin: 'center center', duration: 0.72, ease: 'power3.out' },
            0.24,
          )
          .to(scope, { x: 7, duration: 0.04, yoyo: true, repeat: 6, ease: 'sine.inOut' }, 0.24)
          .to(scope, { x: 0, duration: 0.06 }, 0.52)
          .set('.go-noir-bars', { opacity: 1 }, 0.3)
          .fromTo(
            '.go-noir-bar',
            { scaleY: 0, opacity: 0 },
            { scaleY: 1, opacity: 1, duration: 0.42, stagger: 0.045, ease: 'power4.in' },
            0.32,
          )
          .fromTo(
            '.go-ribbon',
            { scale: 2.2, rotation: -8, opacity: 0 },
            { scale: 1, rotation: -2, opacity: 1, duration: 0.36, ease: 'power4.out' },
            0.34,
          )
          .fromTo(
            '.go-ch',
            { opacity: 0, scale: 0.92, letterSpacing: '0.16em' },
            { opacity: 1, scale: 1, letterSpacing: '0.06em', duration: 0.65, stagger: 0.028, ease: 'power2.out' },
            0.44,
          )
          .fromTo(
            '.go-meta',
            { y: 10, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.44, stagger: 0.08, ease: 'power2.out' },
            0.62,
          );
      } else if (mode === 'MAFIA_LOSE') {
        const crack = scope.querySelector<SVGGeometryElement>('.go-crack');
        if (crack) {
          const len = crack.getTotalLength();
          gsap.set(crack, { strokeDasharray: len, strokeDashoffset: len, opacity: 1 });
        }

        tl.fromTo(
          '.go-crest-wrap',
          { scale: 0.92, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.26, ease: 'power2.out' },
          0,
        );
        if (crack) {
          tl.to(crack, { strokeDashoffset: 0, duration: 0.2, ease: 'power4.in' }, 0.14);
        }
        tl.fromTo('.go-lose-flash', { opacity: 0.65 }, { opacity: 0, duration: 0.56, ease: 'power2.out' }, 0.32)
          .fromTo('.go-vignette', { opacity: 0.92 }, { opacity: 0.66, duration: 1.1, ease: 'power2.out' }, 0.3)
          .to('.go-moon', { opacity: 0.18, scale: 0.85, duration: 1.0, ease: 'power2.out' }, 0.32)
          .to(
            '.go-shield-left',
            { x: -11, y: 12, rotation: -9, opacity: 0.58, transformOrigin: 'center bottom', duration: 0.85, ease: 'power3.out' },
            0.32,
          )
          .to(
            '.go-shield-right',
            { x: 11, y: 16, rotation: 10, opacity: 0.48, transformOrigin: 'center bottom', duration: 0.85, ease: 'power3.out' },
            0.32,
          )
          .to(scope, { y: 5, duration: 0.055, ease: 'power2.out' }, 0.32)
          .to(scope, { y: -2.5, duration: 0.065, ease: 'power2.inOut' }, 0.38)
          .to(scope, { y: 0, duration: 0.1, ease: 'power2.out' }, 0.45)
          .fromTo(
            '.go-ribbon',
            { scale: 2.2, rotation: -6, opacity: 0 },
            { scale: 1, rotation: -2, opacity: 1, duration: 0.38, ease: 'power4.out' },
            0.42,
          )
          .fromTo(
            '.go-ch',
            { opacity: 0, scale: 0.92, letterSpacing: '0.16em' },
            { opacity: 1, scale: 1, letterSpacing: '0.06em', duration: 0.68, stagger: 0.028, ease: 'power2.out' },
            0.5,
          )
          .fromTo(
            '.go-meta',
            { y: 10, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.44, stagger: 0.08, ease: 'power2.out' },
            0.68,
          );
      } else {
        // HOST_ENDED
        tl.fromTo('.go-ring', { scale: 0.72, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.6, ease: 'power2.out' }, 0)
          .fromTo('.go-crest-wrap', { scale: 0.85, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.48, ease: 'power2.out' }, 0.06)
          .fromTo('.go-title-plain', { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.46, ease: 'power2.out' }, 0.16)
          .fromTo('.go-meta', { y: 8, opacity: 0 }, { y: 0, opacity: 1, duration: 0.36, ease: 'power2.out' }, 0.28);

        gsap.to('.go-ring', {
          scale: 1.08,
          opacity: 0.6,
          duration: 2.2,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
          delay: 0.6,
        });
      }
    },
    { scope: scopeRef, dependencies: [mode, Boolean(gameOver)] },
  );

  useGSAP(
    () => {
      if (!gameOver || prefersReducedMotion()) return;
      if (activeTab === 'cast') {
        gsap.fromTo(
          '.cast-row',
          { y: 10, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.34, stagger: 0.04, ease: 'power2.out' },
        );
      } else {
        gsap.fromTo(
          '.timeline-card',
          { y: 10, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.34, stagger: 0.055, ease: 'power2.out' },
        );
      }
    },
    { scope: scopeRef, dependencies: [activeTab, Boolean(gameOver)] },
  );

  if (!gameOver) {
    return null;
  }

  const lastEvent = snapshot.publicHistory.at(-1);
  const finalVictim =
    gameOver.winner === 'MAFIA' && lastEvent?.kind === 'NIGHT_OUTCOME'
      ? lastEvent.eliminatedPlayerName
      : null;

  const heading =
    gameOver.winner === 'CITY'
      ? 'City wins'
      : gameOver.winner === 'MAFIA'
        ? 'Mafia wins'
        : 'Game ended';

  const subtitle =
    mode === 'CITY_WIN'
      ? 'Both killers have been exposed'
      : mode === 'CITY_LOSE'
        ? 'Your cover is blown'
        : mode === 'MAFIA_WIN'
          ? finalVictim
            ? `${finalVictim} was killed last night`
            : 'The Mafia took over the city'
          : mode === 'MAFIA_LOSE'
            ? 'The Mafia took over the city'
            : 'Ended early by the host';

  const playerNameById = new Map<string, string>(
    gameOver.players.map((p) => [p.id, p.displayName]),
  );

  const handlePlayAgain = async () => {
    if (restarting) return;
    setError(null);
    setRestarting(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROOM_PLAY_AGAIN, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setRestarting(false);
    }
  };

  return (
    <div ref={scopeRef} className="relative flex h-full flex-col overflow-hidden bg-[#0b0a09]">
      {/* Mode-specific Backdrop Glows & Cinematic Layers (behind header & content, zero clipping) */}
      {mode === 'CITY_WIN' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[460px]"
            style={{
              background:
                'radial-gradient(ellipse 85% 58% at 50% 24%, rgba(126, 240, 166, 0.26) 0%, rgba(245, 208, 122, 0.16) 38%, transparent 74%)',
            }}
          />
          <div
            aria-hidden="true"
            className="go-rays pointer-events-none absolute top-[168px] left-1/2 h-[540px] w-[540px] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              background:
                'conic-gradient(from 0deg, transparent 0deg, rgba(126,240,166,0.20) 12deg, transparent 28deg, rgba(245,208,122,0.22) 44deg, transparent 62deg, rgba(126,240,166,0.16) 80deg, transparent 100deg, rgba(245,208,122,0.20) 122deg, transparent 142deg, rgba(126,240,166,0.18) 166deg, transparent 186deg, rgba(245,208,122,0.22) 208deg, transparent 228deg, rgba(126,240,166,0.16) 252deg, transparent 274deg, rgba(245,208,122,0.20) 298deg, transparent 318deg, rgba(126,240,166,0.18) 338deg, transparent 360deg)',
              maskImage: 'radial-gradient(circle, black 0%, rgba(0,0,0,0.65) 38%, transparent 66%)',
              WebkitMaskImage:
                'radial-gradient(circle, black 0%, rgba(0,0,0,0.65) 38%, transparent 66%)',
              opacity: 0,
            }}
          />
          <div
            aria-hidden="true"
            className="go-wave pointer-events-none absolute top-[168px] left-1/2 h-[112px] w-[112px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#f5d07a]"
            style={{ opacity: 0 }}
          />
          <div
            aria-hidden="true"
            className="go-wave pointer-events-none absolute top-[168px] left-1/2 h-[112px] w-[112px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#7ef0a6]"
            style={{ opacity: 0 }}
          />
          <div
            aria-hidden="true"
            className="go-wave pointer-events-none absolute top-[168px] left-1/2 h-[112px] w-[112px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-bone/70"
            style={{ opacity: 0 }}
          />
          <div
            aria-hidden="true"
            className="go-flash pointer-events-none absolute inset-0 z-[15]"
            style={{
              background:
                'radial-gradient(circle at 50% 24%, rgba(255, 245, 205, 0.9), rgba(126, 240, 166, 0.42) 38%, transparent 72%)',
              opacity: 0,
            }}
          />
        </>
      )}

      {mode === 'MAFIA_WIN' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[460px]"
            style={{
              background:
                'radial-gradient(ellipse 85% 58% at 50% 24%, rgba(212, 59, 44, 0.30) 0%, rgba(245, 208, 122, 0.14) 40%, transparent 74%)',
            }}
          />
          <div
            aria-hidden="true"
            className="go-rays pointer-events-none absolute top-[168px] left-1/2 h-[540px] w-[540px] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              background:
                'conic-gradient(from 0deg, transparent 0deg, rgba(239,83,69,0.22) 12deg, transparent 28deg, rgba(245,208,122,0.20) 44deg, transparent 62deg, rgba(239,83,69,0.18) 80deg, transparent 100deg, rgba(245,208,122,0.22) 122deg, transparent 142deg, rgba(239,83,69,0.20) 166deg, transparent 186deg, rgba(245,208,122,0.18) 208deg, transparent 228deg, rgba(239,83,69,0.22) 252deg, transparent 274deg, rgba(245,208,122,0.20) 298deg, transparent 318deg, rgba(239,83,69,0.18) 338deg, transparent 360deg)',
              maskImage: 'radial-gradient(circle, black 0%, rgba(0,0,0,0.65) 38%, transparent 66%)',
              WebkitMaskImage:
                'radial-gradient(circle, black 0%, rgba(0,0,0,0.65) 38%, transparent 66%)',
              opacity: 0,
            }}
          />
          <div
            aria-hidden="true"
            className="go-slash-1 pointer-events-none absolute top-[164px] -right-9 -left-9 z-[6] h-[2.5px] origin-left -rotate-[13deg]"
            style={{
              background: 'linear-gradient(90deg, transparent, #ef5345 45%, #ffe6b8 60%, transparent)',
              boxShadow: '0 0 22px rgba(239, 83, 69, 0.95)',
              opacity: 0,
            }}
          />
          <div
            aria-hidden="true"
            className="go-slash-2 pointer-events-none absolute top-[174px] -right-9 -left-9 z-[6] h-[2px] origin-right rotate-[11deg]"
            style={{
              background: 'linear-gradient(90deg, transparent, #f5d07a 45%, #ef5345 65%, transparent)',
              boxShadow: '0 0 20px rgba(245, 208, 122, 0.85)',
              opacity: 0,
            }}
          />
          <div
            aria-hidden="true"
            className="go-wave pointer-events-none absolute top-[168px] left-1/2 h-[112px] w-[112px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#f5d07a]"
            style={{ opacity: 0 }}
          />
          <div
            aria-hidden="true"
            className="go-wave pointer-events-none absolute top-[168px] left-1/2 h-[112px] w-[112px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#ef5345]"
            style={{ opacity: 0 }}
          />
          <div
            aria-hidden="true"
            className="go-wave pointer-events-none absolute top-[168px] left-1/2 h-[112px] w-[112px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#ffe6b8]/70"
            style={{ opacity: 0 }}
          />
          <div
            aria-hidden="true"
            className="go-flash pointer-events-none absolute inset-0 z-[15]"
            style={{
              background:
                'radial-gradient(circle at 50% 24%, rgba(255, 232, 185, 0.88), rgba(239, 83, 69, 0.42) 40%, transparent 74%)',
              opacity: 0,
            }}
          />
        </>
      )}

      {mode === 'CITY_LOSE' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[460px]"
            style={{
              background:
                'radial-gradient(ellipse 85% 58% at 50% 24%, rgba(212, 59, 44, 0.28) 0%, rgba(92, 18, 16, 0.14) 48%, transparent 78%)',
            }}
          />
          <div
            aria-hidden="true"
            className="go-light-left pointer-events-none absolute -top-14 -left-10 z-[1] h-[520px] w-[220px] origin-[50%_0%]"
            style={{
              clipPath: 'polygon(45% 0%, 55% 0%, 100% 100%, 0% 100%)',
              background:
                'linear-gradient(180deg, rgba(255,220,210,0.24) 0%, rgba(239,111,98,0.10) 50%, transparent 100%)',
              opacity: 0,
            }}
          />
          <div
            aria-hidden="true"
            className="go-light-right pointer-events-none absolute -top-14 -right-10 z-[1] h-[520px] w-[220px] origin-[50%_0%]"
            style={{
              clipPath: 'polygon(45% 0%, 55% 0%, 100% 100%, 0% 100%)',
              background:
                'linear-gradient(180deg, rgba(255,220,210,0.24) 0%, rgba(239,111,98,0.10) 50%, transparent 100%)',
              opacity: 0,
            }}
          />
          <div
            aria-hidden="true"
            className="go-noir-bars pointer-events-none absolute inset-0 z-[1] overflow-hidden"
            style={{ opacity: 0 }}
          >
            {['16%', '33%', '50%', '67%', '84%'].map((left) => (
              <div
                key={left}
                className="go-noir-bar absolute -top-10 bottom-[320px] w-[18px] origin-top"
                style={{
                  left,
                  background:
                    'linear-gradient(180deg, rgba(0,0,0,0.72), rgba(0,0,0,0.18) 70%, transparent)',
                }}
              />
            ))}
          </div>
          <div
            aria-hidden="true"
            className="go-vignette pointer-events-none absolute inset-0 z-[12]"
            style={{
              background:
                'radial-gradient(circle at 50% 28%, transparent 20%, rgba(145, 20, 16, 0.56) 68%, rgba(12, 3, 3, 0.94) 100%)',
              opacity: 0.58,
            }}
          />
          <div
            aria-hidden="true"
            className="go-lose-flash pointer-events-none absolute inset-0 z-[16]"
            style={{
              background:
                'radial-gradient(circle at 50% 26%, rgba(255, 190, 180, 0.72), rgba(212, 59, 44, 0.42) 44%, transparent 78%)',
              opacity: 0,
            }}
          />
        </>
      )}

      {mode === 'MAFIA_LOSE' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[460px]"
            style={{
              background:
                'radial-gradient(ellipse 85% 58% at 50% 24%, rgba(92, 108, 130, 0.22) 0%, rgba(30, 36, 46, 0.14) 48%, transparent 78%)',
            }}
          />
          <div
            aria-hidden="true"
            className="go-moon pointer-events-none absolute top-[148px] left-1/2 h-[164px] w-[164px] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              background: 'radial-gradient(circle, rgba(161, 185, 218, 0.16) 0%, transparent 70%)',
              opacity: 0.55,
            }}
          />
          <div
            aria-hidden="true"
            className="go-vignette pointer-events-none absolute inset-0 z-[12]"
            style={{
              background:
                'radial-gradient(circle at 50% 28%, transparent 18%, rgba(18, 22, 30, 0.62) 66%, rgba(4, 5, 8, 0.96) 100%)',
              opacity: 0.66,
            }}
          />
          <div
            aria-hidden="true"
            className="go-lose-flash pointer-events-none absolute inset-0 z-[16]"
            style={{
              background: 'radial-gradient(circle at 50% 26%, rgba(161, 185, 218, 0.32), transparent 68%)',
              opacity: 0,
            }}
          />
        </>
      )}

      {mode === 'HOST_ENDED' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[380px]"
          style={{
            background:
              'radial-gradient(ellipse 90% 62% at 50% 24%, rgba(234, 200, 138, 0.12) 0%, transparent 72%)',
          }}
        />
      )}

      {/* Full-screen 60fps Canvas 2D FX layer */}
      {mode !== 'HOST_ENDED' && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[18] h-full w-full"
        />
      )}

      <div
        aria-hidden="true"
        className="mafia-grain pointer-events-none absolute inset-0 z-[2] opacity-[0.04]"
      />

      {/* Minimal Top Bar */}
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <button
          type="button"
          disabled={leaving}
          aria-label="Leave room"
          onClick={() => {
            if (leaving) return;
            setLeaving(true);
            void onLeaveRoom().finally(() => setLeaving(false));
          }}
          className="tactile-press inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline/90 bg-black/45 px-3 text-[12px] font-medium text-stone hover:border-edge hover:text-bone disabled:opacity-45"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          Leave
        </button>

        {me.isHost && (
          <button
            type="button"
            aria-label="Host controls"
            onClick={onOpenHostMenu}
            className="tactile-press flex h-10 w-10 min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-full border border-hairline/90 bg-black/45 text-stone hover:border-edge hover:text-bone"
          >
            <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </header>

      <div className="ledger-scroll relative z-10 min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-5">
        {/* Theatrical Dual-Perspective Hero */}
        <section className="relative flex flex-col items-center pt-5 pb-6 text-center">
          <div className="go-crest-wrap relative flex h-[108px] w-[132px] items-center justify-center">
            {mode === 'CITY_WIN' && (
              <div className="flex h-[92px] w-[92px] items-center justify-center rounded-[26px] border border-[#7ef0a6]/55 bg-gradient-to-br from-[#163022] to-[#0b1610] shadow-[0_14px_40px_rgba(0,0,0,0.55),0_0_36px_-6px_rgba(126,240,166,0.5)]">
                <svg width="56" height="56" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                  <path
                    className="go-draw-stroke"
                    d="M32 6 54 14v16c0 14.5-9.2 24.4-22 28-12.8-3.6-22-13.5-22-28V14L32 6Z"
                    stroke="#7ef0a6"
                    strokeWidth="2.6"
                    strokeLinejoin="round"
                    fill="rgba(126,240,166,0.12)"
                  />
                  <path
                    className="go-draw-stroke"
                    d="M20 35 23 23l6 6 3-7 3 7 6-6 3 12H20Z"
                    stroke="#f5d07a"
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                    fill="rgba(245,208,122,0.22)"
                  />
                  <path
                    className="go-draw-stroke"
                    d="M22 41h20"
                    stroke="#f5d07a"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
            )}

            {mode === 'MAFIA_WIN' && (
              <div className="flex h-[94px] w-[104px] items-center justify-center rounded-[26px] border border-[#f5d07a]/55 bg-gradient-to-br from-[#38120e] to-[#180a09] shadow-[0_14px_40px_rgba(0,0,0,0.6),0_0_38px_-6px_rgba(239,83,69,0.55)]">
                <svg width="78" height="72" viewBox="0 0 88 80" fill="none" aria-hidden="true">
                  <path
                    className="go-draw-stroke"
                    d="M24 27 28 11l10 9 6-11 6 11 10-9 4 16H24Z"
                    stroke="#f5d07a"
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                    fill="rgba(245,208,122,0.22)"
                  />
                  <path
                    className="go-draw-stroke"
                    d="M28 31h32"
                    stroke="#f5d07a"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    className="go-draw-stroke"
                    d="M12 41q16-9 32 5 16-14 32-5-2 26-32 30Q14 67 12 41Z"
                    stroke="#ef5345"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    fill="rgba(239,83,69,0.20)"
                  />
                  <path
                    className="go-draw-stroke"
                    d="M24 48q8-4 15 5-8 5-15-5Zm40 0q-8-4-15 5 8 5 15-5Z"
                    stroke="#ffe6b8"
                    strokeWidth="2"
                    fill="rgba(11,10,9,0.85)"
                  />
                </svg>
              </div>
            )}

            {mode === 'CITY_LOSE' && (
              <svg width="132" height="92" viewBox="0 0 132 92" className="overflow-visible" aria-hidden="true">
                <g className="go-mask-left" fill="#ef6f62" fillRule="evenodd">
                  <path d="M18 32q20-10 48 9l-8 16 7 6-10 15Q19 78 18 32Zm12 12q8 19 25 14-8-13-25-14Z" />
                </g>
                <g className="go-mask-right" fill="#d94f42" fillRule="evenodd">
                  <path d="M114 32q-20-10-43 9l-9 14 7 6-7 17 15-1q36 1 37-45Zm-12 12q-8 19-25 14 8-13 25-14Z" />
                </g>
                <path
                  className="go-crack"
                  d="m74 10-12 20 5 11-11 20 8 11-12 20"
                  fill="none"
                  stroke="#ffd8b8"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}

            {mode === 'MAFIA_LOSE' && (
              <svg width="96" height="92" viewBox="0 0 96 92" fill="none" className="overflow-visible" aria-hidden="true">
                <g className="go-shield-left">
                  <path
                    d="M48 10 16 21v23c0 20 12.6 33.4 32 39l-5-16 8-14-7-13 6-14-2-16Z"
                    fill="rgba(116,132,154,0.22)"
                    stroke="#8c9bb0"
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                  />
                  <path d="M36 46v-8h8" stroke="#6c7b8f" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
                </g>
                <g className="go-shield-right">
                  <path
                    d="M48 10l32 11v23c0 20-12.6 33.4-32 39l-5-16 8-14-7-13 6-14-2-16Z"
                    fill="rgba(78,90,108,0.22)"
                    stroke="#758498"
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                  />
                </g>
                <path
                  className="go-crack"
                  d="M48 8l2 18-6 14 7 13-8 14 5 18"
                  stroke="#d5dde8"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}

            {mode === 'HOST_ENDED' && (
              <div className="relative flex items-center justify-center">
                <span
                  aria-hidden="true"
                  className="go-ring pointer-events-none absolute h-24 w-24 rounded-full border border-ochre/25 shadow-[0_0_40px_-6px_rgba(234,200,138,0.24)]"
                />
                <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-2xl border border-ochre/40 bg-[#201a11] text-ochre">
                  <Square className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
                </div>
              </div>
            )}
          </div>

          {/* Outcome Ribbon / Stamp */}
          {mode !== 'HOST_ENDED' && (
            <span
              className={`go-ribbon mt-3 inline-flex items-center px-4 py-1 text-[11px] font-bold uppercase ${
                mode === 'CITY_WIN'
                  ? 'rounded-full border border-[#f5d07a]/55 bg-gradient-to-b from-[#322712] to-[#18130a] tracking-[0.18em] text-[#f5d07a] shadow-[0_0_24px_-8px_rgba(245,208,122,0.7)]'
                  : mode === 'MAFIA_WIN'
                    ? 'rounded-full border border-[#f5d07a]/58 bg-gradient-to-b from-[#3a1610] to-[#1c0c0a] tracking-[0.18em] text-[#f5d07a] shadow-[0_0_26px_-6px_rgba(239,83,69,0.72)]'
                    : mode === 'CITY_LOSE'
                      ? 'rounded-md border-[1.5px] border-[#ef6f62]/75 bg-[#340e0c]/95 tracking-[0.22em] text-[#ffaaa0] shadow-[0_0_28px_-6px_rgba(239,111,98,0.85)]'
                      : 'rounded-md border-[1.5px] border-[#8c9bb0]/60 bg-[#141820]/95 tracking-[0.22em] text-[#c7d2e0]'
              }`}
            >
              {isWin ? 'You won' : 'Defeated'}
            </span>
          )}

          {/* Kinetic Title */}
          {mode === 'HOST_ENDED' ? (
            <h1 className="go-title-plain mt-4 font-cinzel text-[clamp(32px,10vw,44px)] leading-none font-semibold tracking-[0.05em] text-ochre">
              {heading}
            </h1>
          ) : (
            <h1
              aria-label={heading}
              className="relative mt-3.5 inline-flex flex-wrap justify-center overflow-hidden px-1.5 py-0.5 font-cinzel text-[clamp(32px,10vw,42px)] leading-[1.04] font-bold tracking-[0.06em] [perspective:600px]"
            >
              {[...heading.toUpperCase()].map((ch, idx) => (
                <span
                  key={idx}
                  aria-hidden="true"
                  className={`go-ch inline-block ${
                    mode === 'CITY_WIN'
                      ? 'bg-gradient-to-b from-[#fffdf6] via-[#c8ffd9] to-[#7ef0a6] bg-clip-text text-transparent'
                      : mode === 'MAFIA_WIN'
                        ? 'bg-gradient-to-b from-[#fff8e8] via-[#f5d07a] to-[#ef5345] bg-clip-text text-transparent'
                        : mode === 'CITY_LOSE'
                          ? 'font-semibold text-[#d4cbc0]'
                          : 'font-semibold text-[#c7ccd4]'
                  }`}
                >
                  {ch === ' ' ? '\u00A0\u00A0' : ch}
                </span>
              ))}
            </h1>
          )}

          <p
            className={`go-meta mt-2.5 text-[13.5px] ${
              mode === 'CITY_LOSE'
                ? 'text-[#efb1a9]'
                : mode === 'MAFIA_LOSE'
                  ? 'text-[#9eaab8]'
                  : isLose
                    ? 'text-stone'
                    : mode === 'MAFIA_WIN'
                      ? 'text-[#f0dfd1]'
                      : 'text-stone'
            }`}
          >
            {subtitle}
          </p>

          <div className="go-meta mt-3.5 flex flex-wrap items-center justify-center gap-2">
            <span className="rounded-full border border-hairline/90 bg-black/45 px-3.5 py-1 font-mono text-[11.5px] font-medium tabular-nums text-stone">
              {formatDuration(gameOver.durationSec)}
            </span>
            <span className="rounded-full border border-hairline/90 bg-black/45 px-3.5 py-1 font-mono text-[11.5px] font-medium tabular-nums text-stone">
              {gameOver.totalNights} night{gameOver.totalNights !== 1 ? 's' : ''}
            </span>
          </div>
        </section>

        {/* Segmented Tab Switcher */}
        {hasTimeline && (
          <div
            role="tablist"
            aria-label="Game summary views"
            className="mb-3.5 grid grid-cols-2 gap-1 rounded-full border border-hairline/85 bg-black/55 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'cast'}
              onClick={() => setActiveTab('cast')}
              className={`min-h-[36px] cursor-pointer rounded-full px-3 text-[12.5px] font-semibold transition-colors ${
                activeTab === 'cast'
                  ? 'bg-surface text-bone shadow-sm'
                  : 'text-stone hover:text-bone'
              }`}
            >
              Cast
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'timeline'}
              onClick={() => setActiveTab('timeline')}
              className={`min-h-[36px] cursor-pointer rounded-full px-3 text-[12.5px] font-semibold transition-colors ${
                activeTab === 'timeline'
                  ? 'bg-surface text-bone shadow-sm'
                  : 'text-stone hover:text-bone'
              }`}
            >
              Timeline
            </button>
          </div>
        )}

        {/* Cast Tab */}
        {activeTab === 'cast' && (
          <section aria-label="All roles">
            <div className="divide-y divide-hairline/60 overflow-hidden rounded-2xl border border-hairline/80 bg-surface/60">
              {gameOver.players.map((p) => {
                const roleStyle = ROLE_STYLES[p.role];
                const initial = (p.displayName.trim()[0] ?? '?').toUpperCase();
                const statusLabel = p.isAlive
                  ? 'Alive'
                  : p.eliminatedAtPhase && p.eliminatedAtNight !== null
                    ? `${p.eliminatedAtPhase === 'NIGHT' ? 'Night' : 'Day'} ${p.eliminatedAtNight}`
                    : 'Out';

                return (
                  <div
                    key={p.id}
                    className="cast-row flex min-h-[54px] items-center gap-3 px-3.5 py-2.5 sm:px-4"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold ${roleStyle.avatar}`}
                    >
                      {initial}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14.5px] font-medium text-bone">
                        {p.displayName}
                      </p>
                      <span
                        className={`mt-0.5 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${roleStyle.pill}`}
                      >
                        {roleStyle.label}
                      </span>
                    </div>

                    <span
                      className={`shrink-0 text-right font-mono text-[12px] font-medium tabular-nums ${
                        p.isAlive ? 'text-[#7ef0a6]' : 'text-dim'
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Timeline Tab */}
        {activeTab === 'timeline' && hasTimeline && (
          <div className="space-y-5">
            {gameOver.nightRecords.length > 0 && (
              <section>
                <h2 className="mb-2 px-1 text-[11px] font-semibold tracking-[0.14em] text-dim uppercase">
                  Night outcomes
                </h2>
                <div className="space-y-2.5">
                  {gameOver.nightRecords.map((rec) => (
                    <div
                      key={rec.nightNumber}
                      className="timeline-card overflow-hidden rounded-2xl border border-hairline/80 bg-surface/60"
                    >
                      <div className="flex items-center justify-between border-b border-hairline/60 bg-black/25 px-4 py-2.5">
                        <span className="inline-flex rounded-full border border-[#333642] bg-[#14171f] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold tracking-[0.08em] text-[#b8cce6] uppercase">
                          Night {rec.nightNumber}
                        </span>
                        {rec.wasSaved && (
                          <span className="inline-flex rounded-full border border-[#3b7257]/60 bg-[#12241a] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#7ef0a6]">
                            Blocked
                          </span>
                        )}
                      </div>

                      <div className="divide-y divide-hairline/50 px-4 text-[13.5px]">
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <span className="text-dim">Target</span>
                          <span className="truncate font-medium text-bone">
                            {rec.killerTargetName ?? 'None'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <span className="text-dim">Doctor</span>
                          <span className="truncate font-medium text-[#d8d2c8]">
                            {rec.savedTargetNames.length > 0
                              ? rec.savedTargetNames.join(', ')
                              : 'No save'}
                          </span>
                        </div>
                        {rec.policeInvestigations.map((inv, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-3 py-2.5"
                          >
                            <span className="min-w-0 truncate text-dim">
                              {inv.policeName} checked{' '}
                              <span className="text-[#d8d2c8]">{inv.targetName}</span>
                            </span>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                inv.isKiller
                                  ? 'border-[#9e3f35]/55 bg-[#2a1310] text-[#ef8d82]'
                                  : 'border-[#3b7257]/55 bg-[#12241a] text-[#7ef0a6]'
                              }`}
                            >
                              {inv.isKiller ? 'Killer' : 'Clear'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {gameOver.voteHistory.length > 0 && (
              <section>
                <h2 className="mb-2 px-1 text-[11px] font-semibold tracking-[0.14em] text-dim uppercase">
                  Vote history
                </h2>
                <div className="space-y-2.5">
                  {gameOver.voteHistory.map((entry, idx) => {
                    const tallyEntries = entry.voteTally
                      ? Object.entries(entry.voteTally).sort((a, b) => b[1] - a[1])
                      : [];
                    return (
                      <div
                        key={`${entry.number}-${entry.voteRound ?? idx}`}
                        className="timeline-card overflow-hidden rounded-2xl border border-hairline/80 bg-surface/60 px-4 py-3.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex rounded-full border border-ochre/35 bg-[#201a11] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold tracking-[0.08em] text-ochre uppercase">
                            Day {entry.number}
                          </span>
                          <span className="inline-flex rounded-full border border-hairline/85 bg-black/35 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-stone">
                            Round {entry.voteRound ?? 1}
                          </span>
                        </div>

                        <p className="mt-2.5 text-[14.5px] font-semibold text-bone">
                          {entry.eliminatedPlayerName
                            ? `${entry.eliminatedPlayerName} voted out`
                            : 'Nobody eliminated'}
                        </p>

                        {tallyEntries.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {tallyEntries.map(([id, count]) => {
                              const label =
                                id === 'SKIP' ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                              return (
                                <span
                                  key={id}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-hairline/85 bg-black/40 px-2.5 py-1 text-[12px] text-stone"
                                >
                                  <span className="truncate font-medium text-[#e6dfd2]">{label}</span>
                                  <span className="font-mono font-semibold tabular-nums text-ochre">
                                    {count}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <p className="px-1 pb-1 text-center text-[12px] text-dim">
              Private Killer taps and signal chips are never saved or shown.
            </p>
          </div>
        )}
      </div>

      {/* Footer */}
      <footer className="safe-bottom relative z-20 shrink-0 border-t border-hairline/80 bg-[#0b0a09] px-4 pt-3 sm:px-5">
        {error && (
          <p
            role="alert"
            className="mb-2.5 flex items-center gap-1.5 text-[13px] font-medium text-[#ef8d82]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        {me.isHost ? (
          <Button
            variant="bone"
            loading={restarting}
            onClick={() => {
              void handlePlayAgain();
            }}
          >
            Play again
          </Button>
        ) : (
          <div className="space-y-2.5">
            <p className="text-center text-[12.5px] text-stone">
              Waiting for the host to start a new game
            </p>
            <Button
              variant="outline"
              loading={leaving}
              onClick={() => {
                if (leaving) return;
                setLeaving(true);
                void onLeaveRoom().finally(() => setLeaving(false));
              }}
            >
              Leave room
            </Button>
          </div>
        )}
      </footer>
    </div>
  );
}
