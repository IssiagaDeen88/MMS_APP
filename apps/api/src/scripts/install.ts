/**
 * Commande d'installation : pnpm setup:install
 *
 * Interactive par défaut. Sur un serveur, les réponses peuvent être passées en options :
 *   pnpm setup:install --entreprise "Micka Multiservice" --nom "Awa Camara" \
 *                      --identifiant admin --email admin@exemple.com
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { ZodError } from "zod";
import { prisma } from "../lib/prisma.js";
import {
  AlreadyInstalledError,
  installInputSchema,
  installSystem,
  type InstallInput,
} from "../modules/setup/install.service.js";

const QUESTIONS: { key: keyof InstallInput; option: string; label: string }[] = [
  { key: "companyName", option: "entreprise", label: "Nom de l'entreprise" },
  { key: "adminFullName", option: "nom", label: "Nom complet de l'administrateur" },
  { key: "adminUsername", option: "identifiant", label: "Identifiant de connexion (ex. admin)" },
  { key: "adminEmail", option: "email", label: "E-mail de l'administrateur" },
];

async function collectInput(): Promise<InstallInput> {
  const { values } = parseArgs({
    options: Object.fromEntries(QUESTIONS.map((q) => [q.option, { type: "string" as const }])),
    strict: true,
  });

  const answers: Partial<Record<keyof InstallInput, string>> = {};
  const missing = QUESTIONS.filter((q) => {
    const value = values[q.option];
    if (typeof value === "string") answers[q.key] = value;
    return typeof value !== "string";
  });

  if (missing.length > 0) {
    if (!stdin.isTTY) {
      throw new Error(`Options manquantes : ${missing.map((q) => `--${q.option}`).join(", ")}`);
    }
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      for (const question of missing) {
        // Redemande tant que la réponse est invalide.
        for (;;) {
          const answer = await rl.question(`${question.label} : `);
          const check = installInputSchema.shape[question.key].safeParse(answer);
          if (check.success) {
            answers[question.key] = answer;
            break;
          }
          console.log(`  ✗ ${check.error.issues[0]?.message ?? "Valeur invalide."}`);
        }
      }
    } finally {
      rl.close();
    }
  }

  return installInputSchema.parse(answers);
}

async function main() {
  console.log("\n=== Installation de Micka Multiservice ===\n");

  if ((await prisma.company.count()) > 0) throw new AlreadyInstalledError();

  const input = await collectInput();
  const result = await installSystem(prisma, input);

  console.log(`
✅ Installation terminée.

   Entreprise         : ${input.companyName}
   Agence principale  : Siège
   Modes de paiement  : Espèces, Orange Money, MTN MoMo, Virement, Chèque

   ┌─ Compte administrateur ──────────────────────────────
   │  Identifiant             : ${result.adminUsername}
   │  E-mail                  : ${result.adminEmail}
   │  Mot de passe provisoire : ${result.temporaryPassword}
   └──────────────────────────────────────────────────────

⚠️  Notez ce mot de passe maintenant : il ne sera plus jamais affiché.
    Il devra être changé lors de la première connexion.
`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err: unknown) => {
    if (err instanceof AlreadyInstalledError) {
      console.error(`\n✗ ${err.message}\n`);
    } else if (err instanceof ZodError) {
      console.error("\n✗ Données invalides :");
      for (const issue of err.issues) console.error(`  - ${issue.message}`);
      console.error("");
    } else {
      console.error("\n✗ L'installation a échoué. Aucune donnée n'a été créée.");
      console.error(err instanceof Error ? `  ${err.message}\n` : err);
    }
    await prisma.$disconnect();
    process.exitCode = 1;
  });
