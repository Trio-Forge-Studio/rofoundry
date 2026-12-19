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
  map: {
    game: "Crystal Rush",
    groups: {
      progression: "Progression",
      economy: "Économie",
      interface: "Interface",
      gameplay: "Gameplay",
    },
    features: {
      startingScore: {
        name: "Score de départ",
        description: "Chaque nouveau joueur commence avec 0 cristal.",
      },
      savedProgress: {
        name: "Sauvegarde",
        description:
          "Sauvegarde les cristaux de chaque joueur quand il quitte la partie et les recharge à son retour.",
      },
      duplicateProtection: {
        name: "Anti-doublons",
        description: "Accorde chaque achat une seule fois, même si Roblox renouvelle la demande.",
      },
      purchaseRewards: {
        name: "Récompenses d’achat",
        description: "Donne des cristaux pour chaque produit de développeur acheté par un joueur.",
      },
      animatedNumbers: {
        name: "Nombres animés",
        description:
          "Fait défiler un nombre jusqu’à sa nouvelle valeur au lieu de changer d’un coup.",
      },
      scoreDisplay: {
        name: "Affichage du score",
        description: "Affiche les cristaux du joueur en haut de l’écran.",
      },
      tapToCount: {
        name: "Collecte au toucher",
        description: "Ajoute des cristaux chaque fois que le joueur touche un cristal.",
      },
      pointsPerTap: {
        name: "Gain par toucher",
        description: "Chaque toucher rapporte 1 cristal.",
      },
    },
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
