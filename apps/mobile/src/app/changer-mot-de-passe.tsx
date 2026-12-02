import { Button, Card, Screen, Title } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { ChangePasswordForm } from "@/features/auth/change-password-form";

/** Première connexion avec un mot de passe provisoire : il faut le remplacer avant d'utiliser l'application. */
export default function ForcedPasswordChangeScreen() {
  const { logout } = useAuth();
  return (
    <Screen edges={["top", "bottom"]}>
      <Title subtitle="Votre mot de passe est provisoire. Choisissez-en un nouveau pour continuer.">Nouveau mot de passe</Title>
      <Card>
        <ChangePasswordForm />
      </Card>
      <Button label="Se déconnecter" variant="ghost" onPress={() => void logout()} />
    </Screen>
  );
}
