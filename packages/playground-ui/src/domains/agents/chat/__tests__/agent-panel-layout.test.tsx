// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentPanelLayout } from '../agent-panel-layout';

const phone: MediaQueryList = {
  matches: true,
  media: '(max-width: 1023px)',
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
};

afterEach(() => vi.restoreAllMocks());

describe('AgentPanelLayout', () => {
  describe('when it is on a phone and the host owns the right panel', () => {
    it('opens the drawer with the panel and tells the host when it closes', async () => {
      vi.spyOn(window, 'matchMedia').mockReturnValue(phone);
      const onRightClose = vi.fn<() => void>();
      render(
        <AgentPanelLayout
          agentId="general"
          rightSlot={<p>the thread</p>}
          rightDrawerLabel="Thread"
          onRightClose={onRightClose}
        >
          <p>the channel</p>
        </AgentPanelLayout>,
      );

      expect(screen.getByRole('dialog', { name: 'Thread' })).not.toBeNull();
      fireEvent.keyDown(screen.getByText('the thread'), { key: 'Escape' });

      await waitFor(() => expect(onRightClose).toHaveBeenCalled());
    });
  });
});
