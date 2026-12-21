import { COVERAGE_GOAL_PCT, safeLink, type CoverageRow, type CoverageShow, type VenueLead } from "@/lib/coverageHistory";

// Misión's month-by-month coverage: of the exhibitions the regional press
// published, how many we had. Plain markup and <details>, no client JS,
// like the rest of the page.

const STATUS_LABELS: Partial<Record<CoverageShow["status"], string>> = {
  missing: "No nos llegó",
  maybe: "Dudosa",
  rejected: "La descartamos",
};

function Show({ show }: { show: CoverageShow }) {
  const link = safeLink(show.link);
  return (
    <li className="py-2 border-t border-text-primary/10">
      <span className="font-fragment-mono uppercase text-[11px] text-text-primary/60">{STATUS_LABELS[show.status]}</span>
      <br />
      {link ? (
        <a href={link} target="_blank" rel="noopener noreferrer" className="text-brand-magenta hover:underline">
          {show.title}
        </a>
      ) : (
        show.title
      )}
      {" — "}
      {[show.venue, show.comuna].filter(Boolean).join(", ") || "lugar sin precisar"}
      {show.note ? (
        <span className="block text-[12px] text-text-primary/60">{show.status === "maybe" ? `Tenemos: ${show.note}` : show.note}</span>
      ) : null}
    </li>
  );
}

function Month({ row }: { row: CoverageRow }) {
  const pct = row.pct ?? 0;
  return (
    <div className="flex flex-col gap-3 bg-white rounded-sm p-5 font-geist text-[14px] text-text-primary">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-fragment-mono uppercase text-[12px] tracking-wide text-text-primary/70">{row.monthLabel}</span>
        <span className="font-fragment-mono text-[28px] leading-none">{row.pct === null ? "—" : `${row.pct}%`}</span>
        <span className="text-text-primary/70">
          {row.found} de {row.total}
        </span>
        {row.deltaPts !== null ? (
          <span className={`text-[12px] ${row.deltaPts > 0 ? "text-brand-magenta" : "text-text-primary/60"}`}>
            {row.deltaPts === 0 ? "igual que la medición anterior" : `${row.deltaPts > 0 ? "+" : ""}${row.deltaPts} pts contra la medición anterior`}
          </span>
        ) : null}
      </div>
      <div className="relative h-[8px] w-full bg-text-primary/10 rounded-full">
        <div className="h-full bg-brand-magenta rounded-full" style={{ width: `${pct}%` }} />
        <div className="absolute top-[-3px] h-[14px] w-[2px] bg-text-primary" style={{ left: `${COVERAGE_GOAL_PCT}%` }} title={`Meta: ${COVERAGE_GOAL_PCT}%`} />
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-text-primary/80">
        {row.zones.map((z) => (
          <span key={z.zone}>
            {z.zone}: {z.found} de {z.total}
          </span>
        ))}
        {row.maybe > 0 ? <span>Dudosas: {row.maybe}</span> : null}
      </div>
      {row.notFound.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-[13px] text-brand-magenta">Ver las {row.notFound.length} que no teníamos o están por revisar</summary>
          <ul className="mt-2">
            {row.notFound.map((s, i) => (
              <Show key={`${s.title}-${i}`} show={s} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function Leads({ leads }: { leads: VenueLead[] }) {
  return (
    <div className="flex flex-col gap-2 bg-white rounded-sm p-5 font-geist text-[14px] text-text-primary">
      <span className="font-fragment-mono uppercase text-[12px] tracking-wide text-text-primary/70">Espacios por sumar ({leads.length})</span>
      <p className="text-[13px] text-text-primary/70">
        Inauguraron algo que no nos llegó y no los seguimos. Salen de la lista cuando tengamos un evento suyo.
      </p>
      <details>
        <summary className="cursor-pointer text-[13px] text-brand-magenta">Ver la lista</summary>
        <ul className="mt-2">
          {leads.map((l) => (
            <li key={`${l.venue}-${l.comuna}`} className="py-2 border-t border-text-primary/10">
              {[l.venue, l.comuna].filter(Boolean).join(", ")}
              {l.instagram && /^[\w.]+$/.test(l.instagram) ? (
                <>
                  {" "}
                  <a href={`https://www.instagram.com/${l.instagram}/`} target="_blank" rel="noopener noreferrer" className="text-brand-magenta hover:underline">
                    @{l.instagram}
                  </a>
                </>
              ) : null}
              <span className="block text-[12px] text-text-primary/60">
                {l.shows.map((s, i) => {
                  const link = safeLink(s.link);
                  return (
                    <span key={`${s.month}-${s.title}`}>
                      {i > 0 ? " · " : ""}
                      {link ? (
                        <a href={link} target="_blank" rel="noopener noreferrer" className="hover:underline">
                          {s.title}
                        </a>
                      ) : (
                        s.title
                      )}
                    </span>
                  );
                })}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

export default function CoverageHistory({ rows, leads }: { rows: CoverageRow[]; leads: VenueLead[] }) {
  return (
    <section className="flex flex-col gap-4 mt-12">
      <div className="flex flex-col gap-1">
        <h2 className="font-fragment-mono uppercase text-[18px] text-text-primary">Cobertura mes a mes</h2>
        <p className="font-geist text-[14px] text-text-primary/70 max-w-[680px]">
          De las exposiciones que publicó la prensa (diarios, radios, revistas y universidades), cuántas teníamos. Se mide el día 8 de cada mes; la línea marca la meta de{" "}
          {COVERAGE_GOAL_PCT}%. Es una muestra chica: importa la tendencia.
        </p>
      </div>
      {leads.length > 0 ? <Leads leads={leads} /> : null}
      {rows.length > 0 ? rows.map((r) => <Month key={r.month} row={r} />) : <p className="font-geist text-[14px] text-text-primary/60">Todavía no hay mediciones.</p>}
    </section>
  );
}
