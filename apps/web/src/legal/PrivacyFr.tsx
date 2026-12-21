import { A } from "@/components/LegalPage";
import { useLocalePath } from "@/i18n";

export function PrivacyFr() {
  const path = useLocalePath();
  return (
    <>
      <h2>Introduction</h2>
      <p>
        Rofoundry est édité par Trio Forge Studio (« nous »), entreprise individuelle établie en
        France. La présente politique explique quelles données personnelles nous collectons, comment
        nous les utilisons, avec qui nous les partageons et quels choix s’offrent à vous. Elle
        s’applique :
      </p>
      <ul>
        <li>à l’application de bureau Rofoundry ;</li>
        <li>
          au site <A href="https://rofoundry.com" />, y compris les pages de compte ;
        </li>
        <li>
          au service de comptes et de licences à l’adresse <A href="https://api.rofoundry.com" />
           ;
        </li>
        <li>
          aux téléchargements et mises à jour depuis <A href="https://download.rofoundry.com" />.
        </li>
      </ul>
      <p>
        Nous sommes responsable du traitement des données personnelles décrites ici au sens du
        règlement général sur la protection des données (RGPD) de l’Union européenne. La présente
        politique ne s’applique pas aux services que vous connectez à Rofoundry, tels que les agents
        de code, les fournisseurs d’IA ou Roblox, ni à Stripe lorsqu’il vous vend une licence. Leurs
        propres politiques de confidentialité s’appliquent.
      </p>

      <h2>Ce qui reste sur votre ordinateur</h2>
      <p>
        Rofoundry fonctionne sur votre ordinateur. Vos projets, le code de vos jeux, vos prompts,
        vos conversations avec les agents et les ressources générées y sont stockés. Vos paramètres,
        votre session de connexion, votre licence et les clés d’API que vous saisissez y sont
        également stockés, et la session, la licence et les clés sont chiffrées à l’aide du stockage
        protégé de votre système d’exploitation.
      </p>
      <p>
        <strong>Ressources communautaires.</strong> Par défaut, quand vous acceptez une icône, une
        image, un modèle ou un effet sonore généré, l’application nous envoie une copie pour examen
        en vue de son ajout à la bibliothèque communautaire. Nous conservons le fichier, son type et
        son empreinte sur Cloudflare R2 en les associant à votre compte. L’envoi exclut le prompt de
        génération et les informations du projet. Les miniatures, les musiques et les ressources
        créées à partir d’un fichier de référence sont exclues. Pour arrêter les prochains envois
        depuis ce profil de l’application, activez « Désactiver les contributions automatiques de
        ressources » dans Paramètres → Général → Confidentialité. Les contributions précédentes ne
        sont pas supprimées. Nous associons vos favoris, signalements et demandes d’importation à
        votre compte. Les autres titulaires d’une licence peuvent consulter et télécharger les
        fichiers approuvés. Vous pouvez retirer un fichier en attente ou approuvé dans Mes
        contributions. Le retrait empêche les nouveaux téléchargements depuis la bibliothèque et
        laisse les copies déjà importées dans les projets.
      </p>
      <p>
        <strong>Recherche de références.</strong> Lorsqu’un agent consulte notre catalogue, nous
        recevons les termes de recherche et la catégorie. Nous interrogeons notre propre index sans
        transmettre la requête à Intelfy.
      </p>
      <p>
        Lorsque vous utilisez une fonctionnalité qui fait appel à un autre service, l’application
        envoie directement à ce service les données dont cette fonctionnalité a besoin, sous le
        compte ou la clé d’API que vous lui avez fournis :
      </p>
      <ul>
        <li>
          <strong>Agents de code.</strong> Les prompts, les fichiers du projet et les résultats des
          outils sont envoyés à l’agent que vous choisissez, par exemple Claude Code d’Anthropic ou
          Codex d’OpenAI.
        </li>
        <li>
          <strong>Génération de ressources.</strong> Les descriptions d’images et de sons sont
          envoyées au fournisseur que vous configurez, par exemple OpenAI ou ElevenLabs.
        </li>
        <li>
          <strong>Dictée vocale.</strong> La parole est transcrite sur votre ordinateur. Si vous
          activez le nettoyage de la dictée, la transcription est envoyée au modèle Claude ou Codex
          que vous choisissez pour cela.
        </li>
        <li>
          <strong>Roblox.</strong> Les places, les ressources et les informations sur vos jeux sont
          envoyées à Roblox lorsque vous les publiez ou les mettez en ligne.
        </li>
        <li>
          <strong>Autres téléchargements.</strong> L’application télécharge des outils de
          développement depuis GitHub et des taux de change depuis Frankfurter. Ces services
          reçoivent votre adresse IP, comme n’importe quel site web.
        </li>
      </ul>

      <h2>Données personnelles que nous collectons</h2>
      <h3>Votre compte</h3>
      <p>
        Lorsque vous créez un compte, nous collectons votre nom, votre adresse e-mail et votre mot
        de passe. Nous ne conservons le mot de passe que sous forme de hachage salé. Nous
        enregistrons si vous avez vérifié votre adresse e-mail.
      </p>
      <h3>Sessions et machines</h3>
      <p>
        À chaque connexion, nous enregistrons une session comprenant l’adresse IP et le navigateur
        ou l’application qui s’est connecté, ainsi que sa date d’expiration. Lorsque vous connectez
        l’application de bureau, nous émettons un code court que vous approuvez dans votre
        navigateur. Pour chaque machine qui détient votre licence, nous enregistrons la date de son
        ajout et celle de sa dernière vérification de la licence, afin qu’une licence puisse couvrir
        trois machines.
      </p>
      <h3>Achats</h3>
      <p>
        Stripe vend les licences Rofoundry en qualité de revendeur et de marchand officiel (merchant
        of record). Stripe collecte vos données de paiement, votre adresse de facturation et les
        informations dont il a besoin à des fins fiscales, conformément à la{" "}
        <A href="https://stripe.com/privacy">politique de confidentialité de Stripe</A>. Nous ne
        voyons jamais votre numéro de carte complet. Stripe nous communique la référence de votre
        paiement, le montant, la devise, le lien vers votre reçu et l’indication que le paiement a
        abouti ou a été remboursé, et nous les conservons avec votre licence.
      </p>
      <h3>Traces de performance de l’application de bureau</h3>
      <p>
        L’application de bureau envoie des traces de performance pour nous aider à repérer les
        opérations lentes et les défaillances. Une trace enregistre le nom d’une opération, son
        heure de début, sa durée et sa réussite ou son échec, avec des identifiants aléatoires qui
        relient entre elles les opérations liées. Chaque lot indique la version de l’application, le
        canal de publication et la plateforme, ainsi qu’un identifiant aléatoire qui change à chaque
        démarrage de l’application. Les traces n’incluent jamais de prompts, de contenus de
        fichiers, de chemins de fichiers, de clés, d’informations de compte, de messages d’erreur ni
        de journaux. Le partage est activé par défaut. Consultez <a href="#vos-choix">Vos choix</a>{" "}
        pour le désactiver.
      </p>
      <h3>Journaux du service</h3>
      <p>
        Pour chaque requête adressée au service de comptes et de licences, nous enregistrons la
        méthode, la route, le code de réponse et la durée de traitement. Ces journaux excluent les
        jetons, les codes et les identifiants de compte. Cloudflare conserve également les journaux
        de requêtes du service pendant quelques jours.
      </p>
      <h3>Protection contre les robots</h3>
      <p>
        La création d’un compte, la demande de réinitialisation du mot de passe et le renvoi de
        l’e-mail de vérification passent par Cloudflare Turnstile, qui analyse des signaux provenant
        de votre navigateur pour distinguer les personnes des robots.
      </p>
      <h3>Visites du site et téléchargements</h3>
      <p>
        Le site n’utilise aucun outil de mesure d’audience, aucune publicité ni aucun cookie de
        traçage, et il héberge ses propres polices. Cloudflare, qui héberge le site et les
        téléchargements, traite votre adresse IP, les informations sur votre navigateur et les pages
        ou fichiers que vous demandez afin de vous les fournir et de les protéger contre les
        attaques. L’application de bureau recherche les mises à jour sur{" "}
        <A href="https://download.rofoundry.com" />.
      </p>
      <h3>Cookies</h3>
      <p>
        Lorsque vous vous connectez sur le site, le service de comptes dépose un cookie de session
        qui vous maintient connecté. Le site dépose également un cookie <code>locale</code> qui
        mémorise votre langue, l’anglais ou le français, pendant un an. Il est défini lors de votre
        première visite d’après la langue de votre navigateur, ou lorsque vous utilisez le sélecteur
        de langue. Turnstile peut stocker ce dont il a besoin pour effectuer sa vérification. Nous
        n’utilisons aucun autre cookie et ne vous demandons donc pas de consentement aux cookies.
      </p>
      <h3>E-mails et assistance</h3>
      <p>
        Nous vous envoyons des e-mails pour vérifier votre adresse et pour réinitialiser votre mot
        de passe. Nous n’envoyons aucun e-mail de prospection commerciale. Lorsque vous nous
        écrivez, nous conservons votre message et notre réponse.
      </p>

      <h2>Utilisation de vos données personnelles</h2>
      <ul>
        <li>
          Pour créer et gérer votre compte, et vous connecter sur le site et dans l’application de
          bureau.
        </li>
        <li>
          Pour délivrer, vérifier et limiter votre licence, et afficher vos machines dans votre
          compte.
        </li>
        <li>
          Pour finaliser les achats, traiter les remboursements et conserver les documents exigés
          par la loi.
        </li>
        <li>Pour vous envoyer les e-mails nécessaires à votre compte.</li>
        <li>
          Pour assurer la sécurité du service et prévenir la fraude, les abus et les inscriptions
          automatisées.
        </li>
        <li>Pour détecter et corriger les défaillances et les opérations lentes de Rofoundry.</li>
        <li>Pour répondre à vos messages.</li>
        <li>Pour respecter la loi et protéger nos droits et ceux des tiers.</li>
      </ul>
      <h3>Bases légales</h3>
      <p>
        Nous nous fondons sur l’exécution du contrat conclu avec vous pour gérer votre compte et
        votre licence. Nous nous fondons sur notre intérêt légitime à disposer d’un produit sûr et
        fonctionnel pour la protection contre les robots, les journaux du service et les traces de
        performance, que vous pouvez désactiver. Nous nous fondons sur nos obligations légales pour
        conserver les documents d’achat et répondre aux demandes légalement fondées.
      </p>
      <h3>Aucun entraînement d’IA</h3>
      <p>
        Nous n’utilisons pas vos données personnelles pour entraîner des modèles d’IA. Les
        fournisseurs que vous connectez ont leurs propres politiques quant à l’utilisation de ce que
        vous leur envoyez.
      </p>

      <h2>Avec qui nous les partageons</h2>
      <p>
        Nous ne partageons des données personnelles qu’avec les prestataires qui font fonctionner
        Rofoundry pour notre compte :
      </p>
      <ul>
        <li>
          <strong>Cloudflare</strong> héberge le site, le service de comptes et sa base de données,
          les téléchargements, les e-mails liés au compte et Turnstile.{" "}
          <A href="https://www.cloudflare.com/privacypolicy/">Politique de confidentialité</A>
        </li>
        <li>
          <strong>Axiom</strong> stocke les traces de performance et les journaux du service.{" "}
          <A href="https://axiom.co/privacy">Politique de confidentialité</A>
        </li>
        <li>
          <strong>Stripe</strong> vend les licences en qualité de marchand officiel, selon sa propre
          politique. <A href="https://stripe.com/privacy">Politique de confidentialité</A>
        </li>
      </ul>
      <p>
        Nous pouvons également communiquer des informations lorsque la loi l’exige, pour protéger la
        sécurité et les droits des personnes et de Rofoundry, ou à un acquéreur ou successeur si
        Rofoundry change de mains. Nous ne vendons pas vos données personnelles et ne les partageons
        pas à des fins publicitaires.
      </p>

      <h2>Transferts internationaux</h2>
      <p>
        Cloudflare, Axiom et Stripe sont établis aux États-Unis et peuvent traiter des données en
        dehors de l’Espace économique européen. Ces transferts reposent sur le cadre de protection
        des données UE–États-Unis (Data Privacy Framework) lorsque le prestataire est certifié, ou
        sur les clauses contractuelles types de la Commission européenne.
      </p>

      <h2>Durée de conservation</h2>
      <ul>
        <li>
          Votre compte, vos sessions et vos machines sont conservés jusqu’à ce que vous vous
          déconnectiez ou supprimiez votre compte. Déconnecter une machine la supprime.
        </li>
        <li>Les codes de connexion de l’application de bureau expirent au bout de 10 minutes.</li>
        <li>
          Les traces de performance et les journaux du service sont supprimés au bout de 30 jours.
        </li>
        <li>
          Les documents d’achat sont conservés aussi longtemps que l’exige le droit comptable et
          fiscal français, dans la limite de 10 ans.
        </li>
        <li>
          Les messages adressés à l’assistance sont conservés jusqu’à 3 ans après votre dernier
          message.
        </li>
        <li>Les sauvegardes de la base de données expirent au bout de 30 jours.</li>
      </ul>

      <h2 id="vos-choix">Vos choix</h2>
      <h3>Traces de performance</h3>
      <p>
        Désactivez <strong>Partager les traces de performances</strong> dans l’application de
        bureau, sous <strong>Paramètres &gt; Général</strong>. Vous pouvez aussi démarrer
        l’application avec <code>DO_NOT_TRACK=1</code> ou{" "}
        <code>ROFOUNDRY_TELEMETRY_ENABLED=false</code>. La désactivation arrête immédiatement
        l’envoi, mais ne permet pas de récupérer ce qui a déjà été envoyé.
      </p>
      <h3>Votre compte</h3>
      <p>
        Vous pouvez modifier votre nom et votre mot de passe et déconnecter des machines sur la{" "}
        <a href={path("/account")}>page de votre compte</a>. Pour supprimer votre compte, écrivez à{" "}
        <A href="mailto:privacy@rofoundry.com" /> depuis l’adresse du compte. La suppression de
        votre compte supprime sa licence.
      </p>
      <h3>Vos droits</h3>
      <p>
        Vous disposez d’un droit d’accès à vos données personnelles, d’un droit de rectification,
        d’un droit à l’effacement, d’un droit à la portabilité, d’un droit à la limitation du
        traitement et d’un droit d’opposition aux traitements fondés sur notre intérêt légitime.
        Pour exercer ces droits, écrivez à <A href="mailto:privacy@rofoundry.com" />. Nous pouvons
        vous demander de confirmer la demande depuis l’adresse de votre compte, et nous vous
        répondons dans un délai d’un mois. Vous pouvez également introduire une réclamation auprès
        de l’autorité française de protection des données, la{" "}
        <A href="https://www.cnil.fr/fr">CNIL</A>, ou auprès de l’autorité de votre lieu de
        résidence.
      </p>
      <h3>Do Not Track</h3>
      <p>
        Le site ne vous suit pas : il n’a donc rien à modifier en réponse au signal Do Not Track
        d’un navigateur. L’application de bureau respecte <code>DO_NOT_TRACK=1</code>.
      </p>

      <h2>Sécurité</h2>
      <p>
        Nous protégeons les données personnelles au moyen de connexions chiffrées, de mots de passe
        hachés, de jetons de licence signés et d’un accès restreint à nos systèmes. L’application de
        bureau chiffre votre session, votre licence et vos clés d’API à l’aide du stockage protégé
        de votre système d’exploitation. Aucun système n’est parfaitement sûr : protégez donc votre
        mot de passe et votre ordinateur.
      </p>

      <h2>Mineurs</h2>
      <p>
        Vous devez avoir au moins 13 ans pour utiliser Rofoundry. Si vous avez moins de 18 ans, un
        parent ou tuteur légal doit accepter les{" "}
        <a href={path("/terms-of-service")}>Conditions générales d’utilisation</a> et effectuer
        l’achat. En France, un parent ou tuteur légal doit également consentir à la présente
        politique pour un utilisateur de moins de 15 ans. Si nous apprenons qu’un enfant de moins de
        13 ans possède un compte, nous le supprimons. Un parent qui pense que c’est le cas peut
        écrire à <A href="mailto:privacy@rofoundry.com" />.
      </p>

      <h2>Modification de la présente politique</h2>
      <p>
        Nous publions les modifications sur cette page avec une nouvelle date. Si une modification
        est importante, nous vous en informons par e-mail ou dans l’application avant son entrée en
        vigueur.
      </p>

      <h2>Nous contacter</h2>
      <p>
        Trio Forge Studio, France
        <br />
        <A href="mailto:privacy@rofoundry.com" />
      </p>
    </>
  );
}
