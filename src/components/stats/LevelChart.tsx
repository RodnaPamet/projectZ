'use client';

import { useTranslations } from 'next-intl';

import type { MyStatsDto } from '@/app/api/v1/_lib/stats-dto';

import { levelDomain, linePoints } from './stats-facts';
import { useStatsFormat } from './use-stats-format';

const W = 320;
const H = 140;

/**
 * The level after each counted match (#690), as the phone's `StatsLevelChart`
 * draws it: a line over a soft fill, on whole levels, the last point marked
 * and the peak a dashed rule when the line has come down from it.
 *
 * Plain SVG, no chart library: one line does not need one, and a library
 * would be most of this page's JavaScript. A screen reader gets one sentence
 * (`role="img"` and its label): where the line started, where it is, and over
 * how many matches. The axis labels are HTML beside the drawing, so they keep
 * their size when the drawing stretches to the card's width.
 */
export function LevelChart({ rating }: { rating: NonNullable<MyStatsDto['rating']> }) {
  const t = useTranslations('stats.level');
  const f = useStatsFormat();
  const series = rating.series;
  const [from, to] = levelDomain(series.map((p) => p.level));
  const points = linePoints(series, [from, to], W, H);
  const first = series[0]!;
  const last = series[series.length - 1]!;
  const end = points[points.length - 1]!;
  const line = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `0,${H} ${line} ${W},${H}`;
  const levels = Array.from({ length: to - from + 1 }, (_, i) => to - i);
  const peakY =
    rating.peak && rating.peak.level > last.level
      ? H - ((rating.peak.level - from) / (to - from)) * H
      : null;

  return (
    <figure className="gap-tight m-0 flex flex-col" data-testid="stats-level-chart">
      <div className="flex gap-2">
        {/* Whole levels, top to bottom, level with their grid lines. */}
        <div className="relative w-7 shrink-0" aria-hidden="true">
          {levels.map((l) => (
            <span
              key={l}
              className="text-content-muted absolute right-0 -translate-y-1/2 text-xs tabular-nums"
              style={{ top: `${((to - l) / (to - from)) * 100}%` }}
            >
              {f.level(l)}
            </span>
          ))}
        </div>
        <div className="relative h-36 min-w-0 flex-1">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="size-full overflow-visible"
            role="img"
            aria-label={t('chartSummary', {
              from: f.level(first.level),
              to: f.level(last.level),
              count: series.length,
            })}
          >
            {levels.map((l) => {
              const y = H - ((l - from) / (to - from)) * H;
              return (
                <line
                  key={l}
                  x1={0}
                  x2={W}
                  y1={y}
                  y2={y}
                  className="stroke-border-subtle"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            <polygon points={area} className="fill-brand-subtle" opacity={0.6} />
            {peakY !== null ? (
              <line
                x1={0}
                x2={W}
                y1={peakY}
                y2={peakY}
                className="stroke-content-muted"
                strokeWidth={1}
                strokeDasharray="4 4"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            <polyline
              points={line}
              fill="none"
              className="stroke-brand-default"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {/* The last point: HTML, so it stays round when the drawing stretches. */}
          <span
            aria-hidden="true"
            className="bg-brand-default absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ left: `${(end.x / W) * 100}%`, top: `${(end.y / H) * 100}%` }}
          />
        </div>
      </div>
      {/* The first and the last day, under the drawing. */}
      <div className="text-content-muted flex justify-between pl-9 text-xs" aria-hidden="true">
        <span>{f.date(first.at)}</span>
        <span>{f.date(last.at)}</span>
      </div>
    </figure>
  );
}
