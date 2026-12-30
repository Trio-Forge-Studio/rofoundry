# Créer et revoir des modèles et animations

Pour animer un joueur, sélectionner le preset correspondant au personnage du jeu. R6 et R15 incluent un mannequin et les articulations de référence. Un clip de joueur se publie seul. Le mannequin sert à la revue.

## Du premier geste à la revue

1. Dans le thread du jeu, appeler `art_list({})` pour retrouver les brouillons et les révisions existantes. `art_inspect({})` renvoie le [SDK Blender](../packages/art-blender/README.md) et quatre exemples.
2. Appeler `art_create({ file: "esquive", name: "Esquive", kind: "animation", preset: "R6" })`. Le nom de fichier est unique dans le worktree et utilise des minuscules, chiffres et traits d’union.
3. Passer le contenu de [R6.py](../packages/art-blender/examples/R6.py) à `art_execute({ file: "esquive", script, loop: false })`. Blender ouvre la scène, exécute la modification et évalue l’Action active. Examiner la planche de poses et la durée. Pour retoucher le geste, réutiliser le même fichier et son `sha256`.
4. Appeler `art_build({ file: "esquive", sha256 })` pour contrôler les fichiers et resynchroniser la séquence Studio. Déclencher `playAnimation("esquive", character)` dans le jeu et vérifier le mouvement pendant un playtest.
5. Avec l’empreinte obtenue, appeler `art_submit({ file: "esquive", sha256 })`. Le créateur peut utiliser **Assets → Animations** pour choisir un modèle compatible, contrôler la pose, les os et le temps de lecture, commenter et accepter. Le serveur vérifie les révisions affichées avant l’envoi et avant d’enregistrer l’identifiant.

Pour une créature, créer un modèle `Custom`, le construire, puis créer une animation `Custom` en passant le slug du modèle dans `model`. Le clip conserve la référence exacte du modèle initial. Une retouche géométrique peut être visualisée avec le même clip. Un changement de parent ou de pivot modifie la signature du squelette. Créer une autre Action pour une autre structure.

Pour un accessoire rigide, créer un modèle `Static` avec sa géométrie seule. Un modèle du catalogue peut être repris avec `art_import_model({ assetId, version, file, preset })`. Le template fournit [loadModel et equipModel](../packages/game-template/template/src/server/model.ts) pour charger le modèle accepté et le fixer à un membre.

## Créer et revoir un mouvement

**Créer** dans Modèles ou Animations ouvre un brouillon dans la discussion sélectionnée. Sans discussion disponible, un nouveau brouillon est proposé. Le créateur complète la demande avant l’envoi. La reprise d’un modèle du catalogue précise son identifiant et sa version.

L’agent peut enchaîner des transitions `tween`, régler les poses et examiner le champ `motion` de `art_inspect`. Il indique le plus grand déplacement et la plus grande rotation entre deux échantillons, avec le nom de l’articulation et le temps en secondes. Les valeurs `seam` mesurent le raccord d’une boucle. Un pic peut être voulu pendant un impact.

La visionneuse propose le téléchargement WebM pour les clips jusqu’à 60 secondes. Elle calcule chaque image à 60 i/s depuis le GLB affiché, avec le cadrage et la visibilité des os choisis. Le fichier couvre le clip entier à vitesse normale. Pour le jeu, vérifier aussi les collisions, les effets et la direction du mouvement dans Studio. Le compte rendu indique la cadence de capture réelle du film Studio.

## Reprendre un travail

`art_inspect({ file })` indique le chemin du fichier Blender. Conserver cette source immuable. Pour une retouche manuelle, enregistrer une copie dans `art/<slug>.blend`, puis appeler `art_build({ file, edited: true, sha256 })`. Pour recréer les sorties depuis la source enregistrée, utiliser `rebuild: true`. Une nouvelle empreinte implique une nouvelle revue.

Versionner ensemble le manifeste `art/<slug>.json`, les fichiers qu’il référence, le marqueur de soumission et les fichiers de jeu. Les sources et les exports sont stockés dans Git par empreinte. Un autre poste peut ainsi reprendre le travail depuis le dépôt. Les révisions binaires augmentent sa taille. Le cache des combinaisons affichées est temporaire.

La revue charge un GLB autonome. Le [catalogue communautaire](community.md) peut recevoir ce GLB sur choix du créateur. L’import reconstruit une scène éditable depuis le rendu exporté. Les contrôleurs IK, les contraintes d’auteur et les scripts restent dans le projet d’origine.

## Studio et publication

Blender produit un FBX pour un modèle et une KeyframeSequence RBXMX pour un clip. Studio joue la séquence locale via Rojo. L’acceptation utilise les reçus d’envoi Roblox et enregistre l’identifiant avec l’empreinte dans `models/<slug>.roblox.json` ou `animations/<slug>.roblox.json`. Le build public exclut le dossier `art/` et les séquences locales. Une modification ultérieure conserve le dernier identifiant accepté.

## Vérification locale

- `vp run check` et `vp run build` contrôlent l’application. `bun packages/game-template/verify.mjs` vérifie le template, sa compilation et le build Rojo.
- Pour les essais avec Blender 5.3, activer `ROFOUNDRY_TEST_BLENDER=1` et `ROFOUNDRY_TEST_BLENDER_SANDBOX=1`, puis lancer `vp test run apps/server/src/art apps/server/src/assets/Models.test.ts --maxWorkers=1`.
- `node apps/server/src/studio/verifyAnimation.ts <répertoire-de-sortie>` crée les clips R6, R15 et R6 en boucle, compare les poses dans Three.js et Studio, et conserve les mesures et films. Définir `ROFOUNDRY_VERIFY_BLENDER` si Blender est absent du PATH. Les tolérances sont de 0,5° et 0,01 stud.
- Pour vérifier Open Cloud, utiliser un créateur de test autorisé et un projet Studio temporaire. Copier les fichiers `.roblox.json` acceptés sans les séquences locales, pour obliger le lecteur à charger les identifiants Roblox. Aucune publication du jeu n’est nécessaire.
- Sur le modèle Custom, appeler `loadModel` côté serveur, placer le modèle dans Workspace et appeler `playAnimation` sur ce même modèle. Contrôler la hauteur de 2 studs, la position de la nageoire et les 61 poses de Body et Tip dans le repère du RootPart. Pour un accessoire statique, vérifier le pivot et les soudures de chaque pièce avec `equipModel`.
