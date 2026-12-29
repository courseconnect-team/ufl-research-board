'use client';

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { apiFetch } from './client';
import type {
  Application,
  ApplicationStatus,
  ApplyInput,
  Department,
  FacultyRequest,
  FacultyRequestInput,
  FacultyRequestStatus,
  ImageChange,
  Listing,
  ListingFilters,
  ListingInput,
  Me,
  MyApplication,
  Options,
  Page,
  Role,
} from './types';

const json = (body: unknown) => JSON.stringify(body);

export const keys = {
  me: ['me'] as const,
  departments: ['departments'] as const,
  options: ['options'] as const,
  listings: ['listings'] as const,
  listingList: (f: ListingFilters) => ['listings', 'list', f] as const,
  listing: (id: string) => ['listings', 'one', id] as const,
  listingApplications: (id: string) => ['listingApplications', id] as const,
  myApplications: ['myApplications'] as const,
  myFacultyRequest: ['myFacultyRequest'] as const,
  facultyRequests: (s: FacultyRequestStatus) => ['facultyRequests', s] as const,
  pendingCount: ['facultyRequests', 'pendingCount'] as const,
  users: (q: string, role: Role | '') => ['users', q, role] as const,
};

// ------------------------------------------------------------ reference data

export const useDepartments = () =>
  useQuery({
    queryKey: keys.departments,
    queryFn: () => apiFetch<Department[]>('/departments'),
    staleTime: Infinity,
  });

export const useOptions = () =>
  useQuery({
    queryKey: keys.options,
    queryFn: () => apiFetch<Options>('/meta/options'),
    staleTime: Infinity,
  });

// ------------------------------------------------------------ me

export const useMe = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: keys.me,
    queryFn: () => apiFetch<Me>('/me'),
    enabled: !!user,
    staleTime: 60_000,
  });
};

export const useUpdateMe = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Omit<Me, 'id' | 'email' | 'role'>>) =>
      apiFetch<Me>('/me', { method: 'PATCH', body: json(body) }),
    onSuccess: (me) => qc.setQueryData(keys.me, me),
  });
};

// ------------------------------------------------------------ listings

const PAGE_SIZE = 18;

function listingQuery(f: ListingFilters, page: number) {
  const params = new URLSearchParams({ page: String(page), size: String(PAGE_SIZE) });
  if (f.department) params.set('department', f.department);
  if (f.level) params.set('level', f.level);
  if (f.term) params.set('term', f.term);
  if (f.q) params.set('q', f.q);
  if (f.mine) params.set('mine', 'true');
  return `/listings?${params}`;
}

/** Paged listings with "Load more". */
export const useListings = (filters: ListingFilters) =>
  useInfiniteQuery({
    queryKey: keys.listingList(filters),
    queryFn: ({ pageParam }) => apiFetch<Page<Listing>>(listingQuery(filters, pageParam)),
    initialPageParam: 0,
    getNextPageParam: (last) =>
      last.page + 1 < last.totalPages ? last.page + 1 : undefined,
    placeholderData: keepPreviousData,
  });

export const useListing = (id: string | undefined) =>
  useQuery({
    queryKey: keys.listing(id ?? ''),
    queryFn: () => apiFetch<Listing>(`/listings/${id}`),
    enabled: !!id,
  });

/** The image couldn't be saved. Any text sent with it already was. */
export class ImageSaveError extends Error {
  constructor(public readonly reason: unknown) {
    super("The image couldn't be saved.");
    this.name = 'ImageSaveError';
  }
}

export type ListingSave = {
  /** Missing when posting a new listing. */
  id?: string;
  /** Leave out when no text changed, so someone else's text edit can't block an image change. */
  text?: ListingInput & { version?: number };
  image: ImageChange;
  /** Called before the image step, so a retry after a failed image updates this same listing. */
  onTextSaved: (saved: Listing) => void;
};

/** Saves the text, then the image. If the text is refused, the image isn't sent. */
export const useSaveListing = () => {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: keys.listings });
  return useMutation({
    mutationFn: async ({ id, text, image, onTextSaved }: ListingSave) => {
      let listingId = id;
      if (text) {
        const saved = await apiFetch<Listing>(id ? `/listings/${id}` : '/listings', {
          method: id ? 'PUT' : 'POST',
          body: json(text),
        });
        listingId = saved.id;
        onTextSaved(saved);
      }
      try {
        if (image.kind === 'new') {
          await apiFetch<Listing>(`/listings/${listingId}/image`, {
            method: 'PUT',
            headers: { 'Content-Type': 'image/jpeg' },
            body: image.blob,
          });
        } else if (image.kind === 'remove') {
          await apiFetch<void>(`/listings/${listingId}/image`, { method: 'DELETE' });
        }
      } catch (err) {
        throw new ImageSaveError(err);
      }
    },
    onSuccess: refresh,
    // The text may have been saved, or be out of date. Don't hold up the error message for it.
    onError: () => {
      void refresh();
    },
  });
};

export const useDeleteListing = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/listings/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.listings }),
  });
};

// ------------------------------------------------------------ applications

/**
 * One application per user per listing: on success the listing shows
 * "Applied" right away; a 409 means the server already has one, so refetch
 * to show it.
 */
export const useApply = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ listingId, input }: { listingId: string; input: ApplyInput }) =>
      apiFetch<MyApplication>(`/listings/${listingId}/applications`, {
        method: 'POST',
        body: json({
          ...input,
          gpa: Number(input.gpa),
          weeklyHours: Number(input.weeklyHours),
        }),
      }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: keys.listings });
      qc.invalidateQueries({ queryKey: keys.myApplications });
      qc.invalidateQueries({ queryKey: keys.me }); // the form updates the profile
    },
  });
};

export const useListingApplications = (listingId: string | undefined) =>
  useQuery({
    queryKey: keys.listingApplications(listingId ?? ''),
    queryFn: () => apiFetch<Application[]>(`/listings/${listingId}/applications`),
    enabled: !!listingId,
  });

/** Approve/deny emails the applicant (server-side, after commit). */
export const useUpdateApplicationStatus = (listingId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ApplicationStatus }) =>
      apiFetch<Application>(`/applications/${id}/status`, {
        method: 'PATCH',
        body: json({ status }),
      }),
    onSuccess: (updated) =>
      qc.setQueryData<Application[]>(
        keys.listingApplications(listingId),
        (old: Application[] | undefined) =>
          old?.map((a: Application) => (a.id === updated.id ? updated : a))
      ),
  });
};

export const useMyApplications = () =>
  useQuery({
    queryKey: keys.myApplications,
    queryFn: () => apiFetch<MyApplication[]>('/me/applications'),
  });

// ------------------------------------------------------------ faculty requests

/** The caller's latest faculty request, or null (API answers 204). */
export const useMyFacultyRequest = (enabled: boolean) =>
  useQuery({
    queryKey: keys.myFacultyRequest,
    queryFn: async () => (await apiFetch<FacultyRequest | undefined>('/me/faculty-request')) ?? null,
    enabled,
  });

export const useSubmitFacultyRequest = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: FacultyRequestInput) =>
      apiFetch<FacultyRequest>('/me/faculty-request', { method: 'POST', body: json(input) }),
    onSuccess: (req) => qc.setQueryData(keys.myFacultyRequest, req),
  });
};

export const useFacultyRequests = (status: FacultyRequestStatus) =>
  useQuery({
    queryKey: keys.facultyRequests(status),
    queryFn: () =>
      apiFetch<Page<FacultyRequest>>(`/admin/faculty-requests?status=${status}&size=100`),
  });

export const usePendingFacultyCount = (enabled: boolean) =>
  useQuery({
    queryKey: keys.pendingCount,
    queryFn: () => apiFetch<{ pending: number }>('/admin/faculty-requests/pending-count'),
    enabled,
    refetchInterval: 60_000,
  });

export const useDecideFacultyRequest = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, approve, reason }: { id: string; approve: boolean; reason?: string }) =>
      apiFetch<FacultyRequest>(
        `/admin/faculty-requests/${id}/${approve ? 'approve' : 'deny'}`,
        { method: 'POST', body: approve ? undefined : json({ reason: reason ?? '' }) }
      ),
    // Optimistically drop it from the pending queue; refetch everything after.
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: keys.facultyRequests('PENDING') });
      const previous = qc.getQueryData<Page<FacultyRequest>>(keys.facultyRequests('PENDING'));
      qc.setQueryData<Page<FacultyRequest>>(
        keys.facultyRequests('PENDING'),
        (old: Page<FacultyRequest> | undefined) =>
          old && {
            ...old,
            items: old.items.filter((r: FacultyRequest) => r.id !== id),
            totalElements: old.totalElements - 1,
          }
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) =>
      ctx?.previous && qc.setQueryData(keys.facultyRequests('PENDING'), ctx.previous),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['facultyRequests'] });
      qc.invalidateQueries({ queryKey: ['users'] });
    },
  });
};

// ------------------------------------------------------------ admin users

export const useUsers = (q: string, role: Role | '') =>
  useQuery({
    queryKey: keys.users(q, role),
    queryFn: () => {
      const params = new URLSearchParams({ size: '100' });
      if (q) params.set('q', q);
      if (role) params.set('role', role);
      return apiFetch<Page<Me>>(`/admin/users?${params}`);
    },
    placeholderData: keepPreviousData,
  });

export const useChangeRole = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) =>
      apiFetch<Me>(`/admin/users/${id}/role`, { method: 'PATCH', body: json({ role }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });
};
