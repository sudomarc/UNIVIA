import test from "node:test";
import assert from "node:assert/strict";
import { sumPagedAmounts, type FinancialAmountRow } from "../src/lib/paged-financial-totals.ts";

test("sumPagedAmounts keeps paging past a backend response cap", async () => {
  const rows: FinancialAmountRow[] = Array.from({ length: 1_503 }, (_, index) => ({
    id: String(index + 1).padStart(5, "0"),
    montant_gnf: index + 1,
  }));
  const backendCap = 137;
  const cursors: Array<string | null> = [];

  const result = await sumPagedAmounts(async (afterId, pageSize) => {
    cursors.push(afterId);
    const page = rows
      .filter((row) => afterId === null || row.id > afterId)
      .slice(0, Math.min(pageSize, backendCap));
    return { data: page, error: null };
  });

  assert.deepEqual(result, {
    amount: rows.reduce((sum, row) => sum + Number(row.montant_gnf), 0),
    count: rows.length,
  });
  assert.equal(cursors.length, Math.ceil(rows.length / backendCap) + 1);
  assert.equal(cursors[0], null);
  assert.equal(cursors[1], rows[backendCap - 1].id);
});

test("sumPagedAmounts returns zero for an empty table", async () => {
  const result = await sumPagedAmounts(async () => ({ data: [], error: null }));
  assert.deepEqual(result, { amount: 0, count: 0 });
});

test("sumPagedAmounts fails closed when a page query fails", async () => {
  await assert.rejects(
    sumPagedAmounts(async () => ({ data: null, error: new Error("database unavailable") })),
    /financial_page_read_failed/
  );
});

test("sumPagedAmounts rejects a cursor that does not advance", async () => {
  let calls = 0;
  await assert.rejects(
    sumPagedAmounts(async () => {
      calls += 1;
      return { data: [{ id: "00001", montant_gnf: 1 }], error: null };
    }),
    /financial_page_cursor_invalid/
  );
  assert.equal(calls, 2);
});

test("sumPagedAmounts rejects unsafe or non-integer financial values", async () => {
  await assert.rejects(
    sumPagedAmounts(async () => ({
      data: [
        { id: "00001", montant_gnf: Number.MAX_SAFE_INTEGER },
        { id: "00002", montant_gnf: 1 },
      ],
      error: null,
    })),
    /financial_amount_overflow/
  );

  await assert.rejects(
    sumPagedAmounts(async () => ({
      data: [{ id: "00001", montant_gnf: "not-a-number" }],
      error: null,
    })),
    /financial_amount_invalid/
  );
});
