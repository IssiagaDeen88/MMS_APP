// Importé en premier par reset-data.ts : nomme ses connexions, pour les distinguer de celles de l'API.
export const RESET_APPLICATION_NAME = "micka-reinitialisation";
process.env.PGAPPNAME = RESET_APPLICATION_NAME;
