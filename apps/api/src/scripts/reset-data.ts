/**
 * Réinitialisation des données de l'entreprise (développeur uniquement).
 *
 * Sur le serveur : deploy/reinitialiser.sh, qui arrête l'API et fait une sauvegarde avant.
 * Sur un poste de développement (API arrêtée) :
 *
 *   pnpm --filter @micka/api donnees:reinitialiser                               questions posées à l'écran
 *   pnpm --filter @micka/api donnees:reinitialiser --garder-fiches               opérations seulement
 *   pnpm --filter @micka/api donnees:reinitialiser --effacer produits,clients    opérations et ces fiches
 *   pnpm --filter @micka/api donnees:reinitialiser --tout                        toute la base, comptes compris
 *   --confirmer "Nom de l'entreprise"                                            sans question de confirmation
 */
import { RESET_APPLICATION_NAME } from "./reset-data-env.js";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { prisma } from "../lib/prisma.js";
import { RESET_OPTIONS, resetData, resetEverything, type ResetOption } from "../modules/setup/reset.service.js";

class Refusal extends Error {}

async function ask(question: string): Promise<string> {
  if (!stdin.isTTY) throw new Refusal("Sans terminal interactif, précisez les options (--garder-fiches, --effacer ou --tout) et --confirmer.");
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

/** Oui ou non, sans réponse par défaut. */
async function askYesNo(question: string): Promise<boolean> {
  for (;;) {
    const answer = (await ask(`${question} (oui/non) : `)).toLowerCase();
    if (answer === "oui") return true;
    if (answer === "non") return false;
  }
}

function parseErase(value: string): ResetOption[] {
  const names = [...new Set(value.split(",").map((v) => v.trim()).filter(Boolean))];
  const unknown = names.filter((n) => !RESET_OPTIONS.includes(n as ResetOption));
  if (names.length === 0 || unknown.length > 0) throw new Refusal(`--effacer accepte : ${RESET_OPTIONS.join(", ")}.`);
  return names as ResetOption[];
}

async function main() {
  const { values } = parseArgs({
    options: {
      tout: { type: "boolean", default: false },
      "garder-fiches": { type: "boolean", default: false },
      effacer: { type: "string" },
      confirmer: { type: "string" },
    },
    strict: true,
  });
  if ([values.tout, values["garder-fiches"], values.effacer !== undefined].filter(Boolean).length > 1) {
    throw new Refusal("Choisissez une seule option : --garder-fiches, --effacer ou --tout.");
  }

  console.log("\n=== Réinitialisation des données – Micka Multiservice ===\n");

  const company = await prisma.company.findFirst({ select: { name: true } });
  if (!company) throw new Refusal("La base ne contient aucune entreprise : il n'y a rien à réinitialiser.");

  // L'API garderait des données en mémoire et pourrait enregistrer une vente pendant l'opération.
  const [others] = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE datname = current_database() AND backend_type = 'client backend' AND application_name <> ${RESET_APPLICATION_NAME}`;
  if (others!.n > 0) throw new Refusal("La base est utilisée par un autre programme. Arrêtez d'abord l'API (et tout outil connecté à la base).");

  const [db] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`;
  const [users, sales, products, services, customers, suppliers] = await Promise.all([
    prisma.user.count(),
    prisma.sale.count(),
    prisma.product.count(),
    prisma.service.count(),
    prisma.customer.count(),
    prisma.supplier.count(),
  ]);
  const counts: Record<ResetOption, number> = { produits: products, services, clients: customers, fournisseurs: suppliers };
  const backup = process.env.SAUVEGARDE_AVANT?.trim() || null;

  console.log(`Base          : ${db!.name} (${new URL(process.env.DATABASE_URL!).host})`);
  console.log(`Entreprise    : ${company.name}`);
  console.log(`Contenu       : ${sales} vente(s), ${RESET_OPTIONS.map((o) => `${counts[o]} ${o}`).join(", ")}, ${users} utilisateur(s)`);
  console.log(`Sauvegarde    : ${backup ?? "AUCUNE"}\n`);

  let everything = values.tout;
  let erase: ResetOption[] = values.effacer !== undefined ? parseErase(values.effacer) : [];
  if (!everything && !values["garder-fiches"] && values.effacer === undefined) {
    everything = await askYesNo("Tout effacer, y compris l'entreprise, les utilisateurs et les réglages ?");
    if (!everything) {
      for (const option of RESET_OPTIONS) if (await askYesNo(`Effacer aussi les ${option} (${counts[option]}) ?`)) erase = [...erase, option];
    }
  }

  if (everything) {
    console.log("\nSERA EFFACÉ   : toute la base, y compris l'entreprise, les utilisateurs et les réglages.");
  } else {
    const kept = RESET_OPTIONS.filter((o) => !erase.includes(o));
    console.log(`\nSERA EFFACÉ   : ${["ventes, devis, prestations, achats, stock, caisse, trésorerie, dépenses, soldes, journal d'audit", ...erase].join(", ")}.`);
    console.log(`SERA CONSERVÉ : ${["entreprise, réglages, utilisateurs, rôles, caisses, catégories", ...kept].join(", ")}.`);
  }
  if (!backup) console.log("\n⚠ Aucune sauvegarde n'a été faite : l'opération sera définitive.");

  const confirmation = values.confirmer ?? (await ask(`\nPour confirmer, tapez le nom de l'entreprise (${company.name}) : `));
  if (confirmation.trim() !== company.name.trim()) throw new Refusal("Le nom ne correspond pas.");

  if (everything) {
    await resetEverything(prisma);
    console.log("\n✅ Base vidée. Créez maintenant le premier administrateur : pnpm admin:create-first\n");
  } else {
    await resetData(prisma, erase, backup);
    console.log("\n✅ Données réinitialisées. Tous les utilisateurs doivent se reconnecter.");
    console.log("   À saisir dans l'application : soldes de départ de la trésorerie et stock de départ.\n");
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Refusal ? `\n✗ Refus : ${err.message}` : `\n✗ Échec : ${err instanceof Error ? err.message : String(err)}`);
    console.error("  Aucune donnée n'a été modifiée.\n");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
