# Publication de l'application Android sur Google Play

Application : **Micka Multi-Services**, paquet `com.mickamultiservice.app`, version 1.0.0.
Ce document regroupe la fiche du Play Store, les réponses au formulaire « Sécurité des données » et les étapes de publication.

## 1. Ce qu'il faut avant de commencer

| Élément | Qui | Remarque |
|---|---|---|
| Compte **Expo** de l'entreprise (EAS) | Entreprise | Gratuit pour commencer ; les compilations se font dans le cloud d'Expo. |
| Compte **Google Play Console** | Entreprise | 25 $ une seule fois. Compte « organisation » conseillé (vérification de l'entreprise). |
| Projet **Firebase** et fichier `google-services.json` | Entreprise | Notifications push Android. Le fichier n'est jamais mis dans le dépôt. |
| **Adresse HTTPS de l'API** de recette et de production | Après le déploiement | Sans elle, la compilation est refusée (contrôle dans `app.config.ts`). |
| **Politique de confidentialité** en ligne | Site Web | Page publique `https://<site>/confidentialite`. **Compléter le contact** (e-mail et téléphone) dans `apps/web/src/pages/privacy-page.tsx`. |
| Compte **Sentry** (suivi des erreurs) | Entreprise | Gratuit pour commencer. Un projet pour l'API, un pour le site, un pour l'application ; chacun donne une adresse « DSN ». |
| Compte de démonstration pour Google | Entreprise | Google teste l'application : il faut lui donner un identifiant et un mot de passe (rôle limité, données de démonstration). |

## 2. Réglages déjà faits dans le code

- `app.json` : nom, icônes, version 1.0.0, paquet Android, caméra (scan) sans micro.
- **Autorisations retirées** : micro (`RECORD_AUDIO`), superposition d'écran, accès aux fichiers du téléphone. Restent : Internet, caméra, notifications, biométrie (`USE_BIOMETRIC`, `USE_FINGERPRINT` : déverrouillage après 30 minutes d'inactivité, vérification faite par le téléphone).
- `eas.json` :
  - `development` : application de développement (APK) ;
  - `preview` : **APK de recette** à installer directement sur les téléphones des testeurs ;
  - `production` : **fichier AAB** pour le Play Store, numéro de version (versionCode) augmenté automatiquement par EAS ;
  - `submit` : envoi sur la piste de **test interne**, en brouillon.
- `app.config.ts` :
  - ajoute le fichier Firebase s'il est fourni ;
  - refuse une compilation de recette ou de production sans adresse HTTPS de l'API.
- Icônes importées une par une : application plus légère (4,2 Mo de code au lieu de 6,7 Mo).

## 3. Étapes de publication

Commandes à lancer dans `apps/mobile`, Expo arrêté.

1. **Lier le projet au compte Expo de l'entreprise** (une seule fois) :
   `pnpm dlx eas-cli@latest login`, puis `pnpm dlx eas-cli@latest init`.
2. **Adresse de l'API** pour chaque environnement EAS :
   ```
   pnpm dlx eas-cli@latest env:create --name EXPO_PUBLIC_API_URL --value https://<api-recette>/api/v1 --environment preview --visibility plaintext
   pnpm dlx eas-cli@latest env:create --name EXPO_PUBLIC_API_URL --value https://<api-production>/api/v1 --environment production --visibility plaintext
   ```
3. **Fichier Firebase**, en variable de type fichier, pour les environnements preview et production :
   `pnpm dlx eas-cli@latest env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment preview --environment production --visibility secret`.
4. **Suivi des erreurs** (Sentry), facultatif mais conseillé, pour chaque environnement :
   ```
   pnpm dlx eas-cli@latest env:create --name EXPO_PUBLIC_SENTRY_DSN --value <dsn-du-projet-mobile> --environment preview --environment production --visibility plaintext
   pnpm dlx eas-cli@latest env:create --name EXPO_PUBLIC_SENTRY_ENVIRONMENT --value recette --environment preview --visibility plaintext
   pnpm dlx eas-cli@latest env:create --name EXPO_PUBLIC_SENTRY_ENVIRONMENT --value production --environment production --visibility plaintext
   ```
   Sans ces variables, l'application n'envoie rien. L'envoi des « source maps » (pour lire les erreurs avec les vrais noms de fichiers et de lignes) sera réglé avec le compte Sentry de l'entreprise.
5. **APK de recette** pour les testeurs : `pnpm dlx eas-cli@latest build --profile preview --platform android`.
   EAS donne un lien et un QR code pour installer l'application.
6. **Version Play Store** : `pnpm dlx eas-cli@latest build --profile production --platform android`.
   EAS crée et garde la clé de signature de l'application. Ne jamais la perdre : elle sert à toutes les mises à jour.
7. **Premier envoi** : le tout premier fichier AAB se dépose à la main dans la Play Console (Test interne > Créer une version).
   Les suivants pourront partir avec `eas submit`, une fois la clé du compte de service Google enregistrée sur Expo.
8. **Test interne** (jusqu'à 100 testeurs), puis **production** après validation par Google (quelques heures à quelques jours).

## 4. Fiche du Play Store

**Nom** (30 caractères max) : `Micka Multi-Services`

**Description courte** (80 caractères max) :
> Caisse, stock, clients et prestations de Micka Multi-Services, même sans réseau.

**Description complète** :
> Micka Multi-Services est l'application de gestion réservée au personnel de l'entreprise.
>
> • Caisse : ventes au comptoir avec articles et prestations, remises, paiement en espèces, Orange Money, MTN MoMo, virement ou chèque, vente à crédit.
> • Scan des codes-barres avec la caméra du téléphone.
> • Produits et stock consultables à tout moment.
> • Clients : fiches, créances et règlements.
> • Prestations : enregistrement des demandes, suivi jusqu'à la livraison, attribution aux employés.
> • Dépenses : saisie avec catégorie et validation par un responsable.
> • Travail hors connexion : les ventes et prestations faites sans réseau partent toutes seules au retour d'Internet.
> • Notifications : stock bas, dépenses à valider, prestations attribuées.
>
> Chaque employé ne voit que ce que ses droits autorisent. Les comptes sont créés par l'administrateur de l'entreprise.

**Catégorie** : Entreprise. **Coordonnées** : e-mail de contact de l'entreprise (obligatoire), site Web.

**Images à préparer** :
- icône 512 × 512 (déjà dans `apps/mobile/assets/icon.png`, à réduire) ;
- bannière 1024 × 500 ;
- au moins 2 captures d'écran de téléphone (recommandé : 4 à 8) : accueil « Mon activité », caisse avec panier, encaissement, fiche de prestation, liste des produits, mode hors connexion. À faire avec des **données de démonstration**, jamais de vraies données clients.

## 5. Formulaire « Sécurité des données » (Play Console)

| Question | Réponse |
|---|---|
| L'application collecte-t-elle ou partage-t-elle des données ? | **Oui, collecte** ; **aucun partage** avec des tiers (Sentry traite les rapports d'erreurs pour le compte de l'entreprise : prestataire, pas un partage au sens de Google). |
| Données chiffrées en transit ? | **Oui** (HTTPS). |
| L'utilisateur peut-il demander la suppression ? | **Oui**, auprès de l'entreprise (contact de la politique de confidentialité). |
| Informations personnelles | Nom, adresse e-mail, téléphone (comptes des employés et fiches clients) : **collectés**, fonctionnement de l'application, non facultatifs pour les employés. |
| Informations financières | Historique des achats (ventes, règlements) : **collecté**, fonctionnement de l'application. Pas de carte bancaire. |
| Photos et vidéos | **Non** : la caméra lit les codes-barres sans rien enregistrer. |
| Infos et performances de l'application | **Journaux de plantage** et **diagnostics** : **collectés** si Sentry est activé, pour l'analyse des erreurs ; sans nom, e-mail, téléphone ni adresse IP (identifiant interne de l'utilisateur seulement). |
| Identifiants de l'appareil | Jeton de notifications : **collecté**, fonctionnement de l'application. |
| Position, contacts, micro, fichiers | **Non**. |
| Publicité, mesure d'audience | **Non**. |

Autres déclarations de la Play Console :
- Public cible : adultes (18 ans et plus).
- Pas de publicité.
- Application réservée aux employés, avec accès par compte : fournir le compte de démonstration.

## 6. Points restant à décider

- **Écran de démarrage** : sans le paquet `expo-splash-screen`, Android 12 et plus affiche l'icône de l'application sur fond blanc au démarrage. Pour afficher le logo complet sur un fond choisi, il faut ajouter ce paquet (en attente d'accord).
- **iOS** : non prévu pour l'instant. Il demanderait un compte Apple Developer (99 $ par an).
