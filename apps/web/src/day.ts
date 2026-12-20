// The server and the browser must print the same date, so both use UTC.
export function day(tag: string, date: string) {
  return new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(date),
  );
}
