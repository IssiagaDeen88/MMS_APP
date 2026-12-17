# Application Android par APK direct

Méthode **recommandée** pour les téléphones des employés : l'entreprise compile un fichier **APK** et le transmet elle-même. Google Play n'est pas nécessaire. La publication sur Google Play reste une option pour plus tard : [play-store.md](play-store.md).

Le **site** ne demande aucune installation : les employés l'ouvrent dans leur navigateur (`https://<domaine>`). Son installation est décrite dans [serveur.md](serveur.md).

| Profil (`apps/mobile/eas.json`) | Usage | API visée | Fichier |
|---|---|---|---|
| `development` | Développement | Poste de développement | APK |
| `preview` | **Recette** : testeurs | Environnement EAS `preview` | APK |
| **`production-apk`** | **Employés** | Environnement EAS `production` | **APK** |
| `production` | Google Play, option future | Environnement EAS `production` | AAB |

L'adresse de l'API est **inscrite dans l'APK**. `app.config.ts` refuse la compilation si elle est absente, si elle n'est pas en HTTPS, si elle ne finit pas par `/api/v1`, ou si un profil de production vise un domaine commençant par `recette` (ou `preview`, `staging`, `test`, `dev`).

> **Choisir le domaine définitif avant le premier APK.** En changer ensuite oblige à installer un nouvel APK sur chaque téléphone.

## 1. Ce qu'il faut avant de commencer

Tous les comptes sont au nom de l'entreprise.

| Élément | Remarque |
|---|---|
| VPS, domaine et HTTPS | Site et API de **production en ligne** : sections 1 à 3 de [serveur.md](serveur.md) |
| Compte **Expo (EAS)** de l'entreprise | Compile et signe l'APK. Les compilations gratuites sont **limitées par un quota** mensuel et passent après les autres dans la file d'attente. |
| **Identité du développeur** chez Google | À faire avant de distribuer l'APK : voir la section 5 |
| Projet **Firebase** | Facultatif : notifications push. Sans lui, l'application fonctionne, et les notifications restent visibles dans l'application. |

**Frais récurrents à prévoir** : le VPS, le domaine et le stockage extérieur des sauvegardes, selon les fournisseurs choisis, et un abonnement EAS si le quota gratuit ne suffit pas.

Vérifier que l'API de production répond, depuis un téléphone **en données mobiles** : `https://<domaine>/api/v1/health` doit afficher `"status":"ok"`.

## 2. Configurer EAS (une seule fois)

Commandes à lancer dans `apps/mobile`, sur le poste de développement.

```bash
# 1. Connexion au compte de l'entreprise, puis création du projet EAS.
pnpm dlx eas-cli@latest login
pnpm dlx eas-cli@latest init

# 2. Adresse de l'API de production : même domaine que le site.
pnpm dlx eas-cli@latest env:set --environment production --name EXPO_PUBLIC_API_URL --value https://<domaine>/api/v1 --visibility plaintext

# 3. Adresse de l'API de recette, si une recette existe.
pnpm dlx eas-cli@latest env:set --environment preview --name EXPO_PUBLIC_API_URL --value https://<domaine-recette>/api/v1 --visibility plaintext

# 4. Contrôle.
pnpm dlx eas-cli@latest env:list --environment production
```

- `init` crée un identifiant de projet. Il doit se trouver dans `app.json`, sous `expo.extra.eas.projectId` ; si la commande l'affiche sans l'écrire, l'ajouter à la main. Ce n'est pas un secret : il se versionne, et les notifications en ont besoin.
- Garder la visibilité `plaintext` pour l'adresse : avec `secret`, le contrôle fait sur le poste ne pourrait pas la lire et refuserait la compilation.

**Facultatif.** Aucun de ces fichiers ni aucune clé ne va dans le dépôt :

```bash
# Notifications push : fichier google-services.json du projet Firebase…
pnpm dlx eas-cli@latest env:set --environment production --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --visibility secret
# … et clé du compte de service : « Google Service Account » > « Push Notifications (FCM V1) » > envoyer la clé.
pnpm dlx eas-cli@latest credentials --platform android

# Suivi des erreurs (Sentry).
pnpm dlx eas-cli@latest env:set --environment production --name EXPO_PUBLIC_SENTRY_DSN --value <dsn-du-projet-mobile> --visibility plaintext
pnpm dlx eas-cli@latest env:set --environment production --name EXPO_PUBLIC_SENTRY_ENVIRONMENT --value production --visibility plaintext
```

Pour la recette, reprendre les mêmes commandes avec `--environment preview`.

## 3. Compiler l'APK

Dans `apps/mobile`, sur la branche `main` à jour, sans modification en cours (les fichiers non validés partiraient aussi dans la compilation) :

```bash
pnpm dlx eas-cli@latest build --profile production-apk --platform android
```

À la première compilation, EAS propose de créer la **clé de signature** (« keystore ») : accepter. Elle est gardée par EAS et réutilisée ensuite.

À la fin, la commande affiche le **lien** et le **QR code** de téléchargement. On les retrouve sur [expo.dev](https://expo.dev) : projet > **Builds** > la compilation > **Install**, ou avec `pnpm dlx eas-cli@latest build:list --platform android`.

- **Garder une copie de chaque APK** distribué (bouton de téléchargement de la même page) : EAS ne conserve pas les compilations indéfiniment.
- Toute personne qui a le lien peut télécharger l'APK. Il ne contient aucun mot de passe et ne sert à rien sans compte, mais ne pas le publier. L'accès peut être réservé aux comptes Expo autorisés : réglages du projet, « Unauthenticated access to internal builds ».

### Sauvegarder la clé de signature

Juste après la première compilation : `pnpm dlx eas-cli@latest credentials --platform android`, profil `production-apk`, puis télécharger le keystore. Le ranger avec ses mots de passe dans le coffre de l'entreprise, **jamais dans le dépôt**.

> **Sans cette clé, plus aucune mise à jour n'est possible** : il faudrait désinstaller l'application de chaque téléphone, et perdre les ventes hors ligne non envoyées.

### Essayer avant de distribuer

Sur un téléphone, vérifier : connexion, caisse, scan d'un code-barres, vente hors connexion puis envoi au retour du réseau, et que l'opération apparaît sur le site de **production**. Annuler ensuite la vente d'essai, ou faire cet essai avant l'ouverture.

## 4. Installer l'application sur un téléphone

À transmettre aux employés avec le lien ou le QR code (aussi dans le [guide utilisateur](../guide-utilisateur/01-premiers-pas.md#installer-lapplication-sur-le-téléphone)) :

1. Ouvrir le lien sur le téléphone Android, ou scanner le QR code avec l'appareil photo.
2. Toucher **Install** (ou **Installer**) pour télécharger le fichier, puis l'ouvrir.
3. Si Android demande l'autorisation d'installer depuis le navigateur : **Paramètres**, activer **Autoriser cette source**, puis revenir en arrière. C'est à faire une seule fois ; l'autorisation peut être retirée après l'installation.
4. Toucher **Installer**, puis **Ouvrir**. Google Play Protect peut proposer d'analyser l'application : accepter l'analyse.
5. Se connecter avec l'**identifiant et le mot de passe provisoire créés par l'administrateur** (**Utilisateurs & permissions → Utilisateurs**). L'application ne permet pas de créer un compte soi-même.

**iPhone** : l'APK est réservé à Android. Les employés concernés utilisent le site dans leur navigateur.

**Recette et production** portent le même nom de paquet : un téléphone ne peut avoir que l'une des deux. Sur le téléphone d'un testeur, envoyer les opérations en attente puis désinstaller la recette avant d'installer la production.

## 5. Vérification des développeurs par Google

Google étend une nouvelle règle aux téléphones Android certifiés : les applications installées **hors de Google Play** doivent elles aussi venir d'un développeur identifié, avec leur nom de paquet enregistré. L'extension mondiale est annoncée **à partir de janvier 2027**, progressivement. Pour une application non enregistrée, Android impose alors un parcours plus long, avec un délai d'attente de 24 heures.

À faire par l'entreprise, sans publier l'application sur Google Play :
1. créer un compte sur la console de vérification et faire vérifier l'identité de l'entreprise (des frais peuvent s'appliquer) ;
2. enregistrer le paquet `com.mickamultiservice.app` avec l'empreinte **SHA-256** de la clé de signature, affichée par `eas-cli credentials --platform android`.

Conditions, calendrier et inscription : [developer.android.com/developer-verification](https://developer.android.com/developer-verification). Les vérifier avant chaque campagne d'installation, car ils peuvent changer.

## 6. Distribuer une mise à jour

Avec l'APK direct, **rien ne se met à jour tout seul** : l'entreprise transmet chaque nouvelle version et vérifie que tous les téléphones l'ont reçue.

1. **Mettre d'abord le serveur à jour** ([serveur.md](serveur.md), section 4) : l'API doit continuer à accepter l'ancienne application, le temps que tous les téléphones soient à jour.
2. Augmenter `version` dans `app.json` (par exemple `1.0.1`) et valider le changement. Ce numéro, affiché dans **Compte**, permet de savoir qui est à jour. Le numéro interne d'Android (`versionCode`) est augmenté par EAS.
3. Relancer la commande de la section 3, essayer l'APK sur un téléphone, puis envoyer le nouveau lien.
4. Les employés installent le nouvel APK **par-dessus** l'ancien. Les données du téléphone, y compris les ventes en attente, sont conservées.

Pour que la mise à jour s'installe par-dessus, ne jamais changer :
- le **paquet** `com.mickamultiservice.app` (`app.json`) ;
- la **clé de signature** gardée par EAS : même compte, même projet, ne pas en générer une autre.

> **Ne jamais désinstaller pour mettre à jour** : les ventes hors ligne non envoyées seraient perdues.

| Message d'Android | Cause et solution |
|---|---|
| « Application non installée », conflit avec un package existant | Signature différente (APK venant d'un autre projet EAS ou d'une autre clé). Recompiler avec la bonne clé. |
| Version antérieure refusée | L'APK est plus ancien que l'application installée. Utiliser le dernier lien. |
| « Serveur injoignable » dans l'application | Vérifier `https://<domaine>/api/v1/health` depuis le navigateur du téléphone. |
