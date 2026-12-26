// Rebuild the query for every page. PostgREST builders mutate their ordering and range.
export async function readPages<T>(
  query: () => {
    order: (key: string) => {
      range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
    };
  },
): Promise<{ data: T[] }> {
  const data: T[] = [];
  for (;;) {
    const page = await query()
      .order("id")
      .range(data.length, data.length + 499);
    if (page.error || !page.data)
      throw new Error(page.error?.message || "Could not verify complete payroll inputs");
    data.push(...page.data);
    if (page.data.length < 500) return { data };
  }
}
