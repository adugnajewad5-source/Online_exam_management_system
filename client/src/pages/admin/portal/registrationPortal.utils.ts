export function formatPortalTimestamp(value?: string): string {
  if (!value) return 'Using system default until first administrator update';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Recently updated';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

export function getPortalStatusBadgeText(isOpen: boolean): string {
  return isOpen
    ? 'OPEN — Students can register.'
    : 'CLOSED — New student registration is disabled.';
}
