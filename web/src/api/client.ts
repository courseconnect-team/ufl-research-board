import { getClientAuth } from '@/lib/firebase';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8080/api/v1';

/** RFC 7807 body the API returns for every error. */
export type ProblemDetail = {
  type?: string;
  title?: string;
  status: number;
  detail?: string;
  [extra: string]: unknown;
};

export class ApiError extends Error {
  constructor(public readonly problem: ProblemDetail) {
    super(problem.detail ?? problem.title ?? `Request failed (${problem.status})`);
    this.name = 'ApiError';
  }

  get status() {
    return this.problem.status;
  }
}

/** Attaches the signed-in user's Firebase ID token and turns non-2xx responses into ApiError. */
async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = await getClientAuth().currentUser?.getIdToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_URL}${path}`, { ...init, headers });

  if (!res.ok) {
    let problem: ProblemDetail = { status: res.status };
    try {
      problem = { ...(await res.json()), status: res.status };
    } catch {
      // Body wasn't JSON (e.g. a proxy error page); keep the status only.
    }
    throw new ApiError(problem);
  }
  return res;
}

/** fetch wrapper for the Spring Boot API's JSON endpoints. */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await request(path, init);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/**
 * Downloads a listing's image, which the API only gives to signed-in users.
 * The API sends `Vary: Authorization`, so the browser never reuses a copy it
 * cached for someone else who signed in here.
 */
export async function fetchListingImage(imageId: string, signal: AbortSignal): Promise<Blob> {
  return (await request(`/listing-images/${encodeURIComponent(imageId)}`, { signal })).blob();
}
