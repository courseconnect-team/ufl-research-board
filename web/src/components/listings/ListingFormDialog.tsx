'use client';

import { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
} from '@mui/material';
import toast from 'react-hot-toast';
import { ImageSaveError, useDepartments, useMe, useOptions, useSaveListing } from '@/api/hooks';
import type { Listing, ListingInput } from '@/api/types';
import { applyServerErrors, errorCode } from '@/lib/formErrors';
import ListingImageField, { useImageChoice } from './ListingImageField';

type FormValues = Omit<ListingInput, 'facultyMemberEmails'> & { facultyMemberEmails: string };

const FIELDS = [
  'title',
  'description',
  'departmentId',
  'natureOfJob',
  'compensation',
  'facultyContact',
  'phdStudentContact',
  'applicationDeadline',
  'hoursPerWeek',
  'prerequisites',
  'terms',
  'studentLevels',
  'applicationRequirements',
  'website',
  'facultyMemberEmails',
] as const;

const URL_RE = /^https?:\/\/[\w.-]+\.[a-z]{2,}.*$/i;
const required = (message: string) => ({ validate: (v: string) => v.trim() !== '' || message });

function toForm(l: Listing | null, defaults: Partial<FormValues>): FormValues {
  return {
    title: l?.title ?? '',
    description: l?.description ?? '',
    departmentId: l?.department.id ?? defaults.departmentId ?? '',
    natureOfJob: l?.natureOfJob ?? '',
    compensation: l?.compensation ?? '',
    facultyContact: l?.facultyContact ?? defaults.facultyContact ?? '',
    phdStudentContact: l?.phdStudentContact ?? '',
    applicationDeadline: l?.applicationDeadline ?? '',
    hoursPerWeek: l?.hoursPerWeek ?? '',
    prerequisites: l?.prerequisites ?? '',
    terms: l?.terms ?? [],
    studentLevels: l?.studentLevels ?? [],
    applicationRequirements: l?.applicationRequirements ?? '',
    website: l?.website ?? '',
    facultyMemberEmails: l?.facultyMembers.map((m) => m.email).join(', ') ?? '',
  };
}

function toInput(values: FormValues): ListingInput {
  return {
    ...values,
    facultyMemberEmails: values.facultyMemberEmails
      .split(/[,\s]+/)
      .map((e) => e.trim())
      .filter(Boolean),
  };
}

const sameText = (a: ListingInput, b: ListingInput) =>
  FIELDS.every((f) => JSON.stringify(a[f]) === JSON.stringify(b[f]));

/** The listing's text as this form last loaded or saved it. */
type SavedText = { id: string; version?: number; input: ListingInput; byThisForm: boolean };

function imageErrorMessage(err: ImageSaveError, textSaved: boolean): string {
  const start = textSaved ? "Your position was saved, but the image wasn't." : "The image wasn't changed.";
  // Errors with a code are the API's own, written for people to read.
  const reason = errorCode(err.reason) ? (err.reason as Error).message : 'Please try again.';
  return `${start} ${reason}`;
}

/** Create (listing = null) or edit a listing. */
export default function ListingFormDialog({
  open,
  listing,
  onClose,
}: {
  open: boolean;
  listing: Listing | null;
  onClose: () => void;
}) {
  const me = useMe();
  const departments = useDepartments();
  const options = useOptions();
  const save = useSaveListing();
  const image = useImageChoice();
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  // Held here rather than read from `listing`, so refreshed data behind the
  // form can't swap in a newer version and hide someone else's edit.
  const [saved, setSaved] = useState<SavedText | null>(null);
  const form = useForm<FormValues>({ defaultValues: toForm(null, {}) });
  const { register, control, formState: { errors } } = form;

  useEffect(() => {
    image.reset(listing?.imageId ?? null);
    setSaved(null);
    if (!open) return;
    const name = [me.data?.firstName, me.data?.lastName].filter(Boolean).join(' ');
    const values = toForm(listing, {
      departmentId: me.data?.departmentId ?? '',
      facultyContact: name ? `${name} (${me.data?.email})` : me.data?.email ?? '',
    });
    form.reset(values);
    if (listing) setSaved({ id: listing.id, version: listing.version, input: toInput(values), byThisForm: false });
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when (re)opened
  }, [open, listing?.id]);

  // The message is at the top of a long form, and Save is at the bottom.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  // Keep a listing's existing (maybe past) terms selectable when editing.
  const termOptions = Array.from(new Set([...(listing?.terms ?? []), ...(options.data?.terms ?? [])]));

  const onSubmit = form.handleSubmit(async (values) => {
    if (image.preparing) return;
    setError('');
    const input = toInput(values);
    const textChanged = !saved || !sameText(input, saved.input);
    if (!textChanged && image.change.kind === 'keep' && !saved.byThisForm) {
      onClose();
      return;
    }
    try {
      await save.mutateAsync({
        id: saved?.id,
        text: textChanged ? { ...input, version: saved?.version } : undefined,
        image: image.change,
        onTextSaved: (l) => setSaved({ id: l.id, version: l.version, input, byThisForm: true }),
      });
      toast.success(listing ? 'Position updated.' : 'Position posted.');
      onClose();
    } catch (err) {
      if (err instanceof ImageSaveError) {
        image.saveFailed();
        setError(imageErrorMessage(err, textChanged || !!saved?.byThisForm));
      } else if (errorCode(err) === 'listing-changed') {
        setError('Someone else changed this listing. Reload to see their changes');
      } else {
        setError(applyServerErrors(err, form.setError, FIELDS));
      }
    }
  });

  const text = (name: (typeof FIELDS)[number]) => ({
    error: !!errors[name],
    helperText: errors[name]?.message as string | undefined,
    fullWidth: true,
  });

  const multiSelect = (name: 'terms' | 'studentLevels', label: string, choices: string[], message: string) => (
    <Controller
      name={name}
      control={control}
      rules={{ validate: (v) => v.length > 0 || message }}
      render={({ field }) => (
        <TextField
          select
          label={label}
          {...text(name)}
          SelectProps={{
            multiple: true,
            value: field.value,
            onChange: (e) => field.onChange(e.target.value as unknown as string[]),
            renderValue: (v) => (v as string[]).join(', '),
          }}
        >
          {choices.map((c) => (
            <MenuItem key={c} value={c}>
              <Checkbox size="small" checked={field.value.includes(c)} />
              <ListItemText primary={c} />
            </MenuItem>
          ))}
        </TextField>
      )}
    />
  );

  return (
    <Dialog open={open} onClose={save.isPending ? undefined : onClose} fullWidth maxWidth="md" scroll="paper">
      <form onSubmit={onSubmit} noValidate>
        <DialogTitle>{saved ? 'Edit position' : 'Post a research position'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {error && <Alert ref={errorRef} severity="error">{error}</Alert>}
            <TextField label="Title" {...register('title', required('Title is required.'))} {...text('title')} />
            <TextField
              label="Description"
              multiline
              minRows={4}
              {...register('description', required('Description is required.'))}
              {...text('description')}
            />
            <ListingImageField image={image} disabled={save.isPending} />
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              <Controller
                name="departmentId"
                control={control}
                rules={{ required: 'Select a department.' }}
                render={({ field }) => (
                  <TextField select label="Department" {...field} {...text('departmentId')}>
                    {(departments.data ?? []).map((d) => (
                      <MenuItem key={d.id} value={d.id}>
                        {d.code} · {d.fullName}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
              <Controller
                name="natureOfJob"
                control={control}
                rules={{ required: 'Select the nature of the job.' }}
                render={({ field }) => (
                  <TextField select label="Nature of job" {...field} {...text('natureOfJob')}>
                    {(options.data?.natureOfJob ?? []).map((n) => (
                      <MenuItem key={n} value={n}>
                        {n}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
              {multiSelect('terms', 'Terms', termOptions, 'Pick at least one term.')}
              {multiSelect('studentLevels', 'Student levels', options.data?.studentLevels ?? [], 'Pick at least one student level.')}
              <TextField
                label="Compensation"
                placeholder="e.g. 3 credits, or $15/hr"
                {...register('compensation', required('Compensation is required.'))}
                {...text('compensation')}
              />
              <TextField
                label="Hours per week"
                placeholder="e.g. 10-15"
                {...register('hoursPerWeek', required('Hours per week are required.'))}
                {...text('hoursPerWeek')}
              />
              <TextField
                label="Application deadline"
                type="date"
                InputLabelProps={{ shrink: true }}
                {...register('applicationDeadline', { required: 'Application deadline is required.' })}
                {...text('applicationDeadline')}
              />
              <TextField
                label="Faculty contact"
                {...register('facultyContact', required('Faculty contact is required.'))}
                {...text('facultyContact')}
              />
              <TextField label="PhD student contact (optional)" {...register('phdStudentContact')} {...text('phdStudentContact')} />
              <TextField
                label="Website (optional)"
                placeholder="https://…"
                {...register('website', {
                  validate: (v) => !v.trim() || URL_RE.test(v.trim()) || 'Enter a full http(s) URL.',
                })}
                {...text('website')}
              />
            </Box>
            <TextField label="Prerequisites (optional)" multiline minRows={2} {...register('prerequisites')} {...text('prerequisites')} />
            <TextField
              label="Application requirements (optional)"
              multiline
              minRows={2}
              {...register('applicationRequirements')}
              {...text('applicationRequirements')}
            />
            <TextField
              label="Co-faculty emails (optional)"
              placeholder="colleague@ufl.edu, another@ufl.edu"
              {...register('facultyMemberEmails')}
              {...text('facultyMemberEmails')}
              helperText={
                errors.facultyMemberEmails?.message ??
                'They can edit this position and review applicants. They need an approved faculty account.'
              }
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={save.isPending || image.preparing}>
            {save.isPending ? 'Saving…' : saved ? 'Save changes' : 'Post position'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
