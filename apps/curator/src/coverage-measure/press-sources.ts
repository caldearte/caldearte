// Press read by the monthly coverage measurement: outlets that are NOT
// among our own sources (known-sources.ts, google alerts), so they are an
// independent sample of what opened. ~400 newspapers, radios, magazines and
// university news sites were tried on 2026-12-20; the ones absent here
// block automated reading, offer no way to search, or no longer publish.
// Print magazines are here through their websites.
//
// Excluded because they are our own sources: arteallimite.com,
// arteinformado.com, elmostrador.cl, noticias.udec.cl, uchile.cl, uoh.cl.
export interface PressSource {
  host: string;
  // "api": WordPress's public REST API. "rss": the site keeps the API
  // closed but publishes its search as a feed, with the full text.
  via: "api" | "rss";
}

const API_HOSTS = [
  // Santiago y nacionales
  "www.culturizarte.cl", "elperiodista.cl", "elmaipo.cl", "eldiariodesantiago.cl", "nuevopoder.cl", "portalinnova.cl",
  "elsiglo.cl", "www.elclarin.cl", "radionuevomundo.cl", "www.lanacion.cl", "www.concierto.cl", "www.elinformador.cl",
  "santiagocultura.cl", "chileestuyo.cl", "www.disfrutasantiago.cl", "radiojgm.uchile.cl",
  // Revistas
  "artishockrevista.com", "lapanera.cl", "palabrapublica.uchile.cl", "revistasantiago.cl", "www.revistavelvet.cl",
  "www.zancada.com", "joiamagazine.com", "endemico.org", "revistaoropel.cl",
  // Universidades (sus galerías y las de sus artistas)
  "uft.cl", "www.udp.cl", "www.uahurtado.cl", "www.umce.cl", "noticias.unab.cl",
  // Arica y Parinacota
  "www.aricaldia.cl", "www.arica365.cl",
  // Tarapacá
  "edicioncero.cl", "radiopaulina.cl", "www.elreporterodeiquique.com", "diariolongino.cl", "elsoldeiquique.cl", "iquiquetv.cl",
  // Antofagasta
  "antofacity.com", "www.diarioantofagasta.cl", "www.antofagastanoticias.cl", "antofagastaaldia.cl",
  // Atacama
  "atacamanoticias.cl", "www.tierramarillano.cl",
  // Coquimbo
  "laserenaonline.cl", "elserenense.cl", "ovallehoy.cl", "www.elovallino.cl", "www.semanariotiempo.cl",
  // Valparaíso
  "g5noticias.cl", "www.observador.cl", "www.epicentrochile.com", "www.elproa.cl",
  // O'Higgins
  "www.elrancaguino.cl", "elcachapoal.cl", "www.lanoticia.cl",
  // Maule
  "analizamaule.cl", "www.diarioelcentro.cl", "www.diariotalca.cl", "www.maulehoy.cl", "atentos.cl", "vivimoslanoticia.cl",
  // Ñuble
  "ladiscusion.cl", "nubledigital.cl",
  // Biobío
  "www.ucsc.cl", "noticias.ubiobio.cl", "radioudec.cl", "biobionoticias.cl", "revistanos.cl",
  // La Araucanía
  "araucanianoticias.cl", "temucodiario.cl", "clave9.cl", "www.malleco7.cl",
  // Los Ríos y Los Lagos
  "www.noticiaslosrios.cl", "rioenlinea.cl", "masquecultura.cl", "elinsular.cl", "elcalbucano.cl", "www.elregionalista.cl",
  // Aysén
  "aysenahora.cl", "radiosantamaria.cl", "radioventisqueros.cl",
  // Magallanes
  "www.ovejeronoticias.cl", "laprensaaustral.cl", "elmagallanico.com",
];

const RSS_HOSTS = [
  "radio.uchile.cl", // nacional
  "www.radiosago.cl", // Los Lagos
  "www.tehuelchenoticias.cl", // Aysén
];

export const PRESS_SOURCES: readonly PressSource[] = [
  ...API_HOSTS.map((host) => ({ host, via: "api" as const })),
  ...RSS_HOSTS.map((host) => ({ host, via: "rss" as const })),
];
