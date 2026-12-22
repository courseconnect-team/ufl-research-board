'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import { DataGrid, GridColDef } from '@mui/x-data-grid';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ZoomInOutlinedIcon from '@mui/icons-material/ZoomInOutlined';
import toast from 'react-hot-toast';
import { useListing, useListingApplications, useUpdateApplicationStatus } from '@/api/hooks';
import type { Application, ApplicationStatus } from '@/api/types';
import ApplicationReviewDialog, { applicantName } from '@/components/listings/ApplicationReviewDialog';
import EmptyState from '@/components/EmptyState';
import RoleGate from '@/components/RoleGate';
import StatusChip from '@/components/StatusChip';
import { formatDate, formatInstant } from '@/lib/format';
import { brand } from '@/theme/theme';

type Filter = 'ALL' | ApplicationStatus;

const FILTERS: [Filter, string][] = [
  ['ALL', 'All'],
  ['PENDING', 'Pending'],
  ['APPROVED', 'Approved'],
  ['DENIED', 'Denied'],
];

/** A position's applicants: filter, open one to review, approve or deny. */
export default function ApplicantsPage() {
  const { id } = useParams<{ id: string }>();
  const listing = useListing(id);
  const apps = useListingApplications(id);
  const update = useUpdateApplicationStatus(id);

  const [filter, setFilter] = useState<Filter>('ALL');
  // Keep the id, not the row, so the dialog shows the latest status after a decision.
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ app: Application; status: ApplicationStatus } | null>(null);

  const all = useMemo(() => apps.data ?? [], [apps.data]);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { ALL: all.length, PENDING: 0, APPROVED: 0, DENIED: 0 };
    for (const a of all) c[a.status]++;
    return c;
  }, [all]);
  const rows = filter === 'ALL' ? all : all.filter((a) => a.status === filter);
  const reviewing = all.find((a) => a.id === reviewingId) ?? null;

  const decide = async (app: Application, status: ApplicationStatus) => {
    const name = applicantName(app);
    try {
      await update.mutateAsync({ id: app.id, status });
      if (status === 'APPROVED') toast.success(`Approved ${name}. They'll get an email.`);
      else if (status === 'DENIED') toast.success(`Denied ${name}. They'll get an email.`);
      else toast.success(`Moved ${name} back to pending.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update the application.');
    }
  };

  const confirm = async () => {
    if (!confirming) return;
    await decide(confirming.app, confirming.status);
    setConfirming(null);
  };

  const columns: GridColDef<Application>[] = [
    {
      field: 'review',
      headerName: '',
      width: 56,
      sortable: false,
      filterable: false,
      renderCell: ({ row }) => (
        <Tooltip title="Review application">
          <IconButton size="small" aria-label={`Review ${applicantName(row)}`} onClick={() => setReviewingId(row.id)}>
            <ZoomInOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      ),
    },
    {
      field: 'name',
      headerName: 'Applicant',
      flex: 1.4,
      minWidth: 220,
      valueGetter: (_, row) => applicantName(row),
      renderCell: ({ row }) => (
        <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', height: '100%', minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, color: brand.ink }} noWrap>
            {applicantName(row)}
          </Typography>
          <Typography variant="caption" sx={{ color: brand.muted }} noWrap>
            {row.applicant.email}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'submittedAt',
      headerName: 'Submitted',
      width: 140,
      valueFormatter: (value: string) => formatInstant(value),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 130,
      renderCell: ({ row }) => (
        <Box sx={{ display: 'flex', alignItems: 'center', height: '100%' }}>
          <StatusChip status={row.status} />
        </Box>
      ),
    },
    {
      field: 'decision',
      headerName: 'Decision',
      width: 200,
      sortable: false,
      filterable: false,
      renderCell: ({ row }) => (
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', height: '100%' }}>
          <Button
            size="small"
            variant={row.status === 'APPROVED' ? 'contained' : 'outlined'}
            color="success"
            disabled={update.isPending || row.status === 'APPROVED'}
            onClick={(e) => {
              e.stopPropagation();
              setConfirming({ app: row, status: 'APPROVED' });
            }}
          >
            Approve
          </Button>
          <Button
            size="small"
            variant={row.status === 'DENIED' ? 'contained' : 'outlined'}
            color="error"
            disabled={update.isPending || row.status === 'DENIED'}
            onClick={(e) => {
              e.stopPropagation();
              setConfirming({ app: row, status: 'DENIED' });
            }}
          >
            Deny
          </Button>
        </Box>
      ),
    },
  ];

  const l = listing.data;

  return (
    <RoleGate roles={['FACULTY', 'ADMIN']}>
      <Button component={Link} href="/manage" startIcon={<ArrowBackIcon />} sx={{ mb: 2, ml: -1 }}>
        Back to your positions
      </Button>

      {listing.isLoading ? (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      ) : listing.isError || !l ? (
        <EmptyState title="Position not found" message="It may have been deleted." />
      ) : !l.canManage ? (
        <EmptyState
          title="Not available"
          message="Only this position's faculty can review its applicants."
        />
      ) : (
        <>
          <Box sx={{ mb: 3 }}>
            <Typography variant="h4" component="h1" sx={{ fontWeight: 700, color: brand.ink, mb: 0.5 }}>
              {l.title}
            </Typography>
            <Typography sx={{ color: brand.muted }}>
              {l.department.fullName}
              {l.applicationDeadline ? ` · Applications close ${formatDate(l.applicationDeadline)}` : ''}
            </Typography>
          </Box>

          <ToggleButtonGroup
            exclusive
            color="primary"
            size="small"
            value={filter}
            onChange={(_, v) => v && setFilter(v)}
            aria-label="Filter applicants by status"
            sx={{ mb: 2 }}
          >
            {FILTERS.map(([value, label]) => (
              <ToggleButton key={value} value={value} sx={{ px: 2, gap: 1 }}>
                {label}
                <Box
                  component="span"
                  sx={{
                    minWidth: 20,
                    px: 0.75,
                    borderRadius: 999,
                    fontSize: 11,
                    lineHeight: '18px',
                    backgroundColor: filter === value ? brand.tint : 'action.hover',
                  }}
                >
                  {counts[value]}
                </Box>
              </ToggleButton>
            ))}
          </ToggleButtonGroup>

          {apps.isError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              Couldn&apos;t load applicants.
            </Alert>
          )}

          <Box sx={{ backgroundColor: '#fff', borderRadius: 2 }}>
            <DataGrid
              autoHeight
              rows={rows}
              columns={columns}
              loading={apps.isLoading}
              rowHeight={64}
              disableRowSelectionOnClick
              onRowClick={({ row }) => setReviewingId(row.id)}
              initialState={{
                sorting: { sortModel: [{ field: 'submittedAt', sort: 'desc' }] },
                pagination: { paginationModel: { pageSize: 25 } },
              }}
              pageSizeOptions={[25, 50, 100]}
              localeText={{
                noRowsLabel: all.length ? 'No applicants with this status.' : 'No applicants yet.',
              }}
              sx={{ '& .MuiDataGrid-row': { cursor: 'pointer' } }}
            />
          </Box>
        </>
      )}

      <ApplicationReviewDialog
        app={reviewing}
        listingTitle={l?.title}
        pending={update.isPending}
        onDecide={decide}
        onClose={() => setReviewingId(null)}
      />

      <Dialog open={!!confirming} onClose={() => setConfirming(null)} fullWidth maxWidth="xs">
        <DialogTitle>
          {confirming?.status === 'APPROVED' ? 'Approve' : 'Deny'}{' '}
          {confirming ? applicantName(confirming.app) : ''}?
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {confirming?.status === 'APPROVED'
              ? `They'll get an email saying they were approved for ${l?.title ?? 'this position'}.`
              : "They'll get an email saying their application wasn't approved."}
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirming(null)}>Cancel</Button>
          <Button
            variant="contained"
            color={confirming?.status === 'APPROVED' ? 'success' : 'error'}
            onClick={confirm}
            disabled={update.isPending}
          >
            {confirming?.status === 'APPROVED' ? 'Approve' : 'Deny'}
          </Button>
        </DialogActions>
      </Dialog>
    </RoleGate>
  );
}
