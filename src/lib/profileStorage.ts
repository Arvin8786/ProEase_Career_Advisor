import { UserProfile, UserActivity } from '../types';
import { db } from './firebase';
import { doc, updateDoc, arrayUnion } from 'firebase/firestore';
import {
  PROFILE_SCALAR_FIELD_IDS,
  PROFILE_COLLECTION_FIELD_IDS,
  ProfileFieldId,
} from './profileEvents';

export async function logProfileActivity(uid: string, type: UserActivity['type'], action: string, detail: string, link?: string) {
  const activity: UserActivity = {
    id: Math.random().toString(36).substr(2, 9),
    type,
    action,
    detail,
    link,
    timestamp: new Date()
  };

  try {
    const userRef = doc(db, 'users', uid);
    await updateDoc(userRef, {
      activities: arrayUnion(activity)
    });
    
    // Update local too
    const current = getLocalProfile(uid);
    const activities = [...(current.activities || []), activity];
    saveLocalProfile(uid, { ...current, activities }, ['activities']);
    
    return true;
  } catch (e) {
    console.error('Failed to log activity:', e);
    return false;
  }
}

export function getLocalProfile(uid: string): Partial<UserProfile> {
  try {
    const saved = localStorage.getItem(`proease_profile_${uid}`);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.error('Error reading local profile', e);
  }
  return {
    displayName: 'User',
    experience: [],
    education: [],
    skills: [],
    references: [],
    languages: [],
  };
}

export function mergeUserProfile(
  localData: Partial<UserProfile>,
  cloudData?: Record<string, any> | null,
  fallbackUser?: { uid: string; email?: string | null; displayName?: string | null; photoURL?: string | null }
): UserProfile {
  const merged: Record<string, any> = {
    ...localData,
    ...(cloudData || {}),
  };

  merged.uid = cloudData?.uid || fallbackUser?.uid || localData.uid || '';
  merged.email = cloudData?.email || localData.email || fallbackUser?.email || '';

  const localName = localData.displayName && localData.displayName !== 'User' ? localData.displayName : undefined;
  const cloudName = cloudData?.displayName && cloudData.displayName !== 'User' ? cloudData.displayName : undefined;
  merged.displayName = cloudName || localName || fallbackUser?.displayName || cloudData?.displayName || localData.displayName || 'User';

  for (const fieldId of PROFILE_SCALAR_FIELD_IDS) {
    if (fieldId === 'displayName' || fieldId === 'email') continue;
    const cloudVal = cloudData?.[fieldId];
    const localVal = localData[fieldId];
    if (cloudVal !== undefined && cloudVal !== null && cloudVal !== '') {
      merged[fieldId] = cloudVal;
    } else if (localVal !== undefined && localVal !== null && localVal !== '') {
      merged[fieldId] = localVal;
    } else if (fieldId === 'photoURL' && fallbackUser?.photoURL) {
      merged[fieldId] = fallbackUser.photoURL;
    } else if (cloudVal !== undefined) {
      merged[fieldId] = cloudVal;
    } else if (localVal !== undefined) {
      merged[fieldId] = localVal;
    }
  }

  for (const fieldId of PROFILE_COLLECTION_FIELD_IDS) {
    const cloudVal = cloudData?.[fieldId];
    const localVal = localData[fieldId];
    if (Array.isArray(cloudVal) && (cloudVal.length > 0 || !Array.isArray(localVal) || localVal.length === 0)) {
      merged[fieldId] = cloudVal;
    } else if (Array.isArray(localVal)) {
      merged[fieldId] = localVal;
    } else {
      merged[fieldId] = [];
    }
  }

  return merged as UserProfile;
}

export function saveLocalProfile(
  uid: string,
  profile: Partial<UserProfile>,
  updatedKeys?: (keyof UserProfile | ProfileFieldId | string)[]
) {
  try {
    localStorage.setItem(`proease_profile_${uid}`, JSON.stringify(profile));
    window.dispatchEvent(
      new CustomEvent('local-profile-updated', {
        detail: {
          uid,
          updatedKeys: updatedKeys || Object.keys(profile),
        },
      })
    );
    return true;
  } catch (e) {
    console.error('Error saving local profile', e);
    return false;
  }
}

export async function updateLocalProfileField(uid: string, fields: Partial<UserProfile>) {
   const current = getLocalProfile(uid);
   const updated = { ...current, ...fields };
   if (!saveLocalProfile(uid, updated, Object.keys(fields))) {
     throw new Error('Your browser could not save your profile. Check available storage and try again.');
   }
   
   // Also sync to Firestore if possible
   try {
     const userRef = doc(db, 'users', uid);
     // Filter out non-serializable fields if any (usually not in Partial<UserProfile>)
     await updateDoc(userRef, {
       ...fields,
       updatedAt: new Date()
     });
   } catch (e) {
     console.warn('Silent record sync to Firestore failed. Local storage remains updated.', e);
   }
   
   return updated;
}
