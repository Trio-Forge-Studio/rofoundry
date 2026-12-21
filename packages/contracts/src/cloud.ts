import { Context, Option, Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSecurity,
} from "effect/http-api";

export const CloudUserId = Schema.String.pipe(Schema.brand("CloudUserId"));
export const CloudUser = Schema.Struct({
  id: CloudUserId,
  email: Schema.String,
  name: Schema.String,
});
export type CloudUser = typeof CloudUser.Type;

export class CurrentUser extends Context.Service<CurrentUser, CloudUser>()(
  "@rofoundry/cloud/CurrentUser",
) {}

export class Unauthorized extends Schema.TaggedError<Unauthorized>()(
  "Unauthorized",
  {},
  { httpApiStatus: 401 },
) {}

export class Authentication extends HttpApiMiddleware.Service<
  Authentication,
  { provides: CurrentUser }
>()("@rofoundry/cloud/Authentication", {
  security: { bearer: HttpApiSecurity.bearer },
  error: Unauthorized,
}) {}

// The site calls it with the session cookie: GET reads the state, POST starts a Checkout.
export const purchasePath = "/v1/purchase";
export const PurchaseStatus = Schema.Struct({
  open: Schema.Boolean,
  owned: Schema.Boolean,
  // The license the account owns. `amount` is in minor units, and Stripe fills the payment fields.
  license: Schema.NullOr(
    Schema.Struct({
      purchasedAt: Schema.String,
      granted: Schema.Boolean,
      amount: Schema.NullOr(Schema.Int),
      currency: Schema.NullOr(Schema.String),
      receiptUrl: Schema.NullOr(Schema.String),
    }),
  ),
});
export type PurchaseStatus = typeof PurchaseStatus.Type;
export const PurchaseStarted = Schema.Struct({ url: Schema.String });

// Minor units, VAT included. The deploy declares the Stripe price from these.
export const lifetimePrice = { eur: 11999 } as const;

/** The product key of the hub itself. A license token must list it. */
export const hubProduct = "lifetime";
export const contributionPath = "/v1/assets/contributions";
export const referencePath = "/v1/assets/references";
export const referenceKinds = ["thumbnail", "vfx"] as const;
export const ReferenceKind = Schema.Literals(referenceKinds);
export const ReferenceQuery = Schema.Struct({
  kind: ReferenceKind,
  query: Schema.String.check(Schema.isMaxLength(120)),
});
export const References = Schema.Struct({
  source: Schema.Literal("Intelfy"),
  results: Schema.Array(
    Schema.Struct({
      kind: ReferenceKind,
      title: Schema.String,
      url: Schema.String,
      tags: Schema.String,
      observed: Schema.Int,
    }),
  ),
});

// The hub posts here with its bearer session. 200 carries a token, and 403 means the account owns no license.
export const licensePath = "/v1/license";
export const LicenseIssued = Schema.Struct({ token: Schema.NonEmptyString });
export const LicenseRefused = Schema.Struct({ purchaseUrl: Schema.String });

/** `sid` ties the token to one desktop session, so a copy is worth nothing on another machine. */
export const LicenseClaims = Schema.Struct({
  sub: Schema.String,
  sid: Schema.String,
  products: Schema.Array(Schema.String),
  iat: Schema.Int,
  exp: Schema.Int,
});
export type LicenseClaims = typeof LicenseClaims.Type;

// A license token is a compact JWS signed with Ed25519: this header, the claims and the signature.
const header = "eyJhbGciOiJFZERTQSJ9";
const utf8 = new TextEncoder();
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const decode = (value: string) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (character) =>
    character.charCodeAt(0),
  );
const decodeClaims = Schema.decodeUnknownOption(Schema.fromJsonString(LicenseClaims));

export async function sessionDigest(sessionToken: string) {
  return encode(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(sessionToken))));
}

/** `signingKey` is the PKCS #8 private key in base64. */
export async function signLicense(claims: LicenseClaims, signingKey: string) {
  const key = await crypto.subtle.importKey("pkcs8", decode(signingKey), "Ed25519", false, [
    "sign",
  ]);
  const signed = header + "." + encode(utf8.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign("Ed25519", key, utf8.encode(signed));
  return signed + "." + encode(new Uint8Array(signature));
}

/** The claims of a token that `publicKey` signed, the raw 32 bytes in base64. Checks no expiry. */
export async function verifyLicense(token: string, publicKey: string) {
  const [start, claims, signature, ...rest] = token.split(".");
  if (start !== header || !claims || !signature || rest.length) return null;
  try {
    const key = await crypto.subtle.importKey("raw", decode(publicKey), "Ed25519", false, [
      "verify",
    ]);
    const valid = await crypto.subtle.verify(
      "Ed25519",
      key,
      decode(signature),
      utf8.encode(start + "." + claims),
    );
    return valid ? Option.getOrNull(decodeClaims(new TextDecoder().decode(decode(claims)))) : null;
  } catch {
    return null;
  }
}

export const CloudApi = HttpApi.make("CloudApi").add(
  HttpApiGroup.make("cloud").add(
    HttpApiEndpoint.get("config", "/v1/config", {
      success: Schema.Struct({ turnstileSiteKey: Schema.NonEmptyString }),
    }),
    HttpApiEndpoint.get("health", "/v1/health", {
      success: Schema.Struct({ status: Schema.Literal("ok") }),
    }),
    HttpApiEndpoint.get("me", "/v1/me", { success: CloudUser }).middleware(Authentication),
  ),
);
