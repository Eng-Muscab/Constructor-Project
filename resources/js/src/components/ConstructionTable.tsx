import React, { useEffect, useRef, useState } from "react";
import DataTable, { Column } from "./DataTable";
import { sheetFromColumns } from "./DataTable";
import Icon, { IconName } from "./Icon";
import PageHead from "./PageHead";
import { exportSheet, ExportFormat } from "../lib/spreadsheet";

export type RowActionItem = {
    label: string;
    icon?: IconName;
    danger?: boolean;
    onClick: () => void;
};

type ConstructionTableProps<T extends { id: string }> = {
    title: string;
    description?: string;
    exportFileName?: string;
    rows: T[];
    columns: Column<T>[];
    loading?: boolean;
    emptyText?: string;
    searchPlaceholder?: string;
    filters?: React.ReactNode;
    addLabel?: string;
    onAddNew?: () => void;
    onRefresh?: () => void;
    rowActions?: (row: T) => RowActionItem[];
    error?: string;
};

/**
 * Reusable Construction ERP table page shell:
 * combines PageHead (PDF/Excel/Print/Refresh/Add New), DataTable (looping columns & rows),
 * and a single `⋮` Action dropdown menu per row.
 */
export default function ConstructionTable<T extends { id: string }>({
    title,
    description,
    exportFileName,
    rows,
    columns,
    loading = false,
    emptyText = "No records found.",
    searchPlaceholder = "Search",
    filters,
    addLabel = "Add New",
    onAddNew,
    onRefresh,
    rowActions,
    error,
}: ConstructionTableProps<T>) {
    const viewRef = useRef<T[]>([]);
    const [openRowId, setOpenRowId] = useState<string | null>(null);
    const menuContainerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!openRowId) return;
        const onDocClick = (event: MouseEvent) => {
            if (!menuContainerRef.current?.contains(event.target as Node)) {
                setOpenRowId(null);
            }
        };
        const onEsc = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpenRowId(null);
        };
        document.addEventListener("mousedown", onDocClick);
        document.addEventListener("keydown", onEsc);
        return () => {
            document.removeEventListener("mousedown", onDocClick);
            document.removeEventListener("keydown", onEsc);
        };
    }, [openRowId]);

    const handleExport = (format: ExportFormat) => {
        const list = viewRef.current.length ? viewRef.current : rows;
        const slug = exportFileName || title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        exportSheet(format, slug, title, sheetFromColumns(columns, list));
    };

    return (
        <section className="construction-page">
            <PageHead
                title={title}
                description={description}
                onExport={handleExport}
                onRefresh={onRefresh}
            >
                {onAddNew && (
                    <button type="button" className="btn btn-primary" onClick={onAddNew}>
                        <Icon name="plus" size={16} /> {addLabel}
                    </button>
                )}
            </PageHead>

            {error && (
                <div role="alert" className="alert alert-danger" style={{ marginBottom: "1rem" }}>
                    {error}
                </div>
            )}

            <DataTable
                title={title}
                rows={rows}
                columns={columns}
                viewRef={viewRef}
                searchPlaceholder={searchPlaceholder}
                emptyText={loading ? `Loading ${title.toLowerCase()}…` : emptyText}
                filters={filters}
                actions={
                    rowActions
                        ? (row) => {
                              const items = rowActions(row);
                              if (!items.length) return null;
                              const isOpen = openRowId === row.id;
                              return (
                                  <div
                                      className="table-action-wrap"
                                      ref={isOpen ? menuContainerRef : undefined}
                                  >
                                      <button
                                          type="button"
                                          className="table-action-dots"
                                          aria-label="Row actions"
                                          aria-expanded={isOpen}
                                          onClick={(e) => {
                                              e.stopPropagation();
                                              setOpenRowId(isOpen ? null : row.id);
                                          }}
                                      >
                                          <Icon name="more" size={16} />
                                      </button>
                                      {isOpen && (
                                          <div className="control-menu table-action-menu" role="menu">
                                              {items.map((item) => (
                                                  <button
                                                      key={item.label}
                                                      type="button"
                                                      role="menuitem"
                                                      className={item.danger ? "is-danger" : undefined}
                                                      onClick={() => {
                                                          setOpenRowId(null);
                                                          item.onClick();
                                                      }}
                                                  >
                                                      {item.icon && <Icon name={item.icon} size={14} />}
                                                      <span>{item.label}</span>
                                                  </button>
                                              ))}
                                          </div>
                                      )}
                                  </div>
                              );
                          }
                        : undefined
                }
            />
        </section>
    );
}
