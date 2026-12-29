// Instagram accounts followed as bright sources, via Apify
// (see apps/curator/src/lib/apify-instagram.ts and
// apps/curator/src/instagram-discovery/run.ts). Deliberately its own list,
// indexed by `username` rather than folded into known-sources.ts's
// `KNOWN_SOURCES`: that list dedupes by bare hostname
// (`knownSourceDomain` in known-sources.ts), so two Instagram accounts
// would collide there. Same "note"/"addedAt" documentation convention as
// `KnownSource`.
//
// Policy, agreed explicitly with Daniel (2026-08-12): only public
// accounts, never private — both an editorial decision and a real
// technical limit of Apify's actor (it never logs in, so it can't read a
// private account at all). Confirm an account is public AND still active
// (a real post within the last few months) before adding it — a dead
// public account just wastes the run.
export interface InstagramAccountConfig {
  username: string;
  note: string;
  addedAt: string;
  // Same meaning as KnownSource.fixedLocation (known-sources.ts) — set
  // only when the account is a confirmed single fixed venue/organization,
  // so Haiku doesn't need to infer a comuna from the caption. `address` is
  // optional and used only for the site's "Cómo llegar" Maps link, never
  // displayed — see known-sources.ts's fixedLocation doc comment.
  fixedLocation?: { location: string; placeName: string; address?: string };
}

export const INSTAGRAM_ACCOUNTS: InstagramAccountConfig[] = [
  {
    username: "casaculturalyanulaque",
    note:
      "Cuenta de prueba para la primera verificación end-to-end del " +
      "pipeline: pública, activa (último post hace ~5 días, de una " +
      "exposición real) — confirmado por Daniel el 2026-08-12. El otro " +
      "candidato evaluado antes, la_playa_galeria, se descartó: última " +
      "publicación de 2025, ya no está viva. (casachagual.cl también " +
      "había sido descartada en esa primera revisión por el mismo motivo, " +
      "pero era un error — Daniel la confundió con otra cuenta; sí está " +
      "viva, ver su propia entrada más abajo.)",
    addedAt: "2026-08-12",
  },
  {
    username: "casachagual.cl",
    note:
      "Corrección de Daniel, 2026-08-13: en la revisión inicial (2026-08-10) " +
      "se había descartado por confundirla con otra cuenta distinta — sí es " +
      "pública y válida, se agrega ahora.",
    addedAt: "2026-08-13",
  },
  {
    username: "satva.arte.arica",
    note:
      "Aportada por Daniel, 2026-08-13. Pública y real, pero de baja " +
      "frecuencia: su último post confirmado (2026-06-17) quedó fuera de " +
      "la ventana de la primera corrida real — exactamente el caso que la " +
      "cadencia adaptativa (14→21→28 días) está pensada para manejar.",
    addedAt: "2026-08-13",
  },
  {
    username: "tallerdeartes_autismoarica",
    note:
      "Aportada por Daniel, 2026-08-13. Pública, pero de muy baja " +
      "frecuencia — su único post reciente detectado (2026-07-22) ni " +
      "siquiera aparece con su propio username como ownerUsername (llegó " +
      "atribuido a otra cuenta, probablemente una colaboración/repost). " +
      "Vigilar si de verdad publica contenido propio con regularidad.",
    addedAt: "2026-08-13",
  },
  {
    username: "atacama_artgallery",
    note:
      "Aportada por Daniel, 2026-08-13. Auditoría de calidad completada " +
      "2026-08-18 (aún no había tenido su primera corrida real — " +
      "cadencia adaptativa de 14 días). No es una galería fija: es el " +
      "nombre de una muestra colectiva itinerante organizada por Activo " +
      "Festival. Confirmado real: \"ATACAMA ARTGALLERY\", 27 de agosto, " +
      "INACAP Sede Iquique / Escuela de Arquitectura UNAP, con 6 " +
      "artistas anunciados progresivamente por @activofest, más un post " +
      "propio anterior real (\"Sueño de Artista\", Iquique). Sin " +
      "fixedLocation — itinerante, vinculada a distintos festivales.",
    addedAt: "2026-08-13",
  },
  {
    username: "factor__f",
    note:
      "Aportada por Daniel, 2026-08-14. Densidad muy alta — 5/5 posts " +
      "reales evaluados: 3 anuncios de la inauguración de \"BOTÁNICA\" " +
      "(jueves 13 de agosto, 19:00 hrs, 30 artistas), un aviso de cierre " +
      "de \"Formas de habitar la materia\" (hasta el 9 de agosto) y un " +
      "video de recorrido guiado de la misma. Espacio fijo, Franklin 741, " +
      "Barrio Franklin — fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Santiago", placeName: "Factor F" },
  },
  {
    username: "d21proyectosdearte",
    note:
      "Aportada por Daniel, 2026-08-14. Galería D21, Providencia (Nueva " +
      "de Lyon 19, depto. 21) — proyecto con financiamiento FONDART. " +
      "5 posts evaluados: 1 inauguración real y limpia (\"Afecto " +
      "Extraterrestre\", jueves 20 de agosto, 19:00 hrs), 1 exposición " +
      "real ya cerrada (\"En el Tiempo a Distancia\", hasta el 6 de " +
      "agosto), 2 posts de un encuentro/charla (fuera de alcance, mismo " +
      "criterio de siempre) y 1 aviso operativo de cierre por lluvia. " +
      "Fechas/horarios siempre claros. fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Providencia", placeName: "D21" },
  },
  // "hifas.galeria" REMOVIDA 2026-09-16: reemplazada por
  // galeriahifas.cl (known-sources.ts) — el sitio propio de la galería
  // tiene el markup más limpio de todo el repaso web-vs-IG de esa sesión
  // (Webflow/Finsweet, extractor articleList totalmente determinístico,
  // 11/11 exposiciones parsean correctamente), sin la repetición/ruido
  // de una cuenta de Instagram. No volver a agregar esta cuenta a menos
  // que galeriahifas.cl deje de estar disponible o cambie de estructura
  // — ver [[project_arteallimite_bright_source_2026_09_16]] y la nota
  // de known-sources.ts para el detalle completo.
  {
    username: "espacioandreabrunson",
    note:
      "Aportada por Daniel, 2026-08-14. Espacio Andrea Brunson, Alonso de " +
      "Monroy 3050 — confirmado por búsqueda que es Vitacura, no Santiago " +
      "centro. 2 inauguraciones reales y completas: \"Atlas de la espera\" " +
      "(Melania Lynch, sábado 15 de agosto 12:30 hrs) y \"ORNAMENTAL\" " +
      "(Daniela Pulido, jueves 18 de junio 19:00 hrs, ya pasada). El " +
      "resto: noticias institucionales (preselección Premio Pinault de " +
      "una artista representada) y presencia en la feria NADA en Nueva " +
      "York — fuera de alcance. fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Vitacura", placeName: "Espacio Andrea Brunson" },
  },
  // "ilposto.cl" REMOVIDA 2026-09-16: reemplazada por
  // ilposto.cl/exposiciones/ (known-sources.ts) — la web da exactamente
  // las exposiciones vigentes en sus 2 salas (Vitacura y Santiago
  // Centro) con markup limpio, sin el ruido que ya medía esta nota (solo
  // 1/6 posts muestreados era una inauguración real, el resto
  // convocatorias/lanzamiento de libro/presentación de becarios) — esa
  // misma exposición real ("Del objeto al misterio", Juan Pablo
  // Langlois) sigue vigente hoy en la web. No volver a agregar esta
  // cuenta a menos que ilposto.cl/exposiciones/ deje de estar
  // disponible o cambie de estructura — ver
  // [[project_arteallimite_bright_source_2026_09_16]] y la nota de
  // known-sources.ts para el detalle completo.
  {
    username: "mugupla",
    note:
      "Aportada por Daniel, 2026-08-14. MUG-UPLA, Museo Universitario de " +
      "Grabado (Universidad de Playa Ancha), Lautaro Rosas #485, Cerro " +
      "Alegre, Valparaíso. Inauguración real y completa evaluada: " +
      "\"Carlos Donaire Escobar (1929-2020): Grabar la memoria\", sábado " +
      "8 de agosto 12:00 hrs, con dirección y biografía del artista. El " +
      "resto: talleres de monotipia (Día de la Niñez), domingo de " +
      "entrada liberada, y un encuentro profesional de mediadores en OTRO " +
      "museo (Museo Marítimo Nacional) — fuera de alcance. fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Valparaíso", placeName: "MUG-UPLA" },
  },
  {
    username: "mamchiloe",
    note:
      "Aportada por Daniel, 2026-08-14. Museo de Arte Moderno de Chiloé, " +
      "Castro. 3/10 posts propios evaluados (el resto, contenido " +
      "etiquetado de otras organizaciones): \"Muestra Regional 2026\" " +
      "(inauguración 22 de agosto, hasta el 12 de diciembre, en el museo), " +
      "\"Apertura de proceso\" de una residencia artística (jueves 30 de " +
      "julio 15:30 hrs, en el museo) y \"Colección en ruta\", una " +
      "exposición itinerante en Santiago (Casa de la Cultura de Ñuñoa, " +
      "Irarrázaval 4055, hasta el 20 de septiembre) — por esta última, " +
      "sin fixedLocation: el museo sí lleva muestras fuera de su sede, " +
      "Haiku infiere ubicación por post, igual que ilposto.cl.",
    addedAt: "2026-08-14",
  },
  {
    username: "arte_uah",
    note:
      "Aportada por Daniel, 2026-08-14. Departamento de Arte de la " +
      "Universidad Alberto Hurtado. 4/12 posts propios evaluados: 1 " +
      "inauguración real y completa (\"Huellas de un atajo\" de Christian " +
      "Yovane + \"Adobe y sillerías\" de Rodrigo Galecio, sábado 15 de " +
      "agosto 12:00 hrs, Centro Patrimonial Posada del Corregidor, " +
      "Esmeralda 749, Santiago, hasta el 26 de septiembre), 1 convocatoria " +
      "(Premio Municipal Arte Joven), 1 lanzamiento de libro (Centro " +
      "Cultural de España) y 1 taller de tejido (Museo de Bellas Artes) — " +
      "los últimos 3 fuera de alcance. Sin fixedLocation: el departamento " +
      "promueve actividades en sedes de terceros, no un solo local propio " +
      "— Haiku infiere ubicación por post, igual que ilposto.cl/mamchiloe.",
    addedAt: "2026-08-14",
  },
  {
    username: "institutodearte.pucv",
    note:
      "Aportada por Daniel, 2026-08-14. Instituto de Arte, Pontificia " +
      "Universidad Católica de Valparaíso, Miraflores, Viña del Mar. La " +
      "cuenta más activa evaluada esta sesión (casi diaria) y con " +
      "programa real de exposiciones recurrente. 2 inauguraciones reales " +
      "y completas en la misma semana: \"Hiperia\" (Ágata M. Basáez, " +
      "inaugurada 10 de agosto, hasta el 31, Sala 2063, Los Acacios 2063) " +
      "y \"Cómo ordenar un miedo\" (Iván Rivera Díaz, inauguración " +
      "viernes 14 de agosto 17:00 hrs, Sala Leonidas Emilfork, Lusitania " +
      "68) — mismo instituto, distintas salas internas. El resto: " +
      "seminario académico, Día Abierto PUCV y visita institucional de la " +
      "Bienal de Valparaíso — fuera de alcance. fixedLocation a nivel de " +
      "institución (no de sala individual).",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Viña del Mar", placeName: "Instituto de Arte PUCV" },
  },
  {
    username: "casavaras",
    note:
      "Aportada por Daniel, 2026-08-14. Casa Varas, centro cultural en " +
      "Antonio Varas 1181, Temuco — buena diversidad geográfica (región " +
      "poco cubierta hasta ahora). 5/15 posts propios evaluados: 2 " +
      "exposiciones reales y completas (\"Restauración Cultural\", hasta " +
      "el 8 de junio; \"Tres Miradas II\", finalistas Premio Arte Joven " +
      "Miradas del Sur) — ambas ya pasadas en este snapshot pero " +
      "confirman programación real y recurrente. El resto: un concierto, " +
      "una presentación de libro de poesía y el Día de los Patrimonios " +
      "(talleres/puertas abiertas) — fuera de alcance. También aparece " +
      "frecuentemente etiquetada por artistas externos con exposiciones " +
      "reales propias en su sala (ej. \"Carne de Cañón\", Rafael Garrido " +
      "Vílchez + Alexis Acuña Papic, 30 julio-9 agosto). fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Temuco", placeName: "Casa Varas" },
  },
  {
    username: "liquenlab_magallanes",
    note:
      "Aportada por Daniel, 2026-08-14. Casa Líquen, Jorge Montt 781, " +
      "Punta Arenas — región poco cubierta (Magallanes). Contenido " +
      "mayormente documentación de residencias artísticas/procesos " +
      "(recaps, visitas institucionales), no anuncios limpios de " +
      "exposición con fecha, pero incluye una \"Apertura de Proceso\" " +
      "real (residencia ACTO_enelmaritorio, viernes 14 de agosto 18:00 " +
      "hrs) y anuncian Sala Cladonia, su primer espacio expositivo fijo, " +
      "con inauguración próxima en agosto (sin detalles confirmados aún " +
      "al momento de evaluar). fixedLocation — un solo local físico.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Punta Arenas", placeName: "Casa Líquen" },
  },
  {
    username: "casa_arpa",
    note:
      "Aportada por Daniel, 2026-08-14. Casa Arpa, centro de arte y " +
      "residencias artísticas, Lucrecia Valdés 390, Barrio Yungay, " +
      "Santiago. Cadencia baja e irregular (último post propio real, " +
      "abril 2026; brecha de más de un año antes de eso), pero produce " +
      "eventos reales cuando publica: inauguración de Hugo Leonello " +
      "(artista residente), 24 de abril, en el MAC Quinta Normal — no en " +
      "su propia sala —, y una exposición real en su sala (Lucrecia " +
      "Valdés 390, marzo 2024). Promueve muestras de sus residentes en " +
      "distintas sedes, no un solo local — sin fixedLocation.",
    addedAt: "2026-08-14",
  },
  // "valpocultura" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 9 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Valparaíso ampliamente cubierto. Posts
  // descargados = costo fijo de Apify + Haiku sin retorno. No volver a agregar
  // sin evidencia real de exposiciones que otras fuentes no capten.
  {
    username: "espaciovilches",
    note:
      "Aportada por Daniel, 2026-08-14. Espacio Vilches, Escuela de Arte " +
      "UC, Campus Oriente UC, Providencia. Densidad alta y cuenta muy " +
      "limpia — 2 inauguraciones reales y completas: \"Apaga la luz\" " +
      "(Florencia de la Maza + Matías Yunge, inauguración 5 de agosto " +
      "18:00 hrs) y \"Los que no fueron once\" (Nicolás Rodríguez, " +
      "inauguración 27 de mayo, hasta el 24 de junio). El resto: cierre " +
      "de un workshop y el Día del Patrimonio del campus — fuera de " +
      "alcance. fixedLocation — un solo local físico.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Providencia", placeName: "Espacio Vilches" },
  },
  {
    username: "galerialasala",
    note:
      "Aportada por Daniel, 2026-08-14. Galería La Sala, Francisco de " +
      "Aguirre 3720, Vitacura. Densidad alta — 7/8 posts propios " +
      "evaluados son exposiciones reales (\"Memoria de las formas\" + " +
      "\"Tramas: la luz de la Materia\", \"Continuidad\" de Andrés " +
      "Peñaloza y Celina Gálvez, \"Y dos y tres es su nueva contraseña\" " +
      "de Totoy Zamudio, participación en ferias Pinta Lima y Chaco) — " +
      "en tono retrospectivo (\"con éxito se inaugura...\") más que " +
      "anuncio anticipado, pero consistentemente reales. fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Vitacura", placeName: "Galería La Sala" },
  },
  {
    username: "omagaleriarte",
    note:
      "Aportada por Daniel, 2026-08-14. OMA Galería, en MUT (Apoquindo " +
      "2730). 2/8 posts propios son exposiciones chilenas reales (\"La " +
      "celebración\", grupal; \"Quinto Sector\" de Ruben Einsmann). El " +
      "resto: anuncios de artistas que se suman al portafolio (fuera de " +
      "alcance) y participación en una feria en Córdoba, Argentina " +
      "(fuera de Chile). Dirección ambigua entre Providencia/Las Condes " +
      "— sin fixedLocation, para no forzar mal la ubicación en los posts " +
      "de feria extranjera (el filtro de ubicación chilena ya los " +
      "descarta correctamente por sí solo).",
    addedAt: "2026-08-14",
  },
  {
    username: "artequin",
    note:
      "Aportada por Daniel, 2026-08-14. Museo Artequín, Av. Portales " +
      "3530, Estación Central. Exposición real y con fecha encontrada: " +
      "\"Historias de Papel en China: cortar, plegar y pegar\", abierta " +
      "desde el 10 de junio. El resto: convocatoria de concurso infantil, " +
      "reagendamiento de un evento de adopción de mascotas, taller de " +
      "origami con CMPC — fuera de alcance. fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Estación Central", placeName: "Museo Artequín" },
  },
  {
    username: "factoriasantarosa",
    note:
      "Aportada por Daniel, 2026-08-14. Factoría Santa Rosa, Barrio " +
      "Franklin, Santiago — mismo espacio ya cubierto como fuente " +
      "brillante vía su sitio web (factoriasantarosa.cl, PR #234); se " +
      "agrega también por Instagram para capturar anuncios que el sitio " +
      "podría no tener a tiempo (el dedup cruzado existente maneja el " +
      "solapamiento). 3/8 posts propios reales: \"Pacheco Altamirano: " +
      "redescubrir a un maestro\" (inauguración) y \"Estudio Abierto\" " +
      "(exposición de artistas residentes, publicada 2 veces). El resto: " +
      "agradecimiento por participación en ArtBo 2025 (Colombia, feria " +
      "ya pasada) — fuera de alcance. fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Santiago", placeName: "Factoría Santa Rosa" },
  },
  {
    username: "galeriamacchina",
    note:
      "Aportada por Daniel, 2026-08-14. Galería Macchina, Escuela de Arte " +
      "UC, Campus Oriente UC, Providencia (mismo campus que " +
      "espaciovilches, sala distinta). Densidad alta — múltiples " +
      "inauguraciones reales y completas: \"Alterar el trayecto de la " +
      "luz\" (Claudia Casarino, inauguración viernes 14 de agosto 13:30 " +
      "hrs, hasta el 11 de septiembre), \"Ñoqanchis / La Casa del " +
      "Nosotros\" (Francisco Schwember, inaugurada 10 de junio), " +
      "\"Signals Beneath\" (Pedram Baldari + Nooshin Hakim Javadi). El " +
      "resto: un conversatorio con la artista y el Día del Patrimonio " +
      "del campus — fuera de alcance. fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Providencia", placeName: "Galería Macchina" },
  },
  {
    username: "galeria_gabriela_mistral",
    note:
      "Aportada por Daniel, 2026-08-14. Galería Gabriela Mistral, " +
      "Alameda Libertador Bernardo O'Higgins 1381, Santiago (Metro La " +
      "Moneda). Densidad muy alta — exposición real y completa: " +
      "\"Radiación Ocre: tránsitos con el Sol\" (Natalia Montoya), hasta " +
      "el 29 de agosto, con abundante programación satélite real " +
      "(visitas mediadas, café + conversa, taller de illas con un " +
      "artista aymara) — todas con fecha/hora/lugar completos. " +
      "fixedLocation.",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Santiago", placeName: "Galería Gabriela Mistral" },
  },
  {
    username: "espacio_o",
    note:
      "Aportada por Daniel, 2026-08-14. Espacio O — misma galería ya " +
      "cubierta vía su sitio web (espacioo.com, plataforma Artlogic, " +
      "PR #237), agregada en su momento sin exposiciones en vivo; se " +
      "agrega también por Instagram, que sí tiene contenido real: " +
      "participación en \"Coleccionismo contemporáneo desde las " +
      "galerías\" (grupal, Museo Ralli, 30 de julio al 5 de septiembre) " +
      "y presencia en la feria Ch.ACO. El resto: anuncios de nuevos " +
      "artistas representados — fuera de alcance. Sin fixedLocation: la " +
      "muestra encontrada ocurre en OTRO museo, no en su sala propia.",
    addedAt: "2026-08-14",
  },
  {
    username: "mssachile",
    note:
      "Aportada por Daniel, 2026-08-14. Museo de la Solidaridad Salvador " +
      "Allende (MSSA), Santiago. Museo público real, muy activo. " +
      "Exposición real y completa: \"América despierta: de la 58ª " +
      "Bienal Internacional de Carnegie al MSSA\", hasta el 16 de " +
      "agosto — documentada en múltiples posts (distintas salas/obras " +
      "de la misma muestra). El resto: taller de bordado Tatreez, " +
      "mantención del huerto del museo, cierre de una exposición " +
      "anterior — fuera de alcance. fixedLocation. 2026-10-22: placeName " +
      "\"MSSA\" → nombre completo, el mismo que usa la fuente web " +
      "(known-sources.ts); con la sigla el catálogo creó un segundo " +
      "espacio y duplicó fichas (unificados a mano ese día).",
    addedAt: "2026-08-14",
    fixedLocation: { location: "Santiago", placeName: "Museo de la Solidaridad Salvador Allende" },
  },
  {
    username: "galerialafuerza",
    note:
      "Evaluada 2026-08-15. LA FUERZA, galería experimental (Florencia " +
      "Izquierdo, Nicolás Oyarce, Isidora Navarrete) — funciona también " +
      "como taller y tienda. Alta densidad real: inauguración de \"DE " +
      "LAS COSAS\" (exposición colectiva, 15 de agosto), \"Ensueños " +
      "que se me aparecen\" de Diego Seye (8-9 de agosto), \"Hasta acá " +
      "llegaba el mar\" (exposición individual, junio) — al menos 3/5 " +
      "posts muestreados genuinamente en alcance, con fechas concretas. " +
      "Sin fixedLocation: no se confirmó la comuna en el texto " +
      "muestreado, queda a inferencia de Haiku por ítem.",
    addedAt: "2026-08-15",
  },
  {
    username: "galeriametropolitana",
    note:
      "Evaluada 2026-08-15. Galería Metropolitana, espacio real y muy " +
      "activo (Barrio Yungay) — pero la muestra de 5 posts recientes " +
      "fue 0/5 en alcance: cursos (\"Mundo de las Artes Visuales\", " +
      "\"Circuitos\"), taller de portafolio, publicaciones de protesta " +
      "(\"NO a los recortes en Cultura\"). Agregada de todos modos " +
      "(instrucción de Daniel, 2026-08-15: institución real y buena " +
      "aunque la densidad actual sea baja — la cadencia adaptativa se " +
      "encarga sola de bajar la frecuencia si sigue sin rendir). Sin " +
      "fixedLocation: no se confirmó dirección exacta en el texto " +
      "muestreado.",
    addedAt: "2026-08-15",
  },
  {
    username: "barcogaleria",
    note:
      "Evaluada 2026-08-15. Barco Galería, espacio real y activo, " +
      "orientado a arquitectura/urbanismo — mayormente charlas y " +
      "conversatorios (\"Arquitecturas de anidación\", ciclo " +
      "\"Imaginarios impresos\"), pero SÍ tiene inauguraciones reales " +
      "(ej. muestra sobre Miguel Lawner, Día de los Patrimonios). 1/5 " +
      "en alcance en la muestra, densidad baja pero institución real. " +
      "Agregada de todos modos (instrucción de Daniel, 2026-08-15, " +
      "misma razón que galeriametropolitana). Sin fixedLocation.",
    addedAt: "2026-08-15",
  },
  {
    username: "veta.ec",
    note:
      "Evaluada 2026-08-15. VETA Espacio Creativo, casona patrimonial, " +
      "activa. Contenido real: performance \"VILO: el peso del " +
      "fragmento\" (20 de agosto, con hora), muestra \"Artefactos " +
      "para un sistema de creencias\" (artistas y curaduría " +
      "nombrados) — ~2-3/5 en alcance, mezclado con contenido más " +
      "musical/audiovisual (un lanzamiento tipo videoclip). Sin " +
      "fixedLocation: no se confirmó dirección exacta en el texto " +
      "muestreado.",
    addedAt: "2026-08-15",
  },
  // "museociudadano" REMOVIDA 2026-09-16: revisada como parte del
  // repaso web-vs-IG (su web, museovicunamackenna.gob.cl, es parte de
  // la Red Nacional de Museos ya cubierta por museoschile.gob.cl, y su
  // propia página de cartelera está vacía). Al revisar el contenido
  // real de la cuenta se encontraron DOS cosas: (1) el `fixedLocation`
  // de esta nota (Estación Central) estaba obsoleto — la bio actual de
  // la cuenta dice "Museo Ciudadano Vicuña Mackenna, Av. Vicuña
  // Mackenna 94, Providencia", una dirección completamente distinta
  // (posts de esta cuenta llevaban semanas geolocalizados mal); (2) los
  // ~12 posts más recientes son cartelera, colaboraciones con estudios
  // urbanos/geografía, info de accesibilidad y un proyecto comunitario
  // — ninguno es una exposición de arte visual. No volver a agregar sin
  // revisar contenido real de nuevo — ver
  // [[project_arteallimite_bright_source_2026_09_16]].
  {
    username: "museosaustral",
    note:
      "Evaluada 2026-08-15. Dirección Museológica UACh (red de museos " +
      "de la Universidad Austral, Valdivia) — real, activa, pero " +
      "densidad más débil que museociudadano: solo 1/5 posts " +
      "muestreados fue una exposición real y concreta (\"Fotógrafos " +
      "Pioneros del Sur\", foyer del Teatro Regional Cervantes); el " +
      "resto fue patrimonio general/noticias institucionales y una " +
      "convocatoria de fotografía. Comparte contenido con " +
      "@galeriabarriosbajos (Los Ríos Territorio Visual) — mismo " +
      "ecosistema regional. Agregada igual (institución real con al " +
      "menos una exposición confirmada). Sin fixedLocation: es una red " +
      "de varios museos/salas, no un único lugar fijo.",
    addedAt: "2026-08-15",
  },
  {
    username: "museoandino",
    note:
      "Evaluada 2026-08-15. Museo Andino (Fundación Claro Vial). Señal " +
      "real y concreta: próxima exposición temporal \"Maritorio: " +
      "mundos costeros prehispánicos\" (agosto-diciembre 2026, con " +
      "fechas), anunciada en el muestreo (mismo anuncio repetido 3 " +
      "veces). El resto: evento familiar (Día del Vino, visita " +
      "mediada a la colección permanente) y contenido educativo sobre " +
      "piezas de la colección — fuera de alcance pero no ruido " +
      "problemático. Sin fixedLocation: comuna no confirmada en el " +
      "texto muestreado.",
    addedAt: "2026-08-15",
  },
  // museosdechile: cero posts públicos devueltos por Apify (2026-08-15)
  // — privada, handle equivocado, o cuenta inexistente bajo ese nombre
  // exacto. No agregada; no confundir con la fuente brillante web ya
  // existente museoschile.gob.cl (Red Nacional de Museos) — dominios
  // distintos, no verificado que sean la misma institución.
  //
  // cabpatagonia: evaluada 2026-08-15 — no es una galería de arte
  // visual chilena; contenido de convocatorias de residencias
  // artísticas y textos en francés sobre un programa de investigación
  // arte/ciencia internacional (Suiza/Brasil). No agregada.
  //
  // museodelsonido: evaluada 2026-08-15 — Barrio Yungay, real y activo,
  // pero es un museo de sonido/música, no de arte visual (convocatoria
  // de bienal de música aumentada, concierto de ensamble, restauración
  // de piano) — mismo motivo de rechazo por disciplina que
  // museovioletaparra.cl. No agregada.
  //
  // casaportugal_: agregada 2026-08-15 (borderline, ver historial git),
  // quitada 2026-09-04 — su web (casaportugal.cl) resultó tener el mismo
  // contenido en HTML de texto plano determinístico (sección "Próximos
  // eventos" + página de detalle con fecha/hora de inauguración
  // explícitas), agregada como fuente bright en su lugar
  // (lib/known-sources.ts). La cuenta de IG seguía sin poder capturar
  // los eventos de su "cartelera" mensual tipo afiche (texto superpuesto
  // sobre imágenes de carrusel, invisible para el pipeline de IG, que no
  // lee imágenes) — la web resuelve eso sin necesitar OCR/visión.
  // galeriapacareu: evaluada 2026-08-15 — galería comercial de
  // compraventa de arte (fichas de obras individuales en venta, sin
  // exposiciones con fecha). No agregada.
  // extension_utalca: evaluada 2026-09-04 (Dirección de Extensión
  // Cultural y Artística de la Universidad de Talca, 13,6 mil
  // seguidores, cuenta real y activa — encontrada porque Camila señaló
  // que faltaba la exposición "La vida secreta del espacio interior" de
  // Claudia Trewik en su Sala de exposiciones de Providencia, Santiago).
  // No agregada: feed muy mixto entre TALLERES/EXPOS/CAFÉ LITERARIO/
  // CINE/TEATRO/RECITALES/LIBROS/DANZA, cruza Talca ciudad + Santiago +
  // Curicó, y el post fijado es un afiche mensual tipo "Programa
  // Cultural" con varios eventos por imagen — mismo problema de
  // cartelera-carrusel que casaportugal.cl, sin una versión web
  // equivalente encontrada (santiago.utalca.cl es institucional, sin
  // listado de exposiciones). Densidad real de arte visual específico de
  // Santiago, baja en la muestra revisada. La exposición de Trewik se
  // agregó a mano en events (curation_reasoning explica el detalle) en
  // vez de construir esta fuente. Revisar de nuevo si en el futuro
  // aparece un listado web dedicado o el patrón de posts individuales
  // (no cartelera) se vuelve más frecuente.
  // extension_fmeduchile: evaluada 2026-09-04 (Dirección de Extensión,
  // Facultad de Medicina de la Universidad de Chile, 2628 seguidores —
  // Camila señaló "Enfermedades preciosas", de Cecilia Avendaño, en la
  // recién inaugurada Galería de Arte de la Facultad). No agregada: 233
  // posts, densidad de arte real muy baja — el grid está dominado por
  // contenido administrativo/académico (Jornadas de Extensión,
  // conversatorios con decanos, flujogramas de gestión, día de la
  // matrona, historia de la medicina), sin highlight ni categoría
  // dedicada a arte. El post real de "Enfermedades preciosas" (inaugurada
  // 27 de agosto, 19 h) confirma que la Galería de Arte es NUEVA — esta
  // fue su muestra inaugural, "da inicio a la programación" — sin fecha
  // de cierre confirmada en ningún lado (ni el post, ni búsqueda web; el
  // resto de resultados son sobre la muestra homónima de 2019 en Sala de
  // Arte CCU/Isabel Croxatto, exposición distinta y ya cerrada). Sin
  // run_end_date ni ventana de inauguración vigente, agregar este evento
  // a mano no lo haría visible de forma útil en el sitio — no se agregó.
  // Revisar de nuevo en unos meses cuando esta Galería de Arte tenga más
  // programación y quede claro si publican fecha de cierre por muestra.
  {
    username: "museotaller",
    note:
      "Evaluada 2026-08-15. Museo Taller, Puerto Octay (Los Lagos) — " +
      "real y activo, mayormente talleres pagados (autómata, telar, " +
      "talla de cuchara, grabado, coloraria — fuera de alcance). 1/5 " +
      "es una exposición real y con fecha: \"Sempiterno\" de José " +
      "Pérez, disponible hasta fines de septiembre, con venta de " +
      "entradas en museotaller.cl. Agregada igual (institución real, " +
      "mismo criterio que galeriametropolitana/barcogaleria). Su " +
      "sitio web (museotaller.cl) podría valer la pena revisar como " +
      "fuente brillante complementaria — no evaluado todavía. " +
      "fixedLocation.",
    addedAt: "2026-08-15",
    fixedLocation: { location: "Puerto Octay", placeName: "Museo Taller" },
  },
  {
    username: "studio_globo_urbano",
    note:
      "Evaluada 2026-08-18. Colectivo de arte activo, real. 3/6 posts " +
      "propios: \"REFUGIO\" (10 artistas emergentes, 20-30 agosto, " +
      "Galería Condell — anuncio limpio con fecha) + 2 recaps de una " +
      "inauguración real en Tienda Makers (Parque Arauco), confirmada " +
      "de forma independiente por 3 posts de otras cuentas etiquetando " +
      "el mismo evento. Multi-venue (Galería Condell y Tienda Makers) — " +
      "sin fixedLocation, Haiku infiere por post.",
    addedAt: "2026-08-18",
  },
  {
    username: "wall.galeriataller",
    note:
      "Evaluada 2026-08-18. Wall Galería Taller, Talca (Maule) — real y " +
      "activa. 5/6 posts propios: anuncio + 2 recaps de \"Otra forma de " +
      "existir\" (fotografía, Juan Manuel Aguiló, inauguración sábado " +
      "15 de agosto 12:00 hrs — fecha limpia). Confirmado además por " +
      "@kolajmagazine (revista internacional de collage), de forma " +
      "independiente, reseñando una segunda exposición real en el mismo " +
      "lugar (\"Tijeretadas y Encantadas\", Laura Rojbel, hasta el 13 de " +
      "agosto). 1 post de conversación diseño/interiorismo y 1 borde " +
      "comercial (obras de un artista ofrecidas a nuevos espacios) — " +
      "fuera de alcance, no descalifican dada la densidad real. " +
      "fixedLocation.",
    addedAt: "2026-08-18",
    fixedLocation: { location: "Talca", placeName: "Wall Galería Taller" },
  },
  {
    username: "casafactoria_maule",
    note:
      "Evaluada 2026-10-19 (rutina semanal del grafo de colaboradores, " +
      "co-autora de un post de museoprecolombino). CasaFactoría, galería " +
      "de artes con archivo visual de memoria y DD.HH., Dr. Saavedra 36, " +
      "Población Nacional, Talca (Maule) — sede de @corpo_ciudadania, " +
      "287 posts / 3,1 mil seguidores, recién reinaugurada. Exposición " +
      "real vigente: \"Habitando el Territorio\", colectiva de 50 " +
      "fotógrafos del Maule, confirmada de forma independiente por " +
      "@culturasmaule (Seremi). El resto es FotoMaule (festival de " +
      "fotografía y DD.HH. que organizan): talleres, algunos fuera de la " +
      "galería (Plaza de Armas de Cauquenes) — fuera de alcance, el " +
      "filtro de curaduría los deja pasar o no como a cualquier taller. " +
      "No estaba en known-sources (sin web propia evaluada). Agregada " +
      "por decisión de Daniel. fixedLocation.",
    addedAt: "2026-10-19",
    fixedLocation: { location: "Talca", placeName: "CasaFactoría" },
  },
  {
    username: "casona_lagoslira",
    note:
      "Evaluada 2026-08-18. Casona Lagos-Lira, Pedro Lagos 396, Santiago — " +
      "espacio real y activo, con densidad fuerte pero atípica: los 6 " +
      "posts de la muestra son de 5 cuentas DISTINTAS (artistas, " +
      "curadores) etiquetando/mencionando el espacio, ninguno del feed " +
      "propio de la casona en esta ventana — probablemente depende de " +
      "sus artistas para difundir. Evidencia real e independiente: " +
      "\"Piedra en el Zapato\" (grupal, Araya/Lobos/Prieto/Rupcich, 24 " +
      "jul-7 ago 2026, confirmada por 3 posts distintos) y \"Todas las " +
      "piedras que he recogido\" (individual, Javiera Clavería, " +
      "inauguración 14 de agosto 19:00 hrs, anuncio + recap). Riesgo " +
      "operacional a vigilar: si el feed propio realmente publica poco, " +
      "el fetch por username podría rendir pocos candidatos nuevos por " +
      "corrida pese al espacio ser real — revisar tras las primeras " +
      "corridas. fixedLocation.",
    addedAt: "2026-08-18",
    fixedLocation: { location: "Santiago", placeName: "Casona Lagos-Lira" },
  },
  {
    username: "colinagaleria",
    note:
      "Evaluada 2026-08-18. Colina Galería, municipal (Colina, Región " +
      "Metropolitana) — real y activa. 4/5 posts propios giran en torno " +
      "a la misma exposición real: \"Animal\" de Camilo Villasmil (Lobo " +
      "Project) — invitación formal de la alcaldesa + Concejo Municipal " +
      "+ Colina Galería a la inauguración, confirmada independientemente " +
      "por Radio Colina, y un recap que confirma \"está actualmente en " +
      "Colina Galería\". fixedLocation.",
    addedAt: "2026-08-18",
    fixedLocation: { location: "Colina", placeName: "Colina Galería" },
  },
  {
    username: "galeriauct",
    note:
      "Evaluada 2026-08-18. Galería de Arte de la Universidad Católica " +
      "de Temuco, Campus Menchaca Lira, Av. Alemania 422, Temuco — real " +
      "y activa. Anuncio limpio de inauguración: \"MURMULLOS\" de Renzo " +
      "Vaccaro Meza, jueves 13 de agosto — confirmado independientemente " +
      "por 2 posts de @uct_vip (con dirección completa) y por el medio " +
      "local @directamedia (agrega fecha de cierre, 16 de septiembre). " +
      "fixedLocation.",
    addedAt: "2026-08-18",
    fixedLocation: { location: "Temuco", placeName: "Galería de Arte UCT" },
  },
  {
    username: "centroamigosdelarte",
    note:
      "Evaluada 2026-08-18. Centro Amigos del Arte, Talca (Maule) — real " +
      "y muy activo. Solo 1/6 posts del feed propio en la muestra (el " +
      "anuncio de inauguración), pero confirmación independiente fuerte: " +
      "\"Dibujando Talca\" de Sergio Sepúlveda Moyano (4 posts del " +
      "artista — inauguración, visitas guiadas de cierre, agradecimiento " +
      "— más entrevista real en Diario Talca) y una segunda exposición " +
      "distinta, \"La forma del silencio\" de @ruido___, con curaduría de " +
      "@editorialrayon y música en vivo. fixedLocation.",
    addedAt: "2026-08-18",
    fixedLocation: { location: "Talca", placeName: "Centro Amigos del Arte" },
  },
  // "casadelartediegorivera" REMOVIDA 2026-09-28 (decisión de Daniel, poda de
  // cuentas municipales/institucionales de bajo rendimiento): 26 candidatos
  // curados entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Puerto Montt ya cubierta por
  // galeria.basgmarine, estacionsuralia y ptomontt.cl. Posts descargados =
  // costo fijo de Apify + Haiku sin retorno. No volver a agregar sin evidencia
  // real de exposiciones que otras fuentes no capten.
  {
    username: "loica_arte",
    note:
      "Evaluada 2026-08-18. Galería Loica, Valparaíso — real. 4 posts " +
      "propios documentan la misma exposición real: \"Plan DeLito\" " +
      "(litografía colectiva, 13 artistas), inauguración 27 de febrero " +
      "19:00 hrs — anuncio, mediación y recap, confirmados de forma " +
      "independiente por una de las artistas (@andreabeizart). Última " +
      "publicación propia vista es de abril — actividad reciente más " +
      "espaciada, no muerta. fixedLocation.",
    addedAt: "2026-08-18",
    fixedLocation: { location: "Valparaíso", placeName: "Galería Loica" },
  },
  {
    username: "valparaisocasaarte",
    note:
      "Evaluada 2026-08-18. Casa Arte, Blanco 366, Valparaíso (Barrio " +
      "Puerto) — real y activa. Anuncio limpio de inauguración: " +
      "\"Grandes experiencias + In-material-les\" del artista Pato " +
      "Munita Rebolledo. Resto del contenido de la muestra es sobre " +
      "VALP-HORROR (feria literaria/temática de terror en el mismo " +
      "espacio) — fuera de alcance, no descalifica dada la exposición " +
      "real confirmada. fixedLocation.",
    addedAt: "2026-08-18",
    fixedLocation: { location: "Valparaíso", placeName: "Casa Arte" },
  },
  {
    username: "fundacioncultural561",
    note:
      "Evaluada 2026-08-18. Fundación Cultural 561, Emilio Vaisse 561, " +
      "Ovalle (Coquimbo) — real y activa. 2 anuncios limpios propios: " +
      "lanzamiento de la fundación + inauguración de \"La Descarga\" " +
      "(viernes 26 de junio 19:00 hrs) y \"Oskar Huerta — De pie junto a " +
      "las ruinas\" (jueves 2 de julio 19:00 hrs). Confirmado de forma " +
      "independiente y sólida por @ovalle_cultura (Corporación Cultural " +
      "Municipal de Ovalle, 4 posts) sobre una segunda exposición real, " +
      "\"Superficie en disputa\" (Galería Homero Martínez Salas). " +
      "fixedLocation.",
    addedAt: "2026-08-18",
    fixedLocation: { location: "Ovalle", placeName: "Fundación Cultural 561" },
  },
  {
    username: "colectivofotografasfronterizas",
    note:
      "Evaluada 2026-08-24, encontrada al probar Apify's hashtag-scraper " +
      "para #artesantiago (real handle es \"colectivofotografasfronterizas\" " +
      "— \"colectivofronterizas\" a secas no existe en Instagram). Colectivo " +
      "de fotógrafas del sur de Chile (Temuco, Araucanía), fundado 2015 — " +
      "real y activo, organiza el festival Wallmapu FOTO (Fondart " +
      "Regional). Anuncio propio limpio del 29 de julio 2026 (\"Exponen: " +
      "Cec...\"), y aparece tageada frecuentemente por @wallmapu_foto, " +
      "@panoramastemuco, @stgofotoferia — activa en el circuito regional. " +
      "Cubre una brecha geográfica real (sur de Chile, poco representado " +
      "frente a Santiago). Sin fixedLocation deliberadamente: es un " +
      "colectivo que expone en distintos espacios, no un local fijo — " +
      "Haiku infiere ubicación por post, igual que @ilposto.cl.",
    addedAt: "2026-08-24",
  },
  {
    username: "museobaburizza",
    note:
      "Evaluada 2026-08-24. Museo Baburizza (Museo Municipal de Bellas " +
      "Artes de Valparaíso), en el histórico Palacio Baburizza — alberga " +
      "una de las 4 colecciones de pintura europea/chilena más " +
      "importantes de Chile. 30.711 seguidores, activa a diario (varios " +
      "posts por día), tageada por @biav_valpo (Bienal Internacional de " +
      "Artes de Valparaíso) confirmando que es un nodo activo del " +
      "circuito de arte de Valparaíso. Local fijo confirmado. " +
      "fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Valparaíso", placeName: "Museo Baburizza" },
  },
  {
    username: "agac.cl",
    note:
      "Evaluada 2026-08-24. AGAC Chile, Asociación gremial de galerías de " +
      "arte contemporáneo de Chile — no es un venue único, agrupa varias " +
      "galerías miembro. Rendimiento esperado moderado: sus posts propios " +
      "tienden a ser institucionales (ej. contenido educativo sobre el " +
      "mercado del arte), no anuncios de exposición puntuales — la señal " +
      "de exhibición real viene sobre todo de sus reposts/tags de " +
      "galerías miembro (Museo Ralli Santiago, Galería Artespacio, " +
      "Galería Espacio O — esta última ya es fuente propia, redundancia " +
      "esperada ahí). Cubre galerías que hoy no tenemos individualmente " +
      "(Ralli Santiago, Artespacio). Sin fixedLocation — no es un venue.",
    addedAt: "2026-08-24",
  },
  {
    username: "galeria1712",
    note:
      "Evaluada 2026-08-24. Galería 1712, Garibaldi 1712, Ñuñoa — dirigida " +
      "por Francisco Cintolesi y Oscar Zenteno (25 años de trayectoria " +
      "como galerista). Calendario fijo confirmado: apertura mensual, " +
      "primer sábado de cada mes — coincide con la cadencia real " +
      "observada (posts cada 2-4 semanas, consistente). Highlights con " +
      "nombres de muestras pasadas (RLF, Matute#3, Pantano, Ejercicios) " +
      "confirman que documentan cada exposición individualmente. Local " +
      "fijo confirmado.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Ñuñoa", placeName: "Galería 1712" },
  },
  {
    username: "espacio_londres",
    note:
      "Evaluada 2026-08-24. Lab. Cultural Espacio Londres, en el histórico " +
      "Barrio París-Londres, Santiago — 57.060 seguidores, muy activa " +
      "(posts cada 2-3 días). Espacio cultural multi-propósito, no una " +
      "galería pura: highlights son \"Mercado\" (feria de artesanía, " +
      "@mercadoparislondres, tageada seguido), \"Barrio\" (patrimonio), " +
      "\"Restauración\" (restauración del edificio) y \"Galería\" — este " +
      "último confirma programación de exposiciones real, pero mezclada " +
      "con contenido de mercado/patrimonio urbano fuera de alcance. " +
      "Rendimiento esperado moderado, mismo perfil que @agac.cl. Local " +
      "fijo confirmado (Londres 55, Santiago — edificio patrimonial de " +
      "1925; primer piso dedicado a exposiciones de arte, segundo piso a " +
      "talleres/charlas), a diferencia de @agac.cl que no es un venue.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Santiago", placeName: "Espacio Londres" },
  },
  {
    username: "fundacionjoseventurelli",
    note:
      "Evaluada 2026-08-24. Fundación José Venturelli, dedicada a " +
      "preservar y difundir la obra del muralista chileno José " +
      "Venturelli (creada por su hija Paz, curador Christian Leyssen " +
      "desde 2013) — real, con actividad curatorial genuina (proyectos " +
      "de exhibición, educativos y editoriales), 5982 seguidores, muy " +
      "activa (varios reels/semana). Sin local fijo: sus muestras se " +
      "montan en distintos venues (GAM, Museo de la Memoria, Espacio " +
      "Matta, MNBA, Centro Cultural La Moneda — este ya es fuente " +
      "propia) — Haiku infiere ubicación por post, igual que " +
      "@ilposto.cl. Contenido mixto: bastantes reels de tono " +
      "educativo/conmemorativo (Año Nuevo Chino, vínculo cultural " +
      "Chile-China) mezclado con lo curatorial. Rendimiento esperado " +
      "moderado.",
    addedAt: "2026-08-24",
  },
  {
    username: "culturaprovidencia",
    note:
      "Evaluada 2026-08-24. Fundación Cultural Providencia, cuenta " +
      "oficial de la Municipalidad de Providencia — 129.969 seguidores, " +
      "activísima (varios posts diarios). Sede en el Palacio Schacht (Av. " +
      "Nueva Providencia 1995 esq. Pedro de Valdivia), con 5 salas de " +
      "exposición dedicadas (una de 100m² + tres de 40m² + una en el " +
      "auditorio) mostrando pintura, escultura, fotografía, cerámica, " +
      "textil — programación de arte visual real y sustancial, mismo " +
      "calibre que @museobaburizza. Contenido mixto: también cubre " +
      "teatro (Teatro Oriente Providencia) y danza tradicional del mismo " +
      "centro cultural, explícitamente fuera de alcance por política — " +
      "el filtro de disciplina de Haiku debe encargarse de eso. Local " +
      "fijo confirmado.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Providencia", placeName: "Fundación Cultural Providencia (Palacio Schacht)" },
  },
  {
    username: "collectio_collectio",
    note:
      "Evaluada 2026-08-24. Collectio (\"Mirar toma tiempo\"), Nueva " +
      "Costanera 3445, Vitacura (Local 13) — martes a viernes 11-19hrs, " +
      "también sábados. 12.582 seguidores, cadencia altísima (posts cada " +
      "1-3 días). Highlights con nombres reales de artistas/muestras (H " +
      "Mardones, Magdalena Rojas, \"Ser todo eso\", Minerasophia, " +
      "\"Senderos\") — densidad de contenido real de exposición alta. " +
      "Algo de ruido esperado (curso presencial visto en un post). No se " +
      "cruza con ninguna fuente ya tracked. Local fijo confirmado.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Vitacura", placeName: "Collectio" },
  },
  {
    username: "galerianemesioantunez",
    note:
      "Evaluada 2026-08-24. Galería Nemesio Antúnez, galería de la UMCE " +
      "(Universidad Metropolitana de Ciencias de la Educación), Av. José " +
      "Pedro Alessandri 774, Ñuñoa — funcionando desde 1990, martes a " +
      "viernes 10:00-18:00hrs. 1536 seguidores, cadencia más espaciada " +
      "(posts propios cada ~3-4 semanas), pero highlights con nombres de " +
      "muestras reales (De trazos, Diálogos, Obsolescencia, Creativas, " +
      "Cortafuegos) confirman actividad expositiva genuina. No se cruza " +
      "con ninguna fuente ya tracked. Local fijo confirmado.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Ñuñoa", placeName: "Galería Nemesio Antúnez" },
  },
  {
    username: "gallerypluscl",
    note:
      "Evaluada 2026-08-24. Gallery +, galería de arte contemporáneo — " +
      "chica y nueva (942 seguidores, bio menciona \"2026\"), sin " +
      "dirección propia en la bio, pero Daniel confirmó Monjitas 397, " +
      "Santiago directamente. Posts con buena frecuencia (~cada 1-2 " +
      "semanas desde junio 2026). No se cruza con ninguna fuente ya " +
      "tracked.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Santiago", placeName: "Gallery +" },
  },
  // "museo.arteallimite" REMOVIDA 2026-09-16: agregada 2026-08-24 cuando
  // arteallimite.com "no tracked como fuente web" (nota original) — ya
  // no es cierto, arteallimite.com/museo/ se agregó ese día
  // (known-sources.ts) y su propia bio de Instagram ahora apunta
  // directo a ese dominio. No volver a agregar salvo que la web deje de
  // estar disponible — ver [[project_arteallimite_bright_source_2026_09_16]].
  {
    username: "museopalaciovergara",
    note:
      "Evaluada 2026-08-24. Museo Palacio Vergara, dentro del Parque " +
      "Quinta Vergara, Viña del Mar (Errázuriz 563/596) — martes a " +
      "domingo 10:00-17:30hrs, entrada liberada. 33.164 seguidores, muy " +
      "activa (posts cada 2-4 días). Highlights con categorías reales de " +
      "museo (Exposiciones, Obras, Montajes, Esculturas, Restauración), " +
      "mezclado con algo de contenido de talleres/actividades infantiles " +
      "— ruido esperado normal. Local fijo confirmado.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Viña del Mar", placeName: "Museo Palacio Vergara" },
  },
  // "bnchile" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 30 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Santiago ampliamente cubierto; sus
  // exposiciones ya llegan por museoschile.gob.cl. Posts descargados = costo
  // fijo de Apify + Haiku sin retorno. No volver a agregar sin evidencia real
  // de exposiciones que otras fuentes no capten.
  {
    username: "bellasartesvina",
    note:
      "Evaluada 2026-08-24. Escuela de Bellas Artes de Viña del Mar " +
      "(Municipalidad de Viña del Mar), ubicada dentro del Museo Palacio " +
      "Vergara (mismo edificio que @museopalaciovergara, ya fuente propia) " +
      "— 13.700 seguidores. Comparación directa de grillas: contenido " +
      "distinto al del museo (exposición de fotografía en blanco y negro " +
      "propia de la escuela, \"Día Mundial de la Fotografía\"), programa " +
      "expositivo propio y separado del museo pese a compartir edificio — " +
      "no redundante. fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Viña del Mar", placeName: "Museo Palacio Vergara" },
  },
  {
    username: "galeriaemergentelab",
    note:
      "Evaluada 2026-08-24. Galería Emergente Lab — 793 seguidores, sin " +
      "bio, dirección ni sitio web confirmables (búsqueda web tampoco " +
      "encontró la dirección). Grilla con contenido real de exposición: " +
      "inauguración con visitantes junto a un retrato al carboncillo de " +
      "gran formato, reunión de público en la sala. Sin fixedLocation: no " +
      "se pudo confirmar un local fijo — Haiku infiere por post, igual " +
      "que @ilposto.cl.",
    addedAt: "2026-08-24",
  },
  {
    username: "galerianac",
    note:
      "Evaluada 2026-08-24. Galería NAC (Andreu Jander Sagredo), Av. " +
      "Américo Vespucio Norte 2878, Vitacura — fundada 2015, real y " +
      "establecida, 29.300 seguidores, horario propio (L-V 10:30-19:00, " +
      "S 11:30-14:00), sitio web propio (galerianac.cl). Confirmada en " +
      "AGAC y ARTEinformado con exposiciones recientes reales " +
      "(\"Triángulo de agua\", \"Materia\", nov 2025). Highlights " +
      "(Exposiciones, Eventos, Artistas, Ferias) confirman programa " +
      "expositivo recurrente. fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Vitacura", placeName: "Galería NAC" },
  },
  {
    username: "rojo_galeria",
    note:
      "Evaluada 2026-08-24. Rojo Galería, edificio patrimonial de 1887, " +
      "Cerro Alegre, Valparaíso — fundada 2012, real, 11.900 seguidores, " +
      "horario propio (L-S 10-18, D 10-17:30), sitio web propio " +
      "(rojogaleria.com). Grilla con contenido real de exposición " +
      "(muestra colectiva con público, obras en pared). Algunos " +
      "highlights comerciales (\"Descuentos\", \"Envíos/shipping\") — " +
      "ruido esperado, no descalifica. fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Valparaíso", placeName: "Rojo Galería" },
  },
  {
    username: "saladeartemercado",
    note:
      "Evaluada 2026-08-24. Sala de Arte Mercado, Municipalidad de " +
      "Chillán — espacio expositivo dedicado en el segundo piso del " +
      "Mercado Municipal de Chillán (Maipón 773), inaugurada 2019. 3.795 " +
      "seguidores. Highlights con nombres de artistas individuales " +
      "(Oscar Meneses, Mecha, Marisol) confirman programa expositivo " +
      "real y recurrente, más un póster de evento real próximo " +
      "(\"IN-SITU\", 5-6 de septiembre). Buena diversidad geográfica " +
      "(Ñuble, región poco cubierta). fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Chillán", placeName: "Sala de Arte Mercado" },
  },
  {
    username: "museoartesdecorativas",
    note:
      "Evaluada 2026-08-24. Museo de Artes Decorativas (MAD), Avda. " +
      "Recoleta 683 — museo público real (artdec.gob.cl), 26.500 " +
      "seguidores, horario propio (M-V 10-17, S 10-14). Highlight " +
      "\"Exposiciones\" explícito y póster real de exhibición visible en " +
      "grilla (\"Cristurno de tierra\"). Ruido esperado normal (talleres, " +
      "huerta, mediación). fixedLocation corregido 2026-08-25 (auditoría " +
      "de curación): la dirección real está en la comuna Recoleta, no " +
      "Santiago (error original al agregar la fuente) — confirmado que " +
      "esta comuna existe en la tabla `regions`.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Recoleta", placeName: "Museo de Artes Decorativas" },
  },
  {
    username: "laescalagaleria",
    note:
      "Evaluada 2026-08-24. La Escala Galería, Cochrane 553, Barrio " +
      "Puerto, Valparaíso — real, confirmada por visita de la Ministra " +
      "de las Culturas (anuncio del Pase Cultural). 12.600 seguidores, " +
      "horario propio (L-S 11-18), sitio web propio (laescala.cl). " +
      "Highlight \"Exposiciones\" explícito y póster real de exhibición " +
      "visible en grilla (\"NEW EXPO\", 26 de agosto). Algo de framing " +
      "comercial (venta de obras, envíos) — ruido esperado, no " +
      "descalifica. fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Valparaíso", placeName: "La Escala Galería" },
  },
  {
    username: "komespaciocreacion",
    note:
      "Evaluada 2026-08-24. Espacio KOM, Manuel Montt 966 dpto 302, " +
      "Temuco — \"Creación y cultura contemporánea\", real, 5.870 " +
      "seguidores. Contenido orientado a apertura de proceso de " +
      "residencias, formación y conversatorios más que anuncios limpios " +
      "de exposición — mismo perfil que @liquenlab_magallanes, donde " +
      "\"Apertura de Proceso\" se aceptó como en alcance. Ruido esperado " +
      "de talleres/charlas. fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Temuco", placeName: "Espacio KOM" },
  },
  {
    username: "galeria.artespacio",
    note:
      "Evaluada 2026-08-24. Galería Artespacio, Alonso de Córdova 2600, " +
      "Vitacura — fundada 1995, real y establecida (\"30 años\"), 38.400 " +
      "seguidores, horario propio (L-V 10-19, S 11-14), sitio web propio " +
      "(artespacio.cl). Ya mencionada indirectamente en la nota de " +
      "@agac.cl como galería miembro sin tracking propio; se agrega " +
      "directamente. Contenido real reciente: XI Concurso Artespacio " +
      "Joven 2026, participación en feria Ch.ACO, obra abstracta/" +
      "geométrica visible en grilla. fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Vitacura", placeName: "Galería Artespacio" },
  },
  {
    username: "antennaorg",
    note:
      "Evaluada 2026-08-24. Fundación Antenna, fundación sin fines de " +
      "lucro real (11 años), 36.400 seguidores, antenna.cl — promueve " +
      "artes visuales vía programas de socios y visitas guiadas. No es " +
      "un venue fijo: sus muestras se montan en distintos espacios " +
      "(ej. \"SEÑAL\" en Galería CIMA, otra galería). Credibilidad real " +
      "(alianza con BTG Pactual, cobertura de prensa real). Sin " +
      "fixedLocation — Haiku infiere por post, igual que @ilposto.cl.",
    addedAt: "2026-08-24",
  },
  {
    username: "desarmientogaleria",
    note:
      "Evaluada 2026-08-24. De Sarmiento Galería, Darío Urzúa 2130, " +
      "Providencia — galería de arte contemporáneo, director Nicolás de " +
      "Sarmiento, cuenta verificada. 1.841 seguidores. Múltiples " +
      "highlights, cada uno con nombre de exposición real (Amén " +
      "Madonna, Cuerpos Velados, Entreacto 02, Armadura Sensible, Cielo " +
      "Glitter) — programa expositivo real y activo, más participación " +
      "confirmada en la feria Art Stgo 2026. fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Providencia", placeName: "De Sarmiento Galería" },
  },
  {
    username: "museoprecolombino",
    note:
      "Evaluada 2026-08-24. Museo Chileno de Arte Precolombino, Bandera " +
      "361, Santiago (Palacio de la Real Aduana) — museo real y " +
      "prestigioso, 144.000 seguidores, horario propio (M-D 10-18). " +
      "Highlight \"CARTELERA\" confirma programación de exposiciones " +
      "temporales real, junto con contenido educativo/talleres (ruido " +
      "esperado). Confirmado por Daniel: colección precolombina " +
      "(cerámica, textil, orfebrería) cuenta como arte visual en " +
      "alcance. fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Santiago", placeName: "Museo Chileno de Arte Precolombino" },
  },
  {
    username: "saladeobra",
    note:
      "Evaluada 2026-08-24. Sala de Obra, Tucapel 482, Local 94, " +
      "Concepción — sala de exposiciones del Colegio de Arquitectos " +
      "Concepción (@coarqconce). 3.219 seguidores, horario propio " +
      "(L-V 14:30-19:00). Cartelera mensual muy limpia (highlights " +
      "Marzo a Agosto), primer post de grilla \"CARTELERA Sala de Obra " +
      "Agosto\" con artista nombrado. Buena diversidad geográfica " +
      "(Concepción/Biobío, no cubierta hasta ahora). fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Concepción", placeName: "Sala de Obra" },
  },
  {
    username: "arrayan_espacio",
    note:
      "Evaluada 2026-08-24. Arrayán Espacio, Barrio Brasil, Santiago — " +
      "\"Lugar dedicado a la fotografía y las artes visuales\", un " +
      "espacio de @cafe.arrayan. 1.341 seguidores. Highlight " +
      "\"Exposiciones\" explícito, póster real de exhibición con " +
      "artistas nombrados (Neis Alarcón, Loin y Cecilia, Felipe " +
      "Elgueta, Matías López). Anexo a un café, pero programa " +
      "expositivo dedicado y real. fixedLocation.",
    addedAt: "2026-08-24",
    fixedLocation: { location: "Santiago", placeName: "Arrayán Espacio" },
  },
  {
    username: "mapamuseo",
    note:
      "Evaluada 2026-08-25. Museo de Arte Popular Americano (MAPA), " +
      "Universidad de Chile (Facultad de Artes) — real y establecido " +
      "desde 2010, entrada gratuita, 28.500 seguidores. Su sede propia " +
      "(según uchile.cl) está en GAM, Santiago, pero un post real " +
      "confirmado (\"Prácticas de Encuentro\", 27 de agosto) ubica la " +
      "inauguración en OTRA sede universitaria — MAPA Plataforma " +
      "Cultural Universidad de Chile, Av. Grecia 3401, Ñuñoa — mismo " +
      "patrón que arte_uah/ilposto.cl: promueve actividades en sedes de " +
      "terceros, no un solo local propio. Sin fixedLocation deliberado — " +
      "Haiku infiere ubicación por post.",
    addedAt: "2026-08-25",
  },
  {
    username: "tallerlautaro",
    note:
      "Evaluada 2026-08-25. Taller Lautaro, Lautaro 737, Providencia — " +
      "estudio de serigrafía/grabado/fotografía análoga y espacio de " +
      "exposición. 3.722 seguidores. Póster real de exhibición muy " +
      "limpio visible en grilla: \"El incesante rumiar de una paloma\" " +
      "(Agustín Cuevas / Javier Leiva), inauguración jueves 3 de " +
      "septiembre 19:00 hrs, hasta el 13 de septiembre 2026, dirección " +
      "completa incluida. Ruido esperado de talleres/clases (bio " +
      "menciona \"Clases-Tutorías\"). fixedLocation.",
    addedAt: "2026-08-25",
    fixedLocation: { location: "Providencia", placeName: "Taller Lautaro" },
  },
  {
    username: "laratonera_ed",
    note:
      "Evaluada 2026-08-25. La Ratonera Ediciones, editorial " +
      "independiente de fotolibros/fanzines, Región del Biobío. 1.842 " +
      "seguidores. Contenido real de exposición visible en grilla " +
      "(\"MAL DE OJO — Exposición de autores...\", vinculado a FEFCO, " +
      "festival de fotolibros), mezclado con open calls/workshops " +
      "(\"Últimos días para postular\") fuera de alcance. Perfil de " +
      "festival/editorial itinerante, no un local fijo — sin " +
      "fixedLocation, mismo patrón que @ilposto.cl.",
    addedAt: "2026-08-25",
  },
  {
    username: "ko_panqui",
    note:
      "Evaluada 2026-08-25. Espacio Arte Ko-Panqui, Camino a Panqui Km " +
      "5.6, Curarrehue, Región de la Araucanía — centro de residencias " +
      "artísticas y exposiciones multidisciplinarias, real y " +
      "establecido (celebrando 10 años en 2026, cubierto varias veces " +
      "por el Ministerio de las Culturas). 8.167 seguidores, sitio web " +
      "propio (espacioartekopanqui.cl). Conexión con artistas reales " +
      "(Clarita Yañez, hija de Juan Emar; residencia dirigida por Luis " +
      "Poirot). Ruido esperado (conciertos, talleres, travesías). Buena " +
      "diversidad geográfica. fixedLocation.",
    addedAt: "2026-08-25",
    fixedLocation: { location: "Curarrehue", placeName: "Espacio Arte Ko-Panqui" },
  },
  {
    username: "galeria.biophiliaceramicas",
    note:
      "Evaluada 2026-08-25. Galería Biophilia, especializada en cerámica " +
      "contemporánea, dentro de GAM (Centro Gabriela Mistral, Alameda " +
      "227, Santiago). 8.608 seguidores. Highlight \"Inauguraciónes\" " +
      "explícito, participación confirmada en una exposición en Berlín " +
      "(fuera de Chile, no relevante para curación pero confirma galería " +
      "real). Ruido esperado de clases. fixedLocation.",
    addedAt: "2026-08-25",
    fixedLocation: { location: "Santiago", placeName: "Galería Biophilia" },
  },
  {
    username: "lacaracola_galeria",
    note:
      "Evaluada 2026-08-25. Galeria La Caracola, Copiapó 119, Puerto " +
      "Montt — Pedagogía en Artes Visuales, Universidad de Los Lagos. " +
      "1.932 seguidores. Highlights con cadencia mensual real (\"expos " +
      "mayo\", \"Expos Agosto\") y múltiples muestras nombradas " +
      "(SECUENCIAS TEMPO, PIECES OF PUERTO, Floración Ósea) — programa " +
      "expositivo real y activo. Buena diversidad geográfica (Puerto " +
      "Montt/Los Lagos). fixedLocation.",
    addedAt: "2026-08-25",
    fixedLocation: { location: "Puerto Montt", placeName: "Galeria La Caracola" },
  },
  {
    username: "salagabrielasabatini",
    note:
      "Evaluada 2026-08-25. Sala Gabriela Sabatini — galería real y " +
      "activa (2.230 seguidores, 157 posts). Highlights con múltiples " +
      "títulos de exposición reales y variados (MOBYDICK, Piso " +
      "Flotante, La Cuarta Pata) y grilla con fotos genuinas de obra/" +
      "exhibición. Sin dirección confirmable (bio vacía, sin resultados " +
      "en búsqueda web). Sin fixedLocation — Haiku infiere por post, " +
      "igual que @ilposto.cl.",
    addedAt: "2026-08-25",
  },
  // "espaciolacochera" REMOVIDA 2026-09-16: reemplazada por
  // espaciolacochera.cl (known-sources.ts) — la nota original (2026-08-25)
  // ya señalaba que el sitio propio existía ("sitio web propio"), pero
  // se agregó por Instagram igual sin evaluar la web en profundidad en
  // su momento. 2026-09-16 se confirmó que la web ordena las
  // exposiciones de más reciente a más antigua (fallback whole-page-
  // flatten seguro). No volver a agregar salvo que la web deje de estar
  // disponible — ver [[project_arteallimite_bright_source_2026_09_16]].
  {
    username: "biav_valpo",
    note:
      "Evaluada 2026-08-26. Bienal Internacional de Artes de Valparaíso " +
      "(BIAV), cuenta oficial real — 4.729 seguidores. Encontrada tras " +
      "una auditoría real: su contenido solo aparecía etiquetado en la " +
      "grilla de @museobaburizza (una de sus sedes), nunca capturado " +
      "directamente porque el fetch por username solo trae posts con " +
      "ownerUsername exacto. Póster real confirmado (\"XIII Bienal " +
      "Internacional de Artes de Valparaíso\"); una convocatoria de " +
      "postulación de esta misma XIII edición ya había sido rechazada " +
      "correctamente antes (fuera de alcance por tipo). Itinerante — " +
      "múltiples sedes (Baburizza, Instituto de Arte PUCV, otras) — sin " +
      "fixedLocation, Haiku infiere por post.",
    addedAt: "2026-08-26",
  },
  {
    username: "espacio_218",
    note:
      "Evaluada 2026-08-26. Espacio 218, Compañía de Jesús 960, depto " +
      "218, Portal Fernández Concha, Santiago Centro — real y " +
      "establecido desde 2022 (cubierto por Artishock), 19.800 " +
      "seguidores. Participa como galería expositora en ferias " +
      "internacionales reales (arteBA, ARCOLisboa) — confirma calidad, " +
      "no indica que sea extranjero. fixedLocation.",
    addedAt: "2026-08-26",
    fixedLocation: { location: "Santiago", placeName: "Espacio 218" },
  },
  {
    username: "linia_gallery",
    note:
      "Evaluada 2026-08-26. LINIA Galería, Huérfanos 3044, Santiago — " +
      "espacio híbrido \"galería, café & boutique\". 1.112 seguidores. " +
      "Contenido real de exposición visible en grilla (obra en pared, " +
      "póster de exposición \"Escapismo\"). Comercial-leaning dado el " +
      "café/boutique, pero programa expositivo confirmado. " +
      "fixedLocation.",
    addedAt: "2026-08-26",
    fixedLocation: { location: "Santiago", placeName: "LINIA Galería", address: "Huérfanos 3044, Santiago" },
  },
  {
    username: "mavichile",
    note:
      "MAVI UC (Museo de Artes Visuales, Universidad Católica), Santiago " +
      "— museo real y prominente, 71,4 mil seguidores. Encontrada " +
      "navegando el feed real de @caldearte.oficial: un post de un " +
      "artista (felipe_lobos) mencionaba \"Registro en MAVI UC. Mención " +
      "honrosa en Premio Arte Joven 2026\" — llevó a confirmar que MAVI " +
      "UC no estaba cubierto. No confundir con @museomavi (\"Museo en " +
      "Artes Virtuales\", espacio distinto de realidad virtual, 632 " +
      "seguidores) — nombre similar, institución diferente.",
    addedAt: "2026-08-26",
    fixedLocation: { location: "Santiago", placeName: "MAVI UC" },
  },
  // "artequinvina" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 24 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Viña del Mar ya cubierta por 6 fuentes que sí
  // rinden. Posts descargados = costo fijo de Apify + Haiku sin retorno. No
  // volver a agregar sin evidencia real de exposiciones que otras fuentes no
  // capten.
  {
    username: "huechurabacultura",
    note:
      "Departamento de Cultura Huechuraba, cuenta municipal, 11,2 mil " +
      "seguidores. Encontrada navegando el feed real de " +
      "@caldearte.oficial: post real de la exposición \"Transmisión " +
      "Análoga\" (artistas Ricardo Pizarro y Billy Noise). Contenido " +
      "mixto (talleres, eventos comunitarios, cultura) — mismo patrón " +
      "que otras cuentas municipales ya agregadas; Haiku filtra lo que " +
      "no es exposición visual real. Bio (\"que el arte... llegue a cada " +
      "rincón de Huechuraba\") no confirma un venue único — sin " +
      "fixedLocation, Haiku infiere por post.",
    addedAt: "2026-08-27",
  },
  {
    username: "galeriatallerespacioa",
    note:
      "Espacio A, galería-taller de arte real, Francisco Bulnes Correa " +
      "1406, Las Condes (San Carlos de Apoquindo) — espacioa.cl, 10 años " +
      "activa, 1.464 seguidores. Encontrada navegando el feed real de " +
      "@caldearte.oficial: un escultor agradeció haber expuesto ahí por " +
      "primera vez. Highlight propio \"Exposiciones\" confirma programa " +
      "expositivo real (además de clases/talleres, que Haiku filtra). " +
      "fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Las Condes", placeName: "Espacio A" },
  },
  // "museoaraucania" REMOVIDA 2026-09-16: revisada como parte del
  // repaso web-vs-IG (su web, museoregionalaraucania.cl, es parte de la
  // Red Nacional de Museos ya cubierta por museoschile.gob.cl, y su
  // propia cartelera está vacía). Al revisar el contenido real de la
  // cuenta, los ~12 posts más recientes son charlas abiertas, talleres
  // y contenido etnográfico/patrimonial mapuche — ninguna exposición
  // de arte visual real, confirmando (no contradiciendo) el "contenido
  // mixto" ya anotado en 2026-08-27, pero sin nada aprovechable en la
  // muestra actual. No volver a agregar sin revisar contenido real de
  // nuevo — ver [[project_arteallimite_bright_source_2026_09_16]].
  {
    username: "casadelaculturalimache",
    note:
      "Casa de la Cultura y Escuela Municipal de Bellas Artes de " +
      "Limache — 2.560 seguidores. Encontrada navegando el feed real de " +
      "@caldearte.oficial: post real \"Mes de las Artes Visuales\" " +
      "(exposición + concurso). Cuenta municipal, contenido mixto " +
      "(también \"Mes de la Danza\") — Haiku filtra lo que no sea " +
      "artes visuales. fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Limache", placeName: "Casa de la Cultura de Limache" },
  },
  {
    username: "ccgabrielamistral",
    note:
      "Centro Cultural Gabriela Mistral de Villa Alemana — 19,2 mil " +
      "seguidores. Encontrada navegando el feed real de " +
      "@caldearte.oficial: post real de la exposición \"Solostalgia\" " +
      "(Daniela Lara Espinoza), dirección y fechas confirmadas (Santiago " +
      "674, Villa Alemana). Highlight propio \"Expos\" confirma programa " +
      "expositivo real; contenido mixto (patrimonio, cine, literatura, " +
      "teatro) — Haiku filtra lo que no corresponda. fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Villa Alemana", placeName: "Centro Cultural Gabriela Mistral" },
  },
  {
    username: "bienalartesmediales",
    note:
      "Bienal Artes Mediales de Santiago — proyecto de la Corporación " +
      "Chilena de Video, 30 años de trayectoria, 17,6 mil seguidores, " +
      "cuenta verificada. Bienal real y prominente de artes " +
      "mediales/nuevos medios. Encontrada buscando \"galería arte " +
      "Santiago\" en Instagram. Itinerante — múltiples sedes por " +
      "edición, sin fixedLocation.",
    addedAt: "2026-08-27",
  },
  {
    username: "safa_stgo",
    note:
      "SAFA - Santiago Festival de las Artes, \"la primera semana del " +
      "arte en Santiago\" (6-11 octubre 2026) — 1.883 seguidores, real " +
      "y próximo. Encontrada buscando \"galería arte Santiago\" en " +
      "Instagram. Festival/semana con múltiples sedes — sin " +
      "fixedLocation.",
    addedAt: "2026-08-27",
  },
  {
    username: "vac.valparaiso",
    note:
      "VAC — Red de Galerías de Arte Contemporáneo en Valparaíso, 2.313 " +
      "seguidores. Agrupa galerías reales (Worm, El Farol, Parque " +
      "Cultural, Sala Galia, Bahía Utópica). Encontrada buscando " +
      "\"galería arte Valparaíso\" en Instagram. Red itinerante — sin " +
      "fixedLocation.",
    addedAt: "2026-08-27",
  },
  {
    username: "estampa_valparaiso",
    note:
      "Estampa Valparaíso — colectivo de grabadores de la región de " +
      "Valparaíso (creado 2019), académicos y talleristas, 3.047 " +
      "seguidores, con exposiciones reales confirmadas (ej. MUG). " +
      "Encontrada buscando \"galería arte Valparaíso\" en Instagram. " +
      "Colectivo itinerante — sin fixedLocation.",
    addedAt: "2026-08-27",
  },
  {
    username: "valparaisoprofundo",
    note:
      "Valparaíso Profundo — centro cultural real (teatro, biblioteca, " +
      "galería, cafetería) en los Ex Baños del Almendro, 22,6 mil " +
      "seguidores, incluye \"Feria M.A\" de arte. Encontrada buscando " +
      "\"galería arte Valparaíso\" en Instagram. fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Valparaíso", placeName: "Valparaíso Profundo (Ex Baños del Almendro)" },
  },
  {
    username: "bienalconcepcion",
    note:
      "Bienal Concepción Arte & Ciencia — bienal real, itinerante " +
      "(itinerancia confirmada en la Pinacoteca), 2.490 seguidores. " +
      "Encontrada buscando \"galería arte Concepción\" en Instagram. " +
      "Sin fixedLocation (itinerante).",
    addedAt: "2026-08-27",
  },
  {
    username: "concepcioncultural",
    note:
      "Concepción Cultural — Dirección de Cultura de la Municipalidad " +
      "de Concepción, 53,4 mil seguidores. Cuenta municipal, contenido " +
      "mixto — Haiku filtra lo que no sea artes visuales. Encontrada " +
      "buscando \"galería arte Concepción\" en Instagram. Sin " +
      "fixedLocation (múltiples sedes municipales: CAC, OCCC, BBJ, C3).",
    addedAt: "2026-08-27",
  },
  {
    username: "baj_antofagasta",
    note:
      "Balmaceda Arte Joven Antofagasta, Arturo Prat #712, 4to piso — " +
      "6.290 seguidores, highlight propio \"Galería\". Encontrada " +
      "buscando \"galería arte Antofagasta\" en Instagram. " +
      "fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Antofagasta", placeName: "Balmaceda Arte Joven Antofagasta" },
  },
  {
    username: "salaexposicionesuct",
    note:
      "Sala Exposiciones UC Temuco, Universidad Católica de Temuco — " +
      "espacio expositivo dedicado real, 1.352 seguidores, horario " +
      "propio (10 a 18 h). Encontrada buscando \"galería arte Temuco\" " +
      "en Instagram. fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Temuco", placeName: "Sala Exposiciones UC Temuco" },
  },
  {
    username: "galeria.basgmarine",
    note:
      "Galería de Arte Náutico, Angelmó 1878, Puerto Montt — 1.258 " +
      "seguidores, \"Exhibiciones rotativas\", highlight propio " +
      "\"Inauguraciones\". Encontrada buscando \"galería arte Puerto " +
      "Montt\" en Instagram. fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Puerto Montt", placeName: "Galería de Arte Náutico" },
  },
  {
    username: "casadelaculturarancagua",
    note:
      "Casa de la Cultura Rancagua — 21,5 mil seguidores, highlight " +
      "propio \"EXPOSICIONES\" (además de talleres). Encontrada " +
      "buscando \"galería arte Rancagua\" en Instagram. fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Rancagua", placeName: "Casa de la Cultura Rancagua" },
  },
  {
    username: "casaculturaiquique",
    note:
      "Casa Municipal de la Cultura de Iquique — 7.064 seguidores, " +
      "\"espacio para la creación, el encuentro y la divulgación de la " +
      "cultura y las artes\", en el casco histórico. Encontrada " +
      "buscando \"galería arte Iquique\" en Instagram. fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Iquique", placeName: "Casa Municipal de la Cultura de Iquique" },
  },
  // "culturacopiapo.cl" REMOVIDA 2026-09-28 (decisión de Daniel, poda de
  // cuentas municipales/institucionales de bajo rendimiento): 15 candidatos
  // curados entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; su única aprobación fue una muestra documental
  // quitada a mano. Copiapó ya cubierta por cajacrisol_arte, ccserhumano y
  // museoregionaldeatacama. Posts descargados = costo fijo de Apify + Haiku
  // sin retorno. No volver a agregar sin evidencia real de exposiciones que
  // otras fuentes no capten.
  {
    username: "museograficachillan",
    note:
      "Museo de la Gráfica de Chillán — \"museo internacional de la " +
      "gráfica\", institución de la Dirección de Cultura, Artes y " +
      "Patrimonio, 5.517 seguidores, sitio propio " +
      "(museodelagrafica.cl). Museo dedicado a artes visuales. " +
      "Encontrada buscando \"galería arte Chillán\" en Instagram. " +
      "fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Chillán", placeName: "Museo de la Gráfica de Chillán" },
  },
  {
    username: "museoohigginianotalca",
    note:
      "Museo O'Higginiano y de Bellas Artes de Talca — 11,3 mil " +
      "seguidores, horario propio. Parte de la Red Nacional de Museos " +
      "(museoschile.gob.cl, ya cubierta vía sitio web) pero su cuenta " +
      "de Instagram aporta contenido propio adicional — mismo patrón " +
      "que museoaraucania. Encontrada buscando \"galería arte Talca\" " +
      "en Instagram. fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Talca", placeName: "Museo O'Higginiano y de Bellas Artes de Talca" },
  },
  // "culturacoyhaique" REMOVIDA 2026-09-28 (decisión de Daniel, poda de
  // cuentas municipales/institucionales de bajo rendimiento): 41 candidatos
  // curados entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Coihaique queda sin fuente. Posts descargados
  // = costo fijo de Apify + Haiku sin retorno. No volver a agregar sin
  // evidencia real de exposiciones que otras fuentes no capten.
  // "culturalcurico" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 23 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Curicó queda sin fuente. Posts descargados =
  // costo fijo de Apify + Haiku sin retorno. No volver a agregar sin evidencia
  // real de exposiciones que otras fuentes no capten.
  {
    username: "bellasartesquillota",
    note:
      "Academia Municipal de Bellas Artes de Quillota — 47 años de " +
      "formación artística, 2.310 seguidores. Encontrada buscando " +
      "\"galería arte Quillota\" en Instagram. Sin fixedLocation.",
    addedAt: "2026-08-27",
  },
  {
    username: "centroculturalquillota",
    note:
      "Centro Cultural Leopoldo Silva Reynoard — Dirección de Cultura " +
      "de la Municipalidad de Quillota, 21,1 mil seguidores. " +
      "Encontrada buscando \"galería arte Quillota\" en Instagram. " +
      "fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Quillota", placeName: "Centro Cultural Leopoldo Silva Reynoard" },
  },
  {
    username: "centroculturalvillarricaliquen",
    note:
      "Liquen, Centro Cultural Municipal de Villarrica — 25,5 mil " +
      "seguidores, bio explícita \"Exposiciones 🖼️\" (además de " +
      "conciertos, danza, teatro, talleres, cine — Haiku filtra lo " +
      "que no sea artes visuales), highlight propio \"Expo Thiare\". " +
      "Encontrada buscando \"galería arte Villarrica\" en Instagram. " +
      "fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Villarrica", placeName: "Liquen, Centro Cultural Municipal de Villarrica" },
  },
  {
    username: "mac_valdivia",
    note:
      "MAC Valdivia — Museo de Arte Contemporáneo, Universidad Austral " +
      "de Chile — 3.951 seguidores, highlight propio \"Exposiciones\". " +
      "Encontrada buscando \"galería arte Valdivia\" en Instagram. " +
      "fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Valdivia", placeName: "MAC Valdivia (Museo de Arte Contemporáneo)" },
  },
  {
    username: "casadelaculturapuertovaras",
    note:
      "Casa de la Cultura Puerto Varas — Municipalidad de Puerto " +
      "Varas, 11,3 mil seguidores, bio \"Cultura, Arte y Patrimonio\". " +
      "Encontrada buscando \"cultura Puerto Varas\" en Instagram. " +
      "fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Puerto Varas", placeName: "Casa de la Cultura Puerto Varas" },
  },
  // "culturaancud" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 30 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; su única aprobación (maquetas navales) fue
  // quitada a mano. Ancud ya cubierta por museodeancud.gob.cl. Posts
  // descargados = costo fijo de Apify + Haiku sin retorno. No volver a agregar
  // sin evidencia real de exposiciones que otras fuentes no capten.
  // "culturamunisanfelipe" REMOVIDA 2026-09-28 (decisión de Daniel, poda de
  // cuentas municipales/institucionales de bajo rendimiento): 17 candidatos
  // curados entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; San Felipe conserva centro_almendral y
  // artparadisegaleria. Posts descargados = costo fijo de Apify + Haiku sin
  // retorno. No volver a agregar sin evidencia real de exposiciones que otras
  // fuentes no capten.
  {
    username: "culturasanbernardo",
    note:
      "Cultura y Turismo San Bernardo — cuenta municipal, 17,6 mil " +
      "seguidores, bio \"guiados, eventos, exposiciones y talleres\". " +
      "Encontrada buscando \"cultura San Bernardo\" en Instagram. Sin " +
      "fixedLocation.",
    addedAt: "2026-08-27",
  },
  {
    username: "cultura_puentealto",
    note:
      "Corporación Municipal de Cultura de Puente Alto — 76,4 mil " +
      "seguidores, cuenta oficial de una de las comunas más pobladas " +
      "de Chile. Encontrada buscando \"cultura Puente Alto\" en " +
      "Instagram. Contenido mixto — Haiku filtra lo que no sea artes " +
      "visuales. Sin fixedLocation.",
    addedAt: "2026-08-27",
  },
  // "maipu_cultura" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 21 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Maipú queda sin fuente. Posts descargados =
  // costo fijo de Apify + Haiku sin retorno. No volver a agregar sin evidencia
  // real de exposiciones que otras fuentes no capten.
  // "culturanunoa" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 37 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Ñuñoa ya cubierta por 5 fuentes que sí rinden
  // (galeria1712, mapamuseo, galerianemesioantunez, casastudioart.n32,
  // uchile.cl). Posts descargados = costo fijo de Apify + Haiku sin retorno.
  // No volver a agregar sin evidencia real de exposiciones que otras fuentes
  // no capten.
  // "chimkowecentro" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 13 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Peñalolén queda sin fuente. Posts descargados
  // = costo fijo de Apify + Haiku sin retorno. No volver a agregar sin
  // evidencia real de exposiciones que otras fuentes no capten.
  {
    username: "culturalestacioncentral",
    note:
      "Corporación Cultural Estación Central — 17 mil seguidores, " +
      "Nicasio Retamales 95, bio \"promoviendo y difundiendo las " +
      "culturas, las artes y los patrimonios\". Encontrada buscando " +
      "\"cultura Estación Central\" en Instagram. fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Estación Central", placeName: "Corporación Cultural Estación Central" },
  },
  {
    username: "vitacuracultura",
    note:
      "Corporación Cultural Vitacura — desde 1996, 65,6 mil " +
      "seguidores, highlight propio \"Artes visuales\". Encontrada " +
      "buscando \"galería arte contemporáneo Vitacura\" en Instagram. " +
      "Sin fixedLocation (múltiples sedes, incluye @lomattacultural).",
    addedAt: "2026-08-27",
  },
  {
    username: "lomattacultural",
    note:
      "Lo Matta Cultural — espacio cultural real, Monumento Nacional, " +
      "59,5 mil seguidores, highlight propio \"Artes visuales\". " +
      "Vinculado a Corporación Cultural Vitacura. Encontrada buscando " +
      "\"galería arte contemporáneo Vitacura\" en Instagram. " +
      "fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Vitacura", placeName: "Lo Matta Cultural" },
  },
  // "corporacionculturallb" REMOVIDA 2026-09-28 (decisión de Daniel, poda de
  // cuentas municipales/institucionales de bajo rendimiento): 20 candidatos
  // curados entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Lo Barnechea queda sin fuente. Posts
  // descargados = costo fijo de Apify + Haiku sin retorno. No volver a agregar
  // sin evidencia real de exposiciones que otras fuentes no capten.
  // "centrocultural_losandes" REMOVIDA 2026-09-28 (decisión de Daniel, poda de
  // cuentas municipales/institucionales de bajo rendimiento): 20 candidatos
  // curados entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Los Andes queda sin fuente. Posts descargados
  // = costo fijo de Apify + Haiku sin retorno. No volver a agregar sin
  // evidencia real de exposiciones que otras fuentes no capten.
  {
    username: "lacasona.centrodeartes",
    note:
      "La Casona Cultural de Viña del Mar — \"Centro de Artes " +
      "Visuales independiente\", Errázuriz 626, Viña del Mar. 5.486 " +
      "seguidores. Encontrada vía un post real de estampa_valparaiso " +
      "(exposición individual de la grabadora @ineacerebi, curatoría " +
      "@anto_auda_grabadora, 26-27 agosto 2026). fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Viña del Mar", placeName: "La Casona Cultural de Viña del Mar" },
  },
  // "calamacultural" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 45 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Corporación de Cultura y Turismo: rechazos
  // dominados por fiestas patrias y promoción turística. Calama queda sin
  // fuente. Posts descargados = costo fijo de Apify + Haiku sin retorno. No
  // volver a agregar sin evidencia real de exposiciones que otras fuentes no
  // capten.
  {
    username: "centroculturalrojasmagallanes",
    note:
      "CC Rojas Magallanes — 18,7 mil seguidores, bio \"Arte y cultura " +
      "en el territorio\". Encontrada buscando \"cultura Magallanes\" " +
      "en Instagram. Contenido mixto (fuerte en música/bandas/talleres) " +
      "— Haiku filtra lo que no sea artes visuales. Sin fixedLocation.",
    addedAt: "2026-08-27",
  },
  // "cultura_angol" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 16 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Angol queda sin fuente. Posts descargados =
  // costo fijo de Apify + Haiku sin retorno. No volver a agregar sin evidencia
  // real de exposiciones que otras fuentes no capten.
  {
    username: "culturapuconmunicipal",
    note:
      "Coordinación de Cultura Municipal de Pucón, Casa de la Cultura — " +
      "Caupolicán #210, 6.733 seguidores, highlight propio \"Artistas " +
      "locales\". Encontrada buscando \"cultura Pucón\" en Instagram. " +
      "fixedLocation.",
    addedAt: "2026-08-27",
    fixedLocation: { location: "Pucón", placeName: "Casa de la Cultura de Pucón" },
  },
  {
    username: "pinacoteca_udec",
    note:
      "Encontrada revisando el feed de @caldearte.oficial, 2026-08-28. " +
      "Cuenta oficial de la Casa del Arte José Clemente Orozco, " +
      "Universidad de Concepción — 12,6 mil seguidores, muy activa (1000 " +
      "publicaciones). Redundancia parcial con la fuente web ya existente " +
      "(noticias.udec.cl, categoría Cultura, cubre 3 sedes de la UdeC " +
      "incluida la Casa del Arte) — se agrega igual porque IG suele " +
      "publicar la inauguración antes que el portal de noticias. Densidad " +
      "real en la muestra (7 posts): 2 exposiciones reales y completas " +
      "(\"Entre libros e imágenes: 100 años Bibliotecas UdeC\", inaugurada " +
      "27 de agosto; \"Ciudades (no) blandas\" de Leonardo Portus, misma " +
      "fecha) más un taller reagendado, cobertura de prensa de un evento " +
      "infantil y visitas guiadas — fuera de alcance. fixedLocation.",
    addedAt: "2026-08-28",
    fixedLocation: { location: "Concepción", placeName: "Pinacoteca Universidad de Concepción" },
  },
  {
    username: "cultura.unab",
    note:
      "Encontrada revisando el feed de @caldearte.oficial, 2026-08-28. " +
      "Dirección de Extensión Cultural, Universidad Andrés Bello — 28,2 " +
      "mil seguidores, muy activa (4029 publicaciones). Cubre TODO el " +
      "espectro cultural (música, teatro, danza, escritura, además de " +
      "artes visuales) — rendimiento esperado moderado, mismo perfil que " +
      "@agac.cl/@espacio_londres. 2 exposiciones reales y completas en la " +
      "muestra de 9 posts: \"Humanidad\" de Clara Murillo (fotografía, " +
      "inauguración 8 de septiembre, R14 UNAB Campus República) y " +
      "\"Retratos de Andrés Bello a través del Arte y la Inteligencia " +
      "Artificial\" (Teatro Municipal de Coinco, hasta el 30 de " +
      "septiembre) — el resto: curso online, concierto, obra de danza, " +
      "música folclórica — fuera de alcance. Sin fixedLocation: organiza " +
      "eventos en distintas sedes propias y de terceros (Campus " +
      "República, Coinco, Maipú), no un solo local — Haiku infiere " +
      "ubicación por post, igual que @ilposto.cl.",
    addedAt: "2026-08-28",
  },
  {
    username: "espaciocultural.lamerced",
    note:
      "Encontrada revisando el feed de @caldearte.oficial, 2026-08-28. " +
      "Espacio Cultural La Merced, Corporación de la Cultura y las Artes " +
      "de la Ilustre Municipalidad de Rancagua — Cuevas 399, Rancagua " +
      "(región de O'Higgins, poco cubierta hasta ahora), parte de la red " +
      "@redmuseosoh. 8.505 seguidores, muy activa (1681 publicaciones), " +
      "highlight propio \"EXPOSICIONES\". Densidad real alta en la " +
      "muestra (9 posts): al menos 2 exposiciones reales y completas con " +
      "fecha/hora/artista (\"El nombre de mis calles\" de Blanca Frisius " +
      "Siniavschi, figuras en lana tejida, 8-30 sept, inauguración " +
      "martes 8 sept 12:00 hrs; \"Cibermemoria\" de Jonas Coloma, joyería " +
      "artística, 11-29 agosto) — el resto: talleres, festival de canto, " +
      "acto cívico de bienvenida a septiembre — fuera de alcance. " +
      "fixedLocation.",
    addedAt: "2026-08-28",
    fixedLocation: { location: "Rancagua", placeName: "Espacio Cultural La Merced" },
  },
  {
    username: "taller_99",
    note:
      "Encontrada revisando el feed de @caldearte.oficial, 2026-08-28 " +
      "(vía @isabelcauas, quien invitaba a su inauguración). Corporación " +
      "Cultural Taller 99 de Grabado, Nemesio Antúnez — Zañartu 1016, " +
      "Providencia, Santiago; taller de grabado histórico chileno " +
      "(celebrando 70 años), con salas propias (\"Sala Museográfica\") " +
      "y highlights dedicados \"Galería\"/\"Exposiciones\". 15,8 mil " +
      "seguidores, muy activa (1432 publicaciones). Densidad muy alta y " +
      "limpia en la muestra visible: al menos 3 exposiciones reales y " +
      "completas con fecha/hora/lugar (\"Vilches Fundamental\", " +
      "inauguración sábado 29 de agosto 12:00 hrs, Zañartu 1016; " +
      "\"Grabados/Antigrabados: 70 años del Taller 99\", 11 de agosto " +
      "12:00 hrs, Sala Ercilla de la Biblioteca Nacional — sede externa; " +
      "\"Planta Viva\", memorial de grabado). Sin fixedLocation " +
      "deliberadamente: fixedLocation es incondicional (ver PR #294), y " +
      "esta cuenta sí publica eventos reales en sedes externas (la " +
      "Biblioteca Nacional en el ejemplo de arriba) — forzar Providencia " +
      "los ubicaría mal. Haiku infiere la ubicación por post, igual que " +
      "@ilposto.cl/@mamchiloe.",
    addedAt: "2026-08-28",
  },
  // "mhnchile" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 25 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; 1 solo evento vivo en toda su historia
  // (2026-08-29); contenido mayormente de colecciones/archivo (cláusula
  // documental). Santiago ampliamente cubierto. Posts descargados = costo fijo
  // de Apify + Haiku sin retorno. No volver a agregar sin evidencia real de
  // exposiciones que otras fuentes no capten.
  {
    username: "salaanacortesumce",
    note:
      "Encontrada revisando el feed de @caldearte.oficial, 2026-08-28. " +
      "Sala de Artes Visuales Ana Cortés — sala de exposición y " +
      "laboratorio de artes del Dpto. de Artes Visuales de la UMCE " +
      "(Ex Pedagógico), distinta de @galerianemesioantunez (misma " +
      "universidad, sala distinta, ya fuente propia) — 776 seguidores, " +
      "activa (222 publicaciones). Contenido real de exposición " +
      "confirmado: inauguración de \"Malditas\" (Javier Rodríguez Pino, " +
      "en Matucana 100 — ver nota aparte) y repost de \"Pupilas: " +
      "memorias escolares a la vista\" (Galería Nemesio Antúnez, ya " +
      "cubierta). Algo de solapamiento esperado con esa otra fuente al " +
      "ser reposts, pero también cubre eventos propios/de terceros que " +
      "esa no. Sin fixedLocation: publica sobre eventos en su propia " +
      "sala y en sedes de terceros (Matucana 100 en el ejemplo visto) — " +
      "Haiku infiere ubicación por post.",
    addedAt: "2026-08-28",
  },
  {
    username: "culturallascondes",
    note:
      "Encontrada revisando el feed de @caldearte.oficial, 2026-08-28 " +
      "(vía @isabelcauas anunciando su propia exposición ahí). " +
      "Corporación Cultural Las Condes — 103 mil seguidores, muy activa " +
      "(4087 publicaciones), agrupa varias sedes propias " +
      "(@centrolosdominicos, @muilascondes, entre otras). Cubre TODO el " +
      "espectro cultural (festival de cine, música familiar, feria de " +
      "anticuarios) además de artes visuales — rendimiento esperado " +
      "moderado, mismo perfil que @agac.cl. Exposiciones reales " +
      "confirmadas en la muestra: \"Warmi - Warmi: Diálogo de Manos y " +
      "Color\" (textil) y \"CEIBA\", descrita como \"la exposición del " +
      "primer museo inmersivo de Chile\". Sin fixedLocation: agrupa " +
      "varias sedes propias distintas — Haiku infiere ubicación por " +
      "post, igual que @agac.cl.",
    addedAt: "2026-08-28",
  },
  // "matucana100" REMOVIDA 2026-09-16: reemplazada por
  // m100.cl/programacion/artes-visuales (known-sources.ts) — a diferencia
  // de la página "Esta semana en M100" descartada en 2026-08-28 (widget
  // EventON, no renderiza en HTML plano), esta es una sección dedicada
  // SOLO a artes visuales, markup limpio, server-rendered. La cuenta de
  // IG cubría TODO el espectro del centro (teatro, danza, cine, música,
  // talleres) con solo ~1/12 posts siendo una exposición real — la web
  // resuelve exactamente ese ruido, en vez de depender de que Haiku filtre
  // el resto. No volver a agregar esta cuenta a menos que
  // m100.cl/programacion/artes-visuales deje de estar disponible o cambie
  // de estructura — ver [[project_arteallimite_bright_source_2026_09_16]]
  // y la nota de known-sources.ts para el detalle completo.
  {
    username: "muarse",
    note:
      "Encontrada 2026-08-28 buscando \"museo la serena\" en Instagram, " +
      "como parte de una búsqueda deliberada de comunas sin cobertura " +
      "(región de Coquimbo no tenía ninguna fuente hasta ahora). Museo " +
      "Arqueológico de La Serena, desde 1943 — 7806 seguidores, activo " +
      "(214 publicaciones). Rendimiento esperado bajo: primariamente " +
      "colección permanente/patrimonio arqueológico (mismo perfil que " +
      "@bnchile/@mhnchile), pero exposición real y significativa " +
      "confirmada: \"Huellas del Cobre\" (orfebrería y joyería en cobre " +
      "hechas por personas privadas de libertad del Centro Penitenciario " +
      "Huachalalume, proyecto Fondart Regional 2026). fixedLocation.",
    addedAt: "2026-08-28",
    fixedLocation: { location: "La Serena", placeName: "Museo Arqueológico de La Serena" },
  },
  {
    username: "espaciosculturalesarica",
    note:
      "Encontrada 2026-08-28 buscando \"cultura arica\" en Instagram, " +
      "búsqueda deliberada de comunas sin cobertura — Arica solo tenía " +
      "una fuente (@casaculturalyanulaque) hasta ahora. Corporación Red " +
      "de Espacios Culturales de la Región de Arica y Parinacota — red " +
      "que agrupa varios espacios miembro (Centro mb2, Patios " +
      "Culturales, Espacio Argandoña, GalpónJiwasa, Casa Cultural " +
      "Yanulaque entre otros, ver sus propios highlights), 3525 " +
      "seguidores, muy activa (972 publicaciones), mismo perfil de red " +
      "que @agac.cl. Exposición real y significativa confirmada: " +
      "\"Confluencias II\" — 70 artistas, 115 obras, más de 1000 " +
      "visitantes, muestra colectiva de creación visual regional. Sin " +
      "fixedLocation — es una red de varios espacios, no un venue único.",
    addedAt: "2026-08-28",
  },
  {
    username: "ccm_la",
    note:
      "Encontrada 2026-08-28 buscando \"cultura los angeles\" en " +
      "Instagram, búsqueda deliberada de comunas sin cobertura (Los " +
      "Ángeles, Biobío, no tenía ninguna fuente). Corporación Cultural " +
      "Municipal de Los Ángeles — 20,2 mil seguidores, muy activa (4492 " +
      "publicaciones), con highlight y escuela propia \"Escuela de Artes " +
      "Visuales\". Exposición real y completa confirmada: \"Enfocar la " +
      "memoria\" (fotografía, investigación Fondart Nacional sobre el " +
      "acervo de Jorge Aravena Llanca + obra de Rafael Herrera + " +
      "participación fotográfica comunitaria), inauguración miércoles 5 " +
      "de agosto 19:00 hrs, Centro Cultural de Los Ángeles, Lautaro 463. " +
      "fixedLocation.",
    addedAt: "2026-08-28",
    fixedLocation: { location: "Los Ángeles", placeName: "Centro Cultural de Los Ángeles" },
  },
  {
    username: "ccserhumano",
    note:
      "Aportada por Daniel, 2026-08-30 (siguiendo un post real de " +
      "inauguración que había visto en su feed). Centro Cultural Ser " +
      "Humano, Copiapó — 9.653 seguidores, activa. Exposición real y " +
      "completa confirmada: \"Ecosistema Textil\" de la artista local " +
      "Andrea Rivera (bordado/arpilleras), inauguración martes 1 de " +
      "septiembre 19:00 hrs, Chacabuco 671, Copiapó — encontrada dentro " +
      "de una \"cartelera\" con varios eventos mezclados (fiesta de " +
      "cueca, encuentro de canto folclórico, taller infantil), de los " +
      "cuales solo esta exposición entra en alcance. fixedLocation.",
    addedAt: "2026-08-30",
    fixedLocation: { location: "Copiapó", placeName: "Centro Cultural Ser Humano" },
  },
  {
    username: "cultura_coquimbo",
    note:
      "Encontrada 2026-08-30 buscando comunas sin cobertura real (Coquimbo " +
      "tenía 0 eventos en 90 días pese a tener población y actividad " +
      "cultural real). Departamento de Cultura, Municipalidad de " +
      "Coquimbo — 22,2 mil seguidores, muy activa (4438 publicaciones), " +
      "cuenta oficial. Cubre varios espacios propios (Centro Cultural " +
      "Palace, Casa de las Artes, Casa Artes Rural, bibliotecas) — la " +
      "cuenta del Centro Cultural Palace en sí (@centroculturalpalace) " +
      "resultó ser mayormente reposts de ESTA cuenta bajo otro " +
      "username, así que se sigue la fuente real en vez del repost. " +
      "Exposición real confirmada vía búsqueda web: \"Salón de Julio\" " +
      "2026, 6ª versión, en el Centro Cultural Palace. Contenido mixto " +
      "(feria del libro, folclor, patrimonio) — Haiku filtra lo que no " +
      "sea artes visuales. Sin fixedLocation (múltiples sedes).",
    addedAt: "2026-08-30",
  },
  {
    username: "centro_almendral",
    note:
      "Encontrada 2026-08-30 buscando comunas sin cobertura (San Felipe). " +
      "Centro de Artes y Oficios Almendral — monumento nacional " +
      "(Registro de Museos de Chile), 6.715 seguidores. Mayormente " +
      "contenido de talleres/escuela de oficios (forja, orfebrería) — " +
      "excluido por política — pero con exposiciones reales " +
      "confirmadas vía búsqueda web (\"José Venturelli: El arte como " +
      "fuerza transformadora del humanismo\", visita guiada agosto " +
      "2026). fixedLocation.",
    addedAt: "2026-08-30",
    fixedLocation: { location: "San Felipe", placeName: "Centro de Artes y Oficios Almendral" },
  },
  {
    username: "artparadisegaleria",
    note:
      "Encontrada 2026-08-30 buscando comunas sin cobertura (San Felipe). " +
      "Art Paradise — bio dice \"galería de arte en línea, venta de " +
      "obras\" (riesgo de contenido mayormente comercial), pero con " +
      "exposiciones colectivas reales confirmadas: \"Exposición " +
      "Colectiva SALa FEM 2026\", itinerancia en San Felipe junto a " +
      "@culturamunisanfelipe (ya cubierta), curaduría real. Sin " +
      "fixedLocation — la propia cuenta plantea la muestra como " +
      "itinerante.",
    addedAt: "2026-08-30",
  },
  {
    username: "melipillacultura",
    note:
      "Encontrada 2026-08-30 buscando comunas sin cobertura real " +
      "(Melipilla). Depto. de Cultura, Municipalidad de Melipilla — " +
      "16,7 mil seguidores, muy activa (2142 publicaciones), cuenta " +
      "oficial (Centro Cultural Teatro Serrano, Orfeón Municipal, " +
      "Biblioteca). Exposiciones reales confirmadas vía búsqueda web: " +
      "\"Sembrando Semillas de Color\", \"Melipilla en el Siglo XX\" " +
      "(fotográfica), \"Exposición de Arpilleras de Melipilla\". " +
      "Contenido mixto — Haiku filtra lo que no sea artes visuales. " +
      "Sin fixedLocation (varios espacios).",
    addedAt: "2026-08-30",
  },
  // "museoarteyartesanialinares" REMOVIDA 2026-09-16: SÍ tuvo densidad
  // real cuando se agregó (2026-08-30, ver historial) y su web
  // (museodelinares.gob.cl) SNPC/Red Nacional ya está cubierta por
  // museoschile.gob.cl — pero el museo está cerrado "por razones de
  // fuerza mayor" desde el 18 de agosto (confirmado en su propia
  // cuenta Y en la web), sin reapertura anunciada; los posts recientes
  // son avisos de cierre y un post político genérico ("#100xChile"),
  // cero contenido aprovechable ahora mismo. Distinto de
  // museociudadano/museoaraucania (esas dos ya no tenían buen contenido
  // ni antes) — revisar de nuevo si reabre, no descartar como fuente
  // débil en general. Ver [[project_arteallimite_bright_source_2026_09_16]].
  {
    username: "ccm_constitucion",
    note:
      "Encontrada 2026-08-30 buscando comunas sin cobertura " +
      "(Constitución). Corporación Cultural de Constitución — 6,6 mil " +
      "seguidores, bio \"teatro, literatura, exposiciones\". Galería de " +
      "Bellas Artes Municipal José Caracci real y activa — exposiciones " +
      "confirmadas: \"Espejos del Alma, la Tierra y el Mar\", " +
      "\"Antología\" (37 obras). Contenido mixto — Haiku filtra lo que " +
      "no sea artes visuales. Sin fixedLocation (corporación cubre " +
      "varios espacios, incluyendo el Museo de Constitución).",
    addedAt: "2026-08-30",
  },
  {
    username: "culturas_coronel",
    note:
      "Encontrada 2026-08-30 buscando comunas sin cobertura (Coronel). " +
      "Casa de la Cultura Coronel — 12,8 mil seguidores. Sala de " +
      "Exposiciones \"Jorge Negroni Sanhueza\" dedicada, con alta " +
      "densidad de exposiciones reales confirmadas: \"Paisajes y " +
      "Bodegones\" (Albino Echeverría), \"Herencia\", \"Nostalgias " +
      "Mineras\" (Roberto de la Parra). fixedLocation.",
    addedAt: "2026-08-30",
    fixedLocation: { location: "Coronel", placeName: "Casa de la Cultura Jorge Vigueras Llanos" },
  },
  // "sppcultura" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 13 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; San Pedro de la Paz queda sin fuente. Posts
  // descargados = costo fijo de Apify + Haiku sin retorno. No volver a agregar
  // sin evidencia real de exposiciones que otras fuentes no capten.
  // "centroculturaltome" REMOVIDA 2026-09-28 (decisión de Daniel, poda de
  // cuentas municipales/institucionales de bajo rendimiento): 7 candidatos
  // curados entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Tomé queda sin fuente. Posts descargados =
  // costo fijo de Apify + Haiku sin retorno. No volver a agregar sin evidencia
  // real de exposiciones que otras fuentes no capten.
  // "cultura.cauquenes" REMOVIDA 2026-09-28 (decisión de Daniel, poda de
  // cuentas municipales/institucionales de bajo rendimiento): 25 candidatos
  // curados entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Cauquenes queda sin fuente. Posts descargados
  // = costo fijo de Apify + Haiku sin retorno. No volver a agregar sin
  // evidencia real de exposiciones que otras fuentes no capten.
  // "culturaquilpue" REMOVIDA 2026-09-28 (decisión de Daniel, poda de cuentas
  // municipales/institucionales de bajo rendimiento): 18 candidatos curados
  // entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Quilpué queda sin fuente. Posts descargados =
  // costo fijo de Apify + Haiku sin retorno. No volver a agregar sin evidencia
  // real de exposiciones que otras fuentes no capten.
  // "casadelaculturachiguayante" REMOVIDA 2026-09-28 (decisión de Daniel, poda
  // de cuentas municipales/institucionales de bajo rendimiento): 20 candidatos
  // curados entre 2026-09-14 y 09-27 con 0 eventos vivos, y ninguno en toda su
  // historia salvo lo indicado; Chiguayante queda sin fuente. Posts
  // descargados = costo fijo de Apify + Haiku sin retorno. No volver a agregar
  // sin evidencia real de exposiciones que otras fuentes no capten.
  {
    username: "centroculturalmob",
    note:
      "Encontrada 2026-08-30 buscando comunas sin cobertura (San " +
      "Javier, Maule). Centro Cultural Mario Oltra Blanco (MOB) — 35+ " +
      "años, 3,8 mil seguidores. Contenido mayormente ballet " +
      "folclórico, teatro infantil y talleres (excluidos), pero con " +
      "exposiciones reales de artes plásticas confirmadas y vigentes: " +
      "\"Exposición de Pinturas\" (20 jul-4 sept 2026, aún abierta), " +
      "\"Artes Plásticas de un Legado\" (Cristian Orellana Fredes). " +
      "fixedLocation.",
    addedAt: "2026-08-30",
    fixedLocation: { location: "San Javier", placeName: "Centro Cultural Mario Oltra Blanco" },
  },
  {
    username: "galeriacaba",
    note:
      "Evaluada 2026-08-31 directamente en Chrome (logueado), no vía " +
      "Apify — política de costo: Apify ya tocó su tope real de $5/mo " +
      "el 2026-08-30 (ver infra_cost_policy), así que las evaluaciones " +
      "de candidatas nuevas se hacen por navegador cuando alcanza, " +
      "reservando Apify para el fetch real de cuentas ya aprobadas. " +
      "Centro de Arte Baños del Almendro (CABA), Pasaje Fisher 18, " +
      "Cerro Concepción, Valparaíso — 440 publicaciones, 1940 " +
      "seguidores, muestreo de ~10 posts reales: inauguraciones con " +
      "fecha/hora/dirección siempre completas (\"Alliyachi 'Regenerar'\" " +
      "de Mishelle Ramos, \"Cola de Buey\" de Manuel Pertier), charlas " +
      "curatoriales (\"Pensamiento/materia\"), mesas de lectura, y un " +
      "calendario mensual completo publicado (\"Programación Julio " +
      "2026\") — cadencia real y densidad alta, sin ruido detectado en " +
      "la muestra. fixedLocation.",
    addedAt: "2026-08-31",
    fixedLocation: { location: "Valparaíso", placeName: "Centro de Arte Baños del Almendro (CABA)" },
  },
  {
    username: "departamentojota",
    note:
      "Evaluada 2026-08-31 en Chrome (logueado), no vía Apify (misma " +
      "razón que galeriacaba). Departamento JOTA, Mosqueto 464, " +
      "Santiago (Metro Bellas Artes) — 404 publicaciones, 7715 " +
      "seguidores. Programa curatorial 2026 numerado y muy activo: " +
      "\"Donde cae el cielo\" (quinta exposición del programa, Julen " +
      "Birke + Kika Mazry, curaduría de Sebastián Márquez Mora), " +
      "\"PAISAJISMOS\" (Fede Taus + conversatorio), \"IMPRESIONES\" " +
      "(Lucki Luciano), \"Solo nos queda el recuerdo\" (Ismael " +
      "Sepúlveda), \"PLANTA ALTA\", además de un evento tipo DJ set " +
      "(\"BULLICIOS\") — mismo perfil de riesgo que casona_lagoslira: " +
      "algunos posts de inauguración son colaborativos con la cuenta " +
      "del curador de turno (no reposts, coautoría real de Instagram), " +
      "no siempre publicados solo desde el feed propio. fixedLocation.",
    addedAt: "2026-08-31",
    fixedLocation: { location: "Santiago", placeName: "Departamento JOTA" },
  },
  {
    username: "estacionsuralia",
    note:
      "Evaluada 2026-08-31 en Chrome (logueado), no vía Apify. " +
      "Encontrada a partir de @ptomontt.cl (cuenta municipal/de avisos " +
      "de Puerto Montt, evaluada y descartada por ruido — 5874 " +
      "publicaciones, en su mayoría avisos comunitarios genéricos, no " +
      "arte), que etiquetó a esta galería-taller en un post real " +
      "(\"Pajarón\", Franco Arriagada). Estación Suralia, Pueblito " +
      "Melipulli, Puerto Montt — 117 publicaciones, 992 seguidores, " +
      "\"difundimos arte sureño\". Densidad real alta: además de " +
      "\"Pajarón\" (propia sala), \"Ricardo Paredes\" (exposición " +
      "propia), \"DOPAMINA\" (exposición de diseño y oficios, 7-8 " +
      "agosto, en Chester Beer, Llanquihue — sede ajena), y difunde " +
      "charlas/presentaciones de terceros (\"Volcanes de los Andes " +
      "Sur\", \"CAMM/Sernageomin\"). Buena cobertura geográfica (sur de " +
      "Chile, poco representado). Sin fixedLocation: organiza también " +
      "en sedes ajenas (Chester Beer) además de su propia sala — Haiku " +
      "infiere por post, igual que ilposto.cl.",
    addedAt: "2026-08-31",
  },
  {
    username: "judasgaleria",
    note:
      "Evaluada 2026-08-31 en Chrome (logueado), no vía Apify — pedida " +
      "directamente por Daniel tras un contacto real de la galería. " +
      "Judas Galería, Pasaje Gálvez 167, Valparaíso — galería de arte " +
      "contemporáneo desde 2018, codirigida por Juvenal Barría y José " +
      "Pemjean, representa a 22 artistas nacionales; línea curatorial " +
      "explícita en género/identidades, crisis medioambiental y " +
      "reivindicaciones geopolíticas descentralizadas — alineada con la " +
      "postura editorial de Caldearte. 9750 seguidores. Grilla activa " +
      "con posts de exposiciones reales (\"BRUXISMO\", Manuel Castillo; " +
      "\"Alguna cosa textil / Acto silencioso: procesos lentos\"); su " +
      "propio sitio (judasgaleria.cl) lista un historial largo de " +
      "muestras propias (\"Delirio\", \"Hormiga\", \"Political Facts\", " +
      "\"Otra vida\", entre otras) desde 2018, confirmando un programa " +
      "real y sostenido, no una cuenta esporádica. Sin conflicto en " +
      "ningún eje: la muestra más provocativa revisada (\"Contenido " +
      "inapropiado\", 2021, sobre posporno) es de hecho un caso INCLUDE " +
      "— postura crítica explícita contra el poder económico/histórico " +
      "de la Iglesia católica, y el desnudo/sexualidad ahí tratado no " +
      "cae en el eje 5 (agresión explícita), no en desnudo/erotismo " +
      "artístico. fixedLocation.",
    addedAt: "2026-08-31",
    fixedLocation: { location: "Valparaíso", placeName: "Judas Galería" },
  },
  {
    username: "galeriapostigo",
    note:
      "Evaluada 2026-09-01 en Chrome (logueado), no vía Apify. Galería " +
      "de Arte Postigo, Bandera con Compañía frente al 411, Santiago — " +
      "concepto real y poco común: una galería de arte integrada en un " +
      "quiosco clásico de calle (\"un espacio en @jardin_postigo\"). " +
      "Recién inaugurada: 7 publicaciones, 413 seguidores, única " +
      "muestra hasta ahora es \"Vamos? No!\" de Zaida González Ríos " +
      "(inauguración real, viernes 7 de agosto, 19:00 hrs, con cobertura " +
      "de prensa real — Cooperativa/El Mercurio, foto del artículo en el " +
      "feed). No se agrega ningún evento hoy: esa inauguración ya pasó " +
      "hace más de 3 semanas, sin fecha de cierre confirmada en ningún " +
      "post, y sin nueva muestra anunciada aún (\"Pronto más " +
      "novedades!\") — nada vigente que agregar en este momento, pero " +
      "cuenta real y prometedora para futuras aperturas. fixedLocation.",
    addedAt: "2026-09-01",
    fixedLocation: { location: "Santiago", placeName: "Galería de Arte Postigo" },
  },
  {
    username: "museoregionalrancagua",
    note:
      "Evaluada 2026-09-01 en Chrome (logueado), no vía Apify. Museo " +
      "Regional de Rancagua, Estado #685, Rancagua — museo público " +
      "(Gobierno de Chile, entrada gratuita), 1356 publicaciones, 10,5 " +
      "mil seguidores. Encontrada vía una inauguración real (\"Dos mil " +
      "Novecientos Kilos\", Pía Catalán Severino, seleccionada en su " +
      "Convocatoria 2026). Densidad mixta pero con contenido de arte " +
      "visual real y recurrente: exposiciones temporales propias, " +
      "actividades de mediación de exposiciones vigentes, junto con " +
      "contenido institucional/comunitario (asambleas de consejos " +
      "provinciales, talleres) — mismo perfil que otros museos " +
      "regionales ya trackeados. Buena cobertura geográfica (región de " +
      "O'Higgins, poco representada). fixedLocation.",
    addedAt: "2026-09-01",
    fixedLocation: { location: "Rancagua", placeName: "Museo Regional de Rancagua" },
  },
  {
    username: "anandamapu",
    note:
      "Evaluada 2026-09-01 en Chrome (logueado), no vía Apify. " +
      "Anandamapu, centro cultural independiente y autogestionado, San " +
      "Cristobal 508 esq. Caliche, Recoleta, Santiago — 1596 " +
      "publicaciones, 10 mil seguidores. Encontrada vía una exposición " +
      "real (\"Colección de Máscaras\", Natalia Sanzana, 3ra exposición " +
      "del ciclo \"Arte y Territorio\" 2026). Rendimiento esperado bajo " +
      "proporcionalmente: cubre muchísimas disciplinas (milonga, " +
      "podcast, diáspora, arriendos, talleres varios), pero tiene un " +
      "\"Área Artes Visuales\" propia con programa curatorial real y " +
      "recurrente (el ciclo \"Arte y Territorio\" ya va en su 3ra " +
      "muestra en 2026). fixedLocation — un solo local físico.",
    addedAt: "2026-09-01",
    fixedLocation: { location: "Recoleta", placeName: "Anandamapu" },
  },
  {
    username: "teatromunicipalchillanoficial",
    note:
      "Evaluada 2026-09-02 en Chrome (logueado), no vía Apify. Teatro " +
      "Municipal de Chillán, cuenta oficial de la Corporación Cultural " +
      "Municipal de Chillán — 5892 publicaciones, 64.9 mil seguidores, " +
      "activa a diario. Encontrada vía una exposición real (\"Muestra " +
      "Internacional de Grabado Contemporáneo\", 2da versión del \"Mes " +
      "del Grabado Ñuble\", país invitado Argentina, curador José " +
      "Agustín Córdova, 34 obras de 22 artistas). Rendimiento esperado " +
      "muy bajo proporcionalmente: la cuenta cubre casi exclusivamente " +
      "teatro/ópera/danza/conciertos/cine/programas sociales — de ~30 " +
      "posts recientes muestreados, solo 1 era una exposición de arte " +
      "visual. Pero tiene una \"Escuela de Grabado\" y un highlight " +
      "\"Exposiciones\" propios, con programación real y recurrente en " +
      "sus Galerías Violeta Parra y Nicanor Parra — confirmado " +
      "independientemente por una segunda exposición ya vista este " +
      "mismo mes (\"Ñuble Insitu\", colectivo, 14 jul-28 ago 2026). " +
      "fixedLocation — un solo local físico.",
    addedAt: "2026-09-02",
    fixedLocation: { location: "Chillán", placeName: "Teatro Municipal de Chillán" },
  },
  {
    username: "culturarecoleta",
    note:
      "Evaluada 2026-09-03 en Chrome (logueado), no vía Apify. " +
      "Corporación de Cultura y Deporte de Recoleta, cuenta oficial " +
      "municipal — 30.5 mil seguidores, Inocencia 2711, Recoleta. " +
      "Encontrada vía una exposición real (\"Acción Xilográfica\", " +
      "Colectivo de Acción Xilográfica José Domingo Gómez Rojas — " +
      "autores de la gráfica oficial de Mil Guitarras y Mil Voces para " +
      "Víctor Jara 2026 — inauguración 10 de septiembre, Espacio Quinta " +
      "Bella). Contenido mixto (biblioteca, deporte, teatro, cine, " +
      "música), pero tiene un highlight \"Artes Visuales\" propio que " +
      "confirma programación curatorial recurrente. fixedLocation — un " +
      "solo local físico.",
    addedAt: "2026-09-03",
    fixedLocation: { location: "Recoleta", placeName: "Centro Cultural de Recoleta" },
  },
  {
    username: "asociacionapech",
    note:
      "Evaluada 2026-09-07 en Chrome (logueado), no vía Apify (Apify " +
      "sigue bloqueado por el límite mensual hasta ~13-09). APECH — " +
      "Asociación de Pintores y Escultores de Chile, gremio nacional " +
      "real y activo (\"se ha caracterizado por defender los derechos " +
      "de los artistas visuales\") — 6872 seguidores, 1954 seguidos, " +
      "1923 publicaciones. Encontrada vía una exposición real " +
      "(\"Víctor Jara: Memoria, Trazos y Voces\", inauguración 10 de " +
      "septiembre, Casa de la Cultura Anselmo Cádiz, El Bosque — " +
      "agregada a mano el mismo día, ver su propio evento). Muestreo " +
      "de ~10 posts reales del feed: programación curatorial densa y " +
      "genuina (\"¡Guillermo, qué quiere que le diga!\" homenaje a " +
      "Guillermo Núñez en Sala Santiago Nattino, \"Mujeres en el " +
      "Parque\" 2da versión en Casa de la Cultura Anáhuac), mezclada " +
      "con talleres (\"Taller de Dibujo\") y una convocatoria " +
      "(Simposio de Escultura de Valdivia) — ambos excluidos por " +
      "formato, ruido esperado normal. SIN fixedLocation — es un " +
      "gremio nacional itinerante, cada exposición rota de local " +
      "físico (Providencia, Parque Metropolitano, El Bosque vistos " +
      "solo en esta muestra), Haiku debe inferir la comuna de cada " +
      "publicación individualmente.",
    addedAt: "2026-09-07",
  },
  {
    username: "biblioptovaras",
    note:
      "Evaluada 2026-09-08 en Chrome (logueado), no vía Apify (Apify " +
      "sigue bloqueado por el límite mensual hasta ~13-09). Red " +
      "Bibliotecas Puerto Varas — cuenta verificada, 9140 seguidores, " +
      "muy activa (1339 publicaciones). Encontrada vía un repost de " +
      "mapaculturalcl (agregador cultural, no registrado como fuente); " +
      "confirmada en la cuenta primaria con 2 exposiciones reales " +
      "concurrentes el mismo día (\"La insistencia de la palabra\", " +
      "Soledad Johansen, y \"Altar de la nostalgia\", Elena Montiel — " +
      "ambas agregadas a mano, ver sus propios eventos). Densidad " +
      "mixta esperada: mayoría programación bibliotecaria normal " +
      "(cuentacuentos, capacitaciones, charlas de mediación lectora), " +
      "exposiciones de arte visual real pero no constantes. Sin " +
      "fixedLocation deliberadamente: la bio lista 2 direcciones reales " +
      "distintas (Biblioteca Infantil, Klenner 348; Biblioteca Central, " +
      "Del Salvador 320 3er piso) — Haiku infiere el local por post.",
    addedAt: "2026-09-08",
  },
  {
    username: "casastudioart.n32",
    note:
      "Evaluada 2026-09-08 en Chrome (logueado), no vía Apify (Apify " +
      "sigue bloqueado por el límite mensual hasta ~13-09). " +
      "Casastudioart.N32, espacio artista-run de experimentación visual " +
      "en Villa Yugoslavia, Ñuñoa — pequeña (35 publicaciones, 727 " +
      "seguidores) pero real: muestra colectiva \"11 días para una " +
      "trama compartida\" con curatoría de Ricardo Villarroel Corvalán " +
      "y artistas reconocibles (Máximo Corvalán-Pincheira) — agregada " +
      "a mano, ver su propio evento. También repostea contenido de " +
      "colecciones reales (MAC, \"Modulaciones de la imagen " +
      "fotográfica\"). Ruido esperado: organiza además un \"Jam de " +
      "Dibujo\" pagado y recurrente (figura humana en vivo, lunes de " +
      "cada mes) — taller, excluido por formato. fixedLocation.",
    addedAt: "2026-09-08",
    fixedLocation: { location: "Ñuñoa", placeName: "Casastudioart.N32" },
  },
  {
    username: "uprintchile",
    note:
      "Evaluada 2026-09-08 en Chrome (logueado), no vía Apify (Apify " +
      "sigue bloqueado por el límite mensual hasta ~13-09). Uprint Fine " +
      "Art, taller de impresión fineart y galería en Casa Condell, " +
      "Barrio Italia — verificada, 13,3 mil seguidores, highlight " +
      "\"Exposiciones\" dedicado. Encontrada vía el anuncio de una " +
      "artista participante en \"Artemar\" (agregada a mano, ver su " +
      "propio evento). Densidad real alta: además de Artemar, " +
      "\"Laboratorio Mirona 02\" (cómic e ilustración) y una muestra " +
      "inmersiva/interactiva vistas en el mismo muestreo del grid. " +
      "fixedLocation.",
    addedAt: "2026-09-08",
    fixedLocation: { location: "Providencia", placeName: "Casa Condell (Uprint Fine Art)" },
  },
  {
    username: "cclasombrereria",
    note:
      "Evaluada 2026-09-09 en Chrome (logueado), no vía Apify (Apify " +
      "sigue bloqueado por el límite mensual hasta ~13-09). Centro " +
      "Cultural La Sombrerería, Fundación José Sordo Galguera, Santiago " +
      "Centro — 3446 seguidores, activa. Exposición fotográfica real " +
      "confirmada (\"A la chilena\", Francisco Bermejo — agregada a " +
      "mano, ver su propio evento). Ruido esperado: también organiza " +
      "visitas guiadas de exposiciones ya abiertas y talleres " +
      "(\"Taller de Cueca Brava\") — excluidos por formato/tipo. " +
      "fixedLocation.",
    addedAt: "2026-09-09",
    fixedLocation: { location: "Santiago", placeName: "Centro Cultural La Sombrerería" },
  },
  {
    username: "galeriabarriosbajos",
    note:
      "Evaluada 2026-09-11 en Chrome (logueado), no vía Apify (Apify " +
      "sigue bloqueado por el límite mensual hasta ~13-09). Galería " +
      "Barrios Bajos, Valdivia — \"plataforma independiente de arte " +
      "contemporáneo y articulación indisciplinar\", Pérez Rosales 986 " +
      "— 9539 seguidores, activa (690 publicaciones). Ya mencionada de " +
      "pasada en la nota de museosaustral (mismo ecosistema regional, " +
      "\"Los Ríos Territorio Visual\") pero nunca agregada por sí sola. " +
      "Encontrada vía el anuncio real del 1er Festival de Arte " +
      "Contemporáneo Los Ríos Territorio Visual — agregado a mano, ver " +
      "su propio evento. SIN fixedLocation desde 2026-09-28: funciona " +
      "como plataforma/productora del festival y anuncia obras en OTROS " +
      "espacios del Campus de los Museos UACh (Réplica, Museo Philippi, " +
      "Museo Maurice van de Maele, La Leñera). Con el fixedLocation, las " +
      "5 fichas del festival quedaron en \"Galería Barrios Bajos\" — el " +
      "default de Instagram solo cede cuando el texto nombra otra COMUNA, " +
      "no otro espacio en la misma comuna — y se detectó al revisar las " +
      "fichas antes de mandarles DM a los artistas. Sin fixedLocation, " +
      "Haiku extrae comuna y espacio del texto de cada post.",
    addedAt: "2026-09-11",
  },
  {
    username: "replica.galeria",
    note:
      "Evaluada 2026-09-11 en Chrome (logueado), no vía Apify (Apify " +
      "sigue bloqueado por el límite mensual hasta ~13-09). Galería " +
      "Réplica, Instituto de Artes Visuales de la Universidad Austral " +
      "de Chile, Valdivia — 6511 seguidores, muy activa (1322 " +
      "publicaciones), highlights dedicados (\"Exposiciones\", " +
      "\"Actividades\"). Comparte ecosistema regional con museosaustral " +
      "y galeriabarriosbajos (\"Los Ríos Territorio Visual\") pero es " +
      "una galería con sede propia distinta. Encontrada vía \"Frágil " +
      "como un volantín\" (co-organizada con museosaustral — agregada a " +
      "mano, ver su propio evento). fixedLocation.",
    addedAt: "2026-09-11",
    fixedLocation: { location: "Valdivia", placeName: "Galería Réplica UACh" },
  },
  {
    username: "balmaceda_artejoven",
    note:
      "Evaluada 2026-09-14 en Chrome (logueado). Balmaceda Arte Joven " +
      "Metropolitana, Av. Presidente Balmaceda 1215, Santiago — 62.1 mil " +
      "seguidores, 3460 publicaciones, muy activa. Contenido mixto " +
      "(talleres, residencias, memoria/DDHH) pero con exposiciones " +
      "reales y frecuentes propias (LAB 1/2, Balmaceda Visual) y fuera " +
      "de sede (\"Premoniciones\" en MAC Quinta Normal, 25-09). Sus " +
      "eventos ya llegaban por chilecultura.gob.cl, pero SIN hora " +
      "(opening_datetime 00:00) — el reel de IG del 11-09 sí traía la " +
      "hora de inauguración (19:00). Se agrega para tener el dato " +
      "preciso; Haiku filtra los talleres. Sin fixedLocation: expone " +
      "en sede propia y en otros espacios (MAC), y la sede de Santiago " +
      "no es la única BAJ (Antofagasta ya tiene su cuenta propia).",
    addedAt: "2026-09-14",
  },
  {
    username: "galeriacima",
    note:
      "Descartada a pedido de Daniel el 2026-08-14; el 2026-09-14 levantó " +
      "el descarte y pidió agregarla. Galería CIMA, Merced 22 piso 11, " +
      "Santiago Centro — galería de arte contemporáneo real, 96.8 mil " +
      "seguidores, 502 publicaciones, activa. Exposiciones individuales " +
      "con curaduría (\"¿Qué sueña la Muerte?\" de Paula Valenzuela " +
      "Antúnez, inaugurada 19-08 — agregada a mano). Ojo con el ruido: " +
      "la cuenta también anuncia fiestas (CIMA OPEN DECKS, DJs) y " +
      "lecturas de poesía — formatos excluidos que Haiku debe rechazar. " +
      "fixedLocation.",
    addedAt: "2026-09-14",
    fixedLocation: { location: "Santiago", placeName: "Galería CIMA" },
  },
  {
    username: "baj_biobio",
    note:
      "Evaluada 2026-09-14 en Chrome (logueado), buscando cuentas nuevas " +
      "en Concepción. Balmaceda Arte Joven Biobío, Colo-Colo 1855, " +
      "Concepción — 19.9 mil seguidores, 2852 publicaciones, muy activa, " +
      "highlight propio \"#GaleríaActiva\". Exposiciones reales en su " +
      "Galería Activa (\"Viento Sur\", instalación sonora de Camila " +
      "Lucero y Remo Schnyder, 09-09 al 08-10 — agregada a mano; no " +
      "estaba en la base pese a que BAJ Biobío ya aparece vía " +
      "chilecultura). Misma lógica que balmaceda_artejoven y " +
      "baj_antofagasta: contenido mixto (talleres) que Haiku filtra. " +
      "fixedLocation.",
    addedAt: "2026-09-14",
    fixedLocation: { location: "Concepción", placeName: "Balmaceda Arte Joven Biobío" },
  },
  {
    username: "galeriabahiautopica",
    note:
      "Evaluada 2026-09-14 en Chrome (logueado), buscando cuentas nuevas " +
      "en Valparaíso. Bahía Utópica Galería de Arte, Almirante Montt " +
      "372, Cerro Concepción, Valparaíso — galería comercial de obra " +
      "figurativa contemporánea desde 2007, 11.6 mil seguidores, 728 " +
      "publicaciones, activa. Inauguraciones reales (\"Las formas del " +
      "agua\", fotografía de Marc Cito, 21-08 — no agregada: ya pasó y " +
      "no hay fecha de cierre publicada). Ruido: programa de " +
      "conversatorios \"Diálogos\" (charlas, formato excluido) que Haiku " +
      "debe rechazar. fixedLocation.",
    addedAt: "2026-09-14",
    fixedLocation: { location: "Valparaíso", placeName: "Galería Bahía Utópica" },
  },
  {
    username: "fundacionmecenas",
    note:
      "Encontrada 2026-09-16 verificando un post real (\"La muerte es " +
      "una fiesta\", instalación de Daniel Bagnara Mena, agregada a " +
      "mano) — no estaba en la base. Fundación Mecenas, Casa Mecenas, " +
      "Compañía de Jesús 2930, Santiago — \"convergencia, desarrollo de " +
      "talentos y posicionamiento del arte para la inclusión y " +
      "bienestar de las disidencias\", cuenta verificada, 18,4 mil " +
      "seguidores, 622 publicaciones, activa (becas, convocatorias, " +
      "exposiciones propias). fixedLocation.",
    addedAt: "2026-09-16",
    fixedLocation: { location: "Santiago", placeName: "Casa Mecenas", address: "Compañía de Jesús 2930, Santiago" },
  },
  {
    username: "centroculturalceina",
    note:
      "Encontrada 2026-09-15 revisando un post real de arte.udp+" +
      "centroculturalceina (\"La Febril Mirada\", retrospectiva de 40 " +
      "artistas por los 20 años de la Escuela de Arte UDP, agregada a " +
      "mano) — CEINA no estaba en la base. Centro Cultural CEINA, " +
      "Arturo Prat 33, Santiago (Metro U. de Chile) — cuenta " +
      "verificada, 73,3 mil seguidores, 2745 publicaciones, muy activa. " +
      "fixedLocation.",
    addedAt: "2026-09-15",
    fixedLocation: { location: "Santiago", placeName: "Centro Cultural CEINA", address: "Arturo Prat 33, Santiago" },
  },
  {
    username: "cajacrisol_arte",
    note:
      "Encontrada 2026-09-16 en el grafo de coautores de Instagram (primer " +
      "candidato que sale de ahí): coautora con ccserhumano en el post de " +
      "programación del Encuentro Nacional de Artes Visuales de Atacama. " +
      "Caja Crisol Espacio Cultural, Maipú 836, Copiapó — se presenta " +
      "como galería de arte (\"la galería del desierto más árido del " +
      "mundo\"), 287 publicaciones, 1.380 seguidores, activa: exposición " +
      "\"Ver de lejos\" (Filippa Lepe y Mabel Sepúlveda), convocatoria " +
      "de exposición \"Desde mi lugar\", talleres de pintura y guitarra " +
      "(Haiku filtra). Evaluada por Chrome, no por Apify. fixedLocation.",
    addedAt: "2026-09-16",
    fixedLocation: { location: "Copiapó", placeName: "Caja Crisol Espacio Cultural", address: "Maipú 836, Copiapó" },
  },
  {
    username: "museoregionaldeatacama",
    note:
      "Encontrada 2026-09-16 en el grafo de coautores (mismo post que " +
      "cajacrisol_arte). Museo Regional de Atacama, Av. Manuel Antonio " +
      "Matta 265, Copiapó — museo estatal (Museos Chile), 429 " +
      "publicaciones, 11,5 mil seguidores, activa. Contenido mixto como " +
      "museoregionalrancagua: cartelera mensual con exposiciones " +
      "temporales (\"Artesanía en movimiento\"), sede del Encuentro " +
      "Nacional de Artes Visuales, más talleres, fiestas patrias y " +
      "colección arqueológica (esto último cae bajo la cláusula " +
      "documental/patrimonial, Haiku lo filtra). Evaluada por Chrome. " +
      "fixedLocation.",
    addedAt: "2026-09-16",
    fixedLocation: { location: "Copiapó", placeName: "Museo Regional de Atacama", address: "Av. Manuel Antonio Matta 265, Copiapó" },
  },
  {
    username: "pabellon83",
    note:
      "Encontrada 2026-09-17 en el grafo de coautores (coautora con " +
      "ccm_la en el post de \"Bolaño, Regreso al país natal\", ya " +
      "curado). Centro Cultural Comunitario Pabellón 83, Lota — 3269 " +
      "publicaciones, 6251 seguidores, muy activa: publica una cartelera " +
      "mensual (\"Cartelera septiembre 2026\") con exposiciones propias " +
      "mezcladas con patrimonio, congresos, talleres y danza/teatro " +
      "(Haiku filtra lo no visual). Evaluada por Chrome, no por Apify. " +
      "fixedLocation.",
    addedAt: "2026-09-21",
    fixedLocation: { location: "Lota", placeName: "Centro Cultural Comunitario Pabellón 83" },
  },
  {
    username: "flachgaleria",
    note:
      "Evaluada 2026-09-24 al revisar candidatos al formulario de " +
      "espacios (Daniel pidió ver más espacios reales sin scraping " +
      "viable). El sitio flach.cl había sido rechazado como fuente web " +
      "(sin listado de exposiciones), pero su Instagram resultó activo " +
      "y grande: FLACH Galería, \"10 Años de Fotografía Chilena y " +
      "Latinoamericana\", 1455 publicaciones, 17,2 mil seguidores, " +
      "destacados \"Exposiciones\" y \"Convocatoria\", collab reciente " +
      "(agosto 2026) con @stgofotoferia. Evaluada por Chrome, no por " +
      "Apify. fixedLocation.",
    addedAt: "2026-09-24",
    fixedLocation: { location: "Santiago", placeName: "Flach Galería", address: "Villavicencio 301, depto. A, Santiago" },
  },
  {
    username: "ccaho__",
    note:
      "Evaluada 2026-09-24 (mismo pase que flachgaleria). Centro " +
      "Cultural de Alto Hospicio — la web/Facebook del municipio " +
      "estaban bloqueados (muro de login), pero tiene Instagram propio " +
      "y activo: 538 publicaciones, 4474 seguidores. Cuenta municipal " +
      "mixta (arte, formación, comunidad) — mismo patrón que las demás " +
      "cuentas municipales ya registradas, Haiku filtra lo no visual. " +
      "Evaluada por Chrome, no por Apify. fixedLocation.",
    addedAt: "2026-09-24",
    fixedLocation: { location: "Alto Hospicio", placeName: "Centro Cultural de Alto Hospicio" },
  },
  {
    username: "espacioculturalvina",
    note:
      "Evaluada 2026-09-24 (mismo pase). culturaviva.cl/.../exposiciones" +
      "-sala-vina-del-mar/ había sido rechazada como fuente web (baja " +
      "densidad, solo 2 exposiciones repetidas en 12 posts muestreados)" +
      " — pero es la web general de la Corporación Cultural, no la " +
      "cuenta del espacio. Espacio Cultural Viña del Mar tiene su " +
      "propio Instagram, grande y activo: 1033 publicaciones, 16,5 mil " +
      "seguidores, destacado \"Cartelera\" propio. Evaluada por Chrome, " +
      "no por Apify. fixedLocation.",
    addedAt: "2026-09-24",
    fixedLocation: { location: "Viña del Mar", placeName: "Espacio Cultural Viña del Mar", address: "Arlegui 683, Viña del Mar" },
  },
  {
    username: "fundacionmineraescondida",
    note:
      "Evaluada 2026-09-24 (mismo pase). fme.cl/extension-cultural/ " +
      "sala-de-arte-{antofagasta,san-pedro-atacama}/ había sido " +
      "rechazada como fuente web (páginas ancladas en \"temporada " +
      "2025\", stale). Su Instagram es grande y activo (6442 " +
      "publicaciones, 26,1 mil seguidores) con destacado \"Salas de " +
      "Arte\", pero es la cuenta de TODA la fundación (educación, " +
      "deporte, comunidad), no solo las dos salas — mismo tipo de " +
      "densidad mixta que ccaho__/pabellon83, Haiku filtra lo no " +
      "visual. Dos sedes (Antofagasta y San Pedro de Atacama), sin " +
      "fixedLocation por eso — location la infiere Haiku del texto, " +
      "mismo patrón que museosaustral. Evaluada por Chrome, no por " +
      "Apify.",
    addedAt: "2026-09-24",
  },
  {
    username: "ccmvaldivia",
    note:
      "Evaluada 2026-09-24 (mismo pase). Corrección de una nota propia " +
      "del 2026-09-17: esa evaluación rechazó ccm-valdivia.cl (la web, " +
      "categoría Exposiciones con solo ~3 ítems) y de paso describió " +
      "el Instagram como secundario/poco enfocado en exposiciones — " +
      "pero es una cuenta grande y activa por su cuenta: CCM Valdivia, " +
      "3334 publicaciones, 26,7 mil seguidores, destacado \"Expo 🖼️\" " +
      "propio. Cuenta municipal mixta (danza, biblioteca, " +
      "convocatorias) — mismo patrón que ccaho__, Haiku filtra lo no " +
      "visual. Evaluada por Chrome, no por Apify. fixedLocation.",
    addedAt: "2026-09-24",
    fixedLocation: { location: "Valdivia", placeName: "Corporación Cultural Municipal de Valdivia" },
  },
  {
    username: "cce_arvis_uach",
    note:
      "Evaluada 2026-09-24 vía grafo de colaboraciones (co-posts con 3 " +
      "fuentes registradas). Comisión Cultural Estudiantil del " +
      "Instituto de Artes Visuales UACh — cuenta chica (73 " +
      "publicaciones, 530 seguidores) pero con densidad real: " +
      "exposiciones concretas con fecha y \"entrada liberada\" " +
      "(\"SUR URBANO\", Galería de Arte UCT en Temuco; \"Convergentes\", " +
      "19 artistas de las escuelas de arte en Chile, Sala Arte CCU en " +
      "Vitacura, Santiago), mezcladas con conversatorios y un festival " +
      "musical. Sin fixedLocation: las exposiciones que difunde no son " +
      "en un solo lugar. Evaluada por Chrome, no por Apify.",
    addedAt: "2026-09-24",
  },
  {
    username: "ccesantiago",
    note:
      "Evaluada 2026-09-24 vía grafo de colaboraciones. Descartada en un " +
      "primer pase por densidad (agenda de la web dominada por letras/" +
      "cine/charlas), pero corregida el mismo día: Daniel ha asistido " +
      "él mismo a exposiciones y otras actividades ahí. Centro Cultural " +
      "de España en Chile — 46,1 mil seguidores, real y activo, con " +
      "destacado \"Exposiciones\" propio (instalaciones reales " +
      "confirmadas, con ficha de sala). El filtro de categorías de su " +
      "sitio (ccesantiago.aecid.es) estaba caído (\"Publicador no " +
      "disponible temporalmente\") al evaluar, así que la densidad no " +
      "se pudo medir ahí — se agrega igual por Instagram, mismo patrón " +
      "que ccaho__/fundacionmineraescondida/ccmvaldivia: institución " +
      "grande y multidisciplinaria (música, cine, letras, pensamiento), " +
      "Haiku filtra lo no visual. fixedLocation.",
    addedAt: "2026-09-24",
    fixedLocation: { location: "Santiago", placeName: "Centro Cultural de España en Chile", address: "Av. Providencia 927, Santiago" },
  },
  {
    username: "casa.foto.cl",
    note:
      "Evaluada 2026-10-11 vía la lista de espacios de SAFA (primera " +
      "edición, 6-11 oct 2026); agregada por Daniel el mismo día. Casa " +
      "Foto, Santo Domingo 2430-B, Barrio Yungay, Santiago — espacio de " +
      "fotografía (exposiciones, taller de grabado, clases, arriendos), " +
      "8,2 mil seguidores, 783 publicaciones, martes a viernes 17:00-" +
      "20:30. Sin web propia (su bio enlaza a su ficha de SAFA), así que " +
      "Instagram es el único canal. Los anuncios de exposición traen el " +
      "formato ideal para el pipeline: \"Inauguración Exposición: 3 " +
      "Fotógrafos en Barrio Yungay — Fecha: Sábado 10 de Octubre, Hora: " +
      "19:00 hrs, Exponen: …, Lugar: Casa Foto\". Ojo con el ruido: de " +
      "~12 posts recientes solo 2-3 eran de exposición; el resto son " +
      "clases de tango, taller de grabado en tote bag, caminatas de " +
      "sábado y saludos — formatos que Haiku debe rechazar. Existe una " +
      "cuenta hermana, grabado.casafoto (taller de grabado), no " +
      "evaluada. Evaluada por Chrome, no por Apify. fixedLocation.",
    addedAt: "2026-10-11",
    fixedLocation: { location: "Santiago", placeName: "Casa Foto", address: "Santo Domingo 2430-B, Santiago" },
  },
  // Evaluadas 2026-10-11 con la lista de espacios de SAFA (los 6
  // primeros del grupo A1), por Chrome. Solo Casa Foto se agregó:
  //
  // cmontecarmelo (Centro Cultural Montecarmelo, municipal de Providencia,
  // 39,6 mil seguidores, ~1 post/día): NO agregada, caso límite. Hace
  // exposiciones reales ("Espera", "Luz como materia", "Materia y
  // memoria") y tiene destacado "Exposiciones", pero en ~10 posts
  // recientes ninguno era un anuncio prospectivo de apertura (talleres,
  // ferias, concierto, convocatoria, aviso de feriado, recap de cierre).
  // Sin web con agenda (solo Linktree con formularios). Mismo patrón que
  // ccmvaldivia/ccaho__ (municipal mixta, que sí se agregaron) pero con
  // volumen diario; si Daniel prefiere cobertura por sobre costo, es
  // candidata razonable.
  //
  // opendark.cl (Opendark Light & Life): NO — tienda de iluminación; el
  // arte apareció solo por SAFA (instalación de Isa Plos en su tienda).
  //
  // ateliernonima / espacio330 (misma dirección, Maipú 330, Barrio
  // Yungay): NO por ahora. a.nónima es una galería real (24 posts, 419
  // seguidores, "Desde agosto hasta octubre… once grabados de Mono
  // González") pero ~1 exposición cada 2-3 meses y fechas por mes sin
  // día, que enforceDateCompleteness probablemente rechace; espacio330
  // es sobre todo café, barrio y horarios. Revisar si publican una
  // segunda muestra.
  //
  // museovioletaparra y museodelsonido: se mantiene el rechazo previo
  // (disciplina: mediaciones/colecciones/libros y música/Bienal M++).
  {
    username: "azulpetroleo.galeria",
    note:
      "Evaluada 2026-10-11 vía la lista de espacios de SAFA; agregada por " +
      "Daniel el mismo día. Galería Azul Petróleo, Máximo Jeria 487, " +
      "Ñuñoa (Metro Chile-España) — galería de arte contemporáneo, 51 " +
      "publicaciones, 1,5 mil seguidores, poco volumen y densidad alta. " +
      "Anuncios con el formato que el pipeline lee bien (\"Donde termina " +
      "el cuerpo, con obras de Aida Al-hussein, Raúl de la Sotta y Taina " +
      "Villalobos, curaduría de Danae Díaz — Jueves 08 de Octubre, 17:00-" +
      "19:30 hrs, Máximo Jeria 487, Ñuñoa\"; \"Últimas fechas para visitar " +
      "OMINOSO de David Ortiz…\"). Ojo: también publica su participación " +
      "en ferias de arte (stand \"PIEL\" en Feria Aparte, Ex Cervecería " +
      "Ebner, 3-4 oct) — no es una exposición propia, Haiku debe tratarla " +
      "según la política. Existe una cuenta hermana más antigua, " +
      "espacioazulpetroleo, no evaluada. Ñuñoa tenía muy pocos eventos " +
      "propios en el calendario. Evaluada por Chrome, no por Apify. " +
      "fixedLocation.",
    addedAt: "2026-10-11",
    fixedLocation: { location: "Ñuñoa", placeName: "Galería Azul Petróleo", address: "Máximo Jeria 487, Ñuñoa, Santiago" },
  },
  {
    username: "museohistorico_laserena",
    note:
      "Encontrada 2026-10-12 en el grafo de coautores (coposteo con " +
      "taller_99). Museo Histórico Gabriel González Videla, Matta 495, " +
      "La Serena — museo estatal (Servicio Nacional del Patrimonio " +
      "Cultural), 4.811 seguidores, 834 publicaciones, activa, destacado " +
      "\"Actividades\"; web museohistoricolaserena.gob.cl. Contenido " +
      "mixto como museoregionaldeatacama: exposiciones temporales junto " +
      "a mediación, efemérides y colección histórica (esto último cae bajo " +
      "la cláusula documental/patrimonial, Haiku lo filtra). Aporta " +
      "cobertura a La Serena. Evaluada por Chrome (solo cabecera del " +
      "perfil; revisar yield en las primeras corridas). fixedLocation.",
    addedAt: "2026-10-12",
    fixedLocation: { location: "La Serena", placeName: "Museo Histórico Gabriel González Videla", address: "Matta 495, La Serena" },
  },
  {
    username: "lamenudagaleria",
    note:
      "Encontrada 2026-10-12 en el grafo de coautores (autora de un post " +
      "de lacaracola_galeria). La Menuda — \"galería mínima de artes " +
      "visuales\", itinerante: sus muestras se montan en otros espacios " +
      "del sur (octubre 2026: Mesa Tropera en Puerto Varas y Galería La " +
      "Caracola en Puerto Montt), por eso SIN fixedLocation (Haiku infiere " +
      "la sede de cada post). 944 seguidores, 122 publicaciones, pública y " +
      "activa. Riesgo: sus muestras en La Caracola ya entran por " +
      "lacaracola_galeria, la dedup debería absorberlas. Evaluada por " +
      "Chrome; revisar yield y duplicados en las primeras corridas.",
    addedAt: "2026-10-12",
  },
  // Evaluadas 2026-10-11 con la lista de espacios de SAFA (segunda
  // tanda del grupo A1), por Chrome. Solo Azul Petróleo se agregó:
  //
  // galeria_magnetica (Galería Magnética, Taller Cajón, Tegualda 1462,
  // Providencia): NO por ahora. Solo expone (36 posts, 700 seguidores, ~1
  // muestra al mes) pero sus captions son recaps sin fechas ("Ayer se
  // inauguró…", "Ayer finalizó…"), que enforceDateCompleteness
  // rechazaría. Su web (tallercajon.cl/galeria_magnetica) trae el rango
  // exacto (03/09/2026 — 22/09/2026) y detalle por muestra, renderizado en
  // servidor, pero muestra una sola exposición a la vez y iba ~3 semanas
  // atrasada (seguía mostrando la que terminó el 22-sep). Si se quiere
  // cubrir Barrio Italia, mejor fuente web (articleList) que Instagram.
  //
  // taller_cajon: NO — sobre todo talleres y tienda; lo expositivo está
  // en galeria_magnetica.
  //
  // ffast.cl (FFAST, Festival de Arte Santiago): NO como cuenta fija —
  // festival bienal puntual (6.ª edición, 2-18 oct 2026), contenido de
  // edición; sus sedes (NIDO Lucía, MUT, Barco Galería) son otros espacios.
  //
  // palacio_pereira (Palacio Pereira, centro de extensión estatal): NO
  // por ahora — 1 muestra de arte en cartelera (AURATÁN, Valentina
  // Maldonado, desde el 20 de agosto) y otra patrimonial (100 años del
  // Consejo de Monumentos Nacionales, fuera por política). Su web
  // (palaciopereira.cl/actuales) es texto libre sin API REST (401).
  //
  // galeriaququ (Galería QUQU, Lo Barnechea): NO — captions mínimos sin
  // fechas ("Exposición 'Vestigios y Vasijas', catálogo disponible"),
  // mezclados con cómics, deco, regalos y talleres.
  //
  // gronefot_gronemeyer_nyrar (Taller Gronefot): NO — servicio de
  // impresión de obra (Canson Infinity), no un espacio expositivo.
  {
    username: "criptagaleria",
    note:
      "Evaluada 2026-10-11 vía la lista de espacios de SAFA; agregada por " +
      "Daniel el mismo día. Galería Cripta — \"espacio para el arte " +
      "contemporáneo dentro de @centroperdido\", 191 publicaciones, 4,8 " +
      "mil seguidores, ~1 muestra cada 1-2 meses (sus destacados son una " +
      "fecha por exposición). Está en un \"ciclo itinerante\": la segunda " +
      "exposición (\"Todo cae por su propio peso\", María Ignacia " +
      "Valdebenito y Aylen Ayala, curaduría de Agustina Margotta) se hizo " +
      "en Territorio CEA, Esmeralda 636. Anuncios con el formato ideal " +
      "(\"10 de octubre, 18:00 hrs, Esmeralda 636\"). SIN fixedLocation a " +
      "propósito: la ubicación cambia por muestra y Haiku la infiere del " +
      "texto (mismo patrón que cce_arvis_uach). Ruido: stand en Feria " +
      "Aparte, agradecimientos y recaps. Su web (galeriacripta.cl) no " +
      "respondía al evaluar. Evaluada por Chrome, no por Apify.",
    addedAt: "2026-10-11",
  },
  {
    username: "mahara_and_co",
    note:
      "Evaluada 2026-10-11 vía la lista de espacios de SAFA; agregada por " +
      "Daniel el mismo día. Mahara+Co — \"Contemporary art gallery, Miami " +
      "· Santiago\", 883 publicaciones, 7 mil seguidores. Abrió espacio " +
      "nuevo en Santiago (José Manuel Infante 1428, Providencia — la misma " +
      "dirección que Taller Infante) con la muestra de Augusta Lecaros " +
      "(\"Escondida llora alguien hoy por la frustración de su deseo\", " +
      "curaduría de Guad Creche; inauguración jueves 8 de octubre 18:00-" +
      "21:00, en cartel hasta el 14 de noviembre). Captions bilingües con " +
      "fecha, hora y dirección. OJO con el costo: casi la mitad de los " +
      "posts recientes son de la sede de Miami (Pablo Matute, \"LOAD " +
      "BEARING\", 1294 NW 29th St) y ferias internacionales; el filtro de " +
      "ubicación los rechaza, pero cada uno gasta una llamada a Haiku. " +
      "SIN fixedLocation (dos sedes en dos países). Su web (mahara-co.com, " +
      "Cargo) no sirve como fuente: los enlaces de la portada no " +
      "corresponden a cada muestra y la lista de exhibiciones no trae " +
      "fechas. Evaluada por Chrome, no por Apify.",
    addedAt: "2026-10-11",
  },
  // Evaluadas 2026-10-11 con la lista de espacios de SAFA (tercera
  // tanda del grupo A1), por Chrome. Solo Cripta y Mahara+Co se agregaron:
  //
  // galeria_madre (Galería Madre, Juan de Valiente 3681, Vitacura): NO
  // por ahora. 430 posts, 10,7 mil seguidores, muestras reales (Javier
  // Toro Blum, "Amanecer en ambos horizontes", inaugurada el 3-sep, ~1
  // cada 2 meses) pero los captions no traen fechas: el anuncio de agosto
  // es un texto curatorial sin fecha y el de septiembre un agradecimiento.
  // Las fechas parecen ir solo en la imagen; enforceDateCompleteness
  // rechazaría casi todo. Su web está "en construcción". Revisar si
  // cambian el formato de los captions.
  //
  // aiep.bellavista (Sala de Arte AIEP): NO — es la cuenta de toda la
  // sede educativa (admisión, financiamiento, bienestar); la sala tiene
  // solo su web (cultura.aiep.cl/sala-de-arte, WordPress) con muy pocas
  // muestras al año (junio 2026, febrero 2026).
  //
  // rota_cine (Rota Cine): NO — cortometrajes; cine fuera de alcance.
  //
  // espacioartekasaamarilla (Espacio Arte Kasa Amarilla, Barrio Yungay):
  // NO — candombe a la rueda, ruedas de tango, música, sesiones de
  // dibujo y bandas; densidad baja de artes visuales.
  {
    username: "solar.galeria",
    note:
      "Evaluada 2026-10-11 vía la lista de espacios de SAFA; agregada por " +
      "Daniel el mismo día. Galería Solar — \"centro cultural de barrio en " +
      "Santiago de Chile\", Av. Providencia 1060, local 5, Providencia; " +
      "153 publicaciones, 7,8 mil seguidores, ~1 muestra cada 2 meses " +
      "(\"Medio Conteiner\" de Hugo Leonello, texto de Macarena Bravo " +
      "Cox; las muestras de julio). Anuncios con día, hora y dirección " +
      "(\"Inauguración viernes 25 a las 19hrs … Av Providencia 1060 local " +
      "5\"). OJO: el caption da el día de la semana y el número pero no " +
      "el mes (el post era del 24 de septiembre) — riesgo de fecha para " +
      "el pipeline. También tiene una página en cargocollective.com/" +
      "solargaleria, no evaluada. Evaluada por Chrome, no por Apify. " +
      "fixedLocation.",
    addedAt: "2026-10-11",
    fixedLocation: { location: "Providencia", placeName: "Galería Solar", address: "Av. Providencia 1060, local 5, Providencia, Santiago" },
  },
  // Evaluadas 2026-10-11 con la lista de espacios de SAFA (cuarta tanda
  // del grupo A1), por Chrome. Solo Galería Solar se agregó:
  //
  // instituto_tele_arte (Instituto Tele Arte, Serrano 686, Santiago
  // Centro): NO por ahora, VIGILAR. Proyecto independiente con historial
  // real de muestras (480 posts, 10,3 mil seguidores, destacados con una
  // muestra cada uno) pero en pausa: el post del 2-oct anuncia la
  // reapertura con un nuevo grupo de artistas ("Pronto les tendremos más
  // información"); lo reciente es una feria de arte impreso. Agregar
  // (fixedLocation Santiago, Serrano 686) cuando anuncien fecha.
  //
  // local.arte.contemporaneo (LOCAL Arte Contemporáneo, Av. Italia 1129,
  // Providencia; la ficha de SAFA traía el enlace mal escrito y una web
  // abandonada): NO — pocos posts propios (28-sep, 11-jun, 20-may; el
  // resto son etiquetas de terceros) y el único anuncio reciente
  // ("Pronto — Liminal Cabaret") sin fechas y de formato dudoso.
  //
  // espaciomixta (Espacio Mixta, Barrio Yungay): NO — galería de arte
  // callejero y tienda colectiva de artistas, sin programa de muestras.
  //
  // interdesignchile (Interdesign): NO — showroom de muebles y diseño.
  //
  // Metro Franklin y Bio Bío: NO — obras en estaciones de metro, sin
  // cuenta ni agenda.
  {
    username: "galponindependencia",
    note:
      "Evaluada 2026-10-11 vía la lista de espacios de SAFA; agregada por " +
      "Daniel el 2026-10-12. Galpón Independencia — \"artes visuales: " +
      "proyecto para crear, colaborar y hacer circular el arte, la música, " +
      "la cultura y el encuentro social\", Padre Las Casas 2469, " +
      "Independencia, Santiago; 261 publicaciones, 9,9 mil seguidores. " +
      "Programa real (exposiciones por convocatoria abierta, residencias " +
      "de 3 meses, muestras de talleres) con anuncios de fecha, hora y " +
      "dirección completas (\"Toda obra es un órgano externo — Sábado 10 " +
      "de octubre · 12:00 hrs, Padre Las Casas 2469\"; intervenciones " +
      "en el jardín por SAFA). SIN fixedLocation a propósito: también " +
      "publica su participación en otros lugares (FFAST en la Sala 7 de " +
      "NIDO Lucía, Feria Aparte) y con fixedLocation esos posts quedarían " +
      "ubicados en Independencia; Haiku infiere la ubicación del texto. " +
      "Ruido: balances y agradecimientos de ferias. Independencia casi no " +
      "tenía cobertura propia. Evaluada por Chrome, no por Apify.",
    addedAt: "2026-10-12",
  },
  // Evaluadas 2026-10-11 con la lista de espacios de SAFA (última tanda
  // del grupo A1), por Chrome. Solo Galpón Independencia se agregó:
  //
  // stgomuseos (Museo Palacio Cousiño; cuenta de los museos municipales de
  // Santiago: Casa Colorada, Cousiño, Posada del Corregidor): NO — historia
  // de piezas y edificios coloniales, efemérides y días patrimoniales;
  // patrimonio, no exposiciones de artes visuales (política del
  // 2026-09-15).
  //
  // culturanunoa (Sala de Arte Casa de la Cultura de Ñuñoa): NO — ya
  // removida el 2026-09-28 (ver arriba); sin evidencia nueva.
  //
  // taller.elcastillito (Taller El Castillito): NO — taller de artistas,
  // 16 posts, "agendar visita por DM"; sin programa de muestras.
  //
  // Paseo de Esculturas La Pastora: NO — paseo permanente, sin cuenta ni
  // agenda.
  {
    username: "taller__leon",
    note:
      "Evaluada 2026-10-12 vía la lista de espacios de SAFA (grupo de " +
      "talleres); agregada por Daniel el mismo día. Taller León — " +
      "\"espacio de artistas y creadores\", Seminario 531, Providencia; " +
      "61 publicaciones, 1,7 mil seguidores, ~1 exposición cada 3 meses y " +
      "volumen mínimo (costo casi cero). Captions con fecha, hora y " +
      "dirección (\"Exposición Colectiva en Taller León … Seminario 531, " +
      "Providencia, 7 al 11 de octubre, 15 a 21 h\"; \"Este viernes 3 de " +
      "julio a las 18:30 inauguramos 'Lo dado / La duda'\"). Parte de lo " +
      "que anuncia llega como colaboración (posts coautoría de otras " +
      "cuentas, que el pipeline ya trata). Evaluada por Chrome, no por " +
      "Apify. fixedLocation.",
    addedAt: "2026-10-12",
    fixedLocation: { location: "Providencia", placeName: "Taller León", address: "Seminario 531, Providencia, Santiago" },
  },
  // Evaluadas 2026-10-12 con la lista de espacios de SAFA (grupo de
  // talleres y espacios de artistas, 14 en total), por Chrome. Solo Taller
  // León se agregó. Los demás, en una línea cada uno:
  //
  // taller_infante (Taller Infante, J.M. Infante 1428, Providencia):
  // marginal, NO — 1.455 posts pero los propios son pocos y espaciados, y
  // el de SAFA dice "talleres abiertos" sin día ni hora; una cuenta así
  // no habría captado la inauguración del 8-oct (la hora salía en la
  // ficha de SAFA). Mejor la fuente SAFA o carga a mano.
  // taller_navarrete: marginal, NO — destacado "Exposiciones" pero casi
  // todo el grid son posts de terceros; mismo problema de fechas.
  // casa12taller: NO — producción audiovisual (series y documentales).
  // catabauer (Espacio OP): NO — perfil personal de la artista Catalina
  // Bauer (tutorías, venta de obra).
  // suecia100: NO — talleres abiertos y feria, 40 posts.
  // oficinasmeteoro: NO — lugar de trabajo de un equipo, sin programa de
  // muestras.
  // marcelayaconi (Taller 2830): NO — perfil de una artista individual.
  // angamostudio: NO — inactivo desde dic-2024.
  // taller.pedro: NO — 1 publicación.
  // talleres_origen: NO — 36 posts, casi todo SAFA y talleres abiertos.
  // tallertamarugo: NO — comunidad de artistas, sin muestras con fechas.
  // Taller La Pecera y Taller Ex Fábrica Caffarena: NO — sin cuenta.
  {
    username: "saladearteccu",
    note:
      "Evaluada 2026-10-12 vía la lista de espacios de SAFA (grupo de " +
      "espacios ya en venues sin fuente propia); agregada por Daniel el " +
      "mismo día. Sala de Arte CCU (\"CCU en el Arte\"), Av. Vitacura " +
      "2680, Las Condes — 1.212 publicaciones, 14,6 mil seguidores, " +
      "destacados Retratarse, Colección CCU, Como en casa, Beca CCU + " +
      "URRA, Derivas, Formas, Humedales. Exposiciones propias y " +
      "colaboraciones con anuncios de día y hora (\"Hilando Ausencia\" de " +
      "Marcela Acuña; \"Convergentes\", 7.ª edición; \"Lo cotidiano al " +
      "descubierto\"; \"La Febril Mirada\", sábado 26 de septiembre, " +
      "12:00; coproducciones con Galería UCT). Hasta ahora solo la captaban " +
      "cuentas ajenas al mencionarla (4 eventos en events vía g5noticias e " +
      "Instagram de terceros). Su web, ccuenelarte.cl, tiene /eventos/" +
      "<slug>/ pero no un listado extraíble (/exposiciones/ da 404). " +
      "Evaluada por Chrome, no por Apify. fixedLocation.",
    addedAt: "2026-10-12",
    fixedLocation: { location: "Las Condes", placeName: "Sala de Arte CCU", address: "Av. Vitacura 2680, Las Condes, Santiago" },
  },
  // Evaluadas 2026-10-12 con la lista de espacios de SAFA (grupo B:
  // espacios ya en venues sin fuente propia). Solo Sala de Arte CCU se
  // agregó por Instagram; GAM se resolvió como fuente web
  // (lib/known-sources.ts). Lo Matta Cultural ya es fuente (arriba) y El
  // Tranque / corporacionculturallb ya está removida (2026-09-28).
  //
  // museorallisantiago (Museo Ralli Santiago, Vitacura): marginal, NO por
  // ahora — 20 mil seguidores, 1.831 posts, muestras en alcance (Lorena
  // Córdova "Cuerpo Archivo", Paula Ceroni, Luis Zárate) pero los
  // captions no traen fechas ("Así se vivió la inauguración…", "¡Últimas
  // semanas de Luis Zárate!"; solo el horario del museo) y la web
  // (museoralli.cl, Joomla) tiene "Exposiciones anteriores" y noticias
  // con recaps, sin listado actual. Hoy solo arteinformado lo cubre
  // (2 eventos): la mayor brecha del grupo, sin canal con fechas.
  //
  // museodelamemoria (MMDH): marginal, NO por ahora — 485 mil
  // seguidores, 5.024 posts, publicación diaria: muestras temporales
  // reales ("Hilos de solidaridad en el exilio") entre noticias,
  // efemérides, cine y teatro; mmdh.cl/exposiciones necesita JavaScript.
  //
  // extensionculturaluc (Extensión Cultural UC, Alameda y Oriente):
  // marginal, NO por ahora — salas Huidobro/Gandarillas/Galería de Arte
  // pero también cine, ciclos (ej. "Francesco, una trilogía
  // cinematográfica": eje religioso) y promoción; extension.uc.cl da 403
  // a un fetch normal. Falta evaluar @galeriadearteuc.
  //
  // mut.cl (MUT, Mercado Urbano Tobalaba): NO — mercado y comida; las
  // "exposiciones" son de moda y lifestyle.
  //
  // mercadogrisgaleria (Mercado Gris, Isidora Goyenechea 3185): NO por
  // ahora — poco volumen; la muestra de SAFA dice "abierta de lunes a
  // viernes de 11:00 a 19:00", sin fechas.
  //
  // elenablanco953 (Taller Elena Blanco): NO — 16 posts, jornadas de
  // puertas abiertas.
  // El resto de la lista la aporta Daniel — una decisión editorial, igual
  // que cada fuente brillante nueva se evaluó una por una. Confirmar
  // pública y activa antes de agregar cada cuenta.
  //
  // Ronda 2026-10-23: cobertura de regiones fuera de la RM. Con el
  // crédito de Apify Starter que sobra por ciclo (~$9,5 de $19), Daniel
  // eligió sumar regiones en vez de otro país. Eventos vigentes por 100
  // mil habitantes: Antofagasta 0,3, Coquimbo 0,7, O'Higgins 1,0,
  // Tarapacá 1,1, Maule 1,2 (RM 4,5). Candidatas revisadas post por post
  // por Chrome, no por Apify.
  {
    username: "ccestacionantofagasta",
    note:
      "Evaluada 2026-10-23 (ronda de regiones). Centro Cultural Estación " +
      "Antofagasta, Barrio Histórico — 6,1 mil seguidores, 682 posts, muy " +
      "activa (~12 posts en la última semana, casi todos colaboraciones). " +
      "Exposición real vigente: MATERIA, Encuentro Juvenil de Artes " +
      "Visuales (co-post con bienal_saco, inaugurada 2026-10-17). Feed " +
      "mixto (festival de cómic Dibujona, música barroca, impro, ferias " +
      "ilustradas, talleres) — la curaduría filtra lo que no sea artes " +
      "visuales. Antofagasta era la región con menos cobertura por " +
      "habitante. fixedLocation.",
    addedAt: "2026-10-23",
    fixedLocation: { location: "Antofagasta", placeName: "Centro Cultural Estación Antofagasta" },
  },
  {
    username: "bienal_saco",
    note:
      "Evaluada 2026-10-23 (ronda de regiones). SACO, Bienal de Arte " +
      "Contemporáneo de Antofagasta — 12 mil seguidores, 1.490 posts, " +
      "feed casi todo de artes visuales: MATERIA (inaugurada 2026-10-17), " +
      "open call de SACO1.3 \"El Trópico de la Llama\" (exposición en el " +
      "Muelle Histórico Melbourne Clark), charlas de curaduría. " +
      "Convocatorias y charlas quedan fuera de alcance por la curaduría. " +
      "Sin fixedLocation: usa varias sedes (Estación, Melbourne Clark, " +
      "ex Molinera, San Pedro de Atacama).",
    addedAt: "2026-10-23",
  },
  {
    username: "nuga.utalca",
    note:
      "Evaluada 2026-10-23 (ronda de regiones). NUGA, galería de arte de " +
      "la Dirección de Extensión Cultural y Artística de la Universidad de " +
      "Talca, 1 Poniente 1141, Talca — 5,6 mil seguidores, 473 posts, " +
      "activa (varios posts por semana). Exposición real: \"Llévame\" " +
      "(inaugurada 2026-10-09, co-post con extension_utalca). Resto: " +
      "Sábados de Familia, itinerancias y talleres, que la curaduría " +
      "filtra. Cubre el lado galería de extension_utalca (no agregada " +
      "2026-09-04 por su cartelera mixta) sin ese ruido. fixedLocation.",
    addedAt: "2026-10-23",
    fixedLocation: { location: "Talca", placeName: "Galería NUGA", address: "1 Poniente 1141, Talca" },
  },
  {
    username: "culturauserena",
    note:
      "Evaluada 2026-10-23 (ronda de regiones), al límite. Cultura " +
      "USerena (Vinculación con el Medio, Universidad de La Serena) — 656 " +
      "seguidores, 145 posts, bajo volumen (costo casi cero). Su Sala de " +
      "Exposiciones es uno de los principales espacios de artes visuales " +
      "de La Serena y Coquimbo (Raúl Sotelo y Camila Molina en 2026), pero " +
      "en la muestra revisada solo 1 de 12 posts anuncia una inauguración " +
      "(2026-10-08); el resto son conciertos y coros. Coquimbo era la " +
      "segunda región con menos cobertura. Revisar su rendimiento real en " +
      "la próxima re-medición de cuentas y quitarla si no rinde. Sin " +
      "fixedLocation (sala, teatro y otros espacios del campus).",
    addedAt: "2026-10-23",
  },
  // Descartadas en la misma ronda (2026-10-23):
  // fotoantofagasta.baj — todos sus posts recientes son co-posts de
  // baj_antofagasta, que ya se sigue. puntodecultura (Sala Federico
  // Ramírez, Concepción) — sin posts desde febrero de 2026; su
  // programación sale ahora por concepcioncultural, ya seguida.
  // casapencopolitana — premios, coros y talleres, sin exposiciones.
  // museocolchagua — historia, arqueología y tienda, sin muestras de
  // arte. museodeantofagasta — cine, jazz y patrimonio; además ya lo
  // cubre museoschile.gob.cl (Red Nacional de Museos).
  // culturasanfernando y culturasantacruz — NO son chilenas (San
  // Fernando, Buenos Aires, y Santa Cruz, Madeira): verificar el país de
  // cualquier handle adivinado a partir del nombre de una comuna.
  // museoaraucania y centroculturalpalace siguen descartadas (ver sus
  // notas más arriba). O'Higgins, Tarapacá y Arica quedan sin candidata
  // nueva en esta ronda.
  //
  // Ronda 2026-11-22: segunda pasada de regiones, con el crédito de Apify
  // que sigue sobrando (~$9 usados de $19 por ciclo). Candidatas sacadas
  // del grafo de coautores (instagram_collab_edges) de las cuentas
  // regionales ya seguidas, más handles de espacios conocidos. Muestra de
  // los 12 posts más recientes de cada una, leídos sin login.
  {
    username: "ccmch_",
    note:
      "Evaluada 2026-11-22 (2ª ronda de regiones). Centro Cultural " +
      "Municipal de Chillán (misma corporación que " +
      "teatromunicipalchillanoficial, pero otro edificio y feed propio) — " +
      "21 mil seguidores, 2.080 posts, activa a diario. Hallada en el grafo " +
      "de coautores (40 co-posts con el Teatro). Encontró una exposición " +
      "que NO teníamos: inauguración de \"Los árboles están lejos pero un " +
      "día llegaremos a ser árbol\" (post del 2026-11-20). Resto del feed: " +
      "ópera, danza, rap, sala de ensayo y una feria de oficios, que la " +
      "curaduría filtra. fixedLocation.",
    addedAt: "2026-11-22",
    fixedLocation: { location: "Chillán", placeName: "Centro Cultural Municipal de Chillán" },
  },
  // Descartadas en la misma ronda (2026-11-22):
  // rancaguacultura — ~6 posts al día (con el tope de 5 posts de Apify se
  // perderían la mayoría), casi todo teatro, música y talleres; su única
  // expo en la muestra ya entró por casadelaculturarancagua, y
  // rancaguacultura.cl ya es fuente web. Seremis de las Culturas
  // (culturas_arica, culturas_atacama, culturasmaule, culturas.nuble) —
  // agenda institucional y de gobierno, 0 exposiciones propias en 48
  // posts. museo_de_constitucion — museo histórico municipal, visitas
  // escolares. direccioncreacionutalca — su única expo ya entró por
  // centroamigosdelarte. creoantofagasta — urbanismo y deporte.
  // culturaiquique — solo música. ruinasdehuanchaca — museo de sitio y
  // ciencia, sin muestras de arte. palacioastoreca — es un HOTEL en
  // Valparaíso, no el centro cultural de Iquique. culturaantofagasta — 1
  // de 12 posts de artes visuales (Franasovic 360°, proyección inmersiva
  // de marchantes.cl), resto música; volumen muy alto. O'Higgins y
  // Tarapacá siguen sin candidata nueva.
  //
  // 2026-12-05: dos espacios nuevos de Santiago que el equipo vio por DM
  // y no teníamos (ninguno era fuente IG ni web).
  {
    username: "centro.fotografia.imagen",
    note:
      "Evaluada 2026-12-05 en Chrome. Centro Metropolitano de la " +
      "Fotografía y la Imagen (CMFI), espacio nuevo de la Fundación " +
      "Cultural LOM en Concha y Toro 29, Santiago — 12 posts y 199 " +
      "seguidores al evaluarla, casi todos co-posts con lom_ediciones. " +
      "Su primera muestra (\"Susan Meiselas / Latinoamérica\", inaugurada " +
      "el 3-12) no la teníamos: se agregó a mano. lom_ediciones descartada " +
      "como fuente (editorial, >7.800 posts, casi todo libros); los " +
      "co-posts del CMFI aparecen igual en este feed. fixedLocation.",
    addedAt: "2026-12-05",
    fixedLocation: {
      location: "Santiago",
      placeName: "Centro Metropolitano de la Fotografía y la Imagen",
    },
  },
  {
    username: "cr.omo",
    note:
      "Evaluada 2026-12-05 en Chrome. (Cr) Cromo, Territorio de Creación, " +
      "espacio artista-run dirigido por Raimundo Edwards en Av. Lira 1441, " +
      "Matta Sur — 6 posts y 665 seguidores. Abrió el 5-12 con la colectiva " +
      "\"BIEN VEN IDA\" (21 artistas), que llegó por DM de Andrés Rakos y " +
      "se agregó a mano. Volumen bajo, pero es justo el circuito " +
      "independiente que no cubrimos. fixedLocation.",
    addedAt: "2026-12-05",
    fixedLocation: { location: "Santiago", placeName: "(Cr) Cromo" },
  },
  // Descartadas en la misma revisión (2026-12-05): archivosudp — cuenta
  // universitaria (472 posts) de archivo, visitas y actividades, con
  // expos ocasionales; su muestra de Lemebel se agregó a mano.
  // lom_ediciones — ver la nota del CMFI.
  //
  // Ronda 2026-12-19: tercera pasada de regiones, por las ocho más débiles
  // (Araucanía, Ñuble, Coquimbo, Maule, Arica, O'Higgins, Antofagasta,
  // Magallanes) más Aysén. ~30 cuentas leídas en el navegador sin login
  // (12 posts recientes cada una). Criterio: al menos una exposición en la
  // muestra que NO estuviera en events. O'Higgins se cubrió por web
  // (uoh.cl, known-sources.ts).
  {
    username: "museoaysen",
    note:
      "Evaluada 2026-12-19 (3ª ronda de regiones). Museo Regional de Aysén, " +
      "Coyhaique — 14 mil seguidores, 1.419 posts, pocos por semana. Ya " +
      "leemos su web (museoregionalaysen.gob.cl), pero ese día la cartelera " +
      "decía \"no hay eventos vigentes\" mientras su Instagram anunciaba " +
      "\"Contar el mar(itorio) II\", inaugurada el 18-12 y abierta todo el " +
      "verano: no la teníamos. Se suma a la web, no la reemplaza. Resto: " +
      "conciertos y visitas escolares. fixedLocation.",
    addedAt: "2026-12-19",
    fixedLocation: { location: "Coyhaique", placeName: "Museo Regional de Aysén" },
  },
  {
    username: "museoarrau",
    note:
      "Evaluada 2026-12-19 (3ª ronda de regiones). Museo Claudio Arrau León, " +
      "Chillán — 7,3 mil seguidores, 606 posts. Es un museo de música, pero " +
      "usa sus muros para muestras de artistas de la región: \"Fragmentos de " +
      "Ñuble, tomo 1\" (acuarelas, inaugurada el 17-12), que no teníamos. " +
      "También publica muestras de cierre de taller y jornadas de piano, que " +
      "la curaduría filtra. fixedLocation.",
    addedAt: "2026-12-19",
    fixedLocation: {
      location: "Chillán",
      placeName: "Museo Claudio Arrau León",
      address: "Claudio Arrau 558, Chillán",
    },
  },
  {
    username: "bibliotecaregionalantofagasta",
    note:
      "Evaluada 2026-12-19 (3ª ronda de regiones). Biblioteca Regional de " +
      "Antofagasta — 12 mil seguidores, 6.631 posts. Reabrió en diciembre de " +
      "2026 tras casi un año de obras, con sala de exposiciones propia. Dos " +
      "muestras vigentes que no teníamos: \"Colores del Norte\" (óleos, hasta " +
      "el 31-12) y una de arpilleras en el hall (hasta el 23-12). El resto " +
      "es fomento lector y lanzamientos de libros: revisar su rendimiento en " +
      "la próxima re-medición. fixedLocation.",
    addedAt: "2026-12-19",
    fixedLocation: {
      location: "Antofagasta",
      placeName: "Biblioteca Regional de Antofagasta",
      address: "Jorge Washington 2623, Antofagasta",
    },
  },
  {
    username: "centroculturaldelautaro",
    note:
      "Evaluada 2026-12-19 (3ª ronda de regiones), al límite. Centro " +
      "Cultural de Lautaro (Araucanía) — 2 mil seguidores, 586 posts. Tiene " +
      "exposiciones en el hall: \"Raíces\", esculturas en madera nativa (hasta " +
      "el 30-12), que no teníamos; \"Paisaje y Territorio\" (octubre) nos " +
      "había llegado solo por galeriauct. Feed mixto (danza, circo, " +
      "conciertos) y 1 de 12 posts sobre una muestra: quitarla si no rinde " +
      "en la próxima re-medición. fixedLocation.",
    addedAt: "2026-12-19",
    fixedLocation: { location: "Lautaro", placeName: "Centro Cultural de Lautaro" },
  },
  {
    username: "bodegonlosvilos",
    note:
      "Evaluada 2026-12-19 (3ª ronda de regiones). Bodegón Cultural Los " +
      "Vilos (Coquimbo) — 6,4 mil seguidores, 938 posts, ~2 por semana. Sala " +
      "de arte contemporáneo con residencias y exposiciones todo el año; sus " +
      "dos muestras anteriores nos llegaron de rebote (galerianac, " +
      "chilecultura). La vigente, abierta el 3-12 y hasta el 26-12, no la " +
      "teníamos. También danza y coros. fixedLocation.",
    addedAt: "2026-12-19",
    fixedLocation: { location: "Los Vilos", placeName: "Bodegón Cultural Los Vilos" },
  },
  {
    username: "mmborgatello",
    note:
      "Evaluada 2026-12-19 (3ª ronda de regiones), al límite. Museo " +
      "Salesiano Maggiorino Borgatello, Punta Arenas — 2,7 mil seguidores, " +
      "92 posts en total (costo casi cero). Museo de historia y etnografía, " +
      "pero el 15-12 abrió una sala de exposiciones temporales con \"Umbral\" " +
      "(fotografías y registros sonoros de 1919-1924, hasta el 28-2), que no " +
      "teníamos. Magallanes tenía una sola cuenta propia. fixedLocation.",
    addedAt: "2026-12-19",
    fixedLocation: { location: "Punta Arenas", placeName: "Museo Salesiano Maggiorino Borgatello" },
  },
  // Descartadas en la misma ronda (2026-12-19):
  // Sin exposiciones en la muestra — centroculturalplc (música),
  // vinculacion_ufro (teatro, poesía, gestión; su Sala de Artes sí programa,
  // mirar de nuevo en marzo), ext_ucm (coro y cine; ídem, tiene galerías en
  // Talca y Curicó), corporaciondeculturatalca, cecreaporvenir,
  // culturasmagallanes (agenda de la Seremi), bibliotecaregionaldeaysen,
  // la_uoh (admisión y deportes: sus muestras salen en uoh.cl).
  // Solo muestras escolares o de museo — museolimari, laideacultural
  // (espacio comunitario, casi todo posts de terceros),
  // museoregionaldemagallanes (cerrado al público desde 2023), museoarica
  // (historia local), campusvillarricauc (ilustración en su biblioteca).
  // Todo llega ya por cuentas seguidas — vis_ex.lab y curatorialencontexto
  // (co-posts de komespaciocreacion), arteypuntocl (Judas, Casa Varas),
  // artes_visuales_uctemuco (docencia; las muestras van por galeriauct).
  // Muertas o en pausa — culturaangol (2022), ovallecultura (2016),
  // casaazuldelarte (Punta Arenas, cerrada desde enero de 2026),
  // galeriachilearte (Coquimbo: efemérides, sin muestra fechada).
  // extension_utalca — sigue descartada por su cartelera mixta, pero tenía
  // una muestra que no nos llegó por nuga.utalca: candidata a reconsiderar.
  // calamacultural — sigue removida (decisión del 2026-09-28): 1 de 12 posts
  // anunciaba una muestra en su Galería Pablo Neruda. Arica y Maule quedan
  // sin candidata nueva.
  // Ronda 2026-12-20: lugares que salieron en la primera medición de
  // cobertura (exposiciones que la prensa publicó y no teníamos).
  {
    username: "ccbosquenativo",
    note:
      "Evaluada 2026-12-20. Centro Cultural Bosque Nativo, Puerto Varas — " +
      "13 mil seguidores, 2.121 posts, ~2 por semana, casi todos de " +
      "exposiciones con fechas en el texto. Tres muestras vigentes que no " +
      "teníamos (Bororo, Daniela Vera, Alexia Karamanos; 15-12 al 30-1). Sin " +
      "fixedLocation: también anuncia muestras en otras sedes (Hotel Wyndham).",
    addedAt: "2026-12-20",
  },
  {
    username: "artmatanzas",
    note:
      "Evaluada 2026-12-20. Art Matanzas, Navidad (O'Higgins) — 424 " +
      "seguidores, 29 posts (costo casi cero). Temporada de encuentros con " +
      "exposición, fecha y hora (Leonardo Portus 12-11, Fab Ciraolo 10-12); " +
      "no teníamos ninguno. Sin fixedLocation: cambia de sede.",
    addedAt: "2026-12-20",
  },
  {
    username: "museoregionaliquique",
    note:
      "Evaluada 2026-12-20. Museo Regional de Iquique — 9,4 mil seguidores, " +
      "857 posts. Sus muestras nos llegaban solo por terceros y se perdió " +
      "\"Configuraciones Objetuales\" (noviembre). Anuncia inauguraciones con " +
      "fecha y hora; también muestras escolares, que la curaduría filtra. " +
      "fixedLocation.",
    addedAt: "2026-12-20",
    fixedLocation: { location: "Iquique", placeName: "Museo Regional de Iquique" },
  },
  // Descartadas en la misma ronda: centralclasista (sindical), ioio.code y
  // emergentecult.cl (una muestra aislada), teatrodellago (música; su web sí
  // sirve, ver known-sources.ts). Sin cuenta encontrada: Sala El Farol UV,
  // CC Santa Inés (La Serena), CC Atacama (Copiapó), cultura Victoria.
  // Segunda pasada del mismo día, sobre los espacios que faltaban en
  // noviembre y diciembre. Entraron por su web (known-sources.ts):
  // casadelartediegorivera (Puerto Montt) y ovalle_cultura. Descartadas:
  // galeriapuerto (Puerto Montt: 93 posts, casi todo talleres; sus muestras
  // las anuncia cada artista), espacioceniza (talleres y murales),
  // casonadelasartes (Talca, sin posts desde 2022), culturalareina (cartelera
  // mixta), fragmentosdebosque (Valdivia, 0 posts). Sin cuenta encontrada:
  // Galería Garbo Goliardo (Las Condes, abrió en noviembre de 2026), Galería
  // Dasien (Ovalle), CASALAB (Talca), Egaña 60 (Puerto Montt), Casa Roja (La
  // Serena). artesaniasdechile sigue pendiente de decisión editorial.
  // Ronda 2026-12-29: la semana del 30-12 al 06-01 parecía vacía y una
  // búsqueda a mano encontró inauguraciones reales en estas tres cuentas.
  // A comienzos de enero se concentran las muestras de egreso de las
  // escuelas de arte (dentro del alcance; las de cierre de taller, no).
  {
    username: "arte.udp",
    note:
      "Evaluada 2026-12-29. Escuela de Arte de la Universidad Diego " +
      "Portales. Anuncia \"Carácter\", su muestra anual de egreso, con " +
      "fecha, hora y cierre (2027: 5 de enero 19:00, República 180); no la " +
      "teníamos. También publica admisión y vida universitaria, que la " +
      "curaduría filtra. Sin fixedLocation: comparte actividades en otras " +
      "sedes.",
    addedAt: "2026-12-29",
  },
  {
    username: "escuelaarteuc",
    note:
      "Evaluada 2026-12-29. Escuela de Arte UC. Anuncia \"Ad Portas\", su " +
      "muestra de egreso, con fecha, hora y lugar (7 de enero 19:00, Campus " +
      "Oriente); no la teníamos aunque seguimos espaciovilches y " +
      "galeriamacchina, del mismo campus. Sin fixedLocation: también " +
      "difunde muestras de sus académicos y egresados en otras sedes.",
    addedAt: "2026-12-29",
  },
  {
    username: "culto_zapallar",
    note:
      "Evaluada 2026-12-29. CULTO, muestra colectiva anual de cerca de 60 " +
      "artistas en el Teatro de Zapallar — 2.599 seguidores, 103 posts. " +
      "Inaugura a comienzos de enero (XI edición: 2 de enero de 2027, " +
      "19:30); casi sin actividad el resto del año, costo mínimo. Sin " +
      "fixedLocation: hace actividades paralelas en otros locales.",
    addedAt: "2026-12-29",
  },
];
