import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { REFRESH_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { accountHome, resolveSignedInAccount } from "@/lib/account-access";

export const metadata: Metadata = {
  title: "Connexion — UNIVIA",
  robots: { index: false, follow: false },
};

export default async function Home() {
  const jar = await cookies();
  const accessToken = jar.get(SESSION_COOKIE)?.value ?? "";
  const refreshToken = jar.get(REFRESH_COOKIE)?.value;

  if (!accessToken && !refreshToken) redirect("/login");

  const account = await resolveSignedInAccount(accessToken, refreshToken);
  if (account) redirect(accountHome(account));
  redirect("/login");
}
