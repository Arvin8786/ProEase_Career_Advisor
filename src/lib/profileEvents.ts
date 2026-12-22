import { useEffect, useRef } from 'react';
import { UserProfile } from '@/types';

export const PROFILE_LOADED_EVENT = 'proease:profile-loaded' as const;

export const PROFILE_SCALAR_FIELD_IDS = [
  'displayName',
  'email',
  'photoURL',
  'phone',
  'address',
  'website',
  'linkedin',
  'nationality',
  'visaStatus',
  'dateOfBirth',
  'gender',
  'professionalSummary',
  'signatureURL',
  'formAnswers',
] as const satisfies readonly (keyof UserProfile)[];

export const PROFILE_COLLECTION_FIELD_IDS = [
  'experience',
  'education',
  'skills',
  'references',
  'languages',
  'projects',
  'certifications',
] as const satisfies readonly (keyof UserProfile)[];

export const PROFILE_FORM_FIELD_IDS = [
  ...PROFILE_SCALAR_FIELD_IDS,
  ...PROFILE_COLLECTION_FIELD_IDS,
] as const satisfies readonly (keyof UserProfile)[];

export type ProfileScalarFieldId = (typeof PROFILE_SCALAR_FIELD_IDS)[number];
export type ProfileCollectionFieldId = (typeof PROFILE_COLLECTION_FIELD_IDS)[number];
export type ProfileFieldId = (typeof PROFILE_FORM_FIELD_IDS)[number];

export type ProfileFieldMap = Pick<UserProfile, ProfileFieldId>;
export type ProfileLoadedSource = 'firestore' | 'local' | 'init';

export interface ProfileLoadedEventDetail {
  uid: string;
  source: ProfileLoadedSource;
  loadedAt: number;
  targetFieldIds: readonly ProfileFieldId[];
  fields: Partial<ProfileFieldMap>;
  profile: UserProfile;
}

const SCALAR_FIELD_SET = new Set<string>(PROFILE_SCALAR_FIELD_IDS);

let latestProfileLoadedEvent: ProfileLoadedEventDetail | null = null;

export function extractProfileFormFields(
  profile: Partial<UserProfile>,
  targetFieldIds: readonly ProfileFieldId[] = PROFILE_FORM_FIELD_IDS
): Partial<ProfileFieldMap> {
  const fields: Partial<ProfileFieldMap> = {};
  for (const fieldId of targetFieldIds) {
    if (fieldId in profile && profile[fieldId] !== undefined) {
      (fields as Record<string, unknown>)[fieldId] = profile[fieldId];
    } else if (!SCALAR_FIELD_SET.has(fieldId)) {
      (fields as Record<string, unknown>)[fieldId] = [];
    }
  }
  return fields;
}

export function getLatestProfileLoadedEvent(): ProfileLoadedEventDetail | null {
  return latestProfileLoadedEvent;
}

export function clearProfileLoadedEvent(): void {
  latestProfileLoadedEvent = null;
}

/**
 * Safely populates any uncontrolled DOM form elements whose id, name, or
 * `data-profile-field` attribute matches a scalar field identifier in the
 * UserProfile model. React-controlled inputs marked `data-profile-controlled="true"`
 * are updated via React state through `useProfileLoadedEvent`.
 */
function syncUncontrolledDomFields(
  fields: Partial<ProfileFieldMap>,
  targetFieldIds: readonly ProfileFieldId[]
): void {
  if (typeof document === 'undefined') return;

  for (const fieldId of targetFieldIds) {
    if (!SCALAR_FIELD_SET.has(fieldId)) continue;
    const rawValue = fields[fieldId];
    if (rawValue === undefined || rawValue === null) continue;
    const stringValue = String(rawValue);

    const selectors = [
      `[data-profile-field="${fieldId}"]`,
      `input#${fieldId}, textarea#${fieldId}, select#${fieldId}`,
      `input[name="${fieldId}"], textarea[name="${fieldId}"], select[name="${fieldId}"]`,
    ];

    const matched = new Set<HTMLElement>();
    for (const selector of selectors) {
      document.querySelectorAll<HTMLElement>(selector).forEach((el) => matched.add(el));
    }

    matched.forEach((el) => {
      if (el.getAttribute('data-profile-controlled') === 'true') return;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement
      ) {
        if (el.type === 'file') return;
        if (el.value !== stringValue) {
          el.value = stringValue;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    });
  }
}

export function dispatchProfileLoadedEvent(
  profile: UserProfile,
  source: ProfileLoadedSource,
  targetFieldIds: readonly ProfileFieldId[] = PROFILE_FORM_FIELD_IDS
): ProfileLoadedEventDetail {
  const fields = extractProfileFormFields(profile, targetFieldIds);
  const detail: ProfileLoadedEventDetail = {
    uid: profile.uid,
    source,
    loadedAt: Date.now(),
    targetFieldIds,
    fields,
    profile,
  };

  latestProfileLoadedEvent = detail;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<ProfileLoadedEventDetail>(PROFILE_LOADED_EVENT, { detail })
    );
    syncUncontrolledDomFields(fields, targetFieldIds);
  }

  return detail;
}

/**
 * Merges incoming targeted profile fields from a `ProfileLoadedEventDetail`
 * into component form state without overwriting fields the user has actively edited.
 */
export function applyProfileFieldsToFormState<T extends Partial<UserProfile>>(
  currentState: T | null,
  detail: ProfileLoadedEventDetail,
  dirtyFields?: ReadonlySet<ProfileFieldId>
): T {
  const base = (currentState ? { ...currentState } : { ...detail.profile }) as Record<string, unknown>;

  // Always keep core non-editable metadata up to date
  base.uid = detail.profile.uid;
  base.plan = detail.profile.plan;
  base.subscriptionExpiry = detail.profile.subscriptionExpiry;
  base.isAdmin = detail.profile.isAdmin;
  base.role = detail.profile.role;
  base.updatedAt = detail.profile.updatedAt;
  base.createdAt = detail.profile.createdAt;
  if (detail.profile.activities) {
    base.activities = detail.profile.activities;
  }

  for (const fieldId of detail.targetFieldIds) {
    if (dirtyFields?.has(fieldId)) continue;
    if (fieldId in detail.fields) {
      base[fieldId] = detail.fields[fieldId];
    }
  }

  return base as T;
}

/**
 * React hook for form components to reactively subscribe to the global
 * `proease:profile-loaded` event. Also replays the latest loaded snapshot on mount
 * if profile data has already finished loading before the component rendered.
 */
export function useProfileLoadedEvent(
  onProfileLoaded: (detail: ProfileLoadedEventDetail) => void
): void {
  const handlerRef = useRef(onProfileLoaded);
  handlerRef.current = onProfileLoaded;

  useEffect(() => {
    if (latestProfileLoadedEvent) {
      handlerRef.current(latestProfileLoadedEvent);
    }

    const handleEvent = (event: Event) => {
      const customEvent = event as CustomEvent<ProfileLoadedEventDetail>;
      if (customEvent.detail) {
        handlerRef.current(customEvent.detail);
      }
    };

    window.addEventListener(PROFILE_LOADED_EVENT, handleEvent);
    return () => {
      window.removeEventListener(PROFILE_LOADED_EVENT, handleEvent);
    };
  }, []);
}
