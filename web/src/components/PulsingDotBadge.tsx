'use client';

import React from 'react';
import { Badge } from '@mui/material';
import { keyframes } from '@mui/material/styles';

const RED = 'rgba(211, 47, 47'; // MUI's error.main, as an rgba prefix

// The ring stays put; a soft red halo grows out from the dot and fades.
const pulse = keyframes`
  0% { box-shadow: 0 0 0 2px var(--ring), 0 0 0 2px ${RED}, 0.45); }
  70%, 100% { box-shadow: 0 0 0 2px var(--ring), 0 0 0 7px ${RED}, 0); }
`;

type Props = {
  children: React.ReactNode;
  /** Whether to show the dot at all. */
  show: boolean;
  /** Colour behind the dot, so its ring looks cut out of the background. */
  ringColor?: string;
  /** What screen readers hear in place of the dot, e.g. "Admin, 3 pending". */
  'aria-label'?: string;
};

/**
 * A small red dot over the top-right corner of its children, pulsing gently, to
 * say something needs attention. Still for people who prefer reduced motion.
 *
 * The halo reaches about 7px past the dot: keep it out of containers that clip
 * overflow (such as ones that scroll), or it gets cut off.
 */
export default function PulsingDotBadge({
  children,
  show,
  ringColor = '#fff',
  'aria-label': ariaLabel,
}: Props) {
  return (
    <Badge
      color="error"
      variant="dot"
      invisible={!show}
      aria-label={show ? ariaLabel : undefined}
      sx={{
        '--ring': ringColor,
        '& .MuiBadge-dot': {
          width: 10,
          height: 10,
          minWidth: 10,
          borderRadius: '50%',
          top: 1,
          right: -9,
          boxShadow: '0 0 0 2px var(--ring)',
          animation: `${pulse} 2s ease-out infinite`,
          '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
        },
      }}
    >
      {children}
    </Badge>
  );
}
