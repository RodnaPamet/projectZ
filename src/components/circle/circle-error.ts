import { ApiClientError } from '@/lib/data/errors';

/** A circle refusal in the person's words (`circle.error.*`); anything else is the connection. */
export function circleError(t: (key: string) => string, e: unknown): string {
  const code = e instanceof ApiClientError ? e.code : null;
  switch (code) {
    case 'PLAYER_NOT_FOUND':
      return t('error.PLAYER_NOT_FOUND');
    case 'CIRCLE_FULL':
      return t('error.CIRCLE_FULL');
    case 'CIRCLE_REQUEST_NOT_FOUND':
      return t('error.CIRCLE_REQUEST_NOT_FOUND');
    default:
      return t('error.other');
  }
}
