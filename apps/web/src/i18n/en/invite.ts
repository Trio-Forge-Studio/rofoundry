export const invite = {
  title: "Your Rofoundry license",
  heading: "A Rofoundry license for you",
  forEmail: (email: string) => `A lifetime license for ${email}.`,
  createAccount: "Create your account",
  signIn: "Sign in to accept",
  accept: "Accept the license",
  accepted: "Rofoundry is yours.",
  goToAccount: "Go to your account",
  wrongAccount: (email: string, current: string) =>
    `This license is for ${email}. You are signed in as ${current}.`,
  signOut: "Sign out",
  invalid: "This link is not valid.",
  expired: "This link has expired.",
  taken: "This license was already accepted.",
  acceptFailed: "Could not accept the license. Please try again.",
};
