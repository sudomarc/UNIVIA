type UniviaLogoProps = {
  /**
   * icon = symbole seul, horizontal = symbole + UNIVIA (texte en
   * currentColor : le parent pose la couleur du thème, sinon le
   * #173b68 historique est invisible sur fond Sombre),
   * light = texte blanc sur panneau de marque sombre.
   */
  variant?: "icon" | "horizontal" | "light";
  /** hauteur en px */
  size?: number;
  className?: string;
};

/**
 * Logo UNIVIA unique — un « U » dont la branche droite se prolonge en coche
 * de présence validée, pointe or. Source unique de vérité : ne pas recopier
 * le SVG ailleurs, importer ce composant.
 */
export default function UniviaLogo({ variant = "horizontal", size = 36, className }: UniviaLogoProps) {
  const mark = (
    <>
      <rect width="64" height="64" rx="15" fill={variant === "light" ? "#ffffff" : "#173b68"} />
      <path
        d="M19 14 V33 C19 41.5 24 47 30.5 47 C35.5 47 39 44 40.5 39.5 L50 20"
        fill="none"
        stroke={variant === "light" ? "#173b68" : "#ffffff"}
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M44.5 31 L50 20" fill="none" stroke="#d9a441" strokeWidth="7" strokeLinecap="round" />
    </>
  );

  if (variant === "icon") {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="UNIVIA" className={className}>
        {mark}
      </svg>
    );
  }

  return (
    <svg
      width={(size * 340) / 96}
      height={size}
      viewBox="0 0 340 96"
      role="img"
      aria-label="UNIVIA"
      className={className}
    >
      <g transform="translate(4,8) scale(1.25)">{mark}</g>
      <text
        x="102"
        y="66"
        fontFamily="Arial, Helvetica, sans-serif"
        fontSize="46"
        fontWeight="800"
        letterSpacing="1"
        fill={variant === "light" ? "#ffffff" : "currentColor"}
      >
        UNIVIA
      </text>
    </svg>
  );
}
