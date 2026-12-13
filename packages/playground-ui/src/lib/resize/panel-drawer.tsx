import type { ReactNode } from 'react';
import { PanelEdgeIcon } from './panel-edge-icon';
import { panelIconButtonClass } from './panel-icon-button';
import {
  Drawer,
  DrawerBackdrop,
  DrawerPopup,
  DrawerPortal,
  DrawerTitle,
  DrawerTrigger,
  DrawerViewport,
} from '@/ds/components/Drawer';
import { Icon } from '@/ds/icons';
import { cn } from '@/lib/utils';

export interface PanelDrawerProps {
  direction: 'left' | 'right';
  /** Accessible name for the trigger button and the drawer. */
  label: string;
  /** Opens it from outside, with `onOpenChange` told when it closes. By default the trigger button opens it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

export const PanelDrawer = ({ direction, label, open, onOpenChange, children }: PanelDrawerProps) => {
  return (
    <Drawer side={direction} open={open} onOpenChange={onOpenChange}>
      <DrawerTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(panelIconButtonClass, 'absolute top-2 z-10', direction === 'left' ? 'left-2' : 'right-2')}
        >
          <Icon>
            <PanelEdgeIcon side={direction} />
          </Icon>
        </button>
      </DrawerTrigger>

      <DrawerPortal keepMounted>
        <DrawerBackdrop />
        <DrawerViewport>
          <DrawerPopup className="w-[calc(100vw-2.5rem)] max-w-md">
            <DrawerTitle className="sr-only">{label}</DrawerTitle>
            <div className="flex min-h-0 flex-1 flex-col [&_[data-slot=chat-shell]]:[--chat-surface:var(--color-dialog)]">
              {children}
            </div>
          </DrawerPopup>
        </DrawerViewport>
      </DrawerPortal>
    </Drawer>
  );
};
