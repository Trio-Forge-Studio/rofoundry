import { licenseKeyPair } from "../runtime.ts";

// Prints a new pair once. The first line is a secret: it goes to the stage's Worker and nowhere else.
const { signingKey, publicKey } = await licenseKeyPair();
console.log(`LICENSE_SIGNING_KEY=${signingKey}\nROFOUNDRY_LICENSE_KEY=${publicKey}`);
