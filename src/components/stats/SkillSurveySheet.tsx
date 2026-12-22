'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { SkillSurveyDto } from '@/app/api/v1/_lib/stats-dto';
import { Button } from '@/components/ui/button';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Sheet } from '@/components/ui/sheet';
import { Caption } from '@/components/ui/typography';
import { cn } from '@/lib/cn';
import { ApiClientError } from '@/lib/data/errors';
import { KEYS, V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';

type Stage =
  { kind: 'asking' } | { kind: 'result'; level: number } | { kind: 'failed'; code: string };

/**
 * «Вземи начално ниво» on the web (#689, #690), as the phone's
 * `SkillSurveyView`: one question at a time, an answer moves on, and the
 * last one sends them all to `POST /me/skill-survey`, which scores them into
 * the level the rating starts from. Then the level, and «Готово».
 *
 * The answers' own levels never reach the browser (`toSkillSurveyDto`), so
 * the score is the server's. Refused with `RATING_STARTED` once a counted
 * match has moved the level: the sheet says so, and the card goes when
 * «Прогрес» is read again.
 *
 * `onDone` re-reads what the new level changes: the statistics on show and
 * the account (its sports, on the settings page).
 */
export function SkillSurveySheet({
  survey,
  statsKey,
  open,
  onOpenChange,
}: {
  survey: SkillSurveyDto;
  /** `GET /me/stats` as «Прогрес» reads it: re-read once the level is set. */
  statsKey: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('stats.survey');
  const locale = useLocale() === 'en' ? 'en' : 'bg';
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [stage, setStage] = useState<Stage>({ kind: 'asking' });

  const submit = useV1Mutation<Record<string, string>, { sport: string; level: number }>({
    url: () => V1.submitSkillSurvey(),
    body: (a) => ({ sport: survey.sport, answers: a }),
    target: { key: statsKey },
    related: { keys: (key) => key === KEYS.account() },
  });

  const total = survey.questions.length;
  const question = survey.questions[Math.min(index, total - 1)]!;

  async function send(all: Record<string, string>) {
    try {
      const result = await submit.trigger(all);
      if (result) setStage({ kind: 'result', level: result.level });
    } catch (e) {
      setStage({ kind: 'failed', code: e instanceof ApiClientError ? e.code : 'UNKNOWN' });
    }
  }

  function pick(optionId: string) {
    const next = { ...answers, [question.id]: optionId };
    setAnswers(next);
    if (index + 1 < total) setIndex(index + 1);
    else void send(next);
  }

  function close(next: boolean) {
    onOpenChange(next);
    if (!next) {
      // A sheet opened again starts again.
      setIndex(0);
      setAnswers({});
      setStage({ kind: 'asking' });
    }
  }

  return (
    <Sheet open={open} onOpenChange={close} title={t('title')} size="sm">
      <Sheet.Header title={t('title')} />
      <Sheet.Body>
        <div className="gap-default flex flex-col" data-testid="survey-sheet">
          {stage.kind === 'asking' ? (
            <>
              <div className="gap-tight flex flex-col">
                <Caption data-testid="survey-progress">
                  {t('progress', { n: index + 1, total })}
                </Caption>
                <div className="bg-bg-muted h-1.5 overflow-hidden rounded-full" aria-hidden="true">
                  <div
                    className="bg-brand-default h-full rounded-full"
                    style={{ width: `${((index + 1) / total) * 100}%` }}
                  />
                </div>
              </div>
              <fieldset className="gap-compact m-0 flex flex-col border-0 p-0" key={question.id}>
                <legend className="text-content-emphasis mb-3 text-lg font-bold">
                  {question.text[locale]}
                </legend>
                {question.options.map((o) => {
                  const chosen = answers[question.id] === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      aria-pressed={chosen}
                      disabled={submit.isMutating}
                      onClick={() => pick(o.id)}
                      className={cn(
                        'text-content-default bg-bg-default hover:bg-bg-muted min-h-12 rounded-lg border px-4 py-3 text-left text-sm font-semibold transition-colors',
                        'focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:outline-none',
                        chosen ? 'border-brand-default border-2' : 'border-border-subtle',
                      )}
                      data-testid={`survey-option-${o.id}`}
                    >
                      {o.text[locale]}
                    </button>
                  );
                })}
              </fieldset>
              {index > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="self-start"
                  disabled={submit.isMutating}
                  onClick={() => setIndex(index - 1)}
                >
                  {t('back')}
                </Button>
              ) : null}
            </>
          ) : null}

          {stage.kind === 'result' ? (
            <div className="gap-default flex flex-col items-center py-6 text-center">
              <p className="text-content-emphasis text-lg font-semibold">{t('resultTitle')}</p>
              <p
                className="font-display text-content-brand text-7xl leading-none font-black"
                data-testid="survey-level"
              >
                <span aria-hidden="true">{stage.level}</span>
                <span className="sr-only">{t('resultSpoken', { level: stage.level })}</span>
              </p>
              <p className="text-content-muted text-sm">{t('resultHint')}</p>
              <Button type="button" onClick={() => close(false)} data-testid="survey-done">
                {t('done')}
              </Button>
            </div>
          ) : null}

          {stage.kind === 'failed' ? (
            <div className="gap-default flex flex-col">
              <InlineNotice variant="error" data-testid="survey-failed">
                {stage.code === 'RATING_STARTED' ? t('started') : t('failed')}
              </InlineNotice>
              {stage.code === 'RATING_STARTED' ? (
                <Button type="button" className="self-start" onClick={() => close(false)}>
                  {t('done')}
                </Button>
              ) : (
                <Button
                  type="button"
                  className="self-start"
                  loading={submit.isMutating}
                  onClick={() => void send(answers)}
                >
                  {t('retry')}
                </Button>
              )}
            </div>
          ) : null}
        </div>
      </Sheet.Body>
    </Sheet>
  );
}
