/**
 * Lance Expo pour un essai sur téléphone avec Expo Go :  pnpm --filter @micka/mobile start:telephone
 *
 * - Trouve l'adresse Wi-Fi (ou Ethernet) de l'ordinateur, en ignorant les cartes virtuelles (VMware,
 *   VirtualBox, Hyper-V, WSL) qui trompent la détection automatique d'Expo ;
 * - la donne à Expo (REACT_NATIVE_PACKAGER_HOSTNAME) : le QR code et l'adresse de l'API la reprennent ;
 * - lance « expo start --go » (Expo Go, et non l'application de développement compilée).
 * Adresse imposée si besoin :  pnpm --filter @micka/mobile start:telephone 192.168.1.50
 */
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";

const VIRTUAL = /vmware|virtualbox|vbox|hyper-v|vethernet|wsl|docker|loopback|bluetooth|tailscale|zerotier/i;
const PREFERRED = /wi-?fi|wlan|wireless/i;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

function lanAddress() {
  const candidates = [];
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    if (VIRTUAL.test(name)) continue;
    for (const a of addresses ?? []) {
      if (a.family === "IPv4" && !a.internal && PRIVATE.test(a.address)) candidates.push({ name, address: a.address });
    }
  }
  candidates.sort((x, y) => Number(PREFERRED.test(y.name)) - Number(PREFERRED.test(x.name)));
  return candidates[0];
}

const forced = process.argv[2];
const found = forced ? { name: "adresse imposée", address: forced } : lanAddress();
if (!found) {
  console.error("Aucune adresse Wi-Fi trouvée : vérifiez que l'ordinateur est connecté au Wi-Fi,");
  console.error("ou indiquez l'adresse :  pnpm --filter @micka/mobile start:telephone 192.168.1.50");
  process.exit(1);
}

console.log(`\nAdresse de l'ordinateur : ${found.address} (${found.name})`);
console.log(`Expo Go : scannez le QR code, ou saisissez  exp://${found.address}:8081`);
console.log("Le téléphone doit être sur le même Wi-Fi, et l'API lancée (pnpm --filter @micka/api dev).\n");

// Commande fixe (aucun argument variable) : sous Windows, pnpm est un script lancé par l'interpréteur de commandes.
const child = spawn("pnpm exec expo start --go", {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, REACT_NATIVE_PACKAGER_HOSTNAME: found.address },
});
child.on("exit", (code) => process.exit(code ?? 0));
