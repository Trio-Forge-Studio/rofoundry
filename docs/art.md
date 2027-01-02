# Créer des modèles et des animations

L’agent crée les modèles et les animations dans Blender. Studio les charge dès le build suivant, sans envoi à Roblox et sans validation. La publication en préproduction envoie en une fois ceux qui sont nouveaux ou modifiés.

## Créer

Pour animer un joueur, choisir le preset du personnage du jeu. R6 et R15 fournissent un mannequin et les articulations de référence. Le clip ne contient que le mouvement.

1. `art_list({})` retrouve les modèles et les animations du worktree. `art_inspect({})` renvoie le [SDK Blender](../packages/art-blender/README.md) et quatre exemples. Dans un jeu créé avec un ancien starter, il renvoie aussi les fichiers et les réglages qui manquent.
2. `art_create({ file: "esquive", name: "Esquive", kind: "animation", preset: "R6" })` crée un brouillon. Le nom de fichier utilise des minuscules, des chiffres et des traits d’union.
3. `art_execute({ file: "esquive", script, loop: false })` ouvre la scène, exécute le script Python et enregistre une révision. Un long script peut rester dans un fichier `.py` du worktree, passé dans `path`. Le résultat contient le rendu, la description de la scène et ce que le script a affiché.
4. `build` transmet la révision à Studio. Le jeu appelle `playAnimation("esquive", character)` ou `loadModel("<slug>")`. Un playtest vérifie le résultat.

`priority` règle la façon dont un clip se mélange aux autres : `Idle` ou `Movement` pour les boucles d’un personnage, `Action` par défaut. `marker(nom, image)` nomme un moment du clip, par exemple l’impact d’un coup. Le jeu l’écoute avec `track.GetMarkerReachedSignal(nom)`.

Pour une créature, créer un modèle `Custom`, puis une animation `Custom` avec le slug du modèle dans `model`. Pour un accessoire rigide, créer un modèle `Static` et l’attacher avec `equipModel`. `art_import_model({ assetId, version, file, preset })` reprend un modèle du catalogue.

## Reprendre

- **Regarder d’abord.** `art_inspect({ file })` montre le rendu, les objets, leurs dimensions, leurs matériaux et les avertissements. Avec un `script`, il exécute du Python en lecture seule et renvoie ce qui est affiché. Rien n’est enregistré.
- **Modifier.** `art_execute` repart de la dernière scène enregistrée. `fresh: true` repart du preset.
- **Suivre un modèle corrigé.** `art_list` marque avec `modelChanged` un clip créé sur une version précédente de son modèle. `art_build({ file, model })` le passe sur la version actuelle. Si les articulations ont bougé, le clip doit être refait.
- **Retoucher à la main.** Enregistrer une copie dans `art/<slug>.blend`, puis appeler `art_build({ file, edited: true })`. `rebuild: true` recrée les exports depuis la source.
- **Supprimer.** `art_delete({ file })` retire l’asset, ses fichiers et son identifiant Roblox enregistré. Il retire aussi un manifeste illisible, par exemple après un conflit Git.

## Regarder et commenter

**Ressources → 3D** montre les modèles de la discussion choisie avec les modèles enregistrés, puis les personnages R6 et R15. Une carte ouvre le modèle en grand, et les flèches passent au suivant. Un clip apparaît avec tous les modèles qui ont le même squelette. Un clip sans modèle dans la discussion a sa propre carte.

- **Animations.** Un clic lance un clip, avec un fondu depuis le précédent. Les groupes suivent `priority` : `Idle` est calme, `Movement` est un déplacement, les autres sont des actions. Une boucle sans priorité va dans « En boucle ». Les marqueurs du clip apparaissent sur la chronologie. La barre d’espace et les chiffres 1 à 9 servent de raccourcis.
- **Pièces.** Un clic sur le modèle ou dans la liste choisit une pièce. Dans un modèle avec un squelette, une pièce est la zone que déplace un os. Chaque pièce peut être masquée ou isolée. Rien ne change dans le jeu.
- **Demander un changement.** Le message part à l’agent avec la pièce choisie, le clip et le moment de la pause. L’agent reçoit les noms de l’os et du fichier.
- **Exporter.** L’image contient le modèle seul, sur un fond transparent. La vidéo WebM d’un clip jusqu’à 60 secondes a 60 images par seconde. Le compte rendu d’un playtest indique la cadence réelle du film Studio.

Une nouvelle révision remplace le modèle sans changer la vue ni le moment. Chaque modèle est nouveau, sur Roblox ou modifié depuis la dernière publication.

## Publier

L’examen de préproduction liste les modèles et les animations nouveaux ou modifiés du commit et demande l’utilisateur ou le groupe Roblox qui les possède. **Accepter** les envoie d’abord, puis publie le jeu avec leurs identifiants. Le hub enregistre ces identifiants dans `models/<slug>.roblox.json` et `animations/<slug>.roblox.json`, puis les ajoute à la branche de la discussion.

Tous les assets du commit sont envoyés, car le jeu peut composer un nom à l’exécution. Supprimer ceux qui ne servent pas. Si Roblox refuse un asset, la préproduction s’arrête et le lieu ne change pas. Un reçu par fichier évite un second envoi. Si la réponse de Roblox s’est perdue, seul le créateur peut choisir de renvoyer le fichier. La mise en production reprend les octets de la préproduction.

Les images, les icônes, les sons et la musique du catalogue gardent leur propre bouton Accepter.

Le partage avec la [communauté](community.md) est une case de cet examen, décochée par défaut. Il envoie le GLB affiché, sans la source Blender. Les assets importés en sont exclus.

## Fichiers

| Fichier                      | Contenu                                                       | Git    |
| ---------------------------- | ------------------------------------------------------------- | ------ |
| `art/<slug>.json`            | Manifeste de la révision actuelle                             | Suivi  |
| `art/<empreinte>.*`          | Source Blender, aperçu GLB, planche et export Roblox          | Suivi  |
| `<type>s/<slug>.roblox.json` | Identifiant Roblox et empreinte de la version envoyée         | Suivi  |
| `models/<slug>.draft.json`   | Géométrie que `loadModel` construit dans Studio, tirée du GLB | Ignoré |
| `animations/<slug>.rbxmx`    | Séquence que `playAnimation` joue dans Studio                 | Ignoré |

Le hub recrée les fichiers ignorés à chaque build. Une nouvelle révision supprime du dossier les fichiers de la précédente. Git garde ceux qui ont été commités. Dans un jeu publié, `loadModel` et `playAnimation` utilisent les identifiants Roblox.

Blender produit un FBX pour un modèle et une KeyframeSequence RBXMX pour un clip. Une MeshPart affiche une texture et des couleurs de sommets. L’export convertit donc les couleurs des matériaux et avertit de ce que Roblox ne montrera pas.

## Vérification locale

- `vp run check` et `vp run build` contrôlent l’application. `bun packages/game-template/verify.mjs` vérifie le template, sa compilation et le build Rojo.
- Pour les essais avec Blender 5.3, activer `ROFOUNDRY_TEST_BLENDER=1` et `ROFOUNDRY_TEST_BLENDER_SANDBOX=1`, puis lancer `vp test run apps/server/src/art apps/server/src/assets/Models.test.ts --maxWorkers=1`.
- `node apps/server/src/studio/verifyAnimation.ts <répertoire-de-sortie>` crée les clips R6, R15 et R6 en boucle, compare les poses dans Three.js et Studio, et conserve les mesures et films. Définir `ROFOUNDRY_VERIFY_BLENDER` si Blender est absent du PATH. Les tolérances sont de 0,5° et 0,01 stud.
- Pour vérifier Open Cloud, utiliser un créateur de test autorisé et un projet Studio temporaire. Copier les fichiers `.roblox.json` sans `models/<slug>.draft.json` ni les séquences locales, pour obliger le jeu à charger les identifiants Roblox. Aucune publication du jeu n’est nécessaire.
- Le chargement local d’un modèle se vérifie dans Studio en comparant les tailles, les positions et les couleurs avec l’import Roblox du même FBX.
- Sur le modèle Custom, appeler `loadModel` côté serveur, placer le modèle dans Workspace et appeler `playAnimation` sur ce même modèle. Contrôler la hauteur de 2 studs, la position de la nageoire et les 61 poses de Body et Tip dans le repère du RootPart. Pour un accessoire statique, vérifier le pivot et les soudures de chaque pièce avec `equipModel`.
