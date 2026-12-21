import { A } from "@/components/LegalPage";
import { useLocalePath } from "@/i18n";

export function TermsFr() {
  const path = useLocalePath();
  return (
    <>
      <h2>Introduction</h2>
      <p>
        Les présentes conditions constituent un accord entre vous et Trio Forge Studio (« nous »),
        entreprise individuelle établie en France. Elles s’appliquent à l’application de bureau
        Rofoundry, au site <A href="https://rofoundry.com" /> ainsi qu’au service de comptes et de
        licences qui les accompagne. En créant un compte, en achetant une licence ou en utilisant
        Rofoundry, vous acceptez les présentes conditions et la{" "}
        <a href={path("/privacy-policy")}>Politique de confidentialité</a>.
      </p>
      <p>
        Vous devez avoir au moins 13 ans pour utiliser Rofoundry. Si vous avez moins de 18 ans, un
        parent ou tuteur légal doit accepter les présentes conditions pour vous et effectuer
        l’achat. Si vous utilisez Rofoundry pour le compte d’une organisation, vous acceptez les
        présentes conditions en son nom.
      </p>
      <p>Rofoundry n’est ni affilié à Roblox Corporation, ni approuvé ou parrainé par celle-ci.</p>

      <h2>Votre compte</h2>
      <p>
        Un compte appartient à une seule personne. Indiquez-nous une adresse e-mail réelle, gardez
        votre mot de passe en sécurité et prévenez-nous à <A href="mailto:legal@rofoundry.com" /> si
        vous pensez qu’une autre personne a utilisé votre compte. Vous êtes responsable de tout ce
        qui est fait depuis votre compte.
      </p>

      <h2>La licence</h2>
      <p>
        Rofoundry est vendu sous la forme d’une licence à vie. Il s’agit d’un achat unique qui
        permet à la personne titulaire du compte d’utiliser Rofoundry et ses mises à jour sur toutes
        les plateformes pour lesquelles nous le publions, aussi longtemps que nous proposons
        Rofoundry, sans payer à nouveau. La licence est personnelle : vous ne pouvez ni la céder ni
        la revendre.
      </p>
      <ul>
        <li>
          Une licence couvre jusqu’à trois machines à la fois. Vous pouvez déconnecter une machine
          depuis la page de votre compte.
        </li>
        <li>
          L’application doit joindre notre service au moins une fois tous les 7 jours pour que la
          licence reste active.
        </li>
        <li>
          Les fonctionnalités qui nous coûtent de l’argent chaque mois peuvent être vendues
          séparément, sous forme d’options.
        </li>
      </ul>

      <h2>Achats et remboursements</h2>
      <p>
        Stripe vend la licence en qualité de revendeur et de marchand officiel (merchant of record),
        et perçoit les taxes applicables. Le paiement est régi par ses propres conditions. Les prix
        sont affichés sur le site et s’entendent TVA comprise lorsque celle-ci est applicable.
      </p>
      <p>
        Si vous n’êtes pas satisfait de Rofoundry, écrivez à <A href="mailto:legal@rofoundry.com" />{" "}
        depuis l’adresse de votre compte dans les 14 jours suivant votre achat, et nous vous
        rembourserons intégralement. Le remboursement met fin à la licence. Ce remboursement inclut
        le droit de rétractation de 14 jours dont disposent les consommateurs dans l’Union
        européenne.
      </p>

      <h2>Vos jeux et contenus</h2>
      <p>
        Les jeux, le code, les prompts, les ressources et les autres contenus que vous créez avec
        Rofoundry vous appartiennent. Sauf si vous désactivez les contributions automatiques dans
        les paramètres, nous recevons une copie des ressources admissibles que vous acceptez pour
        examiner leur ajout à la bibliothèque communautaire. Les autres titulaires d’une licence
        peuvent importer les contributions approuvées dans leurs projets. Le retrait d’une
        contribution laisse les copies déjà importées dans ces projets. Nous ne revendiquons aucun
        droit de propriété sur vos contributions.
      </p>
      <p>
        Rofoundry fonctionne avec des services que vous connectez sous vos propres comptes et clés,
        tels que des agents de code, des fournisseurs d’IA et Roblox. Leurs conditions s’appliquent
        à ce que vous leur envoyez, et leurs frais sont à votre charge. Les résultats produits par
        l’IA peuvent être erronés, présenter des failles de sécurité ou ressembler au travail
        d’autres personnes. Vérifiez-les avant de vous y fier ou de les publier. Vous êtes
        responsable de ce que vous publiez, ainsi que du respect des conditions d’utilisation (Terms
        of Use) et des règles de la communauté (Community Standards) de Roblox.
      </p>

      <h2>Règles d’utilisation</h2>
      <p>Vous vous engagez à ne pas :</p>
      <ul>
        <li>
          partager votre compte, ni contourner la licence, sa limite de machines ou ses
          vérifications ;
        </li>
        <li>
          copier, revendre ou redistribuer Rofoundry, ni en pratiquer l’ingénierie inverse, sauf
          dans la mesure où la loi vous y autorise ;
        </li>
        <li>
          créer des comptes de manière automatisée, ni surcharger, sonder ou attaquer nos services ;
        </li>
        <li>
          utiliser Rofoundry pour créer ou diffuser des logiciels malveillants, des escroqueries ou
          des contenus illicites ;
        </li>
        <li>utiliser Rofoundry pour porter atteinte aux droits d’autrui.</li>
      </ul>

      <h2>Nos droits</h2>
      <p>
        Rofoundry, son nom, son logo et le site nous appartiennent. Les composants open source
        intégrés à Rofoundry sont régis par leurs propres licences. Si vous nous faites part de vos
        commentaires, nous pouvons les utiliser sans rien vous devoir.
      </p>

      <h2>Mises à jour et évolutions</h2>
      <p>
        Rofoundry se met à jour automatiquement. Nous pouvons ajouter, modifier ou retirer des
        fonctionnalités. Les versions Canary sont des préversions qui peuvent cesser de fonctionner
        ou perdre des données : conservez donc vos propres sauvegardes. Si nous décidons de cesser
        de proposer Rofoundry, nous vous en informerons au préalable par e-mail.
      </p>

      <h2>Suspension et résiliation</h2>
      <p>
        Vous pouvez cesser d’utiliser Rofoundry à tout moment et nous demander de supprimer votre
        compte. Nous pouvons suspendre ou fermer un compte qui enfreint gravement les présentes
        conditions, qui est utilisé à des fins frauduleuses ou dont le paiement est annulé. Sauf si
        la loi ou le risque encouru s’y oppose, nous vous prévenons d’abord et vous donnons la
        possibilité de remédier au problème. Les sections relatives aux contenus, à nos droits, à la
        responsabilité et aux litiges continuent de s’appliquer après la fermeture d’un compte.
      </p>

      <h2>Garanties et responsabilité</h2>
      <p>
        Nous nous efforçons d’assurer la fiabilité de Rofoundry, mais nous ne garantissons pas qu’il
        sera exempt d’erreurs ou toujours disponible, ni que les jeux créés avec lui fonctionneront
        comme vous l’attendez. En tant que consommateur, vous conservez la garantie légale de
        conformité applicable aux contenus numériques ainsi que tous les autres droits que vous
        confère la loi du pays où vous résidez. Rien dans les présentes conditions ne limite ces
        droits.
      </p>
      <p>
        Dans la mesure permise par la loi, nous ne sommes pas responsables des pertes indirectes, du
        manque à gagner, des pertes de données, des problèmes liés à votre compte Roblox ni des
        frais facturés par les services que vous connectez. Notre responsabilité totale est limitée
        au montant que vous nous avez versé au cours des 12 mois précédant la réclamation. Ces
        limitations ne s’appliquent pas en cas de décès ou de dommage corporel, de fraude, ni aux
        dommages que nous causons intentionnellement ou par faute lourde.
      </p>

      <h2>Litiges et droit applicable</h2>
      <p>
        Les présentes conditions sont régies par le droit français. Si vous êtes un consommateur,
        vous bénéficiez également des protections de la loi du pays où vous résidez. En cas de
        réclamation, écrivez d’abord à <A href="mailto:legal@rofoundry.com" />, et nous essaierons
        de la résoudre avec vous. À défaut, vous pouvez porter le litige devant les juridictions que
        la loi autorise. Si vous n’êtes pas un consommateur, les tribunaux français sont seuls
        compétents.
      </p>

      <h2>Modification des présentes conditions</h2>
      <p>
        Nous publions les modifications sur cette page avec une nouvelle date. Si une modification
        est importante, nous vous en informons par e-mail ou dans l’application avant son entrée en
        vigueur. Si vous continuez ensuite à utiliser Rofoundry, vous acceptez les nouvelles
        conditions.
      </p>

      <h2>Nous contacter</h2>
      <p>
        Trio Forge Studio, France
        <br />
        <A href="mailto:legal@rofoundry.com" />
      </p>
    </>
  );
}
