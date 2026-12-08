import React from "react";
import Icon from "./Icon";

export default function AppLoader({ full = true }: { full?: boolean }) {
    return (
        <div className={full ? "app-loading" : "page-loading"} role="status" aria-label="Loading">
            <div className="erp-loader-box">
                <div className="erp-loader-icon">
                    <Icon name="building" size={24} />
                </div>
                <div className="erp-loader-track">
                    <div className="erp-loader-bar" />
                </div>
            </div>
        </div>
    );
}
