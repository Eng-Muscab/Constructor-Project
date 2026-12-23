import { FormEvent, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useForgotPassword, useLogin } from "../hooks/useAuth";
import { useT } from "../lib/i18n";
import Icon from "../components/Icon";
import { useOptionalOrganization } from "../contexts/OrganizationContext";

const REMEMBERED_EMAIL = "remembered_email";
const THEME_STORAGE_KEY = "construction-theme";
type ThemeMode = "light" | "dark" | "system";
const resolveLoginTheme = (): ThemeMode => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
    return "system";
};

/** A single Construction ERP account entry point. */
export default function Login() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const login = useLogin();
    const forgotPassword = useForgotPassword();
    const [email, setEmail] = useState(() => localStorage.getItem(REMEMBERED_EMAIL) || "");
    const [remember, setRemember] = useState(() => !!localStorage.getItem(REMEMBERED_EMAIL));
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
    const [theme, setTheme] = useState<ThemeMode>(resolveLoginTheme);
    const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
    const { tr } = useT();
    const organization = useOptionalOrganization()?.organization;
    const [logoError, setLogoError] = useState(false);
    const resolvedTheme = theme === "system" ? (systemDark ? "dark" : "light") : theme;
    const nextTheme = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
    const logo = resolvedTheme === "dark"
        ? (organization?.logo_dark_url || organization?.logo_url || null)
        : (organization?.logo_url || null);

    useEffect(() => {
        setLogoError(false);
    }, [logo]);

    // Login is outside AppShell, so it owns a visible appearance control too.
    useEffect(() => {
        const media = window.matchMedia("(prefers-color-scheme: dark)");
        const updateSystemTheme = () => setSystemDark(media.matches);
        updateSystemTheme();
        media.addEventListener("change", updateSystemTheme);
        return () => media.removeEventListener("change", updateSystemTheme);
    }, []);

    useEffect(() => {
        document.documentElement.dataset.theme = resolvedTheme;
        localStorage.setItem(THEME_STORAGE_KEY, theme);
    }, [resolvedTheme, theme]);

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const nextErrors: { email?: string; password?: string } = {};
        if (!email.trim()) nextErrors.email = tr("Please enter your email or username.");
        if (!password) nextErrors.password = tr("Please enter your password.");
        if (nextErrors.email || nextErrors.password) {
            setFieldErrors(nextErrors);
            return;
        }
        setFieldErrors({});
        const response = await login.mutateAsync({ email, password, rememberMe: remember });
        if (remember) localStorage.setItem(REMEMBERED_EMAIL, email);
        else localStorage.removeItem(REMEMBERED_EMAIL);
        const requested = searchParams.get("redirect");
        const requestedPath = requested ? decodeURIComponent(requested) : "";
        navigate(requestedPath || "/dashboard", { replace: true });
    };

    return <main className="login-screen">
        <div className="login-top-controls">
            <button
                className="login-theme-toggle login-theme-inline"
                type="button"
                onClick={() => setTheme(nextTheme)}
                aria-label={`Theme mode: ${theme}. Switch to ${nextTheme} mode`}
                title={`Theme: ${theme}. Click for ${nextTheme} mode`}
            >
                <span aria-hidden="true">{theme === "dark" ? "☾" : theme === "system" ? <span className="monitor-icon" /> : "☀"}</span>
            </button>
        </div>
        <div className="login-layout">
            <aside className="login-art-panel" aria-label={tr("Construction ERP")}>
                <div className="login-art-copy">
                    <span>{tr("BUILT FOR HOW YOU BUILD")}</span>
                    <h2>{tr("Every great build starts here.")}</h2>
                </div>
                <img src="/assets/images/construction-illustration.png" alt={tr("Construction project illustration")}/>
                <p className="login-art-caption">{tr("Bring your projects, people, and materials together — across every site.")}</p>
            </aside>
            <section className="login-content">
            <section className="login-card" aria-labelledby="login-title">
                <div className="login-brand">
                    {logo && !logoError
                        ? <img className="login-brand-image" src={logo} alt={organization?.name || ""} onError={() => setLogoError(true)}/>
                        : <span className="login-brand-mark" aria-hidden="true">
                            <svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <path d="M5 27V11L15 5V27" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
                                <path d="M15 13L27 9V27" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
                                <path d="M3 27H29" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/>
                                <rect x="8.5" y="13.5" width="3" height="3" rx="0.6" fill="currentColor"/>
                                <rect x="8.5" y="19" width="3" height="3" rx="0.6" fill="currentColor"/>
                                <rect x="19" y="15" width="3.5" height="3" rx="0.6" fill="currentColor"/>
                                <rect x="19" y="20.5" width="3.5" height="3" rx="0.6" fill="currentColor"/>
                            </svg>
                        </span>}
                    <div>{(organization?.name || !logo || logoError) && <b>{organization?.name || tr("Construction ERP")}</b>}<small>{organization?.tagline?.trim() || tr("Project Management")}</small></div>
                </div>
                <header className="login-heading">
                    <h1 id="login-title">{tr("Welcome back")}</h1>
                    <p>{tr("Sign in to your Construction ERP account")}</p>
                </header>
                {login.error && <div className="login-alert" role="alert"><Icon name="alert" size={18}/><div><b>{tr("Unable to sign in")}</b><span>{(login.error as Error).message || tr("Sign in failed. Please check your details.")}</span></div></div>}
                <form className="login-form" noValidate onSubmit={handleSubmit}>
                    <label className={fieldErrors.email || login.error ? "is-error" : undefined}>
                        <span>{tr("Email or Username")}</span>
                        <div>
                            <Icon name="mail" size={18}/>
                            <input
                                type="text"
                                value={email}
                                onChange={event => {
                                    setEmail(event.target.value);
                                    if (fieldErrors.email) setFieldErrors(prev => ({ ...prev, email: undefined }));
                                }}
                                autoComplete="username"
                                aria-invalid={!!(fieldErrors.email || login.error)}
                                placeholder={tr("Enter your email or username")}
                            />
                        </div>
                        {fieldErrors.email && <small className="login-field-error" role="alert">{fieldErrors.email}</small>}
                    </label>
                    <label className={fieldErrors.password || login.error ? "is-error" : undefined}>
                        <div className="login-password-heading">
                            <span>{tr("Password")}</span>
                        </div>
                        <div>
                            <Icon name="lock" size={18}/>
                            <input
                                type={showPassword ? "text" : "password"}
                                value={password}
                                onChange={event => {
                                    setPassword(event.target.value);
                                    if (fieldErrors.password) setFieldErrors(prev => ({ ...prev, password: undefined }));
                                }}
                                autoComplete="current-password"
                                aria-invalid={!!(fieldErrors.password || login.error)}
                                placeholder={tr("Enter your password")}
                            />
                            <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}><Icon name="eye" size={18}/></button>
                        </div>
                        <div className="login-forgot-row">
                            <button
                                className="login-forgot-password"
                                type="button"
                                onClick={() => forgotPassword.mutate(email)}
                                disabled={!email.includes("@") || forgotPassword.isPending}
                            >
                                {forgotPassword.isPending ? tr("Sending…") : tr("Forgot password?")}
                            </button>
                        </div>
                        {fieldErrors.password && <small className="login-field-error" role="alert">{fieldErrors.password}</small>}
                    </label>
                    <label className="remember-check"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)}/><span>{tr("Remember me on this device")}</span></label>
                    <button className="login-submit" type="submit" disabled={login.isPending}>{login.isPending ? tr("Signing in…") : tr("Sign In")}</button>
                </form>
                <p className="login-help">{tr("Sign in with the account details provided by your company administrator.")}</p>
            </section>
            </section>
        </div>
        <footer className="login-footer">
            © {new Date().getFullYear()} {organization?.name || tr("Construction ERP")}. {tr("All rights reserved.")}
        </footer>
    </main>;
}
