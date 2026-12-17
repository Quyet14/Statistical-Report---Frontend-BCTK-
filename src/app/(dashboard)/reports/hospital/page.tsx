"use client";

import { useEffect, useState, useRef } from "react";
import { requestJson } from "@/lib/http";
import { FullscreenOutlined, FullscreenExitOutlined, AlertOutlined, DatabaseOutlined, CalendarOutlined, TeamOutlined, LoginOutlined, LogoutOutlined, HeartOutlined, DollarOutlined, MinusOutlined, ReloadOutlined } from "@ant-design/icons";
import styles from "./page.module.css";
import { HospitalCharts } from "./HospitalCharts";
import LiveActivityBoard from "./LiveActivityBoard";

type Metrics = { visits: number; admissions: number; discharges: number; currentInpatients: number; bedOccupancy: number | null; revenue: number | null };
type FptSummary = { source: "fpt-dashboard"; reportDate: string; visits: number; emergency: number; inpatients: number; revenue: number; previous?: { visits: number; emergency: number; inpatients: number; revenue: number } };
type ClsReport = {
  requested: number;
  performed: number;
  waiting: number;
  trend: { day: string; requested: number; performed: number; waiting: number }[];
  byServiceType: { name: string; requested: number }[];
  byServiceGroup: { name: string; requested: number; performed: number; waiting: number }[];
};
type PharmacyReport = { prescriptions: number; dispensed: number; waiting: number; categories: { name: string; prescriptions: number; dispensed: number; waiting: number }[]; trend: { day: string; prescriptions: number; dispensed: number }[] };
type Report = { status: "connected"; metrics: Metrics; asOf: string; generatedAt: string; cacheSeconds: number; fptSummary?: FptSummary; bedSnapshot?: { active: number; occupied: number; asOf: string }; cash?: { collected: number; refunded: number; invalid: number }; trend: { day: string; visits: number; admissions: number }[]; breakdown: { routine: number; emergency: number }; departments: ({ id: number | null; name: string } & Omit<Metrics, "bedOccupancy">)[]; unavailable: Record<string, string>; cls?: ClsReport; pharmacy?: PharmacyReport } | { status: "disabled" | "loading"; message: string };
const indicators = [
  { key: "revenue", label: "Tổng doanh thu", unit: "VNĐ", icon: DollarOutlined, tone: "teal", definition: "Doanh thu từ bảng tổng hợp tham chiếu FPT cho kỳ trong ngày; khi thống kê theo tháng/năm sẽ hiển thị thực thu đã tính từ HIS." },
  { key: "visits", label: "Lượt khám", unit: "phiếu khám", icon: TeamOutlined, tone: "blue", definition: "Số phiếu KhamBenh theo ngày khám; không phải số người duy nhất." },
  { key: "currentInpatients", label: "Đang điều trị", unit: "bệnh án", icon: HeartOutlined, tone: "pink", definition: "Bệnh án chưa ra viện tại thời điểm chốt số liệu; không phải tổng nhập viện trong kỳ." },
  { key: "emergency", label: "Cấp cứu", unit: "phiếu khám", icon: AlertOutlined, tone: "orange", definition: "Số lượt khám cấp cứu trong kỳ báo cáo." },
  { key: "admissions", label: "Nhập viện", unit: "lượt", icon: LoginOutlined, tone: "purple", definition: "Bệnh án có phiếu nhập viện, theo ngày vào viện." },
  { key: "discharges", label: "Xuất viện", unit: "lượt", icon: LogoutOutlined, tone: "green", definition: "Bệnh án có phiếu nhập viện, theo ngày ra viện." },
] as const;
const number = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const previousDate = (period: string, date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return "";
  const value = period === "day"
    ? new Date(Date.UTC(year, month - 1, day - 1))
    : period === "month"
      ? new Date(Date.UTC(year, month - 2, 1))
      : period === "year"
        ? new Date(Date.UTC(year - 1, 0, 1))
        : null;
  return value ? `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}` : "";
};
const indicatorValue = (item: typeof indicators[number], report: Report | null) => {
  if (report?.status !== "connected") return null;
  switch (item.key) {
    case "visits": return report.fptSummary?.visits ?? report.metrics.visits;
    case "currentInpatients": return report.fptSummary?.inpatients ?? report.metrics.currentInpatients;
    case "revenue": return report.fptSummary?.revenue ?? report.metrics.revenue;
    case "emergency": return report.fptSummary?.emergency ?? report.breakdown.emergency;
    case "admissions": return report.metrics.admissions;
    case "discharges": return report.metrics.discharges;
  }
};

export default function HospitalReportsPage() {
  const reportElement = useRef<HTMLDivElement>(null);
  const [fullScreen, setFullScreen] = useState(false);
  useEffect(() => {
    const sync = () => setFullScreen(document.fullscreenElement === reportElement.current);
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setFullScreen(false); };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("fullscreenchange", sync); document.removeEventListener("keydown", escape); };
  }, []);
  useEffect(() => {
    if (!fullScreen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [fullScreen]);
  const toggleFullScreen = async () => {
    if (fullScreen) {
      if (document.fullscreenElement === reportElement.current) await document.exitFullscreen();
      setFullScreen(false);
    } else {
      try { await reportElement.current?.requestFullscreen(); } catch { /* Keep an in-page fullscreen view on unsupported devices. */ }
      setFullScreen(true);
    }
  };
  const [period, setPeriod] = useState("day");
  const [date, setDate] = useState(today);
  const [manualSelection, setManualSelection] = useState(false);
  const changeFilters = (nextPeriod: string, nextDate: string) => {
    setManualSelection(true);
    setPeriod(nextPeriod); setDate(nextDate);
  };
  useEffect(() => {
    if (manualSelection) return;
    const followToday = () => {
      if (!document.hidden) setDate(current => current === today() ? current : today());
    };
    const timer = window.setInterval(followToday, 1000);
    window.addEventListener("focus", followToday);
    document.addEventListener("visibilitychange", followToday);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", followToday);
      document.removeEventListener("visibilitychange", followToday);
    };
  }, [manualSelection]);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const [result, setResult] = useState<{ key: string; data?: Report; error?: string } | null>(null);
  const [comparisonResult, setComparisonResult] = useState<{ key: string; data?: Report; error?: string } | null>(null);
  const key = `${period}:${date}`;
  const query = `/reports/hospital?period=${period}&date=${encodeURIComponent(date)}`;
  const comparisonDate = date ? previousDate(period, date) : "";
  const comparisonQuery = comparisonDate ? `/reports/hospital?period=${period}&date=${encodeURIComponent(comparisonDate)}` : "";
  useEffect(() => {
    if (!date) return;
    let cancelled = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout>;
    let lastStarted = 0;
    let revision = "";
    let failures = 0;
    let connection: AbortController | undefined;
    const refresh = async () => {
      if (cancelled || pending || document.hidden || !navigator.onLine) return;
      pending = true;
      lastStarted = Date.now();
      if (!revision) setRefreshing(true);
      connection = new AbortController();
      let delay = 1000;
      try {
        const data = await requestJson<Report & { revision?: string }>(`${query}${revision ? `&since=${revision}` : ""}`, { signal: connection.signal });
        if (!cancelled) {
          if (!revision || data.revision !== revision) setResult(previous => data.status === "loading" && previous?.key === key && previous.data?.status === "connected" ? previous : { key, data });
          revision = data.status === "connected" ? data.revision ?? "" : "";
          failures = 0;
          delay = revision ? Math.max(0, 250 - (Date.now() - lastStarted)) : data.status === "disabled" ? 15000 : 1000;
          setRefreshError("");
        }
      } catch (error) {
        if (!cancelled && !connection.signal.aborted) {
          const message = error instanceof Error ? error.message : "Không tải được báo cáo";
          setRefreshError(message);
          setResult(previous => previous?.key === key && previous.data?.status === "connected" ? previous : { key, error: message });
          delay = Math.min(30000, 1000 * 2 ** Math.min(++failures, 5));
        }
      } finally {
        pending = false;
        if (!cancelled) { setRefreshing(false); clearTimeout(timer); timer = setTimeout(() => void refresh(), delay); }
      }
    };
    const resume = () => {
      if (document.hidden || !navigator.onLine) { connection?.abort(); return; }
      if (Date.now() - lastStarted >= 1000) void refresh();
    };
    const manual = () => { void refresh(); };
    void refresh();
    window.addEventListener("hospital-report-refresh", manual);
    window.addEventListener("online", resume);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      cancelled = true; clearTimeout(timer); connection?.abort();
      window.removeEventListener("hospital-report-refresh", manual);
      window.removeEventListener("online", resume);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [date, key, query]);
  const current = result?.key === key ? result : null;
  const data = current?.data?.status === "connected" ? current.data : null;
  const comparisonData = comparisonResult?.key === key && comparisonResult.data?.status === "connected" ? comparisonResult.data : null;
  const comparisonError = comparisonResult?.key === key ? comparisonResult.error : undefined;
  const hasCurrentData = data?.status === "connected";
  useEffect(() => {
    if (!hasCurrentData || !comparisonQuery) return;
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout>;
    const connection = new AbortController();
    const load = async () => {
      try {
        const previous = await requestJson<Report>(comparisonQuery, { signal: connection.signal });
        if (cancelled) return;
        if (previous.status === "connected") {
          setComparisonResult({ key, data: previous });
          return;
        }
        if (previous.status === "loading" && attempts < 30) {
          attempts += 1;
          timer = setTimeout(() => void load(), 1000);
          return;
        }
        setComparisonResult({ key, error: previous.message });
      } catch (error) {
        if (!cancelled && !connection.signal.aborted) {
          setComparisonResult({ key, error: error instanceof Error ? error.message : "Không tải được dữ liệu đối chiếu." });
        }
      }
    };
    void load();
    return () => { cancelled = true; clearTimeout(timer); connection.abort(); };
  }, [comparisonQuery, hasCurrentData, key]);
  const loading = Boolean(date) && (!current || current.data?.status === "loading");
  const periodName = period === "day" ? "Theo ngày" : period === "month" ? "Theo tháng" : "Theo năm";
  const comparisonPeriodName = period === "day" ? "hôm qua" : period === "month" ? "tháng trước" : "năm trước";
  const fptSummary = data?.fptSummary;
  const state = loading ? "Đang tải số liệu" : data ? "SQL · Đã kết nối" : current?.error ? "Không tải được số liệu" : "Nguồn chưa bật";

  return <div ref={reportElement} className={`dashboard-page ${styles.page} ${fullScreen ? styles.fullScreen : ""}`} aria-busy={loading}>
    <div className={styles.overviewShell}>
    <header className={styles.hero}>
      <div><h1>Báo cáo bệnh viện</h1></div>
      <div className={styles.heroActions}><button type="button" className={styles.fullScreenButton} onClick={() => void toggleFullScreen()} aria-pressed={fullScreen} aria-label={fullScreen ? "Thoát toàn màn hình" : "Toàn màn hình"} title={fullScreen ? "Thoát toàn màn hình (Esc)" : "Toàn màn hình"}>{fullScreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}</button><span className={styles.sourcePill}><span /> {refreshing ? "Đang cập nhật" : refreshError ? "Dữ liệu chưa cập nhật" : state} <DatabaseOutlined /></span><button className="secondary-action" onClick={() => window.dispatchEvent(new Event("hospital-report-refresh"))} disabled={refreshing || !date}><ReloadOutlined spin={refreshing} /> Tải lại</button></div>
    </header>
    {current?.data?.status === "loading" && <p role="status" className={styles.pending}><ReloadOutlined spin /> Đang tổng hợp báo cáo {period === "day" ? "ngày" : period === "month" ? "tháng" : "năm"}. Số liệu sẽ tự hiển thị khi hoàn tất.</p>}
    {current?.error && <p role="alert" className={styles.error}>{current.error}</p>}
    {data && refreshError && <p role="status" className={styles.error}>Chưa cập nhật được số liệu mới. Đang hiển thị bản lúc {data.asOf.replace("T", " ")}; hệ thống sẽ tự thử lại.</p>}
    <section className={styles.toolbar} aria-label="Bộ lọc báo cáo">
      <div><CalendarOutlined /><strong>Kỳ báo cáo</strong></div>
      <label><span>Thống kê</span><select aria-label="Thống kê" value={period} onChange={e => changeFilters(e.target.value, date)}><option value="day">Theo ngày</option><option value="month">Theo tháng</option><option value="year">Theo năm</option></select></label>
      <label><span>Ngày tham chiếu</span><input type="date" aria-label="Ngày tham chiếu" required value={date} onChange={e => changeFilters(period, e.target.value)} /></label>
    </section>
    </div>
    <div className={styles.period}><h2>Tổng quan hoạt động</h2><span>{periodName} · {date ? new Intl.DateTimeFormat("vi-VN").format(new Date(`${date}T12:00:00`)) : "Chọn ngày"}</span></div>
    <section className={styles.metrics} aria-label="Chỉ số bệnh viện">
    {indicators.map(item => {
      const value = item.key === "visits" ? fptSummary?.visits ?? data?.metrics.visits
        : item.key === "currentInpatients" ? fptSummary?.inpatients ?? data?.metrics.currentInpatients
        : item.key === "revenue" ? fptSummary?.revenue ?? data?.metrics.revenue
        : item.key === "emergency" ? fptSummary?.emergency ?? data?.breakdown.emergency
        : data?.metrics[item.key];
      const currentValue = indicatorValue(item, data);
      const priorFpt = period === "day" ? data?.fptSummary?.previous : undefined;
      const fptKey = item.key === "currentInpatients" ? "inpatients" : item.key;
      const sourcePrevious = priorFpt && fptKey in priorFpt ? priorFpt[fptKey as keyof typeof priorFpt] : undefined;
      const previousValue = sourcePrevious ?? indicatorValue(item, comparisonData);
      const usesFptFallback = item.key === "visits" || item.key === "currentInpatients" || item.key === "revenue" || item.key === "emergency";
      const sameSource = sourcePrevious != null || period !== "day" || !usesFptFallback || Boolean(data?.fptSummary) === Boolean(comparisonData?.fptSummary);
      const comparable = (comparisonData || sourcePrevious != null) && currentValue != null && previousValue != null && Number.isFinite(currentValue) && Number.isFinite(previousValue) && sameSource;
      const difference = comparable ? currentValue - previousValue : 0;
      const direction = difference > 0 ? "up" : difference < 0 ? "down" : "same";
      const changePercent = comparable
        ? previousValue === 0 ? difference === 0 ? "0%" : "Mới" : `${number(Math.abs(difference / Math.abs(previousValue) * 100))}%`
        : "";
      const comparisonDirection = difference > 0 ? "Tăng" : difference < 0 ? "Giảm" : "Không đổi";
      return <article className={styles.metric} key={item.key} data-tone={item.tone} title={data?.unavailable[item.key] || item.definition}>
        <div className={styles.metricTop}><span className={styles.metricIcon}><item.icon /></span><span className={styles.metricUnit}>{item.unit}</span></div>
        <h3>{item.label}</h3><div className={styles.metricValueLine}><div className={styles.metricValue} aria-label={value == null ? "Chưa có dữ liệu" : undefined} title={item.key === "revenue" ? `${number(value)} VNĐ` : undefined}>{number(value)}</div>
          {comparable ? <span className={styles.metricComparison} data-comparison data-direction={direction} role="img" aria-label={`${comparisonDirection} ${changePercent} so với ${comparisonPeriodName}`} title={`So với ${comparisonPeriodName}: ${number(previousValue)} ${item.unit}`}>
            {direction === "same" ? <MinusOutlined /> : <svg viewBox="0 0 40 24" width="40" height="24" fill="none" aria-hidden="true" style={direction === "down" ? { transform: "scaleY(-1)" } : undefined}><path d="M2 20L11 12L19 16L35 3M25 3H35V13" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}<small>{changePercent}</small>
          </span> : comparisonData ? <span className={styles.metricComparison} data-direction="unavailable" role="img" aria-label="Không đủ dữ liệu để so sánh" title={sameSource ? `Không đủ dữ liệu ${comparisonPeriodName}` : "Nguồn dữ liệu kỳ này và kỳ trước không đồng nhất"}>—</span> : null}
        </div><span className={styles.metricNote}>{loading ? "Đang tải…" : data ? value == null ? "Chưa đủ dữ liệu nguồn" : item.key === "revenue" ? fptSummary ? "Bảng tham chiếu · trong ngày" : "Thực thu HIS · trong kỳ" : item.key === "currentInpatients" ? "Tại thời điểm chốt" : "Trong kỳ báo cáo" : "Chưa có số liệu nguồn"}</span>
      </article>;
    })}</section>
    {comparisonError && data && <p className={styles.comparisonError} role="status">Chưa tải được số liệu so sánh với {comparisonPeriodName}: {comparisonError}</p>}
    <LiveActivityBoard departmentCharts={<HospitalCharts data={data} period={periodName} section="clinical" />} serviceCharts={<HospitalCharts data={data} period={periodName} section="cls" />} key={key} groups={data?.cls?.byServiceGroup ?? []} departments={data?.departments ?? []} updatedAt={data?.generatedAt} updating={refreshing || loading} stale={Boolean(data && refreshError)} />
    {data && <footer className={styles.reportFooter}><span>Chốt số liệu: {data.asOf.replace("T", " ")} · Bộ nhớ đệm {data.cacheSeconds} giây</span><details><summary>Cách tính số liệu</summary><p>Số liệu tổng hợp từ HIS, cần đối chiếu với báo cáo gốc trước khi dùng làm báo cáo chính thức. Lượt khám tính theo phiếu khám, nhập/xuất viện theo bệnh án có phiếu nhập viện; đang điều trị là số bệnh án chưa ra viện tại thời điểm chốt, không phải tổng trong kỳ. Khoa hiện tại lấy từ lịch sử lưu trú; khoa nhập/xuất theo bệnh án. Công suất giường là tỷ lệ giường đang dùng trên giường không tạm ngưng trong HIS tại thời điểm hiện tại, không phải công suất bình quân ngày giường của kỳ đã chọn. Tổng doanh thu theo ngày lấy trực tiếp từ bảng tham chiếu FPT; thực thu được tính riêng từ HIS bằng Đã thu trừ Hoàn trả, gồm tạm ứng, không hủy và chỉ tính VND. Thực thu theo khoa/phòng được phân theo nơi lập chứng từ. Tình hình phát thuốc đếm toa chưa hủy theo ngày kê toa, phân loại Toa BHYT và Nhà thuốc, tính Đã phát khi toa nối tới chứng từ có trạng thái xác nhận phát và tính Chờ phát bằng tổng toa trừ số đã phát trong từng nhóm.</p>{data.bedSnapshot && <p>Trạng thái giường lúc: {data.bedSnapshot.asOf.replace("T", " ")}</p>}{data.cash && data.cash.invalid === 0 && <p>{data.fptSummary && <>Tổng doanh thu: {number(data.fptSummary.revenue)} VNĐ · </>}Đã thu: {number(data.cash.collected)} VNĐ · Hoàn trả: {number(data.cash.refunded)} VNĐ · Thực thu sau hoàn trả: {number(data.metrics.revenue)} VNĐ</p>}{data.pharmacy && <p>Tình hình phát thuốc: Tổng toa {number(data.pharmacy.prescriptions)} · Đã phát {number(data.pharmacy.dispensed)} · Chờ phát {number(data.pharmacy.waiting)}</p>}</details></footer>}
  </div>;
}
