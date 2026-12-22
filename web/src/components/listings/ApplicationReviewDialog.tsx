'use client';

import React from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Link as MuiLink,
  Typography,
} from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import type { Application, ApplicationStatus } from '@/api/types';
import { formatDate, formatInstant } from '@/lib/format';
import { brand } from '@/theme/theme';
import StatusChip from '../StatusChip';

export function applicantName(app: Application): string {
  const a = app.answers;
  return [a.firstName, a.lastName].filter(Boolean).join(' ') || app.applicant.name;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box>
      <Typography variant="caption" sx={{ color: brand.muted, fontWeight: 600 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ color: brand.ink }}>
        {children || '—'}
      </Typography>
    </Box>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box>
      <Typography variant="subtitle1" sx={{ fontWeight: 700, color: brand.ink, mb: 1 }}>
        {title}
      </Typography>
      <Divider sx={{ mb: 2 }} />
      {children}
    </Box>
  );
}

const grid = { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } } as const;

/** One application in full, with approve / deny. Deciding emails the student. */
export default function ApplicationReviewDialog({
  app,
  listingTitle,
  pending,
  onDecide,
  onClose,
}: {
  app: Application | null;
  listingTitle?: string;
  /** A decision is being saved. */
  pending: boolean;
  onDecide: (app: Application, status: ApplicationStatus) => void;
  onClose: () => void;
}) {
  const a = app?.answers ?? {};
  const str = (key: string) => (a[key] == null ? '' : String(a[key]));

  return (
    <Dialog open={!!app} onClose={onClose} fullWidth maxWidth="md" scroll="paper">
      {app && (
        <>
          <DialogTitle sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              Review application
              <Typography variant="body2" sx={{ color: brand.muted }}>
                {listingTitle ? `${listingTitle} · ` : ''}Applied {formatInstant(app.submittedAt)}
              </Typography>
            </Box>
            <StatusChip status={app.status} />
          </DialogTitle>

          <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Section title="Personal information">
              <Box sx={grid}>
                <Field label="Name">{applicantName(app)}</Field>
                <Field label="Email">
                  <MuiLink href={`mailto:${app.applicant.email}`}>{app.applicant.email}</MuiLink>
                </Field>
                <Field label="Phone">{str('phone')}</Field>
              </Box>
            </Section>

            <Section title="Academic background">
              <Box sx={grid}>
                <Field label="Department">{str('department')}</Field>
                <Field label="Degree">{str('degree')}</Field>
                <Field label="GPA">{str('gpa')}</Field>
                <Field label="Graduation date">{formatDate(str('graduationDate'))}</Field>
              </Box>
            </Section>

            <Section title="Application details">
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <Box sx={grid}>
                  <Field label="Weekly hours available">{str('weeklyHours')}</Field>
                  <Field label="Resume">
                    {app.resumeUrl && (
                      <MuiLink
                        href={app.resumeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
                      >
                        View resume <OpenInNewIcon sx={{ fontSize: 14 }} />
                      </MuiLink>
                    )}
                  </Field>
                </Box>
                <Box>
                  <Typography variant="caption" sx={{ color: brand.muted, fontWeight: 600 }}>
                    Qualifications
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{
                      color: brand.ink,
                      whiteSpace: 'pre-wrap',
                      mt: 0.5,
                      p: 2,
                      borderRadius: 2,
                      backgroundColor: brand.surface,
                      border: `1px solid ${brand.border}`,
                    }}
                  >
                    {str('qualifications') || '—'}
                  </Typography>
                </Box>
              </Box>
            </Section>
          </DialogContent>

          <DialogActions sx={{ px: 3, py: 2, gap: 1, flexWrap: 'wrap' }}>
            {app.status !== 'PENDING' && (
              <Button onClick={() => onDecide(app, 'PENDING')} disabled={pending} sx={{ mr: 'auto' }}>
                Move back to pending
              </Button>
            )}
            <Button onClick={onClose}>Close</Button>
            <Button
              color="error"
              variant="outlined"
              onClick={() => onDecide(app, 'DENIED')}
              disabled={pending || app.status === 'DENIED'}
            >
              Deny
            </Button>
            <Button
              color="success"
              variant="contained"
              onClick={() => onDecide(app, 'APPROVED')}
              disabled={pending || app.status === 'APPROVED'}
            >
              Approve
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
