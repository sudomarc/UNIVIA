import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import DashboardClient from "@/components/dashboard/DashboardClient";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { accountHome, resolveSignedInAccount } from "@/lib/account-access";

export const metadata: Metadata = {
  title: "Tableau de bord",
  robots: { index: false, follow: false },
};

export default async function DashboardPage() {
  const jar = await cookies();
  const account = await resolveSignedInAccount(
    jar.get(SESSION_COOKIE)?.value ?? "",
    jar.get(REFRESH_COOKIE)?.value
  );

  if (account) {
    const home = accountHome(account);
    if (home !== "/dashboard") redirect(home);
  }

  // Only the legacy platform ADMIN view remains at /dashboard.
  return <DashboardClient email={account?.user.email ?? null} />;
}
