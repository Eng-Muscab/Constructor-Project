import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Navigate, useLocation } from "react-router-dom";
import { IRootState } from "../store";
import { usePermission } from "../hooks/usePermission";
import { useCurrentUser } from "../hooks/useAuth";
import { storageUtil } from "../utils/storage";
import { hydrateAuth } from "../store/authSlice";
import AppLoader from "./AppLoader";
import Unauthorized from "../pages/Unauthorized";

interface PrivateRouteProps {
    children: React.ReactNode;
    permissions?: string[];
    anyPermission?: string[];
}

const PrivateRoute: React.FC<PrivateRouteProps> = ({
    children,
    permissions,
    anyPermission,
}) => {
    const location = useLocation();
    const dispatch = useDispatch();
    const { isAuthenticated } = useSelector(
        (state: IRootState) => state.auth
    );
    // Already signed in when moving between pages: nothing to wait for.
    const [isInitialized, setIsInitialized] = useState(isAuthenticated);
    const { hasAllPermissions, hasAnyPermission } = usePermission();

    const { isLoading: isUserLoading } = useCurrentUser(
        !!storageUtil.getToken()
    );

    useEffect(() => {
        if (!isInitialized) {
            dispatch(hydrateAuth());
            setIsInitialized(true);
        }
    }, [dispatch, isInitialized]);

    if (!isInitialized || isUserLoading) {
        return <AppLoader />;
    }

    if (!isAuthenticated) {
        const redirectUrl = encodeURIComponent(
            location.pathname + location.search
        );
        return (
            <Navigate
                to={`/auth/login?redirect=${redirectUrl}`}
                state={{ from: location }}
                replace
            />
        );
    }

    if ((permissions?.length && !hasAllPermissions(permissions)) || (anyPermission?.length && !hasAnyPermission(anyPermission))) {
        // Keep the requested URL. Do not redirect a signed-in user to
        // /unauthorized and lose the page they attempted to open.
        return <Unauthorized />;
    }

    return <>{children}</>;
};

export default PrivateRoute;
