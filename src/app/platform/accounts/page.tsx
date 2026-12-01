
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import PlatformAccountsManager from "@/components/platform/PlatformAccountsManager";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { accountHome, resolveSignedInAccount } from "@/lib/account-access";

export const metadata = { title: "Comptes des établissements — UNIVIA" };

export default async function PlatformAccountsPage() {
  const jar = await cookies();
  const account = await resolveSignedInAccount(
    jar.get(SESSION_COOKIE)?.value ?? "",
    jar.get(REFRESH_COOKIE)?.value
  );
  if (!account) redirect("/login");
  if (account.role !== "dev") redirect(accountHome(account));

  return <PlatformAccountsManager />;
}
