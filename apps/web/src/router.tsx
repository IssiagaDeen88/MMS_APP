import { createBrowserRouter, Navigate } from "react-router";
import { NAV_ITEMS } from "@/config/navigation";
import { AccountPasswordPage, ForcedChangePasswordPage } from "@/features/auth/change-password";
import { RedirectIfAuthenticated, RequireAuth, RequireModule } from "@/features/auth/guards";
import { LoginPage } from "@/features/auth/login-page";
import { AppLayout } from "@/layouts/app-layout";
import { ComingSoonPage } from "@/pages/coming-soon-page";
import { HomeRedirect } from "@/pages/home-redirect";
import { NotFoundPage } from "@/pages/not-found-page";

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
          // Modules : page provisoire en attendant leur développement.
          ...NAV_ITEMS.map((item) => ({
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
