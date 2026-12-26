import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Download,
  FileDown,
  FileSpreadsheet,
  Printer,
  RefreshCw,
} from "lucide-react";
import type {
  Advocate,
  Company,
  PaymentStatus,
  ReportColumn,
  ReportFilters,
  ReportResult,
  ReportType,
} from "@advocatedesk/shared";
import { reportService } from "../../../services/reportService";
import { advocateService } from "../../../services/advocateService";
import { companyService } from "../../../services/companyService";
import { errorMessage } from "../../../services/api";
import { useNavigation } from "../../../components/layout/navigation";
import { Button } from "../../../components/ui/Button";
import {
  EmptyState,
  ErrorState,
  InlineNotice,
  LoadingState,
} from "../../../components/ui/Feedback";
import { useToast } from "../../../components/ui/Toast";
import {
  formatCurrency,
  formatDateIN,
  formatDateTime,
  sanitizeFileName,
} from "../../../utils/format";

interface ReportTypeMeta {
  type: ReportType;
  label: string;
  description: string;
}

const REPORT_TYPES: ReportTypeMeta[] = [
  {
    type: "advocate-billing",
    label: "Advocate Billing",
    description: "Billed, received and outstanding totals for each advocate.",
  },
  {
    type: "company-billing",
    label: "Company Billing",
    description: "Billed, received and outstanding totals for each company.",
  },
  {
    type: "monthly",
    label: "Monthly Invoices",
    description: "Invoice billing grouped by calendar month.",
  },
  {
    type: "yearly",
    label: "Yearly Invoices",
    description: "Invoice billing and collections grouped by financial year.",
  },
  {
    type: "paid-invoices",
    label: "Paid Invoices",
    description: "Invoices with payment status Paid.",
  },
  {
    type: "pending-invoices",
    label: "Pending Invoices",
    description: "Finalized invoices that are unpaid or partially paid.",
  },
  {
    type: "expenses",
    label: "Expenses",
    description: "Active expense entries for the selected period.",
  },
  {
    type: "total-revenue",
    label: "Total Revenue",
    description: "Combined revenue: billed, collected and outstanding.",
  },
];

interface FilterState {
  startDate: string;
  endDate: string;
  advocateId: string;
  companyId: string;
  paymentStatus: PaymentStatus | "all";
}

const emptyFilters: FilterState = {
  startDate: "",
  endDate: "",
  advocateId: "all",
  companyId: "all",
  paymentStatus: "all",
};

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function formatReportCell(
  column: ReportColumn,
  value: string | number | undefined,
): string {
  if (value === undefined || value === null || value === "") return "—";
  if (column.format === "currency")
    return formatCurrency(Number(value), { decimals: Number(value) % 1 !== 0 });
  if (column.format === "date") {
    const text = String(value);
    return /^\d{4}-\d{2}-\d{2}/.test(text) ? formatDateIN(text) : text;
  }
  if (column.format === "number") return Number(value).toLocaleString("en-IN");
  return String(value);
}

function reportToCsv(report: ReportResult): string {
  const lines: string[] = [];
  lines.push([csvCell(report.title)].join(","));
  lines.push(
    [csvCell(`Generated: ${formatDateTime(report.generatedAt)}`)].join(","),
  );
  lines.push("");
  lines.push(report.columns.map((column) => csvCell(column.label)).join(","));
  for (const row of report.rows) {
    lines.push(
      report.columns
        .map((column) => {
          const value = row[column.key];
          if (value === undefined || value === null) return "";
          if (column.format === "currency" || column.format === "number")
            return String(value);
          return csvCell(String(value));
        })
        .join(","),
    );
  }
  const totalKeys = report.columns.filter(
    (column) =>
      column.format === "currency" && report.totals[column.key] !== undefined,
  );
  if (totalKeys.length > 0) {
    lines.push("");
    for (const column of totalKeys) {
      lines.push(
        `${csvCell(`Total ${column.label}`)},${report.totals[column.key]}`,
      );
    }
  }
  return lines.join("\r\n");
}

export default function ReportsPage({
  initialType,
}: {
  initialType?: ReportType;
}) {
  const navigation = useNavigation();
  const toast = useToast();
  const [type, setType] = useState<ReportType>(
    initialType ?? "advocate-billing",
  );
  const [filters, setFilters] = useState<FilterState>({ ...emptyFilters });
  const [advocates, setAdvocates] = useState<Advocate[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [report, setReport] = useState<ReportResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"pdf" | "print" | "csv" | null>(null);

  const dateError = Boolean(
    filters.startDate && filters.endDate && filters.startDate > filters.endDate,
  );

  useEffect(() => {
    Promise.all([advocateService.list(), companyService.list()])
      .then(([advocateList, companyList]) => {
        setAdvocates(advocateList);
        setCompanies(companyList);
      })
      .catch(() => undefined);
  }, [navigation.dataVersion]);

  const query = useMemo<ReportFilters>(
    () => ({
      startDate: filters.startDate || undefined,
      endDate: filters.endDate || undefined,
      advocateId:
        filters.advocateId === "all" ? null : Number(filters.advocateId),
      companyId: filters.companyId === "all" ? null : Number(filters.companyId),
      paymentStatus: filters.paymentStatus,
    }),
    [filters],
  );

  const load = useCallback(async () => {
    if (dateError) return;
    setLoading(true);
    setError(null);
    try {
      setReport(await reportService.get(type, query));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [type, query, dateError]);

  useEffect(() => {
    void load();
  }, [load, navigation.dataVersion]);

  const activeMeta =
    REPORT_TYPES.find((item) => item.type === type) ?? REPORT_TYPES[0];
  const activeFilterCount =
    (filters.startDate ? 1 : 0) +
    (filters.endDate ? 1 : 0) +
    (filters.advocateId !== "all" ? 1 : 0) +
    (filters.companyId !== "all" ? 1 : 0) +
    (filters.paymentStatus !== "all" ? 1 : 0);

  function selectType(next: ReportType) {
    setType(next);
    navigation.navigate(
      { name: "reports", reportType: next },
      { replace: true },
    );
  }

  async function handleExportPdf() {
    setBusy("pdf");
    try {
      const result = await reportService.exportPdf(type, query);
      if (!result.canceled) toast.success(`Report exported to ${result.path}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function handlePrint() {
    setBusy("print");
    try {
      const result = await reportService.print(type, query);
      if (!result.success) {
        if (result.failureReason && !/cancel/i.test(result.failureReason)) {
          toast.error(`Printing failed: ${result.failureReason}`);
        } else {
          toast.info("Printing was cancelled.");
        }
      } else {
        toast.success(
          `Sent “${report?.title ?? activeMeta.label}” to the printer.`,
        );
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleExportCsv() {
    if (!report) return;
    setBusy("csv");
    try {
      const result = await reportService.saveCsv({
        fileName: `${sanitizeFileName(report.title)}.csv`,
        content: reportToCsv(report),
      });
      if (!result.canceled) toast.success(`CSV exported to ${result.path}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-7">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm text-slate-500">Workspace / Reports</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Reports</h1>
          <p className="mt-1 text-sm text-slate-500">
            Generate billing, payment, expense and revenue reports. Cancelled
            invoices and cancelled expenses are excluded.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            loading={busy === "csv"}
            disabled={!report || loading}
            onClick={() => void handleExportCsv()}
            icon={<FileSpreadsheet size={16} />}
          >
            Export CSV
          </Button>
          <Button
            variant="secondary"
            loading={busy === "pdf"}
            disabled={loading || dateError}
            onClick={() => void handleExportPdf()}
            icon={<FileDown size={16} />}
          >
            Export PDF
          </Button>
          <Button
            loading={busy === "print"}
            disabled={loading || dateError}
            onClick={() => void handlePrint()}
            icon={<Printer size={16} />}
          >
            Print Report
          </Button>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-bold text-slate-900">Report Type</h2>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {REPORT_TYPES.map((item) => {
            const active = item.type === type;
            return (
              <button
                key={item.type}
                type="button"
                onClick={() => selectType(item.type)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  active
                    ? "border-[#172746] bg-[#172746] text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <BarChart3
                    size={15}
                    className={active ? "text-amber-400" : "text-slate-400"}
                  />
                  {item.label}
                </span>
                <span
                  className={`mt-1 block text-[11px] leading-relaxed ${active ? "text-slate-300" : "text-slate-500"}`}
                >
                  {item.description}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-slate-900">Report Filters</h2>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => setFilters({ ...emptyFilters })}
              className="text-xs font-semibold text-blue-700 hover:text-blue-900"
            >
              Clear {activeFilterCount} filter
              {activeFilterCount === 1 ? "" : "s"}
            </button>
          )}
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              From date
            </span>
            <input
              type="date"
              value={filters.startDate}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  startDate: event.target.value,
                }))
              }
              className="form-input"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              To date
            </span>
            <input
              type="date"
              value={filters.endDate}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, endDate: event.target.value }))
              }
              className="form-input"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Advocate
            </span>
            <select
              value={filters.advocateId}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  advocateId: event.target.value,
                }))
              }
              className="form-input bg-white"
            >
              <option value="all">All advocates</option>
              {advocates.map((advocate) => (
                <option key={advocate.id} value={String(advocate.id)}>
                  {advocate.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Company / Bank
            </span>
            <select
              value={filters.companyId}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  companyId: event.target.value,
                }))
              }
              className="form-input bg-white"
            >
              <option value="all">All companies</option>
              {companies.map((company) => (
                <option key={company.id} value={String(company.id)}>
                  {company.shortName}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Payment status
            </span>
            <select
              value={filters.paymentStatus}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  paymentStatus: event.target
                    .value as FilterState["paymentStatus"],
                }))
              }
              className="form-input bg-white"
            >
              <option value="all">All payment statuses</option>
              <option value="unpaid">Unpaid</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="paid">Paid</option>
            </select>
          </label>
        </div>
        {dateError && (
          <div className="mt-3">
            <InlineNotice tone="danger">
              The start date cannot be after the end date.
            </InlineNotice>
          </div>
        )}
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Filters apply where relevant. Payment status applies to invoice-based
          reports; advocate and company filters apply to billing and revenue
          reports. The expense report uses date and advocate filters.
        </p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {report?.title ?? activeMeta.label}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {activeMeta.description}
            </p>
            {report && (
              <p className="mt-1 text-[11px] text-slate-400">
                Generated {formatDateTime(report.generatedAt)}
              </p>
            )}
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            onClick={() => void load()}
            icon={<RefreshCw size={14} />}
          >
            Refresh
          </Button>
        </div>

        {dateError ? (
          <div className="p-5">
            <InlineNotice tone="warning" title="Invalid date range">
              Adjust the From and To dates so the report can be generated.
            </InlineNotice>
          </div>
        ) : loading && !report ? (
          <LoadingState label="Generating report…" />
        ) : error ? (
          <div className="p-5">
            <ErrorState message={error} onRetry={() => void load()} />
          </div>
        ) : report ? (
          <>
            {report.summary.length > 0 && (
              <div className="grid gap-3 border-b border-slate-100 p-5 sm:grid-cols-2 xl:grid-cols-4">
                {report.summary.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {item.label}
                    </p>
                    <p
                      className={`mt-1.5 text-lg font-bold ${
                        item.tone === "positive"
                          ? "text-emerald-700"
                          : item.tone === "warning"
                            ? "text-amber-700"
                            : item.tone === "danger"
                              ? "text-rose-700"
                              : "text-slate-900"
                      }`}
                    >
                      {item.value}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {report.rows.length === 0 ? (
              <EmptyState
                icon={<BarChart3 size={34} />}
                title="No data for this report"
                message="There are no records matching the selected report and filters. Try widening the date range or clearing filters."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      {report.columns.map((column) => (
                        <th
                          key={column.key}
                          className={`whitespace-nowrap px-5 py-3.5 font-semibold ${
                            column.align === "right"
                              ? "text-right"
                              : column.align === "center"
                                ? "text-center"
                                : "text-left"
                          }`}
                        >
                          {column.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.rows.map((row, rowIndex) => (
                      <tr key={rowIndex} className="hover:bg-slate-50/70">
                        {report.columns.map((column) => {
                          const numeric =
                            column.format === "currency" ||
                            column.format === "number";
                          return (
                            <td
                              key={column.key}
                              className={`whitespace-nowrap px-5 py-3 text-sm ${
                                numeric
                                  ? "font-semibold text-slate-900"
                                  : "text-slate-600"
                              } ${
                                column.align === "right"
                                  ? "text-right"
                                  : column.align === "center"
                                    ? "text-center"
                                    : "text-left"
                              }`}
                            >
                              {formatReportCell(column, row[column.key])}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  {Object.keys(report.totals).length > 0 && (
                    <tfoot className="border-t-2 border-slate-200 bg-slate-50">
                      <tr>
                        {report.columns.map((column, index) => (
                          <td
                            key={column.key}
                            className={`whitespace-nowrap px-5 py-3.5 text-sm font-bold text-slate-900 ${
                              column.align === "right"
                                ? "text-right"
                                : "text-left"
                            }`}
                          >
                            {index === 0
                              ? "Total"
                              : report.totals[column.key] !== undefined
                                ? column.format === "currency"
                                  ? formatCurrency(report.totals[column.key], {
                                      decimals:
                                        report.totals[column.key] % 1 !== 0,
                                    })
                                  : Number(
                                      report.totals[column.key],
                                    ).toLocaleString("en-IN")
                                : ""}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}

            {report.notes.length > 0 && (
              <div className="border-t border-slate-100 bg-slate-50/60 p-5">
                <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <Download size={13} /> Notes
                </p>
                <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-600">
                  {report.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : null}
      </section>
    </div>
  );
}
