/** Mirrors the Spring Boot DTOs (see /swagger-ui.html). */

export type Role = 'STUDENT' | 'FACULTY' | 'ADMIN';
export type ApplicationStatus = 'PENDING' | 'APPROVED' | 'DENIED';
export type FacultyRequestStatus = 'PENDING' | 'APPROVED' | 'DENIED';

export type Page<T> = {
  items: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
};

export type Department = { id: string; code: string; fullName: string };

export type Options = {
  studentLevels: string[];
  terms: string[];
  natureOfJob: string[];
};

export type Me = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: Role;
  departmentId: string | null;
  phone: string | null;
  degree: string | null;
  gpa: number | null;
  graduationDate: string | null;
  createdAt: string;
};

export type UserRef = { id: string; name: string; email: string };

export type Listing = {
  id: string;
  title: string;
  description: string;
  department: Department;
  natureOfJob: string | null;
  compensation: string | null;
  facultyContact: string | null;
  phdStudentContact: string | null;
  applicationDeadline: string | null; // yyyy-mm-dd
  hoursPerWeek: string | null;
  prerequisites: string | null;
  terms: string[];
  studentLevels: string[];
  applicationRequirements: string | null;
  website: string | null;
  owner: UserRef;
  facultyMembers: UserRef[];
  applicationCount: number;
  /** The caller's own application, if any: one per user per listing. */
  myApplication: {
    id: string;
    status: ApplicationStatus;
    submittedAt: string;
  } | null;
  canManage: boolean;
  /** The API may be older than the website during a release, so these can be missing. */
  imageId?: string | null;
  /** Goes up with each text save, never with an image change. */
  version?: number;
  createdAt: string;
  updatedAt: string;
};

export type ListingInput = {
  title: string;
  description: string;
  departmentId: string;
  natureOfJob: string;
  compensation: string;
  facultyContact: string;
  phdStudentContact: string;
  applicationDeadline: string;
  hoursPerWeek: string;
  prerequisites: string;
  terms: string[];
  studentLevels: string[];
  applicationRequirements: string;
  website: string;
  facultyMemberEmails: string[];
};

/** What saving the listing form does to its image. */
export type ImageChange = { kind: 'keep' } | { kind: 'remove' } | { kind: 'new'; blob: Blob };

export type ListingFilters = {
  department?: string;
  level?: string;
  term?: string;
  q?: string;
  mine?: boolean;
};

export type ApplyInput = {
  firstName: string;
  lastName: string;
  phone: string;
  departmentId: string;
  degree: string;
  gpa: string;
  graduationDate: string;
  resumeUrl: string;
  qualifications: string;
  weeklyHours: string;
};

export type Application = {
  id: string;
  listingId: string;
  applicant: UserRef;
  status: ApplicationStatus;
  answers: Record<string, unknown>;
  resumeUrl: string | null;
  submittedAt: string;
  decidedAt: string | null;
};

export type MyApplication = {
  id: string;
  listingId: string;
  listingTitle: string;
  listingOpen: boolean;
  status: ApplicationStatus;
  submittedAt: string;
  decidedAt: string | null;
};

export type FacultyRequest = {
  id: string;
  userId: string;
  name: string;
  email: string;
  departmentId: string;
  departmentCode: string;
  title: string;
  note: string | null;
  status: FacultyRequestStatus;
  denialReason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

export type FacultyRequestInput = {
  departmentId: string;
  title: string;
  note: string;
};
