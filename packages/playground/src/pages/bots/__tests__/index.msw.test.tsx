import type { RouteResponse } from '@mastra/client-js';
import { LinkComponentProvider } from '@mastra/playground-ui/lib/framework';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import Bots from '..';
import { bots } from './fixtures/bots';
import { Link } from '@/lib/link';
import { stubLinkPaths } from '@/test/link-provider';
import { server } from '@/test/msw-server';
import { renderWithProviders, TEST_BASE_URL } from '@/test/render';

const renderPage = () =>
  renderWithProviders(
    <LinkComponentProvider Link={Link} navigate={() => {}} paths={stubLinkPaths}>
      <Bots />
    </LinkComponentProvider>,
    { router: true },
  );

describe('Bots page', () => {
  describe('when the app has bots', () => {
    it('shows each bot by its name, or its id without one, and links it to its channel by its id', async () => {
      server.use(http.get(`${TEST_BASE_URL}/api/bots`, () => HttpResponse.json(bots)));
      renderPage();

      expect((await screen.findByRole('link', { name: /General/ })).getAttribute('href')).toBe('/bots/general');
      expect(screen.getByRole('link', { name: /support/ }).getAttribute('href')).toBe('/bots/support');
    });
  });

  describe('when the app has no bots', () => {
    it('says so', async () => {
      const none: RouteResponse<'GET /bots'> = [];
      server.use(http.get(`${TEST_BASE_URL}/api/bots`, () => HttpResponse.json(none)));
      renderPage();

      expect(await screen.findByText('No bots yet')).not.toBeNull();
    });
  });
});
