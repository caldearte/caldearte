// Press read by the monthly coverage measurement: outlets that are NOT
// among our own sources (known-sources.ts, google alerts), so they are an
// independent sample of what opened. All of them serve WordPress's public
// REST API; tried 2026-12-20 against ~42 regional outlets, the ones absent
// here had no API or returned nothing. Santiago is thin on purpose: most of
// its press is either ours already or has no API; culturizarte.cl covers it.
// arteallimite.com, elmostrador.cl: excluded, they are our own sources.
export const PRESS_HOSTS: readonly string[] = [
  "edicioncero.cl", // Tarapacá
  "radiopaulina.cl", // Tarapacá
  "antofacity.com",
  "www.diarioantofagasta.cl",
  "www.antofagastanoticias.cl",
  "antofagastaaldia.cl",
  "atacamanoticias.cl",
  "www.tierramarillano.cl", // Atacama
  "laserenaonline.cl",
  "g5noticias.cl", // Valparaíso
  "www.elrancaguino.cl",
  "analizamaule.cl",
  "www.diarioelcentro.cl", // Maule
  "ladiscusion.cl", // Ñuble
  "araucanianoticias.cl",
  "temucodiario.cl",
  "masquecultura.cl", // Los Ríos y Los Lagos
  "www.noticiaslosrios.cl",
  "elinsular.cl", // Los Lagos
  "www.ovejeronoticias.cl", // Magallanes
  "www.culturizarte.cl", // nacional
];
