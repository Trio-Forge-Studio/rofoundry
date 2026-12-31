import type { Messages } from "../en/index.ts";

export const site = {
  skipToContent: "Aller au contenu",
  mainNav: "Principale",
  home: "Accueil Rofoundry",
  asking: "Demander",
  making: "Créer",
  publishing: "Publier",
  price: "Prix",
  menu: "Menu",
  faq: "FAQ",
  account: "Compte",
  signIn: "Se connecter",
  getRofoundry: "Obtenir Rofoundry",
  byline: "Rofoundry par Trio Forge Studio",
  notAffiliated: "Rofoundry n’est pas affilié à Roblox.",
  privacy: "Confidentialité",
  terms: "Conditions",
  language: "Langue",
  notFound: "Cette page n’existe pas.",
  impersonating: (email: string) => `Connecté en tant que ${email}`,
  stopImpersonating: "Retour à l’administration",
} satisfies Messages["site"];
