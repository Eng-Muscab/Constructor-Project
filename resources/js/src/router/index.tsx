import React, { Suspense } from "react";
import { createBrowserRouter } from "react-router-dom";
import AppLoader from "../components/AppLoader";
import AppShell from "../components/AppShell";
import PrivateRoute from "../components/PrivateRoute";
import PageError from "../pages/PageError";
import { routes } from "./routes";

const Loading = () => <AppLoader />;

const finalRoutes = routes.map((route) => {
    const LayoutWrapper = ({ children }: { children: React.ReactNode }) => {
        if (route.layout === "blank") {
            return <>{children}</>;
        }

        return <AppShell>{children}</AppShell>;
    };

    const element = (
        <Suspense fallback={<Loading />}>{route.element}</Suspense>
    );

    const routeElement = route.isPublic ? (
        <LayoutWrapper>{element}</LayoutWrapper>
    ) : (
        <PrivateRoute permissions={route.permissions}>
            <LayoutWrapper>{element}</LayoutWrapper>
        </PrivateRoute>
    );

    return {
        path: route.path,
        element: routeElement,
        errorElement: <PageError />,
    };
});

const router = createBrowserRouter(finalRoutes);

export default router;
