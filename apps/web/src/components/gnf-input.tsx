import { formatGnf, parseGnf } from "@micka/shared";
import { forwardRef, useEffect, useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface GnfInputProps extends Omit<ComponentProps<"input">, "value" | "onChange" | "type"> {
  value: number | null;
  onChange: (value: number | null) => void;
}

/**
 * Saisie d'un montant en francs guinéens (entier) : « 2 000 000 » affiché avec espaces,
 * suffixe GNF ; renvoie null si la saisie n'est pas un montant valide.
 */
export const GnfInput = forwardRef<HTMLInputElement, GnfInputProps>(function GnfInput({ value, onChange, className, ...props }, ref) {
  const [text, setText] = useState(value === null ? "" : formatGnf(value, { withCurrency: false }));

  // Valeur changée de l'extérieur (réinitialisation du formulaire…).
  useEffect(() => {
    if (value !== parseGnf(text)) setText(value === null ? "" : formatGnf(value, { withCurrency: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div className={cn("relative", className)}>
      <Input
        ref={ref}
        inputMode="numeric"
        autoComplete="off"
        className="pr-14"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.trim() === "" ? null : parseGnf(e.target.value));
        }}
        onBlur={() => {
          const parsed = parseGnf(text);
          if (parsed !== null) setText(formatGnf(parsed, { withCurrency: false }));
        }}
        {...props}
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs font-medium text-muted-foreground">GNF</span>
    </div>
  );
});
