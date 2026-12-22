'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import toast from 'react-hot-toast';
import { useDeleteListing, useMe } from '@/api/hooks';
import type { Listing } from '@/api/types';
import ListingBrowser from '@/components/listings/ListingBrowser';
import ListingFormDialog from '@/components/listings/ListingFormDialog';
import RoleGate from '@/components/RoleGate';
import { brand } from '@/theme/theme';

export default function ManagePage() {
  const me = useMe();
  const del = useDeleteListing();
  const [form, setForm] = useState<{ open: boolean; listing: Listing | null }>({ open: false, listing: null });
  const [deleting, setDeleting] = useState<Listing | null>(null);

  const canDelete = (l: Listing) => me.data?.role === 'ADMIN' || l.owner.id === me.data?.id;

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await del.mutateAsync(deleting.id);
      toast.success('Position deleted.');
      setDeleting(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the position.');
    }
  };

  const postButton = (
    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setForm({ open: true, listing: null })}>
      Post a position
    </Button>
  );

  return (
    <RoleGate roles={['FACULTY', 'ADMIN']}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2, mb: 3, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h4" component="h1" sx={{ fontWeight: 700, color: brand.ink, mb: 0.5 }}>
            Your positions
          </Typography>
          <Typography sx={{ color: brand.muted }}>
            Positions you posted or co-manage. Review applicants and keep details up to date.
          </Typography>
        </Box>
        {postButton}
      </Box>

      <ListingBrowser
        mine
        emptyAction={postButton}
        cardActions={(l) => (
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            <Button size="small" component={Link} href={`/manage/${l.id}/applicants`}>
              Applicants
            </Button>
            <Button size="small" onClick={() => setForm({ open: true, listing: l })}>
              Edit
            </Button>
            {canDelete(l) && (
              <Button size="small" color="error" onClick={() => setDeleting(l)}>
                Delete
              </Button>
            )}
          </Box>
        )}
      />

      <ListingFormDialog open={form.open} listing={form.listing} onClose={() => setForm({ open: false, listing: null })} />

      <Dialog open={!!deleting} onClose={() => setDeleting(null)}>
        <DialogTitle>Delete this position?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            &ldquo;{deleting?.title}&rdquo; will be removed from the board. Students who applied
            still see their application in their history.
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleting(null)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={confirmDelete} disabled={del.isPending}>
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </RoleGate>
  );
}
