
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import PlatformShell from "@/components/platform/PlatformShell";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { accountHome, resolveSignedInAccount } from "@/lib/account-access";

/** Shared server-side guard for every route in the Super Admin area. */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const account = await resolveSignedInAccount(
    jar.get(SESSION_COOKIE)?.value ?? "",
    jar.get(REFRESH_COOKIE)?.value
  );

  if (!account) redirect("/login");
  if (account.role !== "dev") redirect(accountHome(account));

  return (
    <PlatformShell
      fullName="Super Administrateur"
      email={account.user.email ?? "Compte plateforme"}
    >
      {children}
    </PlatformShell>
  );
}
