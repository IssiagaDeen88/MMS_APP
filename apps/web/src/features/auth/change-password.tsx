import { zodResolver } from "@hookform/resolvers/zod";
import { passwordSchema } from "@micka/shared";
import { AlertCircle, Check, Circle, KeyRound, Loader2, LogOut, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useNavigate } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useAuth } from "./auth-context";
import { FullPageLoader } from "./guards";

const changePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1, { error: "Saisissez votre mot de passe actuel." }),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    error: "Les deux mots de passe ne correspondent pas.",
    path: ["confirmPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    error: "Le nouveau mot de passe doit être différent de l'actuel.",
    path: ["newPassword"],
  });
type ChangePasswordFormValues = z.infer<typeof changePasswordFormSchema>;

/** Règles affichées en direct sous le champ (mêmes règles que @micka/shared). */
const RULES = [
  { label: "Au moins 10 caractères", test: (v: string) => v.length >= 10 },
  { label: "Au moins une lettre", test: (v: string) => /\p{L}/u.test(v) },
  { label: "Au moins un chiffre", test: (v: string) => /\d/.test(v) },
];

function ChangePasswordForm({ onDone }: { onDone: () => void }) {
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const newPassword = form.watch("newPassword");

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await api.request<void>("/auth/change-password", {
        method: "POST",
        body: { currentPassword: values.currentPassword, newPassword: values.newPassword },
      });
      form.reset();
      toast.success("Mot de passe modifié. Vos autres appareils ont été déconnectés.");
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.code === "WRONG_PASSWORD") {
        form.setError("currentPassword", { message: err.message });
        form.setFocus("currentPassword");
      } else {
        setServerError(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
      }
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {serverError && (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{serverError}</span>
        </Alert>
      )}

      <div className="space-y-2">
        <Label htmlFor="currentPassword">Mot de passe actuel</Label>
        <Input
          id="currentPassword"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!errors.currentPassword}
          {...form.register("currentPassword")}
        />
        {errors.currentPassword && <p className="text-sm text-destructive">{errors.currentPassword.message}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="newPassword">Nouveau mot de passe</Label>
        <Input
          id="newPassword"
          type="password"
          autoComplete="new-password"
          aria-invalid={!!errors.newPassword}
          {...form.register("newPassword")}
        />
        <ul className="space-y-1 pt-1 text-sm">
          {RULES.map((rule) => {
            const ok = rule.test(newPassword);
            return (
              <li key={rule.label} className={cn("flex items-center gap-2", ok ? "text-success" : "text-muted-foreground")}>
                {ok ? <Check className="size-3.5" /> : <Circle className="size-3.5" />}
                {rule.label}
              </li>
            );
          })}
        </ul>
        {errors.newPassword && <p className="text-sm text-destructive">{errors.newPassword.message}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="confirmPassword">Confirmer le nouveau mot de passe</Label>
        <Input
          id="confirmPassword"
          type="password"
          autoComplete="new-password"
          aria-invalid={!!errors.confirmPassword}
          {...form.register("confirmPassword")}
        />
        {errors.confirmPassword && <p className="text-sm text-destructive">{errors.confirmPassword.message}</p>}
      </div>

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="animate-spin" /> : <KeyRound />}
        {isSubmitting ? "Enregistrement…" : "Changer le mot de passe"}
      </Button>
    </form>
  );
}

/** Écran plein page : changement obligatoire (mot de passe provisoire). */
export function ForcedChangePasswordPage() {
  const { state, reloadMe, logout } = useAuth();
  const navigate = useNavigate();

  if (state.status === "loading") return <FullPageLoader />;
  if (state.status === "anonymous") return <Navigate to="/connexion" replace />;
  if (!state.me.user.mustChangePassword) return <Navigate to="/" replace />;

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex size-11 items-center justify-center rounded-xl bg-warning/15 text-amber-600">
            <ShieldAlert className="size-6" />
          </div>
          <CardTitle>Choisissez votre mot de passe</CardTitle>
          <CardDescription>
            Bonjour {state.me.user.fullName}, votre compte utilise un mot de passe provisoire. Pour votre sécurité,
            remplacez-le par un mot de passe personnel avant de continuer.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ChangePasswordForm
            onDone={async () => {
              await reloadMe();
              navigate("/", { replace: true });
            }}
          />
          <Button variant="ghost" className="w-full" onClick={() => logout()}>
            <LogOut />
            Se déconnecter
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

/** Page « Changer mon mot de passe » dans l'application. */
export function AccountPasswordPage() {
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-lg">
      <h1 className="text-2xl font-bold">Changer mon mot de passe</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Après le changement, vos autres appareils (Web et mobile) seront déconnectés.
      </p>
      <Card className="mt-6">
        <CardContent className="pt-6">
          <ChangePasswordForm onDone={() => navigate("/", { replace: true })} />
        </CardContent>
      </Card>
    </div>
  );
}
