// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { CutPage } from "./cut-page";
import { HomePage } from "./home-page";
import { PreviewPage } from "./preview-page";
import { ProfilePage } from "./profile-page";
import { Shell } from "./shell";
import { UploadPage } from "./upload-page";

const queryClient = new QueryClient();

const rootRoute = createRootRoute({
  component: Shell,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomePage,
});

const cutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cut",
  component: CutPage,
});

const profileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/profile",
  component: ProfilePage,
});

const previewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/p/$projectId",
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === "string" ? search.token : "",
  }),
  component: function PreviewRoute() {
    const { projectId } = previewRoute.useParams();
    const { token } = previewRoute.useSearch();
    return <PreviewPage projectId={projectId} token={token} />;
  },
});

const uploadRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/upload/$assetId",
  validateSearch: (search: Record<string, unknown>) => ({
    put: typeof search.put === "string" ? search.put : "",
  }),
  component: function UploadRoute() {
    const { assetId } = uploadRoute.useParams();
    const { put } = uploadRoute.useSearch();
    return <UploadPage assetId={assetId} putUrl={put} />;
  },
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  cutRoute,
  profileRoute,
  previewRoute,
  uploadRoute,
]);

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
