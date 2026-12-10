import type { ReactNode } from "react";
import Link from "next/link";
import Card from "./Card";
import { formatPercent } from "@/lib/format";

export default function StatCard({
  label,
  value,
  sublabel,
  deltaPct,
  icon,
  href,
  hrefLabel,
}: {
  label: string;
  value: string;
  sublabel?: string;
  deltaPct?: number | null;
  icon?: ReactNode;
  /** Si viene, toda la tarjeta es un enlace (por ejemplo, a la lista que explica la cifra). */
  href?: string;
  /** Texto del pie que invita a hacer clic. */
  hrefLabel?: string;
}) {
  const hasDelta = typeof deltaPct === "number" && Number.isFinite(deltaPct);
  const deltaPositive = hasDelta && (deltaPct as number) >= 0;

  const card = (
    <Card className={href ? "h-full transition group-hover:border-finbra-purple/40 group-hover:shadow-[0_4px_16px_rgba(93,91,219,0.22)]" : ""}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-finbra-gray">{label}</p>
        {icon && <div aria-hidden="true" className="text-finbra-purple/60">{icon}</div>}
      </div>
      <p className="mt-1 text-3xl font-bold text-finbra-purple">{value}</p>
      <div className="mt-2 flex items-center gap-2 text-xs text-finbra-gray">
        {sublabel && <span>{sublabel}</span>}
        {hasDelta && (
          <span
            className={`rounded-full px-2 py-0.5 font-semibold ${
              deltaPositive ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
            }`}
          >
            {formatPercent(deltaPct as number)} vs. mes anterior
          </span>
        )}
      </div>
      {href && hrefLabel && (
        <p className="mt-3 text-xs font-semibold text-finbra-purple group-hover:underline">
          {hrefLabel} <span aria-hidden="true">→</span>
        </p>
      )}
    </Card>
  );

  if (!href) return card;
  return (
    <Link href={href} className="group block rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-finbra-purple">
      {card}
    </Link>
  );
}
