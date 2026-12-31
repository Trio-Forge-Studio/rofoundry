import type { ReactNode } from "react";

import type { Messages } from "../en/index.ts";

export const auth = {
  title: "Compte Rofoundry",
  name: "Nom",
  namePlaceholder: "Votre nom",
  email: "Adresse e-mail",
  emailPlaceholder: "vous@exemple.com",
  password: "Mot de passe",
  currentPassword: "Mot de passe actuel",
  newPassword: "Nouveau mot de passe",
  confirmPassword: "Confirmer le mot de passe",
  passwordPlaceholders: {
    currentPassword: "Saisissez votre mot de passe",
    password: "Créez un mot de passe",
    confirm: "Saisissez-le de nouveau",
  },
  // Every password label is masculine: « mot de passe », « nouveau mot de passe »…
  showPassword: (label: string) => `Afficher le ${label.toLowerCase()}`,
  hidePassword: (label: string) => `Masquer le ${label.toLowerCase()}`,
  showConfirmation: "Afficher la confirmation du mot de passe",
  hideConfirmation: "Masquer la confirmation du mot de passe",
  minLength: (count: number) => `${count} caractères minimum`,
  forgotPasswordLink: "Mot de passe oublié ?",
  passwordsDiffer: "Les mots de passe ne correspondent pas.",
  pleaseWait: "Veuillez patienter…",
  challengeInProgress: "Vérification de sécurité en cours",
  challenge: {
    expired: "La vérification de sécurité a expiré. Veuillez réessayer.",
    failed: "La vérification de sécurité a échoué. Veuillez réessayer.",
    unavailableResend:
      "Impossible de charger la vérification de sécurité. Essayez de renvoyer l’e-mail.",
    unavailableRefresh:
      "Impossible de charger la vérification de sécurité. Actualisez la page pour réessayer.",
  },
  resend: "Renvoyer l’e-mail de confirmation",
  resent: "Un nouveau lien vous a été envoyé par e-mail.",
  signIn: {
    heading: "Bon retour parmi nous",
    newHere: "Pas encore de compte ?",
    createAccount: "Créer un compte",
    invalidLink:
      "Ce lien de confirmation n’est pas valide ou a expiré. Connectez-vous pour en demander un autre.",
    verified: "Adresse e-mail confirmée",
    submit: "Se connecter",
  },
  signUp: {
    heading: "Créer un compte",
    haveAccount: "Vous avez déjà un compte ?",
    signIn: "Se connecter",
    checkEmail: "Consultez vos e-mails",
    sent: (address: string) =>
      `Ouvrez le lien envoyé à ${address} pour confirmer votre adresse e-mail.`,
    submit: "Créer mon compte",
    acceptTerms: (terms: ReactNode, privacy: ReactNode): ReactNode => [
      "En créant un compte, vous acceptez les ",
      terms,
      " et la ",
      privacy,
      ".",
    ],
    termsOfService: "Conditions générales d’utilisation",
    privacyPolicy: "Politique de confidentialité",
  },
  forgotPassword: {
    heading: "Mot de passe oublié ?",
    intro: "Saisissez l’adresse e-mail que vous utilisez pour Rofoundry.",
    submit: "Envoyer le lien de réinitialisation",
    done: "Si vous avez un compte, un lien de réinitialisation vous a été envoyé par e-mail.",
    back: "Retour à la connexion",
  },
  resetPassword: {
    heading: "Réinitialiser le mot de passe",
    invalidLink: "Ce lien n’est pas valide ou a expiré.",
    requestLink: "Demander un nouveau lien",
    doneHeading: "Mot de passe réinitialisé",
    done: "Vous pouvez maintenant vous connecter avec votre nouveau mot de passe.",
    signIn: "Se connecter",
    submit: "Réinitialiser le mot de passe",
  },
  device: {
    heading: "Connecter un appareil",
    checking: "Vérification du code",
    approved: { title: "Appareil approuvé.", lead: "Revenez dans Rofoundry." },
    denied: { title: "Appareil refusé.", lead: "Vous pouvez fermer cette page." },
    invalid: "Ce code n’est pas valide ou a expiré. Demandez un nouveau code dans Rofoundry.",
    accountChanged: "Votre compte a changé. Reconnectez-vous et vérifiez le code.",
    code: "Code de l’appareil",
    submit: "Vérifier le code",
    signedInAs: (email: string) => `Connecté en tant que ${email}`,
    warning:
      "N’approuvez que si vous êtes à l’origine de cette connexion et que le code correspond à celui affiché dans l’application de bureau Rofoundry.",
    approve: "Approuver",
    deny: "Refuser",
  },
} satisfies Messages["auth"];
