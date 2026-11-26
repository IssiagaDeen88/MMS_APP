/**
 * Création du premier administrateur : pnpm admin:create-first
 *
 * Interactive par défaut. Sur un serveur, les réponses peuvent être passées en options,
 * et le mot de passe dans la variable ADMIN_PASSWORD (jamais en option : il resterait
 * visible dans l'historique du terminal) :
 *   ADMIN_PASSWORD=... pnpm admin:create-first --entreprise "Micka Multiservice" \
 *                      --nom "Awa Camara" --email admin@exemple.com [--identifiant admin]
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import type { ZodType } from "zod";
import { ZodError } from "zod";
import { prisma } from "../lib/prisma.js";
import {
  AlreadyInstalledError,
  createFirstAdmin,
  firstAdminFieldSchemas,
  isInstalled,
  MAIN_BRANCH_NAME,
  SYSTEM_ADMIN_ROLE_NAME,
} from "../modules/setup/install.service.js";

/** Question classique (réponse visible). */
async function ask(label: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    return await rl.question(`${label} : `);
  } finally {
    rl.close();
  }
}

/** Question dont la réponse n'est pas affichée (une étoile par caractère). */
function askHidden(label: string): Promise<string> {
  return new Promise((resolve, reject) => {
    stdout.write(`${label} : `);
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    const finish = (error?: Error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return finish();
        if (char === "\u0003") return finish(new Error("Création annulée."));
        if (char === "\u007f" || char === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            stdout.write("\b \b");
          }
        } else if (char >= " ") {
          value += char;
          stdout.write("*");
        }
      }
    };
    stdin.on("data", onData);
  });
}

/** Redemande tant que la réponse ne respecte pas la règle. */
async function askValid(label: string, schema: ZodType, read: (label: string) => Promise<string>): Promise<string> {
  for (;;) {
    const answer = await read(label);
    const check = schema.safeParse(answer);
    if (check.success) return answer;
    console.log(`  ✗ ${check.error.issues[0]?.message ?? "Valeur invalide."}`);
  }
}

async function askOptionalUsername(): Promise<string | undefined> {
  for (;;) {
    const answer = (await ask("Identifiant court (facultatif, Entrée = utiliser l'e-mail)")).trim();
    if (!answer) return undefined;
    const check = firstAdminFieldSchemas.adminUsername.safeParse(answer);
    if (check.success) return answer;
    console.log(`  ✗ ${check.error.issues[0]?.message ?? "Valeur invalide."}`);
  }
}

async function askPassword(): Promise<string> {
  console.log("  (10 caractères minimum, avec au moins une lettre et un chiffre)");
  for (;;) {
    const password = await askValid("Mot de passe", firstAdminFieldSchemas.password, askHidden);
    const confirmation = await askHidden("Confirmez le mot de passe");
    if (password === confirmation) return password;
    console.log("  ✗ Les deux mots de passe ne correspondent pas. Recommencez.");
  }
}

async function main() {
  console.log("\n=== Création du premier administrateur – Micka Multiservice ===\n");

  const { values } = parseArgs({
    options: {
      entreprise: { type: "string" },
      nom: { type: "string" },
      email: { type: "string" },
      identifiant: { type: "string" },
    },
    strict: true,
  });

  // Vérifié avant les questions, pour ne rien faire saisir inutilement.
  if (await isInstalled(prisma)) throw new AlreadyInstalledError();

  const interactive = Boolean(stdin.isTTY);
  const envPassword = process.env.ADMIN_PASSWORD;

  if (!interactive) {
    const missing = [
      !values.entreprise && "--entreprise",
      !values.nom && "--nom",
      !values.email && "--email",
      !envPassword && "variable ADMIN_PASSWORD",
    ].filter(Boolean);
    if (missing.length > 0) throw new Error(`Informations manquantes : ${missing.join(", ")}`);
  }

  const companyName =
    values.entreprise ?? (await askValid("Nom de l'entreprise", firstAdminFieldSchemas.companyName, ask));
  const adminFullName =
    values.nom ?? (await askValid("Nom complet de l'administrateur", firstAdminFieldSchemas.adminFullName, ask));
  const adminEmail = values.email ?? (await askValid("E-mail", firstAdminFieldSchemas.adminEmail, ask));
  const adminUsername =
    values.identifiant ?? (values.email && !interactive ? undefined : await askOptionalUsername());
  const password = envPassword ?? (await askPassword());

  console.log("\nCréation en cours…");
  const result = await createFirstAdmin(prisma, { companyName, adminFullName, adminEmail, adminUsername, password });

  console.log(`
✅ Premier administrateur créé.

   Entreprise         : ${companyName.trim()}
   Agence principale  : ${MAIN_BRANCH_NAME}
   Rôle               : ${SYSTEM_ADMIN_ROLE_NAME}
   Modes de paiement  : Espèces, Orange Money, MTN MoMo, Virement, Chèque

   Connexion avec     : ${result.adminEmail}${result.adminUsername !== result.adminEmail ? ` ou ${result.adminUsername}` : ""}
   Mot de passe       : celui que vous venez de choisir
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
      console.error("\n✗ La création a échoué. Aucune donnée n'a été créée.");
      console.error(err instanceof Error ? `  ${err.message}\n` : err);
    }
    await prisma.$disconnect();
    process.exitCode = 1;
  });
