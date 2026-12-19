import type { Messages } from "../en/index.ts";

export const common = {
  connectionError: "Impossible de joindre Rofoundry. Vérifiez votre connexion et réessayez.",
  unknownError: "Une erreur s’est produite. Veuillez réessayer.",
  errors: {
    MISSING_RESPONSE: "Effectuez la vérification de sécurité, puis réessayez.",
    VERIFICATION_FAILED: "La vérification de sécurité a échoué. Veuillez réessayer.",
    UNKNOWN_ERROR: "Impossible de valider la vérification de sécurité. Veuillez réessayer.",
    INVALID_EMAIL: "Saisissez une adresse e-mail valide.",
    INVALID_EMAIL_OR_PASSWORD:
      "Vérifiez votre adresse e-mail et votre mot de passe, puis réessayez.",
    EMAIL_NOT_VERIFIED: "Confirmez votre adresse e-mail avant de vous connecter.",
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
      "Un compte existe déjà avec cette adresse e-mail. Essayez de vous connecter.",
    PASSWORD_TOO_SHORT: "Votre mot de passe doit contenir au moins 8 caractères.",
    PASSWORD_TOO_LONG: "Votre mot de passe doit contenir au plus 128 caractères.",
    INVALID_PASSWORD: "Votre mot de passe actuel est incorrect.",
    INVALID_TOKEN: "Ce lien n’est pas valide ou a expiré.",
  },
} satisfies Messages["common"];
