import { A } from "@/components/LegalPage";
import { useLocalePath } from "@/i18n";

export function PrivacyEn() {
  const path = useLocalePath();
  return (
    <>
      <h2>Introduction</h2>
      <p>
        Rofoundry is made by Trio Forge Studio (“we”, “us”), an individual business based in France.
        This policy explains what personal information we collect, how we use it, who we share it
        with and the choices you have. It covers:
      </p>
      <ul>
        <li>The Rofoundry desktop app.</li>
        <li>
          The website at <A href="https://rofoundry.com" />, including the account pages.
        </li>
        <li>
          The account and license service at <A href="https://api.rofoundry.com" />.
        </li>
        <li>
          Downloads and updates from <A href="https://download.rofoundry.com" />.
        </li>
      </ul>
      <p>
        We are the controller of the personal information described here under the EU General Data
        Protection Regulation (GDPR). This policy does not cover the services you connect to
        Rofoundry, such as coding agents, AI providers or Roblox, or Stripe when it sells you a
        license. Their own privacy policies apply.
      </p>

      <h2>What stays on your computer</h2>
      <p>
        Rofoundry runs on your computer. Your projects, game code, prompts, agent conversations and
        generated assets are stored there. Your settings, your sign-in session, your license and the
        API keys you enter are stored there too, and the session, license and keys are encrypted
        with your operating system’s protected storage.
      </p>
      <p>
        <strong>Community assets.</strong> By default, when you accept a generated icon, image,
        model or sound effect, the app sends us a copy to consider for the community library. We
        store the file, its type and its checksum under your account in Cloudflare R2. The upload
        excludes the generation prompt and project details. We exclude thumbnails, music and assets
        made with a reference file. To stop future contributions from this desktop profile, turn on
        “Disable automatic asset contributions” in Settings → General → Privacy. This does not
        remove earlier contributions. We associate favorites, reports and import requests with your
        account. Other licensed users can preview and download approved files. You can withdraw a
        pending or approved file under My contributions. Withdrawal stops new community downloads
        and leaves existing project copies in place.
      </p>
      <p>
        <strong>Reference searches.</strong> When an agent searches our catalog, we receive the
        search terms and category. We search our own index without forwarding the query to Intelfy.
      </p>
      <p>
        When you use a feature that needs another service, the app sends the data that feature needs
        directly to that service, under the account or API key you gave it:
      </p>
      <ul>
        <li>
          <strong>Coding agents.</strong> Prompts, project files and tool results go to the agent
          you choose, such as Claude Code from Anthropic or Codex from OpenAI.
        </li>
        <li>
          <strong>Asset generation.</strong> Descriptions of images and sounds go to the provider
          you configure, such as OpenAI or ElevenLabs.
        </li>
        <li>
          <strong>Voice dictation.</strong> Speech is transcribed on your computer. If you turn on
          dictation cleanup, the transcript goes to the Claude or Codex model you choose for it.
        </li>
        <li>
          <strong>Roblox.</strong> Places, assets and game details go to Roblox when you publish or
          upload them.
        </li>
        <li>
          <strong>Other downloads.</strong> The app downloads development tools from GitHub and
          exchange rates from Frankfurter. Those services receive your IP address like any website.
        </li>
      </ul>

      <h2>Personal information we collect</h2>
      <h3>Your account</h3>
      <p>
        When you create an account we collect your name, your email address and your password. We
        store the password only as a salted hash. We record whether you have verified your email
        address.
      </p>
      <h3>Sessions and machines</h3>
      <p>
        Each time you sign in, we record a session with the IP address and browser or app that
        signed in, and when it expires. When you sign in the desktop app, we issue a short code for
        you to approve in your browser. For each machine that holds your license, we record when it
        was added and when it last checked the license, so a license can cover three machines.
      </p>
      <h3>Purchases</h3>
      <p>
        Stripe sells Rofoundry licenses as the reseller and merchant of record. Stripe collects your
        payment details, billing address and the information it needs for tax, under{" "}
        <A href="https://stripe.com/privacy">Stripe’s privacy policy</A>. We never see your full
        card number. Stripe tells us the reference of your payment, the amount, the currency, the
        link to your receipt and whether the payment succeeded or was refunded, and we store them
        with your license.
      </p>
      <h3>Performance traces from the desktop app</h3>
      <p>
        The desktop app sends performance traces to help us find slow operations and failures. A
        trace records the name of an operation, when it started, how long it took and whether it
        succeeded, with random IDs that link related operations. Each batch carries the app version,
        release channel and platform, and a random ID that changes every time the app starts. Traces
        never include prompts, file contents, file paths, keys, account details, error messages or
        logs. Sharing is on by default. See <a href="#your-choices">Your choices</a> to turn it off.
      </p>
      <h3>Service records</h3>
      <p>
        For each request to the account and license service, we record the method, the route, the
        response status and how long it took. These records leave out tokens, codes and account
        identifiers. Cloudflare also keeps request logs for the service for a few days.
      </p>
      <h3>Bot protection</h3>
      <p>
        Creating an account, requesting a password reset and resending a verification email go
        through Cloudflare Turnstile, which checks signals from your browser to tell people from
        bots.
      </p>
      <h3>Website visits and downloads</h3>
      <p>
        The website has no analytics, no advertising and no tracking cookies, and it serves its own
        fonts. Cloudflare, which hosts the website and the downloads, processes your IP address,
        browser details and the pages or files you request to deliver them and to protect them from
        attacks. The desktop app checks <A href="https://download.rofoundry.com" /> for updates.
      </p>
      <h3>Cookies</h3>
      <p>
        When you sign in on the website, the account service sets a session cookie that keeps you
        signed in. The website also sets a <code>locale</code> cookie that remembers your language,
        English or French, for one year. It is set on your first visit from your browser’s language,
        or when you use the language switcher. Turnstile may store what it needs to run its check.
        We use no other cookies, so we ask for no cookie consent.
      </p>
      <h3>Emails and support</h3>
      <p>
        We email you to verify your address and to reset your password. We send no marketing email.
        When you write to us, we keep your message and our reply.
      </p>

      <h2>How we use your personal information</h2>
      <ul>
        <li>To create and run your account and sign you in on the website and the desktop app.</li>
        <li>To issue, check and limit your license, and to show your machines on your account.</li>
        <li>To complete purchases, handle refunds and keep the records the law requires.</li>
        <li>To send the emails your account needs.</li>
        <li>To keep the service secure and to prevent fraud, abuse and automated sign-ups.</li>
        <li>To find and fix failures and slow operations in Rofoundry.</li>
        <li>To answer your messages.</li>
        <li>To comply with the law and to protect our rights and the rights of others.</li>
      </ul>
      <h3>Legal bases</h3>
      <p>
        We rely on the contract with you to run your account and license. We rely on our legitimate
        interest in a secure, working product for bot protection, service records and performance
        traces, which you can turn off. We rely on legal obligations to keep purchase records and to
        answer lawful requests.
      </p>
      <h3>No AI training</h3>
      <p>
        We do not use your personal information to train AI models. The providers you connect have
        their own policies on how they use what you send them.
      </p>

      <h2>Who we share it with</h2>
      <p>
        We share personal information only with the service providers that run Rofoundry for us:
      </p>
      <ul>
        <li>
          <strong>Cloudflare</strong> hosts the website, the account service and its database, the
          downloads, the account emails and Turnstile.{" "}
          <A href="https://www.cloudflare.com/privacypolicy/">Privacy policy</A>
        </li>
        <li>
          <strong>Axiom</strong> stores performance traces and service records.{" "}
          <A href="https://axiom.co/privacy">Privacy policy</A>
        </li>
        <li>
          <strong>Stripe</strong> sells licenses as merchant of record, under its own policy.{" "}
          <A href="https://stripe.com/privacy">Privacy policy</A>
        </li>
      </ul>
      <p>
        We may also disclose information when the law requires it, to protect the safety and rights
        of people and of Rofoundry, or to a buyer or successor if Rofoundry changes hands. We do not
        sell your personal information, and we do not share it for advertising.
      </p>

      <h2>International transfers</h2>
      <p>
        Cloudflare, Axiom and Stripe are based in the United States and may process data outside the
        European Economic Area. Those transfers rely on the EU–US Data Privacy Framework where the
        provider is certified, or on the European Commission’s standard contractual clauses.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>
          Your account, your sessions and your machines stay until you sign out or delete your
          account. Signing a machine out removes it.
        </li>
        <li>Sign-in codes for the desktop app expire after 10 minutes.</li>
        <li>Performance traces and service records are deleted after 30 days.</li>
        <li>
          Purchase records are kept as long as French accounting and tax law requires, up to 10
          years.
        </li>
        <li>Support messages are kept for up to 3 years after your last message.</li>
        <li>Database backups expire after 30 days.</li>
      </ul>

      <h2 id="your-choices">Your choices</h2>
      <h3>Performance traces</h3>
      <p>
        Turn off <strong>Share performance traces</strong> in the desktop app under{" "}
        <strong>Settings &gt; General</strong>. You can also start the app with{" "}
        <code>DO_NOT_TRACK=1</code> or <code>ROFOUNDRY_TELEMETRY_ENABLED=false</code>. Turning it
        off stops sending at once, but it cannot recall what was already sent.
      </p>
      <h3>Your account</h3>
      <p>
        You can change your name and password and sign machines out on your{" "}
        <a href={path("/account")}>account page</a>. To delete your account, email{" "}
        <A href="mailto:privacy@rofoundry.com" /> from the address of the account. Deleting your
        account removes its license.
      </p>
      <h3>Your rights</h3>
      <p>
        You have the right to access your personal information, to correct it, to delete it, to
        receive it in a portable format, to restrict its use and to object to uses based on our
        legitimate interests. To use these rights, email <A href="mailto:privacy@rofoundry.com" />.
        We may ask you to confirm the request from the address of your account, and we answer within
        one month. You can also complain to the French data protection authority, the{" "}
        <A href="https://www.cnil.fr/en">CNIL</A>, or to the authority where you live.
      </p>
      <h3>Do Not Track</h3>
      <p>
        The website does not track you, so it has nothing to change for a browser’s Do Not Track
        signal. The desktop app honors <code>DO_NOT_TRACK=1</code>.
      </p>

      <h2>Security</h2>
      <p>
        We protect personal information with encrypted connections, hashed passwords, signed license
        tokens and limited access to our systems. The desktop app encrypts your session, license and
        API keys with your operating system’s protected storage. No system is perfectly secure, so
        keep your password and your computer safe.
      </p>

      <h2>Children</h2>
      <p>
        You must be at least 13 to use Rofoundry. If you are under 18, a parent or guardian must
        agree to the <a href={path("/terms-of-service")}>Terms of Service</a> and make the purchase.
        In France, a parent or guardian must also consent to this policy for a user under 15. If we
        learn that a child under 13 has an account, we delete it. A parent who believes that has
        happened can write to <A href="mailto:privacy@rofoundry.com" />.
      </p>

      <h2>Changes to this policy</h2>
      <p>
        We post changes on this page with a new date. If a change is significant, we tell you by
        email or in the app before it takes effect.
      </p>

      <h2>Contact us</h2>
      <p>
        Trio Forge Studio, France
        <br />
        <A href="mailto:privacy@rofoundry.com" />
      </p>
    </>
  );
}
