'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState, type PointerEvent } from 'react';

import { cn } from '@/lib/cn';

import { inkOn, type PitchMarker } from './pitch-marker';

/**
 * A football pitch standing up (#750), drawn in SVG so it scales and reads in
 * both themes, with each marker where its formation puts it: side A's goal at
 * the bottom, side B's at the top. `half` shows only side A's half, for a
 * saved team (#751). A tap on a marker is the caller's to answer; without
 * `onTap` the markers are plain. With `onDrop`, a player marker can be dragged
 * (mouse or finger) onto another place (owner 2026-12-11); a short press is
 * still a tap.
 */
export function LineupPitch({
  markers,
  size,
  half = false,
  selected,
  onTap,
  onDrop,
  className,
}: {
  markers: PitchMarker[];
  /** Players a side: the markers shrink as the game grows. */
  size: number;
  half?: boolean;
  selected?: string | null;
  onTap?: (m: PitchMarker) => void;
  /** A player marker dragged onto another place. */
  onDrop?: (dragged: PitchMarker, onto: PitchMarker) => void;
  className?: string;
}) {
  const t = useTranslations('lineup');
  const [drag, setDrag] = useState<{ key: string; dx: number; dy: number } | null>(null);
  const start = useRef<{ key: string; x: number; y: number; moved: boolean } | null>(null);
  // A drag ends in a click on the same button: that click is not a tap.
  const swallowClick = useRef(false);

  const canDrag = (m: PitchMarker) => Boolean(onDrop) && m.kind === 'PLAYER';
  function down(m: PitchMarker, e: PointerEvent<HTMLButtonElement>) {
    if (!canDrag(m)) return;
    start.current = { key: m.key, x: e.clientX, y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const s = start.current;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.moved && Math.hypot(dx, dy) < 6) return;
    s.moved = true;
    setDrag({ key: s.key, dx, dy });
  }
  function up(m: PitchMarker, e: PointerEvent<HTMLButtonElement>) {
    const s = start.current;
    start.current = null;
    setDrag(null);
    if (!s?.moved) return;
    swallowClick.current = true;
    // The marker under the finger, the dragged one aside (it does not take pointers while dragged).
    const under = document
      .elementsFromPoint(e.clientX, e.clientY)
      .map((el) => el.closest<HTMLElement>('[data-marker-key]'))
      .find((el) => el && el.dataset.markerKey !== m.key);
    const onto = markers.find((x) => x.key === under?.dataset.markerKey);
    if (onto) onDrop?.(m, onto);
  }
  // The drawn lines sit inside a margin: 5% across, 3% along.
  const left = (x: number) => 5 + 90 * x;
  const along = (y: number) => 97 - 94 * y;
  // The half shows from just above halfway to side A's goal line.
  const top0 = half ? 47 : 0;
  const span = half ? 53 : 100;
  const top = (y: number) => ((along(y) - top0) / span) * 100;
  const side = size === 5 ? 'size-12' : size === 8 ? 'size-10' : 'size-9';

  return (
    <div
      className={cn(
        'relative w-full overflow-hidden rounded-xl',
        half ? 'aspect-[68/53]' : 'aspect-[68/100]',
        className,
      )}
      data-testid="lineup-pitch"
    >
      <svg
        viewBox={`0 ${top0} 68 ${span}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full"
        aria-hidden="true"
      >
        {Array.from({ length: 10 }, (_, i) => (
          <rect
            key={i}
            x="0"
            y={i * 10}
            width="68"
            height="10"
            fill={i % 2 ? '#2A8247' : '#2F8F4E'}
          />
        ))}
        <g fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth="0.45">
          <rect x="3.4" y="3" width="61.2" height="94" />
          <line x1="3.4" y1="50" x2="64.6" y2="50" />
          <circle cx="34" cy="50" r="8" />
          {[3, 97].map((y) => {
            const down = y === 3;
            const box = (w: number, h: number) => (
              <rect x={34 - w / 2} y={down ? y : y - h} width={w} height={h} />
            );
            return (
              <g key={y}>
                {box(34.3, 12.2)}
                {box(15.9, 4.7)}
                <rect x={34 - 4.9} y={down ? y - 1.7 : y} width="9.8" height="1.7" />
              </g>
            );
          })}
        </g>
        <circle cx="34" cy="50" r="0.7" fill="rgba(255,255,255,0.85)" />
      </svg>

      {markers.map((m) => {
        const label =
          m.kind === 'OPEN'
            ? m.askedByYou
              ? t('a11y.askedByYou', { position: t(`position.long.${m.code}` as never) })
              : t('a11y.open', { position: t(`position.long.${m.code}` as never) })
            : `${t(`position.long.${m.code}` as never)}, ${m.name ?? t('a11y.taken')}`;
        // A button's name is its content: the caption it shows under the
        // circle, then the long form for a screen reader (WCAG 2.5.3, Label in
        // Name, #727). An aria-label of the long form alone named a marker
        // that shows «НАП» or «Иван» with words it does not show, so saying
        // what is on screen reached nothing, and axe 4.14 reports it. The
        // circle's glyphs (the initial, number, «К», ask count) are drawing,
        // hidden from the name. A plain marker is an image, named by its label.
        const face = <Marker m={m} side={side} tail={onTap ? `– ${label}` : undefined} />;
        return (
          <div
            key={m.key}
            data-marker-key={m.key}
            className={cn(
              'absolute -translate-x-1/2 -translate-y-1/2',
              drag?.key === m.key && 'pointer-events-none z-10',
            )}
            style={{
              left: `${left(m.x)}%`,
              top: `${top(m.y)}%`,
              ...(drag?.key === m.key
                ? { transform: `translate(calc(-50% + ${drag.dx}px), calc(-50% + ${drag.dy}px))` }
                : {}),
            }}
          >
            {onTap ? (
              <button
                type="button"
                onClick={() => {
                  if (swallowClick.current) {
                    swallowClick.current = false;
                    return;
                  }
                  onTap(m);
                }}
                onPointerDown={(e) => down(m, e)}
                onPointerMove={move}
                onPointerUp={(e) => up(m, e)}
                onPointerCancel={() => {
                  start.current = null;
                  setDrag(null);
                }}
                className={cn(
                  'rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
                  canDrag(m) && 'cursor-grab touch-none active:cursor-grabbing',
                  (selected === m.key || drag?.key === m.key) && 'scale-115',
                )}
                data-testid={`lineup-marker-${m.code}`}
              >
                {face}
              </button>
            ) : (
              <div role="img" aria-label={label}>
                {face}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The captain's mark and a «?»'s ask count: the brand's action gold, on the pitch in either theme. */
const GOLD = { backgroundColor: '#DDA13F', color: '#101016' } as const;

/**
 * One marker's face: the circle, then its caption. With `tail` (a button) the
 * caption is read and `tail` follows it for a screen reader only; without it
 * the whole face is drawing, its name the caller's.
 */
function Marker({ m, side, tail }: { m: PitchMarker; side: string; tail?: string }) {
  const t = useTranslations('lineup');
  const ink = inkOn(m.kit);
  const caption =
    m.kind === 'OPEN' || !m.name
      ? t(`position.short.${m.code}` as never)
      : m.isYou
        ? t('you')
        : (m.name.split(' ')[0] ?? '');
  return (
    <span className="flex flex-col items-center gap-0.5" aria-hidden={tail ? undefined : true}>
      <span
        aria-hidden="true"
        className={cn(
          'relative flex items-center justify-center rounded-full font-bold shadow-md',
          side,
          m.kind === 'OPEN' ? 'border-2 border-dashed bg-black/25' : 'border border-white/90',
          m.kind === 'INVITED' && 'opacity-60',
        )}
        style={
          m.kind === 'OPEN'
            ? { borderColor: m.kit, color: '#ffffff' }
            : { backgroundColor: m.kit, color: ink }
        }
      >
        {m.kind === 'OPEN' ? (
          <span className="text-lg font-black">?</span>
        ) : m.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a provider's picture, already sized
          <img
            src={m.avatarUrl}
            alt=""
            className="size-[calc(100%-4px)] rounded-full object-cover"
          />
        ) : (
          <span className={m.name ? 'text-sm' : 'text-[10px] font-black'}>
            {m.name
              ? m.name.slice(0, 1).toUpperCase()
              : // Taken, its player not shown to this viewer (#668): the position, never «?».
                t(`position.short.${m.code}` as never)}
          </span>
        )}
        {m.number !== null ? (
          <span
            className="absolute -top-1 -left-1 min-w-4 rounded-full border border-white px-0.5 text-center text-[10px] leading-4 font-black"
            style={{ backgroundColor: m.kit, color: ink }}
          >
            {m.number}
          </span>
        ) : null}
        {m.captain ? (
          <span
            className="absolute -top-1 -right-1 min-w-4 rounded-full border border-white text-center text-[10px] leading-4 font-black"
            style={GOLD}
          >
            {t('captainMark')}
          </span>
        ) : null}
        {m.kind === 'OPEN' && m.requests ? (
          <span
            className="absolute -right-1 -bottom-1 min-w-4 rounded-full border border-white text-center text-[10px] leading-4 font-black"
            style={GOLD}
          >
            {m.requests}
          </span>
        ) : null}
        {m.askedByYou ? (
          <span className="absolute -right-1 -bottom-1 rounded-full bg-white px-1 text-[10px] leading-4">
            ✋
          </span>
        ) : null}
      </span>
      <span className="max-w-16 truncate text-[10px] font-semibold text-white drop-shadow">
        {caption}
        {tail ? (
          <>
            {' '}
            <span className="sr-only">{tail}</span>
          </>
        ) : null}
      </span>
    </span>
  );
}
