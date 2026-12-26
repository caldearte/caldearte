// Minimal i18n scaffold — only es-CL exists today (Chile-only for now, per
// an earlier decision on sensitivity copy). Add further locale files
// alongside this one and a lookup keyed by locale if/when the project
// expands beyond Chile — no lookup mechanism exists yet since there's only
// ever one locale to resolve to.
//
// IMPORTANT for the next locale file (es-AR.ts, es-CO.ts, ...): write it in
// that country's actual dialect and modismos — verified, not assumed by
// copying this file's phrasing. Real bug (found 2026-07-19): several
// strings here were written in Rioplatense voseo ("Elegí", "Buscá",
// "Contanos", "Escribinos") instead of the neutral Chilean "tú" register
// used everywhere else in the site — an easy mistake to make when Spanish
// variants sound superficially similar, but "es-CL" specifically promises
// Chilean Spanish. Don't let that happen to the next locale: get a native
// speaker's review (or equivalent verification) of the target country's
// real conjugation/imperative forms before shipping, not after.

function pluralize(n: number, singular: string, plural: string): string {
  return n === 1 ? singular : plural;
}

// "Muestra lo que hay": a zero count carries no information worth reading
// (nobody wants "0 inauguraciones y 2 exposiciones"), so it's dropped
// entirely rather than shown as a zero. When both are zero, callers decide
// their own fallback — this returns "" so the caller can detect that case.
function countsPhrase(
  inauguracionesCount: number,
  visitasGuiadasCount: number,
  exposCount: number,
  joiner: string,
): string {
  const parts: string[] = [];
  if (inauguracionesCount > 0) {
    parts.push(
      `${inauguracionesCount} ${pluralize(inauguracionesCount, "inauguración", "inauguraciones")}`,
    );
  }
  if (visitasGuiadasCount > 0) {
    parts.push(
      `${visitasGuiadasCount} ${pluralize(visitasGuiadasCount, "visita guiada", "visitas guiadas")}`,
    );
  }
  if (exposCount > 0) {
    parts.push(
      `${exposCount} ${pluralize(exposCount, "exposición", "exposiciones")}`,
    );
  }
  return parts.join(joiner);
}

export const esCL = {
  appName: "CALDEARTE",
  appDescription: "Calendario de inauguraciones de arte en Chile.",
  // Home-only <title>/<meta description> (2026-10-10). Written for what
  // people actually type into Google ("exposiciones de arte santiago",
  // "... esta semana"); the brand-only title/description above stay the
  // site-wide default for every other route.
  homeMetaTitle: "Exposiciones de arte en Santiago esta semana | Caldearte",
  homeMetaDescription:
    "Calendario gratuito de exposiciones e inauguraciones de arte en Santiago y regiones: galerías, museos, centros culturales y espacios independientes.",
  // Rediseño 2.0.0 — wordmark de dos líneas ("CALDE" / "ARTE.") tal como
  // está en Figma, distinto del appName de una sola línea usado en
  // metadata/otros lugares.
  wordmarkLine1: "CALDE",
  wordmarkLine2: "ARTE.",
  heroTagline: "GUÍA INDEPENDIENTE DE ARTE SEMANAL",
  // Mobile forces this onto 3 explicit lines (design decision, not just
  // natural text wrap) — desktop keeps heroTagline as one line.
  heroTaglineMobileLines: ["GUÍA", "INDEPENDIENTE", "DE ARTE SEMANAL"],
  weekNumberLabel: (n: number) => `SEMANA N°${n}`,
  // Shown next to "SEMANA N°X" only when viewing a week other than the
  // real current one — a quick way back, real ?semana= Link (goes
  // through the same fetch/loading state as the chevrons).
  currentWeekLinkLabel: "Semana actual",
  prevWeekAriaLabel: "Semana anterior",
  nextWeekAriaLabel: "Semana siguiente",
  weekLoadingAriaLabel: "Cargando semana",
  // Header's location pill, e.g. "SANTIAGO, CHILE" — was hardcoded inline
  // in Header.tsx (real gap found 2026-08-03), now routed through i18n
  // like every other visible string.
  locationPillSuffix: (cityName: string) => `${cityName.toUpperCase()}, CHILE`,
  chooseCity: "Elige tu ciudad",
  cityPickerAriaLabel: "Selector de ciudad",
  closeCityPicker: "Cerrar selector de ciudad",
  citySearchPlaceholder: "Buscar comuna o región...",
  citySearchAriaLabel: "Buscar comuna o región",
  noCityResults: "No encontramos resultados.",
  cityPickerCurrentLocation: "Tu ubicación actual",
  cityPickerRecentlyVisited: "Últimas visitadas",
  // Opt-in browser Geolocation upgrade — the automatic IP-based location
  // shown below (as a CityRow) is a coarse estimate; this note + button
  // pair asks the visitor's permission for a much more precise reading.
  // Nested INSIDE the "Tu ubicación actual" section, directly above the
  // coarse city it's offering to improve — real feedback 2026-07-30: "que
  // se vea el banner solo donde corresponde" (only shows where the coarse
  // location itself is already showing, not as a generic standalone
  // prompt) and a distinct button so it reads as informational text +
  // action, not "the whole row is vaguely clickable". Never shown as an
  // error toast — errorText renders inline, small, non-blocking
  // (denial/no-support are expected, normal outcomes, not failures).
  cityPickerUseExactLocation:
    "Esta ubicación es aproximada. Comparte tu ubicación real para verla siempre correcta aquí.",
  cityPickerShareLocationButton: "Compartir ubicación",
  cityPickerLocatingExact: "Buscando...",
  cityPickerExactLocationError: "No pudimos obtener tu ubicación.",

  // Rediseño 2.0.0 selector de lugar, ahora de un solo paso (2026-08-12:
  // el wizard Zona -> Región -> Comuna se simplificó a una lista plana de
  // las 16 regiones — elegir una región ES seleccionar, sin drill-down a
  // comuna). "back" cierra el selector directamente, ya no hay pasos
  // intermedios a los que volver. Elegir sigue siendo instantáneo (navega
  // y cierra) — confirmado con el usuario 2026-08-04, sin botón de
  // confirmar pese a que el mock de Figma lo mostraba.
  citySelector: {
    country: "Chile",
    back: "Volver",
    // Two clean words per line — the Figma mock force-wrapped "REGION"
    // mid-word ("REG"/"ION") because its text box was too narrow at 96px;
    // this wraps on the word boundary instead, and fixes "REGION" ->
    // "REGIÓN" (missing accent in the mock).
    eligeRegionLines: ["ELIGE", "REGIÓN"],
    regionsLabel: "REGIONES",
    sabiasQue: "¿SABÍAS QUÉ?",
  },
  // Per-región trivia for the step-2 "¿SABÍAS QUÉ?" card — real content,
  // not placeholder copy, but only written for Región Metropolitana so
  // far (user's own call, 2026-08-04: "a futuro pensamos en el contenido
  // de las demás regiones"). Keyed by the canonical admin_region_name
  // (same strings regionNames.ts maps from); a región with no entry here
  // simply never shows the card — never a fabricated fact.
  regionFacts: {
    "Región Metropolitana de Santiago":
      "La Región Metropolitana de Santiago concentra más del 60% de las galerías independientes y centros culturales de arte contemporáneo en Chile.",
  } as Record<string, string>,
  // First-visit banner (GeoConsentBanner.tsx) — asks once, up front,
  // whether to use the visitor's real location, rather than burying that
  // option inside the city picker. Answered either way exactly once (see
  // GEO_CONSENT_COOKIE); "decline" also covers a native browser permission
  // denial — both read as "don't ask again", not just an explicit click.
  geoConsentPrompt:
    "¿Quieres compartir tu ubicación para ver las inauguraciones y exposiciones cerca de ti ahora?",
  geoConsentAccept: "Sí, compartir",
  geoConsentDecline: "No, gracias",
  // GeoLocationChangedBanner — shown only after a real precise reading is
  // already known (silent background re-check on page load detected a
  // different comuna than last time). Declining just quietly updates the
  // cached reading so it doesn't keep asking about the same move; only
  // accepting changes what's actually shown.
  geoLocationChangedPrompt: (cityName: string) =>
    `Tu ubicación cambió a ${cityName}. ¿Quieres ver qué hay ahí?`,
  geoLocationChangedAccept: "Sí, ver ahí",
  geoLocationChangedDecline: "No, gracias",
  menu: "Menú",
  curatoria: "Curatoría",
  familyMode: "Modo familiar",
  otherCity: "Otro",

  // Site search (2026-10-13, SearchPanel / lib/search.ts): places,
  // venues, artists and every event Caldearte has, past ones included.
  searchAriaLabel: "Buscar",
  closeSearch: "Cerrar búsqueda",
  searchTitle: "Buscar",
  searchPlaceholder: "Busca una muestra, artista, espacio o comuna",
  searchClear: "Borrar",
  searchLoading: "Cargando…",
  searchShortQueryHint: "Sigue escribiendo para ver también las muestras.",
  noSearchResults: (q: string) => `No encontramos nada con “${q}”.`,
  searchNoResultsTip: "Revisa cómo está escrito o prueba con otra palabra.",
  searchNoResultsSubmit: "¿Falta una muestra? Agrégala aquí",
  searchGroupPlaces: "Lugares",
  searchGroupVenues: "Espacios",
  searchGroupArtists: "Artistas",
  searchGroupEvents: "Muestras",
  searchSeeAll: (n: number) => `Ver los ${n}`,
  searchSeeLess: "Ver menos",
  searchPlaceAction: "Ver agenda",
  searchPlaceRegionMeta: "Región",
  searchEntityCount: (n: number) => `${n} ${pluralize(n, "muestra", "muestras")}`,
  searchRecentLabel: "Búsquedas recientes",
  searchTopVenuesLabel: "Espacios con más muestras",
  searchShortcutHint: "Atajo: ⌘K o /",

  // Desktop only — see headerSummaryMobile below for mobile's more compact
  // single-total version.
  headerSummary: (inauguracionesCount: number, visitasGuiadasCount: number, exposCount: number) => {
    const phrase = countsPhrase(inauguracionesCount, visitasGuiadasCount, exposCount, " y ");
    return phrase ? `${phrase} que visitar en` : "Descubre el arte que hay en";
  },
  // Mobile-only, where the header has less horizontal room — a single
  // total instead of headerSummary's inauguración/exposición breakdown.
  // `totalCount` is exposActuales' own count, not inau+expo summed —
  // inauguraciones is an overlapping HIGHLIGHTED SUBSET of exposActuales
  // (an opening-this-week event counts in both), so exposActuales alone
  // already IS the full "everything happening" total; summing both would
  // double-count it.
  headerSummaryMobile: (totalCount: number) =>
    totalCount > 0
      ? `${totalCount} ${pluralize(totalCount, "evento", "eventos")} en`
      : "Descubre el arte que hay en",
  // Used by the empty-state fallback message — "hoy" when the Hoy filter
  // pill is on, "esta semana" otherwise (the always-on default).
  todaySuffix: "hoy",
  thisWeekSuffix: "esta semana",
  // Leads the header's summary line ("Esta semana 1 inauguración y 32
  // exposiciones que visitar en [Santiago]") — capitalized, since the week
  // is always the default now (no more Hoy/Semana toggle to distinguish).
  thisWeekPrefix: "Esta semana",

  // Filtros section (FiltersSection.tsx) — collapsible, pill-style toggles
  // right below the Header. Replaces the old Hoy/Semana window-mode
  // toggle: everything always operates on the current week now, these
  // pills just narrow what's shown from it.
  filtersTitle: "Filtros",
  filterToday: "Hoy",
  filterVigentes: "Vigentes",
  // "HOY" badge on an event card (top-right of the image) — shown when
  // that specific event is active today, useful for spotting at a glance
  // which of the week's items are happening right now.
  todayBadge: "HOY",

  // Header's región-vs-Chile ring indicators (2026-08-18) — kindLabel is
  // the short form used inside the tooltip sentence ("9 inaug. de 25"),
  // deliberately distinct from the longer sectionInauguraciones* labels
  // used as full section headings elsewhere.
  regionCountRingInauguracionesLabel: "INAUGURACIONES",
  regionCountRingVisitasGuiadasLabel: "VISITAS GUIADAS",
  regionCountRingExposicionesLabel: "EXPOSICIONES",
  // Mobile-only short forms — desktop has room for the full word, mobile
  // stacks the label above the ring and needs it to stay on one line.
  regionCountRingInauguracionesShortLabel: "INAU.",
  regionCountRingVisitasGuiadasShortLabel: "VISITAS",
  regionCountRingExposicionesShortLabel: "EXPO.",
  regionCountRingOfLabel: (total: number) => `de ${total}`,
  // Visible content on the ring button is "{count}" then "de {total}"
  // (two separate spans, RegionCountRing.tsx) — the accessible name must
  // contain that exact "{count} de {total}" substring contiguously or
  // Lighthouse's label-content-name-mismatch (WCAG 2.5.3) flags it; real
  // regression caught 2026-08-19 when "Mostrando X ... de Y" split the
  // two numbers apart with other words in between.
  regionCountRingTooltip: (count: number, kindLabel: string, total: number) => `${count} de ${total} ${kindLabel} en Chile para esta semana`,
  regionCountRingKindInauguraciones: "inaug.",
  regionCountRingKindVisitasGuiadas: "visitas guiadas",
  regionCountRingKindExposiciones: "expos.",

  sectionInauguraciones: "INAUGURACIONES DE LA SEMANA",
  sectionInauguracionesLabel: "APERTURAS DESTACADAS",
  // "Compartir" menu next to the inauguraciones section heading (2026-08-31,
  // Camila's request) — lets any visitor, not just admin, grab the week's
  // inauguraciones for a región as a ready-to-post Instagram carousel. See
  // apps/web/src/lib/social/shareInauguracionesCarousel.ts.
  shareCarouselButton: "Compartir",
  shareCarouselWorking: "Preparando…",
  shareCarouselDownloaded: "Imágenes descargadas — súbelas juntas como carrusel en Instagram.",
  shareCarouselError: "No se pudo preparar el carrusel. Intenta de nuevo.",
  // Added 2026-08-29 alongside events.event_type (Daniel's 3-category
  // decision) — sits between Inauguraciones y Exposiciones, mismo orden
  // de mayor a menor interacción con la obra.
  sectionVisitasGuiadas: "VISITAS GUIADAS DE LA SEMANA",
  sectionVisitasGuiadasLabel: "RECORRIDOS MEDIADOS",
  sectionExposActuales: "EXPOSICIONES ACTUALES",
  sectionExposActualesLabel: "CATÁLOGO VIGENTE",
  ultimosDias: "ÚLTIMOS DÍAS",
  sectionArteEnTodasPartes: "ARTE EN TODAS PARTES",

  // Rediseño 2.0.0 — bento-card toolbar (Inauguraciones/Exposiciones):
  // grid⇄list view toggle + pagination.
  viewToggleGridAriaLabel: "Ver como cuadrícula",
  viewToggleListAriaLabel: "Ver como lista",
  prevPageAriaLabel: "Página anterior",
  nextPageAriaLabel: "Página siguiente",
  pageIndicator: (page: number, total: number) => `${page} / ${total}`,

  // Appended after the opening date on an InauguracionCard when the source
  // confirms a date but never an hour (see EventRecord.openingTimeConfirmed).
  consultHourWithVenue: "consulta la hora con el lugar",

  // Aria-label for the "how to get there" icon on an event card — opens
  // Google Maps directions in a new tab.
  directionsAriaLabel: (venue: string) => `Cómo llegar a ${venue}`,
  // Aria-label for the whole-card link to /eventos/[id] (EventCardBase) —
  // the card itself has no visible link text, just an overlay.
  eventCardAriaLabel: (title: string) => `Ver ${title}`,
  // Mobile-only: the directions/link icons collapse into a single "more
  // options" (kebab) button, which opens a small menu with these two
  // labeled entries instead.
  cardMoreOptionsAriaLabel: "Más opciones",
  cardMenuDirections: "Cómo llegar",
  cardMenuSource: "Ver fuente original",
  // Inauguraciones only — see EventCardBase's gating on variant + openingDatetime.
  // Just "Agregar", not "Agregar a mi calendario" — every place this
  // shows already has a calendar icon right next to it (kebab menu,
  // standalone page, bento card), so the fuller phrase was redundant
  // everywhere it appeared (confirmed 2026-08-03, also matches Figma's
  // own "Agregar" label on the bento card).
  cardMenuAddToCalendar: "Agregar",
  // "Compartir" is a row/button that reveals the targets below (with a
  // "← Volver" to go back), not all listed flat — explicit web intents,
  // not navigator.share (see EventCardBase's own doc comment: the
  // OS-native sheet is inconsistent, and WhatsApp specifically is the
  // dominant channel for this audience). Instagram/TikTok have no public
  // web share-intent URL at all, so "Copiar link" is the deliberate
  // catch-all for those and anywhere else.
  cardMenuShare: "Compartir",
  cardMenuBack: "Volver",
  cardMenuWhatsApp: "WhatsApp",
  cardMenuTwitter: "X (Twitter)",
  cardMenuFacebook: "Facebook",
  cardMenuCopyLink: "Copiar link",
  shareLinkCopied: "Link copiado",
  // Admin-only (see useIsAdmin/lib/auth.ts) — never rendered for a
  // regular visitor. Soft-removes the event (events.removed_at), not a
  // hard delete.
  cardMenuRemove: "Quitar",
  cardMenuRemoving: "Quitando…",
  cardMenuRemoved: "Evento quitado",
  cardMenuRemoveError: "No se pudo quitar el evento. Intenta de nuevo.",
  // Picking one of these IS the confirmation — replaced the old
  // window.confirm() dialog 2026-08-06 (user request: submenu of reasons,
  // same pattern as Compartir's WhatsApp/X/Facebook list). `value` is
  // what's stored in events.removed_reason — a stable code, not the
  // Spanish label, so it stays queryable/analyzable later even if the
  // label copy changes (same reasoning as sensitivity_tags' own codes).
  // "Otro" deliberately has no free-text follow-up for now — add one only
  // if it turns out to be the common case in practice.
  cardMenuRemoveReasons: [
    { value: "convocatoria", label: "Convocatoria" },
    { value: "teatro_tocata", label: "Teatro / Tocata" },
    { value: "lanzamiento_libro", label: "Lanzamiento de libro" },
    { value: "no_vigente", label: "Ya no está vigente" },
    { value: "otro", label: "Otro" },
  ],
  // Toggle, not a one-way action — no confirm() dialog like Quitar has,
  // it's instantly reversible by clicking again. Label reflects current
  // state (see useAdminToggleSensitive's own "marcado_admin" tag check).
  cardMenuMarkSensitive: "Marcar como sensible",
  cardMenuUnmarkSensitive: "Quitar marca de sensible",
  cardMenuMarkingSensitive: "Marcando…",
  cardMenuMarkedSensitive: "Marcado como sensible",
  cardMenuUnmarkingSensitive: "Desmarcando…",
  cardMenuUnmarkedSensitive: "Ya no está marcado",
  cardMenuToggleSensitiveError: "No se pudo actualizar. Intenta de nuevo.",

  // /login — the ONLY place a sign-in control exists on the whole site,
  // never linked from Header/Footer/MenuDrawer. Reaching it means typing
  // the URL directly (confirmed with the user 2026-08-05).
  loginPage: {
    // Frames the page as an intentional work-in-progress rather than a
    // mysterious admin backdoor, in case anyone reaches this unlinked URL
    // — per the user 2026-08-05.
    note: "Estamos construyendo las cuentas de usuario de Caldearte. Por ahora, esta sesión es solo para el equipo.",
    signInWithGoogle: "Iniciar sesión con Google",
    signedInAsAdmin: (email: string) => `Sesión iniciada como ${email}.`,
    signedInNotAdmin: (email: string) => `Sesión iniciada como ${email}, pero esta cuenta no tiene permisos de administrador.`,
    signOut: "Cerrar sesión",
  },

  // Top-nav /admin link — only rendered client-side for a session with
  // isAdmin true (useIsAdmin), see Header.tsx. Unlike /login itself, this
  // is now intentionally discoverable for whoever's already signed in.
  adminLink: "Admin",

  // Hamburger menu on /admin itself — same DrawerShell chrome as
  // MenuDrawer. `home` is used in the top bar directly (AdminPageShell),
  // not inside the drawer — the drawer holds cross-page nav (Costos) and
  // sign out (reuses loginPage.signOut's copy/behavior).
  adminMenu: {
    home: "Inicio",
    dashboard: "Misión",
    espacios: "Espacios",
    maquina: "Máquina",
    instagram: "Instagram",
  },

  // /admin/instagram — botón para disparar manualmente el cron de
  // instagram-insights (normalmente semanal, lunes) en vez de esperar.
  // Es async (dispara el workflow de GitHub Actions, no espera a que
  // termine), así que el mensaje de éxito es una expectativa de tiempo,
  // no una confirmación de dato fresco ya disponible.
  instagramRefreshButton: "Actualizar ahora",
  instagramRefreshing: "Actualizando…",
  instagramRefreshSuccess: "Actualización en curso — puede tardar 1-2 minutos. Recarga la página para ver los datos nuevos.",
  instagramRefreshError: "No se pudo iniciar la actualización. Intenta de nuevo.",

  // /eventos/[id] — the shareable, individually-linkable page for one
  // event (see docs/risks.md's ToS note on scraped sources: this page's
  // whole point is to make attribution unmissable, not buried in a menu).
  // Teaser strip at the bottom of the page (2026-08-28, replacing the old
  // cookie-dependent "list mode" — see eventos/[id]/page.tsx's own
  // comment) — a fixed, non-personalized sample of other current
  // exposiciones in the SAME región as this event, deterministic so the
  // page can stay cache-eligible.
  eventPageMoreExposLabel: "También en cartelera",
  eventPageMoreAgendaLabel: "También esta semana",
  eventPageSourceLabel: (domain: string) => `Fuente: ${domain}`,
  eventPageSourceLink: "Ver publicación original ↗",
  eventPageAttributionNote: (domain: string) =>
    `Esta información fue recopilada por Caldearte a partir de una publicación pública de ${domain}.`,
  // "List mode" — reached by clicking a card from the home page's own
  // city+week list (see EventDetailCard.tsx's listPosition prop). Not
  // shown when reached directly (search, a shared link) — see
  // app/eventos/[id]/page.tsx's own list-mode-membership check.
  eventPagePosition: (current: number, total: number, cityName: string) => `${current} de ${total} eventos en ${cityName} para esta semana`,
  eventPagePrevAriaLabel: "Evento anterior",
  eventPageNextAriaLabel: "Siguiente evento",

  // /espacios/[slug] — one page per venue of the catalog (2026-10-02, see
  // app/espacios/[slug]/page.tsx). Only facts the catalog really holds.
  // Link on /eventos/[id] to the venue's own page, shown only when that page
  // lists more than this event (lib/venuePage.ts's findVenueLinkForEvent).
  eventPageVenueLink: (venueName: string) => `Más muestras de ${venueName}`,
  // Same, for each credited artist whose page has more than this event
  // (lib/artistPage.ts's findArtistLinksForEvent).
  eventPageArtistLink: (artistName: string) => `Más muestras de ${artistName}`,
  venuePageCurrentLabel: "EN CARTELERA Y PRÓXIMAS",
  venuePagePastLabel: "MUESTRAS ANTERIORES",
  venuePageNoCurrent: "Por ahora no hay muestras vigentes en este espacio.",
  venuePageEventCount: (n: number) => `${n} ${pluralize(n, "muestra registrada", "muestras registradas")} en Caldearte`,
  venuePageInstagramLink: (handle: string) => `@${handle} en Instagram ↗`,
  venuePageMetaDescription: (name: string, comuna: string | null, n: number) =>
    `Muestras e inauguraciones en ${name}${comuna ? `, ${comuna}` : ""}: ${n} ${pluralize(n, "registrada", "registradas")} en Caldearte.`,
  // "Escríbenos" is a link that opens the contact drawer (EventPageFooter).
  catalogPageCorrectionQuestion: "¿Hay un error en esta ficha, o prefieres que no aparezca?",
  catalogPageCorrectionLink: "Escríbenos",

  // /artistas/[slug] — same page shape as /espacios/[slug] (components/
  // CatalogEntityPage.tsx), so it reuses venuePageEventCount/CurrentLabel/
  // PastLabel/InstagramLink for the parts that read the same.
  artistPageNoCurrent: "Por ahora no hay muestras vigentes de este artista.",
  artistPageMetaDescription: (name: string, n: number) =>
    `Muestras de ${name} registradas en Caldearte: ${n} ${pluralize(n, "muestra", "muestras")}.`,
  // Follows catalogPageCorrectionQuestion + link on artist pages.
  artistPageCorrectionAfter: "Solo mostramos muestras que ya eran públicas.",

  cityStats: (inauguracionesCount: number, visitasGuiadasCount: number, exposCount: number) =>
    countsPhrase(inauguracionesCount, visitasGuiadasCount, exposCount, " · "),

  tellUs: "Cuéntanos →",
  doYouKnowOne: "¿Conoces una que deberíamos sumar?",
  // Shown when a section (inauguraciones or expos actuales) has nothing in
  // the current window, but there's a real upcoming event to point to
  // instead. `suffix` is todaySuffix/thisWeekSuffix, so both modes share
  // one function instead of forking the copy.
  emptyWithNextEvent: (
    cityName: string,
    suffix: string,
    nextDateShort: string,
    nextTitle: string,
  ) =>
    `No hay nada que mostrar ${suffix} en ${cityName}. La próxima es el ${nextDateShort} — ${nextTitle}.`,
  emptyNoEventsYet: (cityName: string) =>
    `Todavía no tenemos inauguraciones, visitas guiadas ni exposiciones para ${cityName}.`,

  sensitiveOverlay: {
    label: "Contenido sensible",
    reveal: "Ver contenido",
  },

  // Home layout of 2026-10-12: the week's inauguraciones + visitas
  // guiadas as flyer-style cards, then the cartelera; regions always
  // one click away in the h1's own dropdown (RegionDropdown) instead of
  // behind the old location button + full-screen panel.
  home: {
    tagline: "EL ARTE MÁS CERCA",
    // The sticky bar's left label swaps to the section scrolling under it.
    stickyCuratoria: "CURATORÍA",
    // Top bar section links (desktop).
    sectionNavAriaLabel: "Secciones",
    navDestacado: "Destacado",
    navCuratoria: "Curatoría",
    navUltimosDias: "Últimos días",
    navCartelera: "Cartelera",
    navGuiaSemanal: "Boletín",
    stickyUltimosDias: "ÚLTIMOS DÍAS",
    stickyAunEnCartelera: "AÚN EN CARTELERA",
    weekRegionJoiner: "en",
    weekDropdownAriaLabel: (weekLabel: string) => `${weekLabel} — cambiar semana`,
    weekListAriaLabel: "Elegir semana",
    prevMonthAriaLabel: "Mes anterior",
    nextMonthAriaLabel: "Mes siguiente",
    backToCurrentWeek: "Volver a esta semana",
    regionDropdownAriaLabel: (regionName: string) => `${regionName} — cambiar región`,
    agendaTitle: "Inauguraciones y visitas guiadas",
    agendaEmpty: (regionName: string) => `Esta semana no hay inauguraciones ni visitas guiadas en ${regionName}.`,
    proximasTitle: "Próximas inauguraciones",
    proximasNone: (regionName: string) => `Esta semana no hay inauguraciones en ${regionName}. Estas son las que vienen.`,
    proximasNoneLeft: (regionName: string) => `Ya no quedan inauguraciones esta semana en ${regionName}. Estas son las que vienen.`,
    proximasHere: (regionName: string) => `En ${regionName}`,
    proximasElsewhere: "En otras regiones",
    addToCalendar: "Agregar al calendario",
    typeInauguracion: "Inauguración",
    typeVisitaGuiada: "Visita guiada",
    hourToConfirm: "hora por confirmar",
    carteleraTitle: "Exposiciones en cartelera",
    ultimosDias: "Últimos días",
    restTitle: "Aún en cartelera",
    allComunas: "Todas",
    seeAll: (n: number) => `Ver las ${n} exposiciones`,
    seeLess: "Ver menos",
    seeAllClosing: (n: number) => `Ver las ${n} que cierran esta semana`,
    regionsNavAriaLabel: "Elegir región",
    useMyLocation: "Usar mi ubicación",
    locating: "Ubicando…",
    searchRegionPlaceholder: "Buscar región o comuna",
    searchRegionNoResults: (q: string) => `Ninguna región o comuna coincide con “${q}”.`,
    quietRegionTitle: "Sin actividad esta semana",
    agendaDotTitle: (n: number) => `${n} ${n === 1 ? "inauguración o visita" : "inauguraciones o visitas"} esta semana`,
  },

  footer: {
    tagline:
      "Calendario de arte curado por inteligencia humana potenciada por IA",
    copyright: (year: number) => `© ${year} Caldearte`,
    contacto: "Contacto",
    privacidad: "Privacidad",
    agregaExpo: "Agrega tu expo",
    curatoria: "Curatoría",
    wordmarkTagline: "EL ARTE MÁS CERCA",
  },

  privacidad: {
    title: "Privacidad",
    dataTitle: "Qué datos guardamos",
    // Real content fix, 2026-08-05: this used to say "la comuna elegida"
    // for the newsletter — stale since the newsletter's own scope moved
    // from comuna to macro-región on 2026-07-30 (see roadmap.md and
    // newsletter_subscribers.admin_region_name), never updated here.
    dataBody:
      "Guardamos varias cookies de preferencia en tu navegador, por un año: la comuna que elegiste, si tienes activado el modo familiar, tus filtros de vista, tus últimas comunas visitadas, y tu ubicación si la compartiste. Si te suscribes al newsletter, guardamos tu correo y la región que elegiste, y cada envío incluye un link para darte de baja en un clic. No creamos cuentas, no usamos rastreadores de terceros, y no guardamos nada de lo que escribas en el formulario de contacto: solo lo reenviamos por correo. Usamos Vercel Analytics para ver estadísticas agregadas de visitas, sin cookies ni datos que te identifiquen. Además contamos algunos clics, como «Cómo llegar» o «Agregar al calendario», para saber qué muestras interesan: guardamos qué se tocó, en qué página, el país y si fue desde un celular o un computador, nunca tu IP ni nada que te identifique.",
  },

  // Shared by /privacidad and /curatoria — both end with the same
  // "found a mistake? write to us" nudge, opening the same contact
  // drawer. Previously lived only under `privacidad`, moved out once a
  // second page (curatoria) needed the identical copy.
  contactPrompt: {
    title: "¿Encontraste un error o algo que reportar?",
    body: "Escríbenos desde el ",
    linkLabel: "formulario de contacto",
  },

  // Rediseño 2.0.0 — "texto AI" (174:2985), su propia sección corta
  // entre Exposiciones y el formulario de newsletter, no parte de
  // ninguno de los dos.
  aiDisclaimer:
    "Usamos IA para rastrear inauguraciones y exposiciones en todo Chile.",

  // Field error for an email that has the right shape but can't be real
  // (lib/email.ts emailIssue) — more useful than the generic "escribe un
  // correo válido" when the fix is one keystroke.
  emailIssue: {
    accent: "Los correos no llevan ñ ni tildes: revisa cómo lo escribiste.",
    typo: (suggestion: string) => `¿Quisiste decir ${suggestion}?`,
  },
  newsletter: {
    headerLabel: "Boletín del finde",
    regionPlaceholder: "Tu región",
    sending: "Enviando…",
    success:
      "Te enviamos un correo con un link para confirmar tu suscripción. Si no lo ves en unos minutos, revisa la carpeta de spam.",
    alreadySubscribed:
      "Tu dirección de correo ya está suscrita a nuestro boletín.",
    error: "No pudimos suscribirte. Intenta de nuevo.",
    close: "Listo",
    // Rediseño 2.0.0 — inline home-page section (174:2987 web, 178:161
    // mobile), el único formulario de suscripción que queda (se retiró el
    // modal NewsletterEntryModal, 2026-08-04): "GUIA DE ARTE" highlighted
    // in the middle of one headline, not two separate spans (a plain
    // space between two magenta words renders identically to a single
    // magenta span with a space in it — no visible difference, simpler
    // code).
    // Concrete promise (what, when, where) instead of "guía semanal" —
    // 2026-10-16, when the newsletter became a Thursday weekend edition.
    // Say what arrives, not just "el finde" (2026-10-18: "te mandamos el
    // finde" read as sending the weekend itself) — clear to everyone beats
    // short.
    sectionHeadlinePlainStart: "LAS INAUGURACIONES DEL FINDE, ",
    sectionHeadlineHighlight: "CADA JUEVES EN TU CORREO",
    sectionHeadlinePlainEnd: "",
    sectionEmailPlaceholder: "Pon tu mail aquí",
    emailLabel: "Tu correo",
    emailPlaceholder: "tunombre@correo.cl",
    regionLabel: "Tu región",
    invalidEmail: "Escribe un correo válido.",
    noRegion: "Elige tu región.",
    sectionSubmit: "¡LO QUIERO!",
    sectionCaption: "Las inauguraciones de jueves a domingo, en tu correo el jueves en la mañana",
    // Compact card right after the home's agenda and on every event page
    // (NewsletterFindeCard, 2026-10-16) — where the visitor has just seen
    // what's on and is deciding, instead of 11 screens down the home.
    findeHeadlinePlain: "¿TE ENTERASTE TARDE? ",
    findeHeadlineHighlight: "CADA JUEVES, LAS INAUGURACIONES DEL FINDE EN TU CORREO",
    findeBody: (region: string) =>
      region
        ? `Las inauguraciones y visitas guiadas de jueves a domingo en ${region}, en tu correo el jueves en la mañana. Gratis, te das de baja en un clic.`
        : "Las inauguraciones y visitas guiadas de jueves a domingo en tu región, en tu correo el jueves en la mañana. Gratis, te das de baja en un clic.",
    findeRegionLine: (region: string) => `Región: ${region}`,
    findeChangeRegion: "cambiar",
    findeSubmit: "¡LO QUIERO!",
    confirmar: {
      title: "Confirmar suscripción",
      confirmedTitle: "¡Listo! Ya eres parte de Caldearte",
      confirmed:
        "Cada jueves en la mañana recibirás las inauguraciones de jueves a domingo en tu región, directo a tu correo.",
      alreadyConfirmed: "Tu suscripción ya estaba confirmada.",
      unsubscribed: "Esta suscripción ya fue dada de baja.",
      invalid: "Este link de confirmación no es válido.",
      error: "Ocurrió un error al confirmar. Intenta de nuevo desde el correo.",
    },
    baja: {
      title: "Darse de baja",
      unsubscribed:
        "Te diste de baja del newsletter de Caldearte. No recibirás más correos.",
      alreadyUnsubscribed: "Ya estabas dado de baja.",
      invalid: "Este link no es válido.",
      error:
        "Ocurrió un error al dar de baja. Intenta de nuevo desde el correo.",
    },
  },

  curatoriaPage: {
    title: "Curatoría",
    // Final copy, given verbatim by the user 2026-08-05 (own editorial
    // voice, not AI-drafted like the earlier attempts on this page) —
    // render exactly as given, not to be reworded. Replaces the earlier
    // shorter manifesto AND the founders' origin story that briefly lived
    // here (moved to a future "Quiénes somos" page, see memory) — this
    // page is curation policy only.
    manifestoTitle: "Cómo curamos: La ética de la mirada",
    manifestoIntro:
      "Caldearte asume una postura irreductible: la estética y la ética son inseparables. Es imposible comunicar desde la neutralidad. Toda decisión visual es una toma de posición frente al mundo. El arte que seleccionamos para nuestra guía no busca ser un mero reflejo pasivo de la realidad, sino una fuerza que la tensiona, la subvierte y la cuestiona. Nos da lo mismo si ocurre en un museo consagrado o en una intervención callejera; el valor de la obra reside en su urgencia discursiva y su peso crítico.",
    section1Heading: "El mito de la observación aséptica",
    section1Intro:
      "Creemos que la contemplación desapasionada de las estructuras de poder no es neutralidad, sino complicidad estética. Por ello, aplicamos un criterio de selección estricto que exige una postura crítica explícita e inequívoca:",
    criteria: [
      {
        label: "El peso de la hegemonía:",
        body: 'No validamos la "exploración" o "documentación" de narrativas bélicas o instituciones eclesiásticas si carecen de una postura crítica declarada. La iconografía dogmática o el rescate patrimonial de la iglesia y el ejército quedan fuera de nuestra selección a menos que la obra confronte y denuncie.',
      },
      {
        label: "La estetización del trauma:",
        body: "Trazamos una línea firme frente a la agresión física o sexual explícita. Creemos que la verdadera potencia de las artes visuales reside en su capacidad para abordar la violencia y el dolor a través de la metáfora, el símbolo y la composición, sin necesidad de recurrir al shock gráfico y revictimizante.",
      },
      {
        label: "La responsabilidad del discurso y el espacio:",
        body: "Descartamos cualquier manifestación que legitime o estetice discursos de odio, xenofobia, racismo o ideologías autoritarias. De igual forma, no damos espacio al esoterismo ni a las pseudociencias. Entendemos, además, que el contenedor es inseparable del contenido: si una exposición —sin importar su mérito técnico— se aloja en un centro de culto activo o en una sede partidista, no formará parte de nuestra guía.",
      },
      {
        label: "Filtro familiar y espacios compartidos:",
        body: "Entendemos que el arte también se experimenta en familia. Por eso, hemos implementado un filtro familiar diseñado para destacar aquellas muestras cuyo lenguaje visual es apto para todas las edades. Este filtro busca facilitar el acceso a la cultura sin exponer a las infancias a temáticas o imágenes que requieran otro nivel de madurez, manteniendo intacto nuestro rigor curatorial.",
      },
    ],
    section2Heading: "La tecnología al servicio del criterio",
    section2Body1:
      "La curaduría a escala nacional exige herramientas contemporáneas. Utilizamos inteligencia artificial, entrenada rigurosamente bajo estos principios éticos, para rastrear y evaluar el circuito de inauguraciones en todo Chile. La máquina ejecuta la regla; nosotros definimos el manifiesto.",
    section2Body2Before:
      "Si crees que hemos clasificado mal un evento, si sientes que nuestro algoritmo omitió una obra que era perfectamente apta para disfrutar en familia (o si dejó pasar algo que no lo era), avísanos. Y por supuesto, si tienes una inauguración que debería estar sí o sí en Caldearte o si estás a punto de compartir tu propio trabajo con el mundo, escríbenos desde el ",
    section2ContactLinkLabel: "formulario de contacto",
    section2Body2After: ".",
    section2Closing:
      "Leemos cada mensaje, y para nosotros será un verdadero honor conocer tu obra, afinar nuestros criterios juntos y sumar tu mirada a nuestra guía.",
  },

  // Rediseño 2.0.0 — teaser corto del home que enlaza a /curatoria, no
  // reemplaza el manifiesto completo (curatoriaPage.*, más arriba) que
  // sigue viviendo solo en esa página.
  curatoriaWordmarkLines: ["CURA", "TOR", "IA."],
  curatoriaTeaser: "LA ESTÉTICA NO ES NEUTRAL, Y NUESTRA SELECCIÓN TAMPOCO.",
  verMas: "ver mas",

  // Rediseño 2.0.0 — MenuDrawer (caldearte-web-menu-v2.0.0 /
  // caldearte-mobile-menu-v2.0.0) and its in-drawer contact form
  // (caldearte-web-contacto-v2.0.0 / caldearte-mobile-contacto). The
  // standalone /contacto page (and its own esCL.contacto copy) was
  // removed 2026-08-04 — Footer's "Contacto" link now always opens this
  // drawer's contact view instead of navigating anywhere.
  menuDrawer: {
    closeAriaLabel: "Cerrar menú",
    backToMenuAriaLabel: "Volver al menú",
    guiaDeArteWordmarkLines: ["GUIA", "DE", "ARTE"],
    contactoLabel: "CONTACTO",
    contactSubtitle: "Escríbenos tu mensaje y te responderemos a la brevedad.",
    namePlaceholder: "Tu Nombre",
    emailPlaceholder: "Tu correo electrónico",
    messagePlaceholder: "Mensaje",
    submit: "ENVIAR MENSAJE",
    sending: "ENVIANDO...",
    success: "Gracias por escribirnos. Te responderemos a la brevedad.",
    error: "No pudimos enviar tu mensaje. Intenta de nuevo.",
  },

  // "Agrega tu expo" — formulario público para que una galería/espacio
  // suba su propia inauguración, curada por Haiku al momento de enviar
  // (mismos ejes editoriales que el resto del calendario).
  // Home section aimed at venues, 2026-09-14 (Daniel): "Expos enviadas
  // por espacios" is now one of the three señales de uso on /admin, and
  // until now the only way to /agrega-tu-expo from the home was a footer
  // link — two venues that asked whether they could submit an opening
  // never used the form. Same visual grammar as the newsletter section
  // right below it (big Lato Black headline, magenta highlight, one
  // bordered button), on the sage surface so the two read as distinct.
  espaciosSection: {
    headlinePlainStart: "¿TIENES UN ",
    headlineHighlight: "ESPACIO",
    headlinePlainEnd: "?",
    body: "Publica tu próxima inauguración en Caldearte. Es gratis, toma dos minutos y, si califica para el calendario, queda publicada al instante.",
    cta: "Agrega tu inauguración",
  },

  agregaExpo: {
    title: "Agrega tu expo",
    intro:
      "¿Tienes una inauguración próxima? Cuéntanos y, si califica para el calendario, queda publicada al instante.",
    titleLabel: "Nombre de la exposición",
    galleryNameLabel: "Galería o espacio",
    comunaLabel: "Comuna",
    comunaPlaceholder: "Escribe y elige una comuna de la lista",
    artistLabel: "Artista(s)",
    addArtist: "+ Agregar otro artista",
    openingDatetimeLabel: "Fecha y hora de la inauguración",
    runEndDateLabel: "Fecha de término de la muestra",
    descriptionLabel: "Descripción",
    imagesLabel: "Imagen",
    chooseImage: "Elegir imagen",
    changeImage: "Cambiar imagen",
    submitterNameLabel: "Tu nombre",
    submitterEmailLabel: "Tu correo",
    submit: "Enviar",
    sending: "Curando tu expo...",
    approvedPrefix: "¡Listo!",
    receivedPrefix: "¡Recibida!",
    rejectedPrefix: "Esta vez no",
    rateLimitedPrefix: "Un momento",
    error: "Algo falló de nuestro lado. Intenta de nuevo en unos minutos.",
    scopeNote: "Este formulario es solo para exposiciones con inauguración — para todo lo demás, escríbenos por el ",
    // Step-by-step form (2026-10-13): each step's headline, split around
    // its magenta word like the newsletter's.
    steps: [
      { start: "¿QUÉ ", highlight: "EXPONES", end: "?" },
      { start: "¿DÓNDE Y ", highlight: "CUÁNDO", end: "?" },
      { start: "¿CÓMO ", highlight: "SE VE", end: "?" },
      { start: "¿QUIÉN LA ", highlight: "ENVÍA", end: "?" },
    ],
    stepOf: (n: number, total: number) => `PASO ${n} DE ${total}`,
    next: "SIGUIENTE",
    back: "← Atrás",
    submitStep: "ENVIAR",
    tryAgain: "Intentar de nuevo",
    errorTitle: "ALGO FALLÓ",
    compressing: "Preparando imagen...",
    comunaNotInList: "Elige una comuna de la lista.",
    noArtist: "Agrega al menos un artista.",
    noImage: "Elige una imagen de la expo.",
    // Shown when the browser can't read the file to shrink it (HEIC on
    // most non-Apple browsers, AVIF, GIF...) or it stays too heavy.
    imageUnreadable: "No pudimos leer esa imagen. Prueba con una JPG o PNG.",
    imageTooLarge: "La imagen pesa demasiado. Prueba con una de menos de 4 MB.",
    // Field placeholders, hints and per-field errors (2026-10-13 form pass).
    titlePlaceholder: "Ej: Paisajes del sur",
    artistPlaceholder: "Escribe un nombre y presiona Enter",
    addArtistButton: "Agregar",
    removeArtist: (name: string) => `Quitar ${name}`,
    galleryPlaceholder: "Ej: Galería Metropolitana",
    comunaSearchPlaceholder: "Escribe para buscar tu comuna",
    comunaNoResults: "No encontramos esa comuna.",
    openingDateLabel: "Día de la inauguración",
    openingTimeLabel: "Hora",
    openingTimePlaceholder: "Elige la hora",
    runEndLabel: "¿Hasta cuándo?",
    imageDrop: "Toca para elegir una imagen o arrástrala aquí",
    imageHint: "JPG, PNG o WebP. Así se verá en la tarjeta del sitio.",
    descriptionPlaceholder: "Cuéntanos de la muestra en un par de líneas",
    namePlaceholder: "Tu nombre",
    emailPlaceholder: "tunombre@correo.cl",
    required: "Falta este dato.",
    invalidEmail: "Escribe un correo válido.",
    endBeforeStart: "Debe ser el mismo día de la inauguración o después.",
  },
};

export type Locale = typeof esCL;
