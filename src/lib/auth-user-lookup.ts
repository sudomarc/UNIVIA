export type AuthUserLookupRecord = {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
};

export type AuthUserLookupPage = {
  users: AuthUserLookupRecord[];
  nextPage?: number | null;
};

export type ReadAuthUserPage = (
  page: number,
  perPage: number,
) => Promise<AuthUserLookupPage>;

const DEFAULT_PAGE_SIZE = 1000;

/**
 * Finds an Auth user by email without assuming the account is on page one.
 * Supabase Auth Admin's listUsers API is paginated; callers must provide
 * each page's nextPage cursor when available.
 */
export async function findAuthUserByEmail(
  email: string,
  readPage: ReadAuthUserPage,
  perPage = DEFAULT_PAGE_SIZE,
): Promise<AuthUserLookupRecord | null> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return null;
  if (!Number.isSafeInteger(perPage) || perPage < 1) {
    throw new RangeError("perPage must be a positive safe integer");
  }

  let page = 1;
  while (true) {
    const result = await readPage(page, perPage);
    const match = result.users.find(
      (user) => user.email?.toLowerCase() === normalizedEmail,
    );
    if (match) return match;

    if (typeof result.nextPage === "number") {
      if (!Number.isSafeInteger(result.nextPage) || result.nextPage <= page) {
        return null;
      }
      page = result.nextPage;
      continue;
    }

    if (result.nextPage === null || result.users.length < perPage) {
      return null;
    }

    page += 1;
  }
}
