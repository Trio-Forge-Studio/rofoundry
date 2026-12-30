# Refonte de la création 3D dans RoFoundry

Le [guide du parcours implémenté](art.md) décrit les commandes, les fichiers et les validations disponibles. Ce document conserve les objectifs de conception initiaux, y compris les essais qui demandent un compte de publication.

## Résultat attendu

Un premier agent équipe un chevalier R15 et crée une attaque dans Blender. Un deuxième ouvre la même source, change le casque et rejoue l’attaque sur le nouveau modèle. Un troisième réutilise le mouvement sur un autre R15. Le créateur inspecte chaque révision dans RoFoundry et retrouve le mouvement approuvé en jeu.

Le parcours le plus court reste celui du joueur existant. Pour « anime mon joueur R6 », l’agent sélectionne le preset R6 et crée seulement une animation. Aucun modèle de joueur à construire, à enregistrer ou à publier.

## Décisions de conception

- **Blender possède le travail artistique.** Un modèle a une scène source `.blend`. Une animation a une Action nommée dans son propre `.blend`, avec une référence versionnée à son squelette. Les scripts Python servent à modifier la source. Une reprise ouvre la dernière scène sauvegardée, y compris les retouches humaines.
- **RoFoundry possède les révisions.** Deux types publics, `model` et `animation`. Un modèle peut être statique, R6, R15 ou personnalisé. Le squelette est une dépendance partageable. Les presets livrés avec le produit sont accessibles même dans un projet vide.
- **Le serveur décide de la compatibilité.** Les presets ont un identifiant et une version. Pour un squelette personnalisé, calculer une signature des articulations exportées, parents, repères de repos et conventions d’axes. Exclure les matériaux, la géométrie décorative et les contrôleurs Blender. Expliquer le premier écart en cas de refus. Aucun reciblage automatique R6 ↔ R15.
- **Le desktop lit le résultat construit.** Le serveur fournit un GLB autonome pour le modèle ou le couple modèle–animation demandé. Mettre ce dernier en cache à la demande par révisions, version du preset et de l’exporteur. Aucune matrice de combinaisons à préconstruire.
- **Le jeu consomme les exports.** Les sources, le SDK et les recettes restent hors de Rojo. Les données de jeu désignent une révision précise. Une nouvelle génération ou un échec d’envoi ne modifie jamais la version déjà publiée.

## Première preuve avant les travaux produit

Partir du [test Studio existant](../apps/server/src/studio/verifyAnimation.ts). Utiliser des scènes de test maîtrisées avant d’autoriser du Python fourni par un agent.

1. Relever en Studio deux avatars de référence, hiérarchie, repères de repos et dimensions. Construire les presets Blender à partir de ces mesures. Inclure les noms R6 avec espaces, les axes des épaules et les pivots R15.
2. Créer une Action asymétrique par avatar avec rotation, translation, mouvement parent-enfant et contact du pied. Comparer aussi un cycle et une pose de repos. Évaluer les contraintes et l’IK dans Blender, puis échantillonner les articulations exportables. Les contrôleurs restent dans Blender.
3. Produire depuis cette même évaluation le GLB d’aperçu et une KeyframeSequence RBXMX. Comparer les résultats chargés par Three.js et Studio aux poses de référence mesurées directement dans Blender. Vérifier les instants intermédiaires, la durée, la boucle, le sens des axes et les extrémités. Conserver le seuil angulaire existant de 0,5° et rendre la translation bloquante. Cible initiale proposée de 0,01 stud sur les mannequins de référence, à confronter à la précision mesurée.
4. Tester séparément un accessoire rigide sur un avatar natif et une créature avec un mesh déformé par des os. Vérifier l’assemblage, les attaches, la hiérarchie importée et la déformation. Un FBX visible dans Studio ne suffit pas à démontrer qu’un personnage jouable fonctionne.
5. Sur une expérience de test autorisée, faire accepter les exports, récupérer les identifiants et rejouer les assets depuis ces identifiants. Conserver les rapports, les captures et le détail du pire écart. Marquer chaque parcours non vérifié tant que cette étape manque.

**Décision à la sortie.** Retenir le chemin de publication vérifié pour chaque type. Si l’envoi direct de la séquence échoue, tester l’import FBX dans Studio puis la publication depuis Studio. Documenter toute intervention manuelle restante avant de promettre une publication automatique.

Les [formats Open Cloud](https://create.roblox.com/docs/cloud/guides/usage-assets) distinguent modèles et animations et signalent une réserve sur les fichiers Roblox générés hors Studio. L’[import FBX du plugin](https://create.roblox.com/docs/reference/engine/classes/Plugin#ImportFbxAnimationAsync) ouvre un sélecteur. Les [Actions Blender](https://docs.blender.org/manual/en/5.4/addons/scene_gltf2.html) doivent être explicitement sélectionnées pour l’export. Vérifier ce comportement sur la version réellement livrée avec RoFoundry.

## Contrats à stabiliser après la preuve

| Propriétaire proposé                | Entrée                                           | Sortie                                                                 |
| ----------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------- |
| `packages/art-blender/`             | Scène, Action, preset, opération Python          | Scène révisée, inspection, images, GLB et données évaluées pour Roblox |
| `packages/contracts/src/art.ts`     | Identifiants de projet, d’asset et de révision   | Types et schémas validés à la frontière entre processus                |
| `apps/server/src/art/`              | Révision source et dépendances figées            | Validation, exports, aperçu, état de revue et reçus                    |
| `apps/desktop/src/renderer/assets/` | Révision et aperçu résolus par le serveur        | Lecture Three.js, choix du modèle, commentaires et acceptation         |
| `packages/game-template/template/`  | Séquence locale de test ou identifiants acceptés | Chargement du modèle, équipement et lecture par le jeu                 |

Conserver les sources empaquetées et les textures dans le stockage de projet, adressées par empreinte. Un petit manifeste versionné dans chaque branche pointe vers les révisions et dépendances exactes. Le catalogue indexe les manifestes. Le cache des exports peut être effacé et reconstruit. Prévoir l’export et la restauration d’un projet avec ses sources sur une machine vierge. Un clone Git seul ne transporte pas les binaires avec ce choix.

Chaque modification part d’une révision connue. Deux threads peuvent travailler sur des brouillons distincts. La soumission refuse d’écraser une révision plus récente. Une approbation porte sur les empreintes des sorties vues, y compris les dépendances. Une modification du casque invalide les aperçus associés au modèle, tout en conservant l’animation et son identifiant.

Exemple de références, avec des identifiants fictifs. Le manifeste ne contient ni sommets ni clés d’animation.

```text
model/knight@4       → knight.blend      → preset/r15@1
animation/slash@2    → slash.blend#Slash → preset/r15@1
preview(knight@4, slash@2, exporter@1)  → GLB
preview(knight@5, slash@2, exporter@1)  → nouveau GLB après retouche du casque
```

Le serveur résout les dépendances avant de lancer Blender. Si les noms, pivots ou parents du preset ont été modifiés, le modèle perd sa compatibilité déclarée. Pour un modèle personnalisé, le serveur extrait la définition du squelette depuis la scène du modèle et la conserve comme dépendance immuable. L’animation peut ainsi être réutilisée sans copier ni modifier le modèle source.

## Découpage en lots livrables

### 1 · Preuve Blender → Three.js → Roblox

Exécuter le protocole précédent. Faire évoluer `vp run verify:animation` pour ouvrir les nouveaux exports et conserver la comparaison des poses. Inclure un modèle statique texturé. Décider du chemin d’export des avatars, des modèles avec os et des animations avant de figer les contrats.

**Sortie** — Un rapport reproductible par cas, avec résultats locaux et résultats après publication distingués.

### 2 · Exécution Blender et stockage des révisions

Extraire de [Models.ts](../apps/server/src/assets/Models.ts) la file de travaux, les délais et l’annulation. Remplacer le retour FBX unique du [pont WSL](../apps/server/src/wsl/LinuxBlender.ts) et de son [hôte Windows](../apps/server/src/wsl/WindowsHost.ts) par un manifeste de sorties vérifiées. Transporter les gros fichiers séparément des messages de commande. Tester la version Blender 5.3 attendue par le dépôt et les ressources du SDK dans l’application installée.

Exécuter les scripts dans un processus isolé au niveau du système, sans secrets ni réseau, avec entrées en lecture seule et répertoire de sortie dédié. Désactiver l’exécution automatique à l’ouverture. Garder le lancement de scripts agents fermé tant que l’isolation n’est pas opérationnelle sur la plateforme. Une erreur laisse la dernière révision intacte.

**Sortie** — Créer, sauvegarder, annuler, rouvrir dans un second thread et restaurer ailleurs le même asset sous Windows et via WSL. Vérifier les conflits de révision et la reconstruction après suppression du cache.

### 3 · SDK et outils agents

Livrer les presets R6/R15, une scène vide et les fonctions d’attache, symétrie, pose, IK, création d’Action, échantillonnage et inspection. Implémenter d’abord celles utilisées dans les scènes de preuve. Rendre les conventions et exemples consultables par l’agent. Diagnostiquer les textures manquantes, limites de maillage, os absents, échelles et transformations non exportables.

Réutiliser `asset_list` pour la découverte. Proposer `art_create`, `art_execute`, `art_inspect`, `art_build` et `art_submit`. L’inspection fournit vues fixes ou planche de poses. La construction valide et fournit les diagnostics avec les sorties. La soumission fige la révision pour revue. Faire passer la création 3D depuis le formulaire et celle depuis une conversation par ce même service.

**Sortie** — Depuis un projet vide, demander une esquive R6 puis une attaque R15. L’agent choisit la bonne cible, examine le résultat et corrige une pose sans écrire de squelette. Si le jeu accepte les deux formats, créer deux Actions distinctes et sélectionner celle du personnage en jeu.

### 4 · Export et intégration dans le jeu

Centraliser les conversions Blender → Roblox dans l’exporteur. Partager les poses évaluées entre les deux sorties, inclure les bornes exactes de l’Action et régler la fréquence selon l’erreur mesurée sur les cas de référence. Remplacer la reconstruction des poses dans [le lecteur du jeu](../packages/game-template/template/src/shared/animation.ts) par le chargement de la séquence de test ou de l’identifiant publié.

- **Joueur natif** — Le jeu conserve son personnage. Seule l’animation est publiée. Pour une armure, livrer aussi les pièces et leurs points d’attache, puis les équiper sur l’avatar existant.
- **Modèle statique ou créature** — Charger l’export du modèle, vérifier l’assemblage et le squelette observés dans Studio. Lancer les clips via l’Animator. Distinguer une validation sur mannequin d’un essai sur le modèle effectivement importé.
- **Studio** — Tester le passage de la [séquence RBXMX via Rojo](https://rojo.space/docs/v7/sync-details/) puis son [enregistrement temporaire](https://create.roblox.com/docs/reference/engine/classes/KeyframeSequenceProvider#RegisterKeyframeSequence). Si un mesh nécessite un import, l’indiquer dans le statut de test. Exclure les séquences locales du build public.
- **Acceptation** — Transférer le [contrôle d’empreinte](../apps/server/src/art/Art.ts) et l’enregistrement des identifiants Roblox dans le service de révisions avant de retirer l’ancien lecteur. Réutiliser les [reçus d’envoi](../apps/server/src/assets/UploadReceipt.ts) par créateur et sortie. En cas de succès partiel, reprendre les opérations manquantes. Activer le nouveau jeu d’identifiants seulement quand toutes ses dépendances sont prêtes.

**Sortie** — Déclencher une attaque avec une entrée joueur en playtest, puis vérifier sa relecture par identifiant sur l’expérience de test. Simuler une coupure après le premier envoi et vérifier l’absence de duplicata ou de remplacement partiel.

### 5 · Viewer et revue

Remplacer les parcours séparés de [ProjectAssets.tsx](../apps/desktop/src/renderer/assets/ProjectAssets.tsx) par deux entrées, Modèles et Animations, sur un composant commun. Depuis un modèle, choisir un clip compatible. Depuis un clip, choisir un modèle ou le mannequin fourni. Dans un projet vide, proposer R6 et R15. Offrir pose de repos, os, orbite, chronologie, vitesse, pause, commentaires et acceptation.

Le changement de révision conserve caméra et temps de lecture. En cas d’échec, garder le dernier aperçu valide, signaler son ancienneté et bloquer l’approbation. Une révision déjà construite reste consultable sans Blender. Si une nouvelle combinaison doit être calculée, afficher son état de préparation.

**Sortie** — Lire la même attaque sur deux R15, remplacer le casque sans reconstruire le clip et expliquer pourquoi le R6 est incompatible. Tester les deux sens de navigation, la sélection dans deux threads et l’acceptation obsolète refusée côté serveur.

### 6 · Catalogue, communauté et bascule

Adapter [la bibliothèque projet](../apps/server/src/assets/Library.ts), les contrats IPC, les outils de recherche et d’import, le catalogue cloud et les contributions. Un modèle animé reste de type `model`. Distribuer un aperçu autonome et un paquet source versionné avec les dépendances nécessaires pour reprendre le travail. Ne jamais exécuter de script communautaire à la consultation ou à l’import. Masquer les anciennes entrées incompatibles sans effacer les données hébergées. Préserver images, son, musique et VFX.

Mettre à jour ensemble les instructions du [template de jeu](../packages/game-template/template/AGENTS.md), les descriptions MCP, la création depuis le desktop, les libellés FR/EN, le guide artistique, les tests et les exemples. Livrer la bascule en une seule version. Les lots précédents peuvent être développés sur une branche dédiée, sans publier un état intermédiaire avec deux parcours.

**Sortie** — Importer un modèle et une Action depuis un catalogue de test dans un projet vierge, modifier la source, soumettre une révision et jouer le résultat. Vérifier aussi qu’un asset non 3D poursuit son parcours normal.

### 7 · Suppression et vérification de livraison

- Retirer les lecteurs et auteurs `.rig.json` et `.animation.json`, `rig_validate`, `animation_validate`, les anciens outils Blender spécifiques aux props et les routes IPC correspondantes. Retirer la branche 3D de `asset_generate` après raccordement des appelants.
- Supprimer les schémas de rig et de clip maison, les calculs de pose dupliqués et le rendu procédural du mannequin, du golem et du papillon. Extraire au préalable les utilitaires XML, caméra ou lecture encore utiles.
- Retirer les filtres et types Community obsolètes, les exemples actifs et les deux guides historiques. Laisser intact l’historique des migrations SQL déjà appliquées. Vérifier qu’aucun ancien fichier 3D ne bloque le chargement des autres assets.
- Exécuter `vp run check`, `vp run test`, `vp run build`, le test Studio refondu et un essai du paquet installé. Vérifier que les tests Blender et Studio ont réellement exécuté leurs scénarios. Consigner séparément les résultats nécessitant une publication autorisée.

**Sortie** — Un projet neuf fonctionne sans aucun ancien service 3D. Aucune conversion automatique, double écriture, lecture de secours ou purge distante. Les anciens projets ne bénéficient d’aucune garantie de compatibilité.

## Ordre et critère de livraison

Les lots 1 à 3 fixent les conventions, les révisions et le parcours agent. Les lots 4 et 5 peuvent avancer en parallèle dès que les exports de référence sont disponibles. Le lot 6 réunit les parcours, le lot 7 ferme la bascule.

La démonstration finale se fait à partir d’un projet vide, puis dans un second thread. Elle doit couvrir un accessoire statique, une animation de joueur R6, le chevalier R15 modifié et une créature à squelette personnalisé. Pour chaque cas conserver la révision source, l’aperçu consulté, la preuve Studio et le résultat de relecture après acceptation. Un export simplement généré ne valide pas le parcours.
