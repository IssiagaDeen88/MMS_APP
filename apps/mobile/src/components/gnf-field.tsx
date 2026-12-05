import { formatGnf, parseGnf } from "@micka/shared";
import { useEffect, useState } from "react";
import { View, type TextInputProps } from "react-native";
import { Text, TextInput } from "@/components/text";
import { colors, space } from "@/lib/theme";
import { styles } from "./ui";

/**
 * Saisie d'un montant en francs guinéens (entier) : « 2 000 000 » affiché avec espaces, suffixe GNF.
 * Renvoie null si la saisie est vide ou n'est pas un montant valide.
 */
export function GnfField({
  label,
  value,
  onChange,
  hint,
  error,
  ...props
}: Omit<TextInputProps, "value" | "onChange" | "onChangeText"> & { label?: string; value: number | null; onChange: (v: number | null) => void; hint?: string; error?: string | null }) {
  const [text, setText] = useState(value === null ? "" : formatGnf(value, { withCurrency: false }));

  // Valeur changée de l'extérieur (bouton « montant exact »…).
  useEffect(() => {
    if (value !== parseGnf(text)) setText(value === null ? "" : formatGnf(value, { withCurrency: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <View style={{ gap: space(1.5) }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={{ justifyContent: "center" }}>
        <TextInput
          keyboardType="number-pad"
          placeholderTextColor={colors.mutedForeground}
          value={text}
          onChangeText={(t) => {
            // Chiffres seulement, regroupés par milliers pendant la saisie.
            const digits = t.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
            const parsed = digits === "" ? null : parseGnf(digits);
            setText(parsed === null ? digits : formatGnf(parsed, { withCurrency: false }));
            onChange(parsed);
          }}
          style={[styles.input, { paddingRight: space(14) }, !!error && { borderColor: colors.destructive }]}
          {...props}
        />
        <Text style={{ position: "absolute", right: space(3), fontSize: 13, fontWeight: "600", color: colors.mutedForeground }}>GNF</Text>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}
