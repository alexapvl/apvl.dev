export interface MonthGroup<T> {
  key: string;
  /** Short lowercase month name: "nov" */
  label: string;
  /** Set on the first month shown for a year */
  year?: number;
  items: T[];
}

/**
 * Groups dated items by month, newest first. With `includeEmpty`, every month
 * between the newest and the oldest item gets a group, also the ones with
 * nothing in them, so a list can show how its items are spread in time.
 */
export function groupByMonth<T>(
  items: T[],
  getDate: (item: T) => Date,
  { includeEmpty = true }: { includeEmpty?: boolean } = {}
): MonthGroup<T>[] {
  if (items.length === 0) return [];

  const sorted = [...items].sort(
    (a, b) => getDate(b).valueOf() - getDate(a).valueOf()
  );
  const newest = getDate(sorted[0]);
  const oldest = getDate(sorted[sorted.length - 1]);

  const groups: MonthGroup<T>[] = [];
  let year = newest.getUTCFullYear();
  let month = newest.getUTCMonth();
  let lastYear: number | undefined;

  while (
    year > oldest.getUTCFullYear() ||
    (year === oldest.getUTCFullYear() && month >= oldest.getUTCMonth())
  ) {
    const inMonth = sorted.filter((item) => {
      const date = getDate(item);
      return date.getUTCFullYear() === year && date.getUTCMonth() === month;
    });

    if (inMonth.length > 0 || includeEmpty) {
      groups.push({
        key: `${year}-${month}`,
        label: new Date(Date.UTC(year, month, 1))
          .toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })
          .toLowerCase(),
        year: year !== lastYear ? year : undefined,
        items: inMonth,
      });
      lastYear = year;
    }

    month -= 1;
    if (month < 0) {
      month = 11;
      year -= 1;
    }
  }

  return groups;
}
