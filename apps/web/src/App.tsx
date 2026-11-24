// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { Button } from "@invook/ui";
import { PreviewPage } from "./preview-page";
import { UploadPage } from "./upload-page";

const queryClient = new QueryClient();

function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 p-8">
      <h1 className="text-3xl font-semibold tracking-tight">Invook</h1>
      <p className="text-neutral-600">Open-source AI video creation.</p>
      <Button type="button" variant="outline">
        Invook
      </Button>
    </main>
  );
}

const rootRoute = createRootRoute({
  component: function Root() {
    return <Outlet />;
  },
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: Home,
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

const routeTree = rootRoute.addChildren([indexRoute, previewRoute, uploadRoute]);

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
