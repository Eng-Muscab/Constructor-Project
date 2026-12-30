import React, { Suspense, useEffect } from "react";
import { createBrowserRouter, Outlet, useLocation, type RouteObject } from "react-router-dom";
import AppLoader from "../components/AppLoader";
import AppShell from "../components/AppShell";
import PrivateRoute from "../components/PrivateRoute";
import PageError from "../pages/PageError";
import { routes, type RouteConfig } from "./routes";

/** The sidebar and top bar stay in place; only the page inside them changes. */
const Shell = () => {
    const { pathname } = useLocation();
    useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
    return <AppShell><Outlet /></AppShell>;
};

const toRoute = (route: RouteConfig): RouteObject => {
    const inShell = route.layout !== "blank";
    const element = <Suspense fallback={<AppLoader full={!inShell} />}>{route.element}</Suspense>;
    return {
        path: route.path,
        // The key gives every route its own page, also when two of them use the same component.
        element: route.isPublic
            ? <React.Fragment key={route.path}>{element}</React.Fragment>
            : <PrivateRoute key={route.path} permissions={route.permissions} anyPermission={route.anyPermission}>{element}</PrivateRoute>,
        errorElement: <PageError />,
    };
};

const router = createBrowserRouter([
    ...routes.filter((route) => route.layout === "blank").map(toRoute),
    {
        element: <PrivateRoute><Shell /></PrivateRoute>,
        errorElement: <PageError />,
        children: routes.filter((route) => route.layout !== "blank").map(toRoute),
    },
]);

export default router;
