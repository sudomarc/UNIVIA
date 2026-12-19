import type { Metadata } from "next";
import DemoApp from "@/components/demo/DemoApp";

export const metadata: Metadata = {
  title: "Démo — UNIVIA",
  description: "Démo UNIVIA : même application, données fictives, aucun compte réel.",
  robots: { index: false, follow: false },
};

export default function Demo1Page() {
  return <DemoApp />;
}
