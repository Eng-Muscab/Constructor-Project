import React from "react";
import { useT } from "../lib/i18n";
import Icon from "./Icon";
import { ExportFormat } from "../lib/spreadsheet";

type Props = {
    title: string;
    description?: string;
    /** Kept for API compatibility; the template page header has no breadcrumb. */
    breadcrumb?: string;
    /** DreamPOS "table-top-head" tools: download PDF, download Excel, print. */
    onExport?: (format: ExportFormat) => void;
    includePrint?: boolean;
    onRefresh?: () => void;
    /** Shown just before the tool buttons. */
    beforeTools?: React.ReactNode;
    children?: React.ReactNode;
};

/** The PDF, Excel and print buttons; they go inside a "table-top-head" list. */
export function ExportTools({ onExport, includePrint = true }: { onExport: (format: ExportFormat) => void; includePrint?: boolean }) {
    const { tr } = useT();
    return <>
        <li><button type="button" onClick={() => onExport("pdf")} title={tr("Download PDF")} aria-label={tr("Download PDF")}><img src="/assets/img/icons/pdf.svg" alt=""/></button></li>
        <li><button type="button" onClick={() => onExport("xlsx")} title={tr("Download Excel")} aria-label={tr("Download Excel")}><img src="/assets/img/icons/excel.svg" alt=""/></button></li>
        {includePrint && <li><button type="button" onClick={() => onExport("print")} title={tr("Print")} aria-label={tr("Print")}><Icon name="printer" size={16}/></button></li>}
    </>;
}

/** DreamPOS page header: title + subtitle on the left, export / print / refresh tools and page buttons on the right. */
export default function PageHead({ title, description, onExport, includePrint = true, onRefresh, beforeTools, children }: Props) {
    const { tr } = useT();

    return <div className="page-header no-print">

        <div className="add-item"><div className="page-title"><h4>{tr(title)}</h4>{description && <h6>{tr(description)}</h6>}</div></div>
        {beforeTools}
        {(onExport || onRefresh) && <ul className="table-top-head">
            {onExport && <ExportTools onExport={onExport} includePrint={includePrint}/>}
            {onRefresh && <li><button onClick={onRefresh} title={tr("Refresh")} aria-label={tr("Refresh")}><Icon name="refresh" size={16}/></button></li>}
        </ul>}
        
                {children && <div className="page-btn">{children}</div>}
    </div>;
}
