/**
 * Shared human-readable labels for database enum values.
 * Database values remain unchanged; use these helpers everywhere enums are displayed or printed.
 */

const STATUS_LABELS = {
  not_submitted: 'Not Submitted',
  submitted: 'Submitted',
  verified: 'Verified',
  overdue: 'Overdue',
  queried: 'Queried',
  cleared: 'Cleared',
  pending: 'Pending',
  planned: 'Planned',
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
  postponed: 'Postponed',
  referred: 'Referred',
};

const TYPE_LABELS = {
  // Visit purposes & activity types
  sensitization: 'Sensitization',
  verification: 'Verification',
  verification_visit: 'Verification Visit',
  investigation: 'Investigation',
  investigation_support: 'Investigation Support',
  follow_up: 'Follow Up',
  training: 'Training',
  meeting: 'Meeting',
  outreach: 'Outreach',
  tribunal_referral: 'Tribunal Referral',
  workshop: 'Workshop',
  audit: 'Audit',
  other: 'Other',
  // Declaration types
  entry: 'Entry',
  periodic: 'Periodic',
  exit: 'Exit',
};

function toTitleCase(str) {
  return String(str)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatStatusLabel(value) {
  if (!value) return '—';
  const key = String(value).toLowerCase().trim();
  return STATUS_LABELS[key] || toTitleCase(key);
}

export function formatTypeLabel(value) {
  if (!value) return '—';
  const key = String(value).toLowerCase().trim();
  return TYPE_LABELS[key] || toTitleCase(key);
}

export function formatEnumLabel(value) {
  if (!value) return '—';
  const key = String(value).toLowerCase().trim();
  return STATUS_LABELS[key] || TYPE_LABELS[key] || toTitleCase(key);
}
