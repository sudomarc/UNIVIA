import test from "node:test";
import assert from "node:assert/strict";
import { findAuthUserByEmail } from "../src/lib/auth-user-lookup.ts";

test("Auth user lookup finds a matching email on the first page", async () => {
  const calls: number[] = [];
  const user = await findAuthUserByEmail(" Person@Example.com ", async (page) => {
    calls.push(page);
    return {
      users: [{ id: "user-1", email: "person@example.com" }],
      nextPage: null,
    };
  });

  assert.deepEqual(user, { id: "user-1", email: "person@example.com" });
  assert.deepEqual(calls, [1]);
});

test("Auth user lookup follows nextPage when the email is not on the first page", async () => {
  const calls: number[] = [];
  const user = await findAuthUserByEmail("target@example.com", async (page) => {
    calls.push(page);
    if (page === 1) {
      return {
        users: [{ id: "user-1", email: "first@example.com" }],
        nextPage: 2,
      };
    }
    return {
      users: [{ id: "user-2", email: "target@example.com" }],
      nextPage: null,
    };
  });

  assert.deepEqual(user, { id: "user-2", email: "target@example.com" });
  assert.deepEqual(calls, [1, 2]);
});

test("Auth user lookup stops after the final short page", async () => {
  const calls: number[] = [];
  const user = await findAuthUserByEmail("missing@example.com", async (page, perPage) => {
    calls.push(page);
    assert.equal(perPage, 1000);
    return {
      users: page === 1
        ? Array.from({ length: perPage }, (_, index) => ({
            id: `user-${index}`,
            email: `user-${index}@example.com`,
          }))
        : [{ id: "last-user", email: "last@example.com" }],
      nextPage: undefined,
    };
  });

  assert.equal(user, null);
  assert.deepEqual(calls, [1, 2]);
});

test("Auth user lookup returns null for an empty email without calling the API", async () => {
  let calls = 0;
  const user = await findAuthUserByEmail("  ", async () => {
    calls += 1;
    return { users: [], nextPage: null };
  });

  assert.equal(user, null);
  assert.equal(calls, 0);
});

test("Auth user lookup propagates page-fetch errors", async () => {
  await assert.rejects(
    findAuthUserByEmail("person@example.com", async () => {
      throw new Error("Auth admin unavailable");
    }),
    /Auth admin unavailable/,
  );
});

test("Auth user lookup rejects an invalid page size", async () => {
  await assert.rejects(
    findAuthUserByEmail("person@example.com", async () => ({ users: [], nextPage: null }), 0),
    /perPage must be a positive safe integer/,
  );
});

test("Auth user lookup stops if the pagination cursor does not advance", async () => {
  const calls: number[] = [];
  const user = await findAuthUserByEmail("missing@example.com", async (page) => {
    calls.push(page);
    return {
      users: [{ id: "user-1", email: "first@example.com" }],
      nextPage: page,
    };
  }, 1);

  assert.equal(user, null);
  assert.deepEqual(calls, [1]);
});
