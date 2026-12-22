import { render, screen } from '@testing-library/react';

import { UserMenu } from '@/components/layout/user-menu';
import { FileDropzone } from '@/components/ui/FileDropzone';
import { TooltipProvider } from '@/components/ui/tooltip';

import { messages, withIntl } from '../helpers/intl';
import { labelInNameViolations } from '../helpers/label-in-name';

/**
 * WCAG 2.5.3 (Label in Name) on the two vendored controls playerz patches
 * locally until inflect takes the fix (#727; the `local-diff` rows in
 * docs/ui-sync/manifest say which upstream issue removes them).
 *
 * axe 4.14 reported both on the E2E gate: the account avatar SHOWS initials
 * its name did not contain, and the photo drop area SHOWS a title and a hint
 * while its name was the title alone. Each test asks the question two ways:
 * the accessible name testing-library computes starts with the visible text,
 * and axe's own rule, run in jsdom, finds nothing.
 */

const u = messages.common.upload;

describe('the account avatar (UserMenu, vendored)', () => {
  it('is named starting with the initials it shows', async () => {
    const { container } = render(
      withIntl(
        <TooltipProvider>
          <UserMenu displayName="Мира Петрова" displayEmail="mira@sofia.bg" displayImage={null} />
        </TooltipProvider>,
      ),
    );
    const trigger = screen.getByTestId('top-chrome-user-menu');
    expect(trigger).toHaveTextContent(/^МП$/);
    expect(trigger).toHaveAccessibleName(
      messages.nav.accountMenuForNamed
        .replace('{initials}', 'МП')
        .replace('{name}', 'Мира Петрова'),
    );
    expect(await labelInNameViolations(container)).toEqual([]);
  });
});

describe('the drop area (FileDropzone, vendored)', () => {
  it('is named by the title and the hint it shows, in that order', async () => {
    const { container } = render(
      withIntl(
        <FileDropzone
          accept="image/jpeg"
          multiple={false}
          autoStart={false}
          compact
          title="Смяна на корицата"
          hint="JPEG, до 10 MB"
          onUpload={async () => undefined}
          data-testid="photo-dropzone-cover"
        />,
      ),
    );
    const area = screen.getByTestId('photo-dropzone-cover');
    expect(area).not.toHaveAttribute('aria-label');
    expect(screen.getByRole('button', { name: 'Смяна на корицата JPEG, до 10 MB' })).toBe(area);
    expect(await labelInNameViolations(container)).toEqual([]);
  });

  it('without a title, is named by the built-in prompt it shows', () => {
    render(
      withIntl(
        <FileDropzone multiple onUpload={async () => undefined} data-testid="file-dropzone" />,
      ),
    );
    expect(screen.getByTestId('file-dropzone')).toHaveAccessibleName(u.promptMany);
  });
});
