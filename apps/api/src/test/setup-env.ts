import { buildTestEnv } from "./test-env.js";

// Exécuté dans chaque processus de test AVANT l'import du code de l'API.
const { ADMIN_DIRECT_URL: _ignored, ...testEnv } = buildTestEnv();
Object.assign(process.env, testEnv);
