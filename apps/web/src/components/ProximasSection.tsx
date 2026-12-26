import { esCL } from "@/i18n/es-CL";
import type { UpcomingOpenings } from "@/lib/event-utils";
import { AgendaGrid } from "./AgendaSection";

interface ProximasSectionProps {
  openings: UpcomingOpenings;
  regionName: string;
}

// "Próximas inauguraciones" (2026-12-26): on a week with no inauguración
// left in the visitor's región, the home says so and shows the next ones,
// here and elsewhere in Chile. Without it, Christmas week in Santiago
// opened on visits already over and read as a broken site (Daniel).
export default function ProximasSection({ openings, regionName }: ProximasSectionProps) {
  const { here, elsewhere, hadOpeningsThisWeek } = openings;
  return (
    <section aria-labelledby="proximas-title" className="mt-[32px] md:mt-[48px]">
      <h2 id="proximas-title" className="font-geist font-semibold text-[13px] tracking-[2px] uppercase text-text-secondary mb-[8px]">
        {esCL.home.proximasTitle}
      </h2>
      <p className="font-geist text-[15px] text-text-primary">
        {hadOpeningsThisWeek ? esCL.home.proximasNoneLeft(regionName) : esCL.home.proximasNone(regionName)}
      </p>
      {here.length > 0 && (
        <>
          <h3 className={GROUP_HEADING}>{esCL.home.proximasHere(regionName)}</h3>
          <AgendaGrid events={here} />
        </>
      )}
      {elsewhere.length > 0 && (
        <>
          <h3 className={GROUP_HEADING}>{esCL.home.proximasElsewhere}</h3>
          <AgendaGrid events={elsewhere} />
        </>
      )}
    </section>
  );
}

const GROUP_HEADING = "font-lato font-black text-[22px] md:text-[26px] leading-tight text-text-primary mt-[24px] mb-[12px] sm:mb-[16px]";
