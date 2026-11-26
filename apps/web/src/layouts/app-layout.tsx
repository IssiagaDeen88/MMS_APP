import { Dialog as DialogPrimitive } from "radix-ui";
import { Bell, ChevronDown, Clock, KeyRound, LogOut, Menu, Search, X } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, SheetContent } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { COMPANY_ICON, visibleNavItems } from "@/config/navigation";
import { useAuth, useMe } from "@/features/auth/auth-context";
import { INACTIVITY_TIMEOUT_MS, useInactivityLogout } from "@/features/auth/use-inactivity-logout";
import { cn, initials } from "@/lib/utils";

/** Logo par défaut (identité Micka Multi-Services), remplacé par celui des paramètres s'il est défini. */
export const DEFAULT_LOGO = "/brand/logo-mms-compact.webp";

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { hasModule } = useAuth();
  const me = useMe();
  const items = visibleNavItems(hasModule);
  const BranchIcon = COMPANY_ICON;

  return (
    <div className="flex h-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      <Link
        to="/"
        onClick={onNavigate}
        className="flex items-center justify-center border-b border-sidebar-border px-6 py-4"
        aria-label={`${me.company.name} – accueil`}
      >
        <img src={me.company.logoUrl ?? DEFAULT_LOGO} alt={me.company.name} className="h-16 w-auto object-contain" />
      </Link>

      <nav aria-label="Menu principal" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {items.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                isActive
                  ? "bg-sidebar-accent font-semibold text-secondary-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-sidebar-primary [&_svg]:text-sidebar-primary"
                  : "text-sidebar-foreground hover:bg-muted hover:text-foreground [&_svg]:text-sidebar-muted",
              )
            }
          >
            <item.icon className="size-[18px] shrink-0" />
            <span className="truncate">{item.label}</span>
          </NavLink>
        ))}
      </nav>

      {me.branch && (
        <div className="m-3 flex items-center gap-3 rounded-lg border border-sidebar-border bg-background px-3 py-2.5">
          <BranchIcon className="size-4 shrink-0 text-sidebar-primary" />
          <div className="min-w-0 text-xs">
            <span className="text-sidebar-muted">Agence</span>
            <p className="truncate font-semibold text-foreground">{me.branch.name}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { logout } = useAuth();
  const me = useMe();
  const roleLabel = me.roles.map((r) => r.name).join(", ") || "Aucun rôle";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/30"
        >
          <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
            {initials(me.user.fullName)}
          </span>
          <span className="hidden min-w-0 sm:block">
            <span className="block max-w-40 truncate text-sm font-semibold">{me.user.fullName}</span>
            <span className="block max-w-40 truncate text-xs text-muted-foreground">{roleLabel}</span>
          </span>
          <ChevronDown className="hidden size-4 text-muted-foreground sm:block" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <p className="font-semibold">{me.user.fullName}</p>
          <p className="truncate text-xs font-normal text-muted-foreground">{me.user.email ?? me.user.username}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/mon-compte/mot-de-passe">
            <KeyRound />
            Changer mon mot de passe
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => logout()}>
          <LogOut />
          Se déconnecter
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function InactivityWarning() {
  const { logout } = useAuth();
  const { secondsLeft, stayConnected } = useInactivityLogout(true, () => logout("inactivity"));

  return (
    <Dialog open={secondsLeft !== null}>
      <DialogContent onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <div className="flex size-11 items-center justify-center rounded-xl bg-warning/15 text-amber-600">
          <Clock className="size-6" />
        </div>
        <DialogTitle>Êtes-vous toujours là ?</DialogTitle>
        <DialogDescription>
          Sans activité depuis {Math.round(INACTIVITY_TIMEOUT_MS / 60_000) - 1} minutes, vous serez déconnecté dans{" "}
          <strong className="text-foreground">{secondsLeft ?? 0} secondes</strong> pour protéger vos données.
        </DialogDescription>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => logout()}>
            Se déconnecter
          </Button>
          <Button onClick={stayConnected} autoFocus>
            Rester connecté
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AppLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="flex h-full">
      {/* Menu latéral fixe (grand écran) */}
      <aside className="hidden w-64 shrink-0 lg:block">
        <Sidebar />
      </aside>

      {/* Menu latéral repliable (téléphone, tablette) */}
      <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent aria-describedby={undefined}>
          <DialogPrimitive.Title className="sr-only">Menu principal</DialogPrimitive.Title>
          <DialogPrimitive.Close
            className="absolute top-3 right-3 z-10 rounded-md p-1.5 text-sidebar-muted hover:bg-muted hover:text-foreground"
            aria-label="Fermer le menu"
          >
            <X className="size-5" />
          </DialogPrimitive.Close>
          <Sidebar onNavigate={() => setMobileMenuOpen(false)} />
        </SheetContent>
      </Dialog>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b bg-card px-4 sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Ouvrir le menu"
          >
            <Menu className="size-5" />
          </Button>

          {/* Recherche : sera branchée avec les modules */}
          <div className="relative hidden max-w-md flex-1 md:block">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              disabled
              placeholder="Rechercher une fonctionnalité, un produit… (bientôt)"
              className="h-10 w-full rounded-lg border bg-muted/60 pr-3 pl-9 text-sm placeholder:text-muted-foreground disabled:cursor-not-allowed"
            />
          </div>

          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="icon" disabled aria-label="Notifications (bientôt disponible)">
              <Bell className="size-5" />
            </Button>
            <div className="mx-1 h-8 w-px bg-border" />
            <UserMenu />
          </div>
        </header>

        <main key={location.pathname} className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>

      <InactivityWarning />
    </div>
  );
}
