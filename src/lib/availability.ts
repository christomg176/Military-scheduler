import type { AvailabilityType } from '../validation/schemas';

export const AVAILABILITY_TYPES: AvailabilityType[] = ['leave', 'medical', 'absence', 'unavailable', 'restricted', 'other'];

/** What each type means for scheduling, in plain Greek. */
export const AVAILABILITY_HELP: Record<AvailabilityType, string> = {
  leave: 'Δεν παίρνει καμία υπηρεσία αυτές τις ημέρες.',
  medical: 'Δεν παίρνει καμία υπηρεσία αυτές τις ημέρες.',
  absence: 'Δεν παίρνει καμία υπηρεσία αυτές τις ημέρες.',
  unavailable: 'Δεν παίρνει καμία υπηρεσία αυτές τις ημέρες.',
  other: 'Δεν παίρνει καμία υπηρεσία αυτές τις ημέρες.',
  restricted: 'Παραμένει διαθέσιμος, αλλά όχι για νυχτερινές ή δύσκολες (4–5) υπηρεσίες.',
};

/** Cell colors for the calendar, one per type. */
export const AVAILABILITY_COLOR: Record<AvailabilityType, string> = {
  leave: 'bg-blue-500',
  medical: 'bg-red-500',
  absence: 'bg-slate-500',
  unavailable: 'bg-violet-500',
  restricted: 'bg-amber-400',
  other: 'bg-teal-500',
};
