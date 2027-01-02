"use client";

/**
 * Primitives d'animation partagées (refonte disposition 2, tranche 1).
 * Façon Apple : continuité spatiale, ressorts doux, cascade courte.
 * Transform/opacity uniquement (téléphone bas de gamme) et
 * prefers-reduced-motion respecté partout — en CSS (globals.css)
 * comme ici pour CountUp.
 */
import {
  Children,
  cloneElement,
  forwardRef,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
} from "react";

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Entrée d'écran : glissement court dans le sens de navigation. */
export function ScreenTransition({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`u-motion-screen ${className}`}>{children}</div>;
}

/**
 * Cascade de liste : 45 ms entre lignes, plafonnée à 8 pas pour ne
 * jamais faire attendre une longue liste.
 */
export function Cascade({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`u-cascade ${className}`}>
      {Children.map(children, (child, index) => {
        if (!isValidElement<{ style?: CSSProperties }>(child)) return child;
        return cloneElement(child, {
          style: {
            ...child.props.style,
            "--u-cascade-index": Math.min(index, 8),
          } as CSSProperties,
        });
      })}
    </div>
  );
}

/**
 * Chiffre compté (700 ms, ease-out). Format fr-FR, suffixe libre
 * (« % », « GNF »…). Reduced-motion ou valeur inchangée : direct.
 */
export function CountUp({
  value,
  decimals = 0,
  suffix = "",
  prefix = "",
  durationMs = 700,
  className = "",
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  durationMs?: number;
  className?: string;
}) {
  const [display, setDisplay] = useState(value);
  const previousRef = useRef(value);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const from = previousRef.current;
    previousRef.current = value;
    if (from === value || prefersReducedMotion() || durationMs <= 0) {
      setDisplay(value);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(from + (value - from) * eased);
      if (progress < 1) frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [value, durationMs]);

  const formatted = new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(display);
  const finalFormatted = new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
  return (
    <span className={`num ${className}`}>
      <span className="sr-only">
        {prefix}
        {finalFormatted}
        {suffix}
      </span>
      <span aria-hidden="true">
        {prefix}
        {formatted}
        {suffix}
      </span>
    </span>
  );
}

/** Bouton qui se compresse au toucher (ressort au relâcher). */
export const Pressable = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement>
>(function Pressable({ className = "", type = "button", ...props }, ref) {
  return (
    <button ref={ref} type={type} className={`u-pressable ${className}`} {...props} />
  );
});

/**
 * Panneau latéral (fiche par-dessus l'espace, tranche 2) : glisse
 * depuis la droite sur desktop, feuille montante sur mobile via la
 * classe fournie par l'appelant. Le voile et la fermeture restent à
 * l'appelant pour garder le contrôle du focus.
 */
export function Panel({
  children,
  className = "",
  label,
}: {
  children: ReactNode;
  className?: string;
  label: string;
}) {
  return (
    <section role="dialog" aria-label={label} className={`u-motion-panel ${className}`}>
      {children}
    </section>
  );
}

/** Toast ressort : confirmation près du contenu, jamais bloquant. */
export function Toast({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p role="status" className={`u-motion-toast ${className}`}>
      {children}
    </p>
  );
}
