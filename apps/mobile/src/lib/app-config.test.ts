import { readFileSync } from "node:fs";
import type { ConfigContext } from "expo/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import appConfig from "../../app.config";

const readJson = (name: string) => JSON.parse(readFileSync(new URL(`../../${name}`, import.meta.url), "utf8"));
const appJson = readJson("app.json").expo;
const eas = readJson("eas.json");

/** Configuration obtenue pour un profil et une adresse, sur le poste (MICKA_PROFIL) ou chez EAS (EAS_BUILD_PROFILE). */
function build(profile: string, apiUrl: string, where: "MICKA_PROFIL" | "EAS_BUILD_PROFILE" = "EAS_BUILD_PROFILE") {
  vi.stubEnv("MICKA_PROFIL", "");
  vi.stubEnv("EAS_BUILD_PROFILE", "");
  vi.stubEnv(where, profile);
  vi.stubEnv("EXPO_PUBLIC_API_URL", apiUrl);
  return appConfig({ config: appJson } as unknown as ConfigContext);
}

afterEach(() => vi.unstubAllEnvs());

describe("adresse de l'API à la compilation", () => {
  const url = "https://app.exemple.com/api/v1";

  it.each(["preview", "production", "production-apk", "nouveau-profil"])("%s : adresse HTTPS obligatoire, sur le poste comme chez EAS", (profile) => {
    for (const where of ["MICKA_PROFIL", "EAS_BUILD_PROFILE"] as const) {
      expect(() => build(profile, "", where)).toThrow("est absente");
      expect(() => build(profile, "http://app.exemple.com/api/v1", where)).toThrow("https://");
      expect(build(profile, url, where).android?.package).toBe("com.mickamultiservice.app");
    }
  });

  it.each(["app.exemple.com/api/v1", "https://localhost/api/v1", "https://192.168.1.20/api/v1", "https://app.exemple.com", "https://app.exemple.com/api"])(
    "production-apk : refuse %s",
    (bad) => expect(() => build("production-apk", bad)).toThrow("EXPO_PUBLIC_API_URL"),
  );

  it("la production refuse l'adresse de recette, la recette l'accepte", () => {
    const recette = "https://recette.exemple.com/api/v1";
    expect(() => build("production-apk", recette)).toThrow("recette");
    expect(() => build("production", recette)).toThrow("recette");
    expect(() => build("preview", recette)).not.toThrow();
  });

  it("le développement n'est pas concerné", () => {
    expect(() => build("development", "")).not.toThrow();
    expect(() => build("", "")).not.toThrow();
  });
});

describe("profils EAS", () => {
  it("chaque profil annonce son nom, pour le contrôle fait sur le poste", () => {
    for (const [name, profile] of Object.entries<{ env?: { MICKA_PROFIL?: string } }>(eas.build)) {
      if (name !== "base") expect(profile.env?.MICKA_PROFIL).toBe(name);
    }
  });

  it("production-apk : APK en distribution directe, environnement de production, numéro de version augmenté", () => {
    expect(eas.build["production-apk"]).toMatchObject({ distribution: "internal", environment: "production", autoIncrement: true, android: { buildType: "apk" } });
    expect(eas.cli.appVersionSource).toBe("remote");
  });
});
