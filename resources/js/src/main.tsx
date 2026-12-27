import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import { Toaster } from "sonner";
import AppLoader from "./components/AppLoader";
import PageTranslator from "./lib/i18n/PageTranslator";
import { guardNumberInputs } from "./lib/numberInputs";

import "./styles/app.css";
import "./styles/dreampos.css";
import "./styles/sidebar-collapse.css";
import "./styles/sidebar-ordering.css";
import "./styles/form-clean.css";
import "./styles/header-controls.css";
import "./styles/login-reference.css";
import "./styles/direct-controls.css";
import "./styles/settings.css";
import "./styles/roles-settings.css";
import "./styles/record-details.css";
import "./styles/audit-references.css";
import "./styles/dreampos-theme.css";
import "./styles/reference-interactions.css";
import "./styles/dark-system.css";
import "./styles/organization-brand-colors.css";
import "./styles/dark-fixes.css";
import "./styles/password-modal.css";
import "./styles/settings-reference.css";
import "./styles/clean-readable.css";
import "./styles/date-picker.css";
import "./styles/card-system.css";
import "./styles/auth-theme.css";
import "./styles/rtl.css";
import "./styles/construction-erp.css";
import "./styles/construction-login.css";
import "./styles/dreampos-shell.css";
import "./styles/dark-black-surfaces.css";
import "./styles/responsive.css";
import "./styles/theme-system.css";
import "./styles/datatables.css";

import { RouterProvider } from "react-router-dom";
import router from "./router/index";

import { Provider } from "react-redux";
import store from "./store/index";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";


import { installRequiredFields } from "./lib/requiredFields";
import { setReduxStoreGetter } from "./utils/axios";
import { OrganizationProvider } from "./contexts/OrganizationContext";
const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            refetchOnWindowFocus: false,
            retry: 1,
        },
    },
});

setReduxStoreGetter(() => store.getState());

installRequiredFields();

guardNumberInputs();

const root = ReactDOM.createRoot(document.getElementById("app")!);
// Without StrictMode: in development it opens every page twice, and so sends every request twice.
root.render(
    <Suspense fallback={<AppLoader />}>
        <Provider store={store}>
            <QueryClientProvider client={queryClient}>
                <OrganizationProvider>
                    <RouterProvider router={router} />
                </OrganizationProvider>
                <Toaster richColors position="top-center" />
                <PageTranslator />
            </QueryClientProvider>
        </Provider>
    </Suspense>
);
