import type { Messages } from "../en/index.ts";

export const demos = {
  composer: {
    label: "Démo de la zone de saisie de Rofoundry",
    prefix: "Faites tomber chaque pierre",
    request: "Faites tomber chaque pierre une seconde après que je marche dessus.",
    example: (request: string) => `Exemple de demande dans Rofoundry. ${request}`,
    listening: "Écoute…",
    effort: "Faible",
    mode: "Supervisé",
    typing: "Clavier",
    showTyping: "Afficher la saisie au clavier",
    voice: "Voix",
    showVoice: "Afficher la saisie par la voix",
    replay: "Rejouer la démo",
    resume: "Reprendre",
    pause: "Pause",
  },
  model: {
    label: "Démo de modèle 3D de Rofoundry",
    name: "Amas de cristaux",
    prompt: "Amas de cristaux violets sur un socle rocheux",
    drag: "Faites glisser pour pivoter",
  },
  interface: {
    label: "Aperçu de l’interface de course",
    screen: "Écran",
    devices: { Desktop: "Ordinateur", Tablet: "Tablette", Phone: "Téléphone" },
    picture: "Un jeu de karting tout en blocs sur un circuit tropical.",
    lap: "TOUR",
    ordinal: "e",
    boost: "Turbo",
    note: "Agrandissez-le pour qu’il soit plus facile à toucher.",
  },
} satisfies Messages["demos"];
