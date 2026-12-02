/** Identité Micka Multi-Services : mêmes couleurs que la plateforme Web. */
export const colors = {
  background: "#f5f8f5",
  foreground: "#111813",
  card: "#ffffff",
  primary: "#0b7a1f",
  primaryPressed: "#065c16",
  primaryForeground: "#ffffff",
  secondary: "#ebf7ec",
  secondaryForeground: "#075218",
  muted: "#eff3ef",
  mutedForeground: "#5a6b5e",
  border: "#e0e7e1",
  destructive: "#dc2626",
  destructiveSoft: "#fdecec",
  success: "#16a34a",
  warning: "#f59e0b",
} as const;

export const radius = { sm: 8, md: 12, lg: 16 } as const;
export const space = (n: number) => n * 4;
