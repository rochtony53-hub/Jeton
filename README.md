# Jeton — gestion des jetons (APK partagé entre 4 personnes)

Les jetons publiés par l'admin sont enregistrés dans le fichier `data/jetons.json`
de ce dépôt GitHub (créé automatiquement). Tous les APK lisent et écrivent ce même fichier :
ce que l'admin publie apparaît chez les 3 autres, et un jeton vendu disparaît de la liste
chez tout le monde (le compteur « vendus / restants » se met à jour). Pas besoin de Cloudflare.

## Mise en place (une seule fois)
1. Dépôt GitHub **privé** `jeton-app` avec le contenu de ce dossier.
2. Créez un token : GitHub > Settings > Developer settings > Personal access tokens >
   **Fine-grained tokens** > Generate. Repository access : *Only select repositories* > `jeton-app`.
   Permissions > Repository permissions > **Contents : Read and write**. Durée : la plus longue possible.
3. Dans le dépôt : Settings > Secrets and variables > Actions > **New repository secret**
   - Nom : `JETON_PAT`
   - Valeur : le token copié.
4. Onglet **Actions** > *Build Jeton APK* > **Run workflow**. Téléchargez l'artefact **Jeton-APK**
   et installez le même APK sur les 4 téléphones.

Si le token expire ou est supprimé, l'app ne se synchronise plus : créez-en un nouveau,
mettez à jour le secret `JETON_PAT` et recompilez l'APK.

## Utilisation
| Rôle | Accès |
|---|---|
| Les 3 utilisateurs | mot de passe App `123` : voient les jetons, **Copier**, **Vendu** |
| Admin (cadenas) | mot de passe `MBOTY@marie1997` (à changer dans l'app) |

- Admin > **Ajouter des jetons** : choisir la catégorie, coller les jetons (un par ligne, 100 à 2000 d'un coup), **Publier**. Les doublons sont ignorés.
- **Vendu** : le jeton disparaît de la liste et passe dans le compteur *vendus*.
- Admin > **Derniers jetons vendus** > **Remettre** annule une vente faite par erreur.
- L'app se synchronise toutes les 20 s et au retour au premier plan ; bouton ↻ pour forcer. Internet requis pour vendre/publier.

## Remarque de sécurité
Le token GitHub est dans l'APK (avec accès limité à ce seul dépôt). Gardez le dépôt privé
et ne partagez l'APK qu'avec vos 4 personnes.
