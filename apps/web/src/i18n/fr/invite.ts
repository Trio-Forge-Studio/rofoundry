import type { Messages } from "../en/index.ts";

export const invite = {
  title: "Votre licence Rofoundry",
  heading: "Une licence Rofoundry pour vous",
  forEmail: (email: string) => `Une licence à vie pour ${email}.`,
  createAccount: "Créer votre compte",
  signIn: "Se connecter pour l’accepter",
  accept: "Accepter la licence",
  accepted: "Rofoundry est à vous.",
  goToAccount: "Aller à votre compte",
  wrongAccount: (email: string, current: string) =>
    `Cette licence est pour ${email}. Vous êtes connecté avec ${current}.`,
  signOut: "Se déconnecter",
  invalid: "Ce lien n’est pas valide.",
  expired: "Ce lien a expiré.",
  taken: "Cette licence a déjà été acceptée.",
  acceptFailed: "Impossible d’accepter la licence. Veuillez réessayer.",
} satisfies Messages["invite"];
