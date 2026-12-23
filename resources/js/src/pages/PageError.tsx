/** Shown instead of the router's technical message when a page cannot be opened. */
export default function PageError() {
    return (
        <div className="table-state error" role="alert" style={{ minHeight: "100vh", display: "grid", placeContent: "center", justifyItems: "center", gap: "1rem" }}>
            <b>This page could not be opened.</b>
            <span>Check your connection, then reload the page.</span>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Reload Page</button>
        </div>
    );
}
