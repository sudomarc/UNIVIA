import type { Metadata } from "next";
import Demo1Workspace from "@/components/demo/Demo1Workspace";

export const metadata: Metadata = {
  title: "Démo — UNIVIA",
  description: "Démo UNIVIA : données fictives, aucun compte réel.",
  robots: { index: false, follow: false },
};

export default function Demo1Page() {
  return <Demo1Workspace />;
}
