'use client';

import React from 'react';
import {
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import AccessTimeOutlinedIcon from '@mui/icons-material/AccessTimeOutlined';
import PaidOutlinedIcon from '@mui/icons-material/PaidOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import type { Listing } from '@/api/types';
import { brand } from '@/theme/theme';
import { formatDate, isPastDeadline } from '@/lib/format';
import StatusChip from '../StatusChip';
import { departmentGradient } from './departmentGradient';
import ListingImage from './ListingImage';

/** Fits as many 300px+ columns as the width allows. */
export const cardGridSx = {
  display: 'grid',
  gap: 3,
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
} as const;

function MetaChip({ icon, label }: { icon: React.ReactElement; label: string }) {
  return (
    <Chip
      size="small"
      icon={icon}
      label={label}
      sx={{
        backgroundColor: brand.tint,
        color: brand.accentDark,
        fontSize: '0.72rem',
        '& .MuiChip-icon': { fontSize: 14, color: brand.accentText },
      }}
    />
  );
}

/**
 * Apply action shared by the card and the details dialog. One application
 * per user per listing: once applied it becomes a status chip, never a button.
 */
export function ApplyAction({
  listing,
  isStudent,
  onApply,
}: {
  listing: Listing;
  isStudent: boolean;
  onApply: () => void;
}) {
  if (listing.myApplication) {
    return <StatusChip status={listing.myApplication.status} prefix="Applied" />;
  }
  if (!isStudent) return null;
  if (isPastDeadline(listing.applicationDeadline)) {
    return <Chip size="small" label="Closed" variant="outlined" />;
  }
  return (
    <Button variant="contained" size="small" onClick={onApply} sx={{ px: 2.25 }}>
      Apply
    </Button>
  );
}

export default function ListingCard({
  listing,
  isStudent,
  onOpen,
  onApply,
  actions,
}: {
  listing: Listing;
  isStudent: boolean;
  onOpen: () => void;
  onApply: () => void;
  /** Footer buttons for the Manage page (edit, applicants, delete). */
  actions?: React.ReactNode;
}) {
  return (
    <Card
      sx={{
        borderRadius: '16px',
        boxShadow: '0 1px 3px rgba(16, 24, 40, 0.06)',
        border: `1px solid ${brand.border}`,
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        overflow: 'hidden',
        transition: 'transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease',
        '&:hover': {
          transform: 'translateY(-3px)',
          boxShadow: '0 12px 32px rgba(90, 65, 216, 0.14)',
          borderColor: brand.borderStrong,
        },
      }}
    >
      <CardActionArea
        onClick={onOpen}
        sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}
      >
        <Box
          sx={{
            position: 'relative',
            aspectRatio: '16 / 7',
            background: departmentGradient(listing.department.id),
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <ScienceOutlinedIcon sx={{ fontSize: 48, color: 'rgba(255,255,255,0.45)' }} />
          <ListingImage imageId={listing.imageId} />
          <Chip
            label={listing.department.code}
            size="small"
            sx={{
              position: 'absolute',
              bottom: 12,
              left: 12,
              backgroundColor: 'rgba(255,255,255,0.92)',
              color: '#3B2A9B',
              fontWeight: 600,
              fontSize: '0.7rem',
            }}
          />
        </Box>

        <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', p: 2.5, pb: 1.5 }}>
          <Typography
            variant="h6"
            sx={{
              fontWeight: 700,
              fontSize: '1.05rem',
              lineHeight: 1.3,
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: 2,
              overflow: 'hidden',
              minHeight: '2.6em',
              mb: 0.75,
            }}
          >
            {listing.title}
          </Typography>

          {listing.facultyContact && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: brand.accentText, mb: 1.25 }}>
              <PersonOutlineIcon sx={{ fontSize: 16 }} />
              <Typography
                variant="body2"
                sx={{ fontSize: '0.82rem', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {listing.facultyContact}
              </Typography>
            </Box>
          )}

          <Typography
            variant="body2"
            sx={{
              color: '#4B4B55',
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: 3,
              overflow: 'hidden',
              lineHeight: 1.5,
              minHeight: '4.5em',
              mb: 1.5,
            }}
          >
            {listing.description}
          </Typography>

          <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75, mt: 'auto' }}>
            {listing.terms.length > 0 && (
              <MetaChip icon={<CalendarTodayOutlinedIcon />} label={listing.terms.join(', ')} />
            )}
            {listing.studentLevels.length > 0 && (
              <MetaChip icon={<SchoolOutlinedIcon />} label={listing.studentLevels.join(', ')} />
            )}
            {listing.hoursPerWeek && (
              <MetaChip icon={<AccessTimeOutlinedIcon />} label={`${listing.hoursPerWeek} hrs/wk`} />
            )}
            {listing.compensation && <MetaChip icon={<PaidOutlinedIcon />} label={listing.compensation} />}
          </Stack>
        </CardContent>
      </CardActionArea>

      <Box
        sx={{
          px: 2.5,
          py: 1.5,
          borderTop: '1px solid #F1ECFA',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          backgroundColor: brand.surface,
          minHeight: 56,
        }}
      >
        <Typography variant="caption" sx={{ color: brand.accentText, fontWeight: 500 }}>
          {actions
            ? `${listing.applicationCount} ${listing.applicationCount === 1 ? 'applicant' : 'applicants'}`
            : listing.applicationDeadline
            ? `Apply by ${formatDate(listing.applicationDeadline)}`
            : 'Rolling applications'}
        </Typography>
        {actions ?? <ApplyAction listing={listing} isStudent={isStudent} onApply={onApply} />}
      </Box>
    </Card>
  );
}

export function ListingCardSkeleton() {
  return (
    <Card sx={{ borderRadius: '16px', border: `1px solid ${brand.border}`, boxShadow: 'none' }}>
      <Skeleton variant="rectangular" sx={{ aspectRatio: '16 / 7', height: 'auto' }} />
      <CardContent sx={{ p: 2.5 }}>
        <Skeleton width="80%" height={28} />
        <Skeleton width="40%" />
        <Skeleton />
        <Skeleton />
        <Skeleton width="60%" />
      </CardContent>
    </Card>
  );
}
