import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import DataTable, { Column, sheetFromColumns } from "./DataTable";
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
    rowActionsDisplay?: "menu" | "inline";
    onAddNew?: () => void;
    onRefresh?: () => void;
    rowActions?: (row: T) => RowActionItem[];
    error?: string;
};

type MenuCoords = { top?: number; bottom?: number; right: number };

/**
 * Reusable Construction ERP table page shell:
 * combines PageHead (PDF/Excel/Print/Refresh/Add New), DataTable (looping columns & rows),
 * and a single `⋮` Action dropdown menu per row rendered via Portal so it never clips.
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
    rowActionsDisplay = "menu",
    onAddNew,
    onRefresh,
    rowActions,
    error,
}: ConstructionTableProps<T>) {
    const viewRef = useRef<T[]>([]);
    const [openRowId, setOpenRowId] = useState<string | null>(null);
    const [openItems, setOpenItems] = useState<RowActionItem[]>([]);
    const [menuCoords, setMenuCoords] = useState<MenuCoords | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!openRowId) {
            setMenuCoords(null);
            return;
        }
        const updatePosition = () => {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (!rect) return;
            const spaceBelow = window.innerHeight - rect.bottom;
            const right = Math.max(12, window.innerWidth - rect.right);
            if (spaceBelow < 160 && rect.top > 160) {
                setMenuCoords({ bottom: window.innerHeight - rect.top + 6, right });
            } else {
                setMenuCoords({ top: rect.bottom + 6, right });
            }
        };
        updatePosition();

        const onDocClick = (event: MouseEvent) => {
            const target = event.target as Node;
            if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
                setOpenRowId(null);
            }
        };
        const onEsc = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpenRowId(null);
        };
        document.addEventListener("mousedown", onDocClick);
        document.addEventListener("keydown", onEsc);
        window.addEventListener("resize", updatePosition);
        window.addEventListener("scroll", updatePosition, true);
        return () => {
            document.removeEventListener("mousedown", onDocClick);
            document.removeEventListener("keydown", onEsc);
            window.removeEventListener("resize", updatePosition);
            window.removeEventListener("scroll", updatePosition, true);
        };
    }, [openRowId]);

    const handleExport = (format: ExportFormat) => {
        const list = viewRef.current.length ? viewRef.current : rows;
        exportSheet(format, title, sheetFromColumns(columns, list));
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
                loading={loading}
                emptyText={emptyText}
                filters={filters}
                actions={
                    rowActions
                        ? (row) => {
                              const items = rowActions(row);
                              if (!items.length) return null;
                              if (rowActionsDisplay === "inline") {
                                  const visibleItems = items.length > 3 ? items.slice(0, 3) : items;
                                  const overflowItems = items.length > 3 ? items.slice(3) : [];
                                  const isOpen = openRowId === row.id;
                                  return (
                                      <div className="row-actions construction-inline-actions">
                                          {visibleItems.map((item) => (
                                              <button
                                                  key={item.label}
                                                  type="button"
                                                  className={item.danger ? "danger" : undefined}
                                                  title={item.label}
                                                  aria-label={item.label}
                                                  onClick={item.onClick}
                                              >
                                                  {item.icon && <Icon name={item.icon} size={15} />}
                                              </button>
                                          ))}
                                          {overflowItems.length > 0 && (
                                              <button
                                                  ref={isOpen ? triggerRef : undefined}
                                                  type="button"
                                                  title="More"
                                                  aria-label="More"
                                                  aria-expanded={isOpen}
                                                  onClick={(e) => {
                                                      e.stopPropagation();
                                                      if (isOpen) {
                                                          setOpenRowId(null);
                                                      } else {
                                                          triggerRef.current = e.currentTarget;
                                                          setOpenItems(overflowItems);
                                                          setOpenRowId(row.id);
                                                      }
                                                  }}
                                              >
                                                  <Icon name="more" size={15} />
                                              </button>
                                          )}
                                      </div>
                                  );
                              }
                              const isOpen = openRowId === row.id;
                              return (
                                  <div className="table-action-wrap">
                                      <button
                                          ref={isOpen ? triggerRef : undefined}
                                          type="button"
                                          className="table-action-dots"
                                          aria-label="Row actions"
                                          aria-expanded={isOpen}
                                          onClick={(e) => {
                                              e.stopPropagation();
                                              if (isOpen) {
                                                  setOpenRowId(null);
                                              } else {
                                                  triggerRef.current = e.currentTarget;
                                                  setOpenItems(items);
                                                  setOpenRowId(row.id);
                                              }
                                          }}
                                      >
                                          <Icon name="more" size={16} />
                                      </button>
                                  </div>
                              );
                          }
                        : undefined
                }
            />

            {openRowId &&
                menuCoords &&
                createPortal(
                    <div
                        ref={menuRef}
                        className="control-menu table-action-menu"
                        role="menu"
                        style={{
                            position: "fixed",
                            top: menuCoords.top,
                            bottom: menuCoords.bottom,
                            right: menuCoords.right,
                            zIndex: 1200,
                        }}
                    >
                        {openItems.map((item) => (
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
                    </div>,
                    document.body
                )}
        </section>
    );
}
