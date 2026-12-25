import { defaultProfile, type PublicProfile } from '../../../src/lte/contract/publicProfile';

export function displayedProfile(row: { public_profile: PublicProfile | null; detected_country: string | null }, installation: string) {
  const profile = row.public_profile ?? defaultProfile(installation);
  return row.detected_country && !profile.country ? { ...profile, country: row.detected_country } : profile;
}
