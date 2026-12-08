/**
 * Politique de confidentialité, page publique (sans connexion) : exigée par Google Play pour publier
 * l'application mobile, et utile aux utilisateurs du site. Adresse : /confidentialite.
 *
 * À tenir à jour si l'application collecte de nouvelles données (ex. suivi des erreurs Sentry).
 */

/** Contact pour les questions sur les données : à compléter avant la publication sur le Play Store. */
const CONTACT = "[adresse e-mail et téléphone de contact à compléter]";
const UPDATED = "7 décembre 2026";

export function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-3xl px-5 py-10 text-[15px] leading-relaxed">
        <img src="/brand/logo-mms.webp" alt="Micka Multi-Services" className="h-14 w-auto" />
        <h1 className="mt-6 text-3xl font-bold">Politique de confidentialité</h1>
        <p className="mt-1 text-sm text-muted-foreground">Plateforme de gestion Micka Multi-Services (site Web et application mobile) · mise à jour le {UPDATED}</p>

        <Section title="Qui sommes-nous ?">
          <p>
            La plateforme est utilisée par l'entreprise Micka Multi-Services et par ses employés pour gérer les ventes, la caisse, le stock, les prestations, les clients et les
            finances. Elle a été développée par Sobanet Technology. Elle est réservée au personnel de l'entreprise : il n'est pas possible de créer un compte soi-même.
          </p>
        </Section>

        <Section title="Données traitées">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong>Comptes des employés</strong> : nom, identifiant, adresse e-mail et téléphone facultatifs, mot de passe (enregistré chiffré, jamais lisible), rôles et droits,
              historique des connexions (date, adresse IP, navigateur ou application utilisés) et des actions (journal d'audit).
            </li>
            <li>
              <strong>Clients et fournisseurs de l'entreprise</strong> : nom, téléphone, e-mail et adresse facultatifs, achats, prestations, créances et règlements.
            </li>
            <li>
              <strong>Activité de l'entreprise</strong> : ventes, factures, reçus, devis, stock, achats, dépenses et justificatifs, sessions de caisse.
            </li>
            <li>
              <strong>Téléphone</strong> : identifiant de notifications (pour recevoir les alertes de l'application) et type de système (Android ou iOS).
            </li>
          </ul>
          <p className="mt-3">
            Aucune donnée de paiement par carte n'est collectée : les montants des paiements (espèces, Orange Money, MTN MoMo, virement, chèque) sont saisis à la main, sans lien avec
            ces services. L'application ne contient ni publicité ni outil de mesure d'audience, et ne revend aucune donnée.
          </p>
        </Section>

        <Section title="Autorisations de l'application mobile">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong>Caméra</strong> : uniquement pour scanner les codes-barres des produits. Aucune photo ni vidéo n'est enregistrée ni envoyée.
            </li>
            <li>
              <strong>Notifications</strong> : alertes de stock, dépenses à valider, prestations attribuées. Elles peuvent être désactivées dans les réglages du téléphone.
            </li>
            <li>
              <strong>Empreinte digitale / reconnaissance faciale</strong> : uniquement pour déverrouiller l'application après 30 minutes
              d'inactivité. La vérification est faite par le téléphone lui-même : aucune empreinte ni image du visage n'est lue, enregistrée
              ou envoyée par l'application.
            </li>
            <li>
              <strong>Internet</strong> : échanges avec le serveur de l'entreprise.
            </li>
          </ul>
        </Section>

        <Section title="Stockage et sécurité">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Les données sont enregistrées sur le serveur de l'entreprise et transmises de façon chiffrée (HTTPS).</li>
            <li>Sur le téléphone, la session de connexion est gardée dans le coffre sécurisé du système.</li>
            <li>
              Pour travailler sans réseau, le téléphone garde une copie locale du catalogue, des clients et des services, ainsi que les opérations faites hors connexion jusqu'à leur
              envoi. La copie est effacée à la déconnexion de l'utilisateur ; les opérations pas encore envoyées sont gardées jusqu'à leur envoi.
            </li>
            <li>Chaque employé n'accède qu'aux données que ses droits autorisent ; les actions sensibles sont enregistrées dans le journal d'audit.</li>
            <li>
              <strong>Rapports d'erreurs</strong> : quand le site, l'application ou le serveur rencontre une erreur inattendue, un rapport technique est envoyé au service de suivi
              des erreurs Sentry, pour la corriger. Il contient la description de l'erreur, l'écran ou l'adresse concernés, le modèle et le système du téléphone ou du navigateur,
              la version de l'application et un identifiant interne de l'utilisateur. Il ne contient ni nom, ni e-mail, ni téléphone, ni adresse IP, ni contenu des formulaires,
              ni capture d'écran.
            </li>
          </ul>
        </Section>

        <Section title="Durée de conservation">
          <p>
            Les documents comptables (factures, reçus, avoirs, dépenses) sont conservés pendant la durée exigée par la loi. Les autres données sont conservées tant qu'elles sont
            utiles à l'entreprise ; un compte d'employé désactivé n'a plus accès à la plateforme. Les notifications lues sont supprimées après 90 jours.
          </p>
        </Section>

        <Section title="Partage">
          <p>
            Les données ne sont communiquées à aucun tiers, sauf obligation légale. Seuls les rapports d'erreurs décrits plus haut sont confiés à Sentry, qui les traite pour le compte
            de l'entreprise. Les données saisies restent la propriété de l'entreprise Micka Multi-Services.
          </p>
        </Section>

        <Section title="Vos droits">
          <p>
            Toute personne dont les données sont enregistrées (employé, client, fournisseur) peut demander à les consulter, à les corriger ou à les supprimer, dans la limite des
            obligations légales de conservation. Contact : {CONTACT}.
          </p>
        </Section>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}
