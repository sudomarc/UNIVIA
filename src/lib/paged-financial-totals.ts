export type FinancialAmountRow = {
  id: string;
  montant_gnf: number | string | null;
};

type FinancialPage = {
  data: FinancialAmountRow[] | null;
  error: unknown | null;
};

export type FinancialPageReader = (
  afterId: string | null,
  pageSize: number
) => PromiseLike<FinancialPage>;

export type FinancialTotal = {
  amount: number;
  count: number;
};

export const FINANCIAL_PAGE_SIZE = 500;

/**
 * Sum every visible row without relying on the Supabase API's configured
 * maximum response size. UUID IDs are ordered and used as a stable keyset
 * cursor; the next request starts strictly after the last row just read.
 */
export async function sumPagedAmounts(
  readPage: FinancialPageReader,
  pageSize = FINANCIAL_PAGE_SIZE
): Promise<FinancialTotal> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new RangeError("financial_page_size_invalid");
  }

  let cursor: string | null = null;
  let amount = 0;
  let count = 0;

  for (;;) {
    const { data, error } = await readPage(cursor, pageSize);
    if (error) throw new Error("financial_page_read_failed");

    const rows = data ?? [];
    if (rows.length === 0) return { amount, count };

    let previousId: string | null = cursor;
    for (const row of rows) {
      if (
        typeof row.id !== "string" ||
        row.id.length === 0 ||
        (previousId !== null && row.id <= previousId)
      ) {
        throw new Error("financial_page_cursor_invalid");
      }

      const rowAmount = Number(row.montant_gnf ?? 0);
      if (!Number.isSafeInteger(rowAmount) || rowAmount < 0) {
        throw new Error("financial_amount_invalid");
      }

      amount += rowAmount;
      if (!Number.isSafeInteger(amount)) {
        throw new Error("financial_amount_overflow");
      }

      count += 1;
      previousId = row.id;
    }

    cursor = previousId;
  }
}
