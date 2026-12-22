'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AppBar,
  Box,
  Button,
  CircularProgress,
  Container,
  Divider,
  IconButton,
  ListItemText,
  Menu,
  MenuItem,
  Toolbar,
  Typography,
} from '@mui/material';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { signOut } from '@/auth/actions';
import { useMe, useMyFacultyRequest, usePendingFacultyCount } from '@/api/hooks';
import type { Role } from '@/api/types';
import { brand } from '@/theme/theme';
import { titleCase } from '@/lib/format';
import FacultyRequestBanner from './FacultyRequestBanner';
import PulsingDotBadge from './PulsingDotBadge';
import FacultyRequestDialog from './FacultyRequestDialog';

type NavItem = { href: string; label: string; roles: Role[] };

const NAV: NavItem[] = [
  { href: '/', label: 'Positions', roles: ['STUDENT', 'FACULTY', 'ADMIN'] },
  { href: '/my-applications', label: 'My applications', roles: ['STUDENT'] },
  { href: '/manage', label: 'Manage', roles: ['FACULTY', 'ADMIN'] },
  { href: '/admin/faculty-requests', label: 'Admin', roles: ['ADMIN'] },
];

/** Signed-in layout: redirects to /signin when signed out. */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const me = useMe();
  const role = me.data?.role;
  const pending = usePendingFacultyCount(role === 'ADMIN');
  const myRequest = useMyFacultyRequest(role === 'STUDENT');
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/signin?next=${encodeURIComponent(pathname)}`);
    }
  }, [loading, user, router, pathname]);

  if (loading || !user || !me.data) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        {me.isError ? (
          <Typography color="error">
            Couldn&apos;t load your account. Check your connection and refresh.
          </Typography>
        ) : (
          <CircularProgress />
        )}
      </Box>
    );
  }

  const canRequestFaculty =
    role === 'STUDENT' && myRequest.isSuccess && myRequest.data?.status !== 'PENDING';

  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname.startsWith(href.split('/').slice(0, 2).join('/'));

  const handleSignOut = async () => {
    setMenuAnchor(null);
    await signOut();
    queryClient.clear();
    router.replace('/signin');
  };

  return (
    <Box sx={{ minHeight: '100vh' }}>
      <AppBar
        position="sticky"
        elevation={0}
        sx={{ backgroundColor: '#fff', color: brand.ink, borderBottom: `1px solid ${brand.border}` }}
      >
        <Toolbar sx={{ gap: 1 }}>
          <Box
            component={Link}
            href="/"
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              mr: 3,
              color: 'inherit',
              textDecoration: 'none',
            }}
          >
            <ScienceOutlinedIcon sx={{ color: brand.accent }} />
            <Typography variant="h6" sx={{ fontWeight: 700, fontSize: '1.1rem' }}>
              Research Board
            </Typography>
          </Box>

          <Box
            component="nav"
            sx={{
              display: 'flex',
              gap: 0.5,
              flexGrow: 1,
              // Scrolling clips anything poking out (like the Admin dot's pulse), so only
              // scroll on narrow screens, where the links might not fit.
              overflowX: { xs: 'auto', md: 'visible' },
              py: { xs: 1, md: 0 },
            }}
          >
            {NAV.filter((n) => role && n.roles.includes(role)).map((n) => {
              const label =
                n.label === 'Admin' ? (
                  <PulsingDotBadge
                    show={!!pending.data?.pending}
                    ringColor={isActive(n.href) ? brand.tint : '#fff'}
                    aria-label={`Admin, ${pending.data?.pending} pending`}
                  >
                    Admin
                  </PulsingDotBadge>
                ) : (
                  n.label
                );
              return (
                <Button
                  key={n.href}
                  component={Link}
                  href={n.href}
                  sx={{
                    color: isActive(n.href) ? brand.accent : brand.muted,
                    backgroundColor: isActive(n.href) ? brand.tint : 'transparent',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {label}
                </Button>
              );
            })}
          </Box>

          <IconButton
            aria-label="Account"
            onClick={(e) => setMenuAnchor(e.currentTarget)}
            sx={{ color: brand.accentText }}
          >
            <AccountCircleOutlinedIcon />
          </IconButton>
          <Menu
            anchorEl={menuAnchor}
            open={!!menuAnchor}
            onClose={() => setMenuAnchor(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          >
            <MenuItem disabled sx={{ opacity: '1 !important' }}>
              <ListItemText
                primary={me.data.email}
                secondary={role ? titleCase(role) : undefined}
              />
            </MenuItem>
            <Divider />
            {canRequestFaculty && (
              <MenuItem
                onClick={() => {
                  setMenuAnchor(null);
                  setRequestOpen(true);
                }}
              >
                Request faculty access
              </MenuItem>
            )}
            <MenuItem onClick={handleSignOut}>Sign out</MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Container maxWidth="xl" sx={{ py: 4 }}>
        <FacultyRequestBanner />
        {children}
      </Container>

      <FacultyRequestDialog open={requestOpen} onClose={() => setRequestOpen(false)} />
    </Box>
  );
}
