import { createFileRoute } from "@tanstack/react-router";

import { A, LegalPage, legalHead } from "@/components/LegalPage";

export const Route = createFileRoute("/{-$locale}/terms-of-service")({
  head: () =>
    legalHead(
      "Terms of Service | Rofoundry",
      "The terms for using Rofoundry: your account, the lifetime license, refunds, your games and the rules for using the app.",
      "terms-of-service",
    ),
  component: TermsOfService,
});

function TermsOfService() {
  return (
    <LegalPage title="Terms of Service" updated="2026-12-19">
      <h2>Introduction</h2>
      <p>
        These terms are an agreement between you and Trio Forge Studio (“we”, “us”), an individual
        business based in France. They cover the Rofoundry desktop app, the website at{" "}
        <A href="https://rofoundry.com" />, and the account and license service behind them. By
        creating an account, buying a license or using Rofoundry, you accept these terms and the{" "}
        <a href="/privacy-policy">Privacy Policy</a>.
      </p>
      <p>
        You must be at least 13 to use Rofoundry. If you are under 18, a parent or guardian must
        accept these terms for you and make the purchase. If you use Rofoundry for an organization,
        you accept these terms on its behalf.
      </p>
      <p>Rofoundry is not affiliated with, endorsed by or sponsored by Roblox Corporation.</p>

      <h2>Your account</h2>
      <p>
        An account belongs to one person. Give us a real email address, keep your password safe and
        tell us at <A href="mailto:legal@rofoundry.com" /> if you think someone else has used your
        account. You are responsible for what happens under your account.
      </p>

      <h2>The license</h2>
      <p>
        Rofoundry is sold as a lifetime license. It is a one-time purchase that lets the person who
        owns the account use the desktop app and its updates, for as long as we offer Rofoundry,
        without paying again. The license is personal and you cannot transfer or resell it.
      </p>
      <ul>
        <li>
          A license covers up to three machines at a time. You can sign a machine out on your
          account page.
        </li>
        <li>
          The app must reach our service at least once every 7 days to keep the license active.
        </li>
        <li>Features that cost us money each month may be sold separately as add-ons.</li>
      </ul>

      <h2>Purchases and refunds</h2>
      <p>
        Stripe sells the license as the reseller and merchant of record, and collects the tax that
        applies. Its own terms cover the payment. Prices are shown on the website and include VAT
        where it applies.
      </p>
      <p>
        If you are not happy with Rofoundry, email <A href="mailto:legal@rofoundry.com" /> from the
        address of your account within 14 days of your purchase, and we will refund it in full. A
        refund ends the license. This refund includes the right of withdrawal that consumers in the
        European Union have for 14 days.
      </p>

      <h2>Your games and content</h2>
      <p>
        You own the games, code, prompts, assets and other content you make with Rofoundry. We do
        not receive them and claim no rights in them.
      </p>
      <p>
        Rofoundry works with services you connect under your own accounts and keys, such as coding
        agents, AI providers and Roblox. Their terms apply to what you send them, and you pay their
        charges. AI output can be wrong, insecure or similar to other people’s work. Review it
        before you rely on it or publish it. You are responsible for what you publish, and for
        following the Roblox Terms of Use and Community Standards.
      </p>

      <h2>Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Share your account, or bypass the license, its machine limit or its checks.</li>
        <li>
          Copy, resell or redistribute Rofoundry, or reverse engineer it except where the law allows
          you to.
        </li>
        <li>Create accounts automatically, or overload, probe or attack our services.</li>
        <li>Use Rofoundry to make or spread malware, scams or content that breaks the law.</li>
        <li>Use Rofoundry to infringe the rights of others.</li>
      </ul>

      <h2>Our rights</h2>
      <p>
        We own Rofoundry, its name, its logo and the website. Open-source components inside
        Rofoundry are covered by their own licenses. If you send us feedback, we may use it without
        owing you anything.
      </p>

      <h2>Updates and changes</h2>
      <p>
        Rofoundry updates itself. We may add, change or remove features. Canary builds are early
        versions that can break or lose data, so keep your own backups. If we decide to stop
        offering Rofoundry, we will tell you by email before we do.
      </p>

      <h2>Suspension and termination</h2>
      <p>
        You can stop using Rofoundry at any time and ask us to delete your account. We may suspend
        or close an account that seriously breaks these terms, that is used for fraud, or whose
        payment is reversed. Unless the law or the risk prevents it, we tell you first and give you
        a chance to fix the problem. The sections on content, our rights, liability and disputes
        still apply after an account closes.
      </p>

      <h2>Warranty and liability</h2>
      <p>
        We work to keep Rofoundry reliable, but we do not promise that it will be free of errors or
        always available, or that games made with it will work as you expect. As a consumer, you
        keep the legal guarantee of conformity for digital content and every other right that the
        law of the country where you live gives you. Nothing in these terms limits those rights.
      </p>
      <p>
        To the extent the law allows, we are not liable for indirect losses, lost profits, lost
        data, problems with your Roblox account or charges from the services you connect. Our total
        liability is limited to the amount you paid us in the 12 months before the claim. These
        limits do not apply to death or personal injury, to fraud, or to damage we cause on purpose
        or through gross negligence.
      </p>

      <h2>Disputes and governing law</h2>
      <p>
        French law governs these terms. If you are a consumer, you also keep the protections of the
        law of the country where you live. If you have a complaint, email{" "}
        <A href="mailto:legal@rofoundry.com" /> first, and we will try to resolve it with you. If we
        cannot, you can bring the dispute before the courts the law allows. If you are not a
        consumer, the courts of France have exclusive jurisdiction.
      </p>

      <h2>Changes to these terms</h2>
      <p>
        We post changes on this page with a new date. If a change is significant, we tell you by
        email or in the app before it takes effect. If you keep using Rofoundry after that, you
        accept the new terms.
      </p>

      <h2>Contact us</h2>
      <p>
        Trio Forge Studio, France
        <br />
        <A href="mailto:legal@rofoundry.com" />
      </p>
    </LegalPage>
  );
}
