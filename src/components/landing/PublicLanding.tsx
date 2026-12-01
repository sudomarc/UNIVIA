import Header from "./Header";
import Hero from "./Hero";
import Features from "./Features";
import HowItWorks from "./HowItWorks";
import TargetAudience from "./TargetAudience";
import Security from "./Security";
import FAQ from "./FAQ";
import CTA from "./CTA";
import Footer from "./Footer";
import { publicSiteUrl } from "@/lib/public-site";

export default function PublicLanding() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: "UNIVIA",
            url: publicSiteUrl("/"),
            description:
              "Outil de suivi des présences, des dossiers étudiants et du pointage QR pour les établissements d’enseignement.",
            inLanguage: "fr-GN",
          }),
        }}
      />
      <Header />
      <main>
        <Hero />
        <Features />
        <HowItWorks />
        <TargetAudience />
        <Security />
        <FAQ />
        <CTA />
      </main>
      <Footer />
    </>
  );
}
