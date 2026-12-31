import type { Paintable, Vocabulary } from "./ask.ts";

const things: Record<Paintable, { label: string; subject: string; plural: boolean }> = {
  scarf: { label: "Écharpe", subject: "L’écharpe est", plural: false },
  sea: { label: "Mer", subject: "La mer est", plural: false },
  bridge: { label: "Plateformes", subject: "Les plateformes sont", plural: true },
};
// These colours come from nouns and stay as they are in the plural.
const invariable = new Set(["orange", "marron", "turquoise", "lilas", "vert menthe"]);

export const fr: Vocabulary = {
  changes: {
    night: {
      match: /\b(nuit|minuit|obscurite|sombre)\b/,
      label: "Nuit",
      reply: "Il fait nuit.",
      saw: "Il fait bien nuit",
    },
    sunset: {
      match: /\b(coucher|crepuscule|aube|aurore|lever du soleil|soir(ee)?)\b/,
      label: "Coucher de soleil",
      reply: "Le soleil se couche.",
      saw: "Le soleil est bas",
    },
    day: {
      match: /\b(jour(nee)?|matin|midi|ensoleille|soleil)\b/,
      label: "Plein jour",
      reply: "Il fait de nouveau jour.",
      saw: "Il fait jour",
    },
    dragon: {
      match: /\b(dragons?|wyvernes?|serpents?|monstres?|boss)\b/,
      label: "Un dragon",
      reply: "Un dragon vole derrière l’obby.",
      saw: "Le dragon reste derrière l’obby",
    },
    gravity: {
      match:
        /\b(gravite|apesanteur|flott\w+|lune|espace|astronaute|saut\w* (plus )?haut|rebond\w*)\b/,
      label: "Gravité réduite",
      reply: "La gravité est divisée par trois.",
      saw: "Les sauts durent plus longtemps",
    },
    fast: {
      match: /\b(vite|vitesse|rapide\w*|acceler\w*|turbo|sprint)\b/,
      label: "Plus vite",
      reply: "Ça va plus vite.",
      saw: "La course est plus rapide",
    },
    slow: {
      match: /\b(lent\w*|ralenti\w*)\b/,
      label: "Ralenti",
      reply: "C’est ralenti.",
      saw: "La course est plus lente",
    },
    giant: {
      match: /\b(geante?s?|enormes?|immenses?|gros(se)?|plus grande?|titan)\b/,
      label: "Avatar géant",
      reply: "Vous êtes immense.",
      saw: "Le géant tient sur les plateformes",
    },
    tiny: {
      match: /\b(petite?s?|minuscules?|mini|retreci\w*)\b/,
      label: "Avatar minuscule",
      reply: "Vous êtes minuscule.",
      saw: "Les petites jambes passent les trous",
    },
    kart: {
      match: /\b(karts?|voitures?|course|pilote\w*|condui\w*|vehicules?|bolide)\b/,
      label: "Un kart",
      reply: "Le kart est prêt. Il saute aussi.",
      saw: "Le kart roule et saute",
    },
    duck: {
      match: /\b(canards?|canetons?|animal|animaux|chiens?|chats?|poules?|compagnon)\b/,
      label: "Un canard",
      reply: "Un canard vous suit.",
      saw: "Le canard suit",
    },
    friends: {
      match:
        /\b(amis?|amies?|copains?|copines?|potes?|multijoueurs?|joueurs|ensemble|equipe|tout le monde)\b/,
      label: "Trois amis",
      reply: "Bea, Tom et Ada sont là.",
      saw: "Bea, Tom et Ada sont tous arrivés",
    },
    trees: {
      match: /\b(arbres?|sapins?|pins?|forets?|jungle|nature|jardin)\b/,
      label: "Des sapins",
      reply: "Des sapins poussent sur les plateformes.",
      saw: "Les sapins ne gênent personne",
    },
    crown: {
      match: /\b(couronnes?|roi|reine|chapeaux?|prince|princesse|royale?)\b/,
      label: "Une couronne",
      reply: "Sacre terminé.",
      saw: "La couronne tient en place",
    },
    pizza: {
      match: /\b(pizzas?|pizzeria)\b/,
      label: "Pluie de pizzas",
      reply: "Il pleut des pizzas.",
      saw: "Les pizzas tombent sur les plateformes",
    },
    donuts: {
      match: /\b(donuts?|beignets?|bonbons?|gateaux?|cookies?|nourriture)\b/,
      label: "Pluie de donuts",
      reply: "Il pleut des donuts.",
      saw: "Les donuts tombent sur les plateformes",
    },
    snow: {
      match: /\b(neige\w*|hiver|noel|blizzard)\b/,
      label: "Neige",
      reply: "Il neige.",
      saw: "Il neige",
    },
    stars: {
      match: /\b(etoiles?|meteores?|pieces?|argent)\b/,
      label: "Pluie d’étoiles",
      reply: "Il pleut des étoiles.",
      saw: "Il pleut des étoiles",
    },
    hearts: {
      match: /\b(coeurs?|amour)\b/,
      label: "Pluie de cœurs",
      reply: "Il pleut des cœurs.",
      saw: "Il pleut des cœurs",
    },
    crystals: {
      match: /\b(cristal|cristaux|gemmes?|diamants?|tresors?|grottes?)\b/,
      label: "Des cristaux",
      reply: "Des cristaux poussent sur les plateformes.",
      saw: "Les cristaux ne gênent personne",
    },
    fireworks: {
      match: /\b(feux? d artifices?|explos\w*|fete)\b/,
      label: "Feux d’artifice",
      reply: "Feux d’artifice au-dessus de l’obby.",
      saw: "Les feux d’artifice partent",
    },
    hard: {
      match: /\b(difficiles?|durs?|dure|durcir|impossible|plus de trous)\b/,
      label: "Trous plus larges",
      reply: "Les trous sont plus larges.",
      saw: "Tous les trous se passent",
    },
    rainbow: {
      match: /\b(arc en ciel|arc-en-ciel|colore\w*|multicolores?)\b/,
      label: "Plateformes arc-en-ciel",
      reply: "Les plateformes sont arc-en-ciel.",
      saw: "Les plateformes sont arc-en-ciel",
    },
    water: {
      match: /\b(eau|ocean)\b/,
      label: "De l’eau",
      reply: "La mer est faite d’eau.",
      saw: "La mer est faite d’eau",
    },
    slime: {
      match: /\b(slime|acide)\b/,
      label: "Du slime",
      reply: "La mer est faite de slime.",
      saw: "La mer est faite de slime",
    },
    lava: {
      match: /\blave\b/,
      label: "De la lave",
      reply: "La mer est faite de lave.",
      saw: "La lave fonctionne",
    },
    ice: {
      match: /\b(glaces?|glacees?|gelees?|verglas)\b/,
      label: "Plateformes de glace",
      reply: "Les plateformes sont en glace.",
      saw: "Les plateformes sont en glace",
    },
  },
  colors: [
    { match: /\brouges?\b/, hex: "#ff4b4b", name: "rouge" },
    { match: /\boranges?\b/, hex: "#ff8a3c", name: "orange" },
    { match: /\bjaunes?\b/, hex: "#ffd23f", name: "jaune" },
    { match: /\b(en or|dore(e|s|es)?)\b/, hex: "#ffc83d", name: "dorée" },
    { match: /\bmenthe\b/, hex: "#8eeac4", name: "vert menthe" },
    { match: /\bverte?s?\b/, hex: "#3fbf8a", name: "verte" },
    { match: /\b(cyan|turquoises?)\b/, hex: "#48d3ef", name: "turquoise" },
    { match: /\bbleue?s?\b/, hex: "#4b8bff", name: "bleue" },
    { match: /\b(violet(te)?s?|mauves?)\b/, hex: "#8a5be8", name: "violette" },
    { match: /\blilas\b/, hex: "#bc9aff", name: "lilas" },
    { match: /\b(roses?|magenta)\b/, hex: "#ff7fa6", name: "rose" },
    { match: /\bblanc(he)?s?\b/, hex: "#ffffff", name: "blanche" },
    { match: /\bnoire?s?\b/, hex: "#2a2438", name: "noire" },
    { match: /\b(marrons?|brune?s?)\b/, hex: "#9a6a4d", name: "marron" },
    { match: /\b(argentee?s?|grise?s?)\b/, hex: "#cfd3e2", name: "argentée" },
  ],
  things: {
    scarf: /\b(echarpe|cape|ruban)\b/,
    sea: /\b(mer|lave|eau|ocean|riviere|slime|lac|liquide)\b/,
    bridge:
      /\b(pont|blocs?|briques?|pierres?|sol|chemin|route|monde|tout|carte|plateformes?|obby|parcours)\b/,
  },
  painted: (thing, color) => {
    const { label, subject, plural } = things[thing];
    const agreed = plural && !invariable.has(color) ? `${color}s` : color;
    return { label: `${label} ${agreed}`, reply: `${subject} ${agreed}.` };
  },
  clear:
    /\b(recommence\w*|reinitialise\w*|remet\w* a zero|(efface|enleve|supprime|retire)\w* tout)\b/,
  undo: /\b(annule\w*|reviens en arriere)\b/,
  remove: /\b(enleve\w*|retire\w*|supprime\w*|arrete\w*|desactive\w*|sans)\b/,
  filler:
    /^(s['’]il te pla[iî]t |je veux |fais |ajoute |cr[ée]e |mets |donne-moi )+(une? |des |du |de la |les? |la )?/i,
  quote: (words) => `« ${words} »`,
  replies: {
    cleared: "Retour à la première version.",
    undone: "C’est annulé.",
    removed: "C’est enlevé.",
    removedLast: "La dernière modification est enlevée.",
    several: (count) => `${count} modifications faites.`,
    unknown: "Pour ça, il faut la vraie application. Voici vos mots en blocs.",
    signSeen: "Les mots sont en place",
  },
};
