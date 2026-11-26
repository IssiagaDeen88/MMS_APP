import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Eye, EyeOff, Info, Loader2, LogIn } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api-client";
import { useAuth } from "./auth-context";
import type { LogoutReason } from "./types";

const loginFormSchema = z.object({
  login: z.string().trim().min(1, { error: "Saisissez votre e-mail ou votre identifiant." }),
  password: z.string().min(1, { error: "Saisissez votre mot de passe." }),
});
type LoginForm = z.infer<typeof loginFormSchema>;

const LOGO = "/brand/logo-mms.webp";

const REASON_MESSAGES: Partial<Record<LogoutReason, string>> = {
  expired: "Votre session a expiré. Veuillez vous reconnecter.",
  inactivity: "Vous avez été déconnecté après 30 minutes d'inactivité.",
};

export function LoginPage() {
  const { login, state } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const routeState = location.state as { from?: string; reason?: LogoutReason } | null;
  const reason = routeState?.reason ?? (state.status === "anonymous" ? state.reason : undefined);
  const notice = !serverError && reason ? REASON_MESSAGES[reason] : undefined;

  const form = useForm<LoginForm>({ resolver: zodResolver(loginFormSchema), defaultValues: { login: "", password: "" } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      const { mustChangePassword } = await login(values.login, values.password);
      if (mustChangePassword) {
        navigate("/changer-mot-de-passe", { replace: true });
      } else {
        const from = routeState?.from;
        navigate(from && from !== "/connexion" ? from : "/", { replace: true });
      }
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
      form.setValue("password", "");
      form.setFocus("password");
    }
  });

  return (
    <div className="grid min-h-full lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Panneau de présentation (masqué sur petit écran) */}
      <aside className="relative hidden overflow-hidden border-r bg-card lg:flex lg:flex-col lg:items-center lg:justify-center lg:p-12">
        {/* Décor : rappel de l'arc et des petits carrés du logo */}
        <svg
          aria-hidden
          viewBox="0 0 600 600"
          className="pointer-events-none absolute -bottom-72 -left-48 size-[640px] text-primary/10"
        >
          <path d="M40 420 C 160 140, 460 60, 560 200" fill="none" stroke="currentColor" strokeWidth="46" strokeLinecap="round" />
        </svg>
        <svg aria-hidden viewBox="0 0 600 600" className="pointer-events-none absolute -top-48 -right-48 size-[560px]">
          <path d="M60 470 C 200 240, 420 160, 560 260" fill="none" stroke="var(--brand-bright)" strokeOpacity="0.22" strokeWidth="10" strokeLinecap="round" />
        </svg>
        <div aria-hidden className="pointer-events-none absolute top-10 left-10 grid grid-cols-2 gap-1.5">
          <span className="size-3 rounded-[3px] bg-primary/80" />
          <span className="size-3 rounded-[3px] bg-foreground/80" />
          <span className="size-3 rounded-[3px] bg-foreground/80" />
          <span className="size-3 rounded-[3px] bg-brand-bright/80" />
        </div>

        <img src={LOGO} alt="Micka Multi-Services – Votre partenaire de confiance" className="relative w-full max-w-md" />
        <p className="relative mt-10 max-w-sm text-center text-muted-foreground">
          Ventes, stocks, prestations, caisses et finances réunis dans un seul système.
        </p>
        <div aria-hidden className="relative mt-6 h-1 w-24 rounded-full bg-gradient-to-r from-primary to-brand-bright" />
      </aside>

      {/* Formulaire */}
      <main className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm">
          <img src={LOGO} alt="Micka Multi-Services" className="mx-auto mb-8 w-56 lg:hidden" />

          <h2 className="text-2xl font-bold">Connexion</h2>
          <p className="mt-1 text-sm text-muted-foreground">Accédez à votre espace de gestion.</p>

          <form onSubmit={onSubmit} noValidate className="mt-8 space-y-5">
            {notice && (
              <Alert variant="info">
                <Info />
                <span>{notice}</span>
              </Alert>
            )}
            {serverError && (
              <Alert variant="destructive">
                <AlertCircle />
                <span>{serverError}</span>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="login">E-mail ou identifiant</Label>
              <Input
                id="login"
                autoComplete="username"
                autoFocus
                aria-invalid={!!errors.login}
                {...form.register("login")}
              />
              {errors.login && <p className="text-sm text-destructive">{errors.login.message}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Mot de passe</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  className="pr-10"
                  aria-invalid={!!errors.password}
                  {...form.register("password")}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {errors.password && <p className="text-sm text-destructive">{errors.password.message}</p>}
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : <LogIn />}
              {isSubmitting ? "Connexion…" : "Se connecter"}
            </Button>
          </form>

          <p className="mt-8 text-center text-xs text-muted-foreground">
            Mot de passe oublié ? Contactez votre administrateur.
          </p>
        </div>
      </main>
    </div>
  );
}
