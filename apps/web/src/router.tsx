import { createBrowserRouter, Navigate } from "react-router";
import { NAV_ITEMS } from "@/config/navigation";
import { AccountPasswordPage, ForcedChangePasswordPage } from "@/features/auth/change-password";
import { RedirectIfAuthenticated, RequireAuth, RequireModule } from "@/features/auth/guards";
import { LoginPage } from "@/features/auth/login-page";
import { SettingsPage } from "@/features/settings/settings-page";
import { RoleEditorRoute } from "@/features/users/role-editor-page";
import { RolesListPage } from "@/features/users/roles-list-page";
import { UserDetailPage } from "@/features/users/user-detail-page";
import { UsersListPage } from "@/features/users/users-list-page";
import { UsersSection } from "@/features/users/users-section";
import { AppLayout } from "@/layouts/app-layout";
import { ComingSoonPage } from "@/pages/coming-soon-page";
import { HomeRedirect } from "@/pages/home-redirect";
import { NotFoundPage } from "@/pages/not-found-page";

/** Rubriques déjà développées : elles ont leurs propres routes ci-dessous. */
const DEVELOPED = new Set(["/utilisateurs", "/parametres"]);

export const router = createBrowserRouter([
  {
    path: "/connexion",
    element: (
      <RedirectIfAuthenticated>
        <LoginPage />
      </RedirectIfAuthenticated>
    ),
  },
  { path: "/changer-mot-de-passe", element: <ForcedChangePasswordPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <HomeRedirect /> },

          // Utilisateurs & permissions
          {
            path: "/utilisateurs",
            element: (
              <RequireModule modules={["users", "roles"]}>
                <UsersSection />
              </RequireModule>
            ),
            children: [
              { index: true, element: <UsersListPage /> },
              { path: "roles", element: <RolesListPage /> },
              { path: "roles/:id", element: <RoleEditorRoute /> },
            ],
          },
          {
            path: "/utilisateurs/:id",
            element: (
              <RequireModule modules={["users"]}>
                <UserDetailPage />
              </RequireModule>
            ),
          },

          // Paramètres
          {
            path: "/parametres",
            element: (
              <RequireModule modules={["settings"]}>
                <SettingsPage />
              </RequireModule>
            ),
          },

          // Modules à venir : page provisoire.
          ...NAV_ITEMS.filter((item) => !DEVELOPED.has(item.path)).map((item) => ({
            path: item.path,
            element: (
              <RequireModule modules={item.modules}>
                <ComingSoonPage title={item.label} icon={item.icon} />
              </RequireModule>
            ),
          })),
          { path: "/mon-compte/mot-de-passe", element: <AccountPasswordPage /> },
          { path: "/accueil", element: <Navigate to="/" replace /> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
