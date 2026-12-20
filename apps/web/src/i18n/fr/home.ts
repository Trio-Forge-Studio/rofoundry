import type { Messages } from "../en/index.ts";

export const home = {
  seo: {
    title: "Rofoundry | Créez des jeux Roblox avec l’IA",
    description:
      "Créez votre propre jeu Roblox avec l’IA. Décrivez le gameplay, générez des objets 3D, concevez les menus et choisissez quand publier. Pas besoin de savoir coder.",
    socialDescription:
      "Transformez votre idée en un jeu Roblox auquel jouer avec vos amis. Pas besoin de savoir coder.",
    imageAlt: "Un coureur traverse un pont qui s’effondre dans une immense fonderie.",
  },
  story: {
    eyebrow: "Pas besoin de savoir coder",
    title: "Créez votre propre",
    titleAccent: "jeu Roblox.",
    tagline: "Décrivez le jeu de vos rêves. Jouez-y avec vos amis.",
    exploreFeatures: "Découvrir les fonctionnalités",
    requestLabel: "Voix et discussion",
    requestTitle: "Commencez par",
    requestTitleAccent: "une phrase.",
    requestBeforeKey: "Écrivez ce que vous voulez voir se produire ou maintenez",
    dictationKey: "Ctrl droite",
    requestAfterKey:
      "pour le dicter. Testez la modification dans Roblox Studio, puis demandez la suivante.",
  },
  features: {
    label: "Fonctionnalités de Rofoundry",
    parallelLabel: "Développement en parallèle · Exemple",
    parallelTitle: "Créez plusieurs fonctionnalités en parallèle.",
    parallelBody:
      "Confiez chaque fonctionnalité à sa propre discussion avec Claude Code ou Codex. Lancez-en autant que vous voulez dans des copies distinctes de votre jeu, puis choisissez les modifications à garder.",
    parallelAlt:
      "Un pizzaïolo apporte une pizza à un livreur dans une ville balnéaire tout en blocs.",
    parallelClaudeRequest: "Ajouter des fours plus rapides.",
    parallelCodexRequest: "Donner des pourboires aux livreurs.",
    propsLabel: "Création 3D · Exemple",
    propsTitle: "Créez vos propres objets.",
    propsBody:
      "Décrivez un cristal, une caisse ou un sapin. Rofoundry utilise Blender pour créer un modèle 3D que vous pouvez faire pivoter et enregistrer pour votre jeu. Faites glisser le cristal pour le faire tourner.",
    mapLabel: "Carte du jeu · Exemple",
    mapTitle: "Voyez ce que touche une modification.",
    mapBody:
      "Remontez du score affiché à l’écran jusqu’aux règles qui le mettent à jour et l’enregistrent. Sélectionnez Affichage du score, puis Sauvegarde, pour voir ce qui utilise aussi ce score avant de le modifier.",
    interfaceLabel: "Aperçus d’interface · Exemple",
    interfaceTitle: "Quel rendu sur un téléphone ?",
    interfaceBody:
      "Prévisualisez l’interface de votre jeu sur différents écrans. Sélectionnez Turbo pour voir comment épingler une note à un bouton pour votre IA.",
  },
  publish: {
    label: "Publication",
    title: "Vous choisissez",
    titleAccent: "ce qui est mis en ligne.",
    body: "Testez d’abord la mise à jour dans un emplacement Roblox à part. Quand elle vous convient, approuvez cette même version pour vos joueurs. Votre projet reste sur votre PC.",
  },
  license: {
    label: "Tarif",
    title: "Licence à vie.",
    updates: "Mises à jour de Rofoundry incluses",
    devices: "Jusqu’à 3 ordinateurs à la fois",
    refund: "14 jours pour se faire rembourser",
    separate: "Le forfait Claude Code ou Codex est vendu séparément.",
    payment: "Paiement unique · TVA incluse",
    buy: "Acheter Rofoundry",
    requirements: "Voir ce qu’il vous faut",
  },
  faq: {
    title: "Avant de commencer",
    questions: {
      coding: {
        question: "Faut-il savoir coder ?",
        answer:
          "Non. Commencez par une phrase qui décrit ce que font les joueurs dans votre jeu. Une fois que vous y avez joué, demandez des modifications dans la même discussion.",
      },
      setup: {
        question: "De quoi ai-je besoin pour commencer ?",
        answer:
          "Il vous faut un PC Windows x64, Roblox Studio, Git et votre propre compte Claude Code ou Codex. Connectez-vous à Studio pour ouvrir votre jeu.",
      },
      assets: {
        question: "Puis-je aussi créer les visuels et les sons ?",
        answer:
          "Oui. Créez des icônes dans Rofoundry, des modèles 3D avec Blender, ou connectez ElevenLabs pour les effets sonores et la musique. La bibliothèque de votre jeu conserve les versions que vous enregistrez.",
      },
      license: {
        question: "Que comprend la licence ?",
        answer:
          "L’achat unique vous donne un accès à vie à Rofoundry. Votre forfait Claude Code ou Codex est distinct. Les services optionnels comme ElevenLabs vous facturent directement.",
      },
      storage: {
        question: "Où est stocké mon jeu ?",
        answer:
          "Les fichiers de votre jeu restent sur votre PC. Vous choisissez quand partager votre jeu, et Rofoundry vous demande votre accord avant chaque importation sur Roblox.",
      },
    },
  },
} satisfies Messages["home"];
