import { useEffect, useId, useRef, useState } from "react";
import { CheckCheck, Loader2, Package, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useAdminPromotionStore } from "@/stores/useAdminPromotionStore";
import { promotionError } from "@/lib/adminPromotion";
import type { PromotionOption } from "@/types/adminPromotion";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

const PromotionPicker = ({
  kind,
  value,
  onChange,
  initial = [],
  excluded = [],
  disabled = false,
  onBusyChange,
}: {
  kind: "products" | "customers";
  value: string[];
  onChange: (ids: string[], options: PromotionOption[]) => void;
  initial?: PromotionOption[];
  excluded?: string[];
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) => {
  const id = useId();
  const getOptions = useAdminPromotionStore((s) => s.getOptions);
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{
    data: PromotionOption[];
    totalPages: number;
    keyword: string;
    page: number;
  }>({ data: [], totalPages: 0, keyword: "", page: 1 });
  const [labels, setLabels] = useState<PromotionOption[]>(initial);
  const [loading, setLoading] = useState(true);
  const [selectingAll, setSelectingAll] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const selectionRequest = useRef(0);
  const isCustomer = kind === "customers";
  const busy = loading || result.keyword !== keyword || result.page !== page;
  const locked = disabled || selectingAll;
  const selectedIds = new Set(value.filter((key) => !excluded.includes(key)));
  const available = result.data.filter(
    (option) => !excluded.includes(option._id),
  );
  const selectedOnPage = available.filter((option) =>
    selectedIds.has(option._id),
  ).length;
  const allOnPage = available.length > 0 && selectedOnPage === available.length;
  const totalPages = Math.max(1, result.totalPages);
  const pages: (number | string)[] = [];
  for (let number = 1; number <= totalPages; number++) {
    if (
      number === 1 ||
      number === totalPages ||
      Math.abs(number - page) <= 1 ||
      (page <= 2 && number <= 3) ||
      (page >= totalPages - 1 && number >= totalPages - 2)
    ) {
      pages.push(number);
    } else if (pages[pages.length - 1] !== "…") {
      pages.push("…");
    }
  }

  useEffect(
    () => () => {
      selectionRequest.current += 1;
    },
    [],
  );

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setLoadFailed(false);
      getOptions(kind, keyword, page)
        .then((data) => {
          if (!current) return;
          if (page > Math.max(1, data.totalPages)) {
            setPage(Math.max(1, data.totalPages));
            return;
          }
          setResult({ ...data, keyword, page });
          setLabels((old) => [
            ...old,
            ...data.data.filter((item) => !old.some((o) => o._id === item._id)),
          ]);
        })
        .catch((error: unknown) => {
          if (current) {
            setResult({ data: [], totalPages: 0, keyword, page });
            setLoadFailed(true);
            toast.error(promotionError(error));
          }
        })
        .finally(() => {
          if (current) setLoading(false);
        });
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [kind, keyword, page, getOptions, retry]);

  const selectAllCustomers = async () => {
    if (locked || busy || loadFailed) return;
    const request = ++selectionRequest.current;
    setSelectingAll(true);
    onBusyChange?.(true);
    try {
      // Lấy đủ các trang trước khi cập nhật để không chọn thiếu nếu API lỗi.
      const first = await getOptions(kind, keyword, 1);
      const options = [...first.data];
      for (let nextPage = 2; nextPage <= first.totalPages; nextPage++) {
        if (request !== selectionRequest.current) return;
        const next = await getOptions(kind, keyword, nextPage);
        options.push(...next.data);
      }
      if (request !== selectionRequest.current) return;
      const eligible = options.filter(
        (option) => !excluded.includes(option._id),
      );
      setLabels((old) => [
        ...old,
        ...eligible.filter(
          (option) => !old.some((item) => item._id === option._id),
        ),
      ]);
      onChange(
        [...new Set([...selectedIds, ...eligible.map((option) => option._id)])],
        eligible,
      );
      if (!eligible.length)
        toast.info(
          "Không còn khách hàng chưa nhận voucher trong danh sách này",
        );
    } catch (error) {
      if (request === selectionRequest.current)
        toast.error(promotionError(error));
    } finally {
      if (request === selectionRequest.current) {
        setSelectingAll(false);
        onBusyChange?.(false);
      }
    }
  };

  return (
    <div className="space-y-3 text-slate-900">
      <label htmlFor={id} className="block text-sm font-medium">
        {kind === "products" ? "Chọn món ăn" : "Chọn khách hàng nhận voucher"}
      </label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-500"
          aria-hidden="true"
        />
        <Input
          id={id}
          value={keyword}
          disabled={locked}
          onChange={(e) => {
            setKeyword(e.target.value);
            setPage(1);
          }}
          placeholder={
            kind === "products"
              ? "Tìm tên món ăn…"
              : "Tìm tên, email, số điện thoại…"
          }
          className="h-9 rounded-lg border-slate-200 pl-9 focus-visible:border-blue-500 focus-visible:ring-blue-500/20"
        />
      </div>
      {isCustomer && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-xs text-slate-600">
            <span>
              <strong className="font-semibold tabular-nums text-slate-900">
                {selectedIds.size}
              </strong>{" "}
              khách hàng đã chọn
            </span>
          </p>
          <div className="flex flex-wrap gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={locked || busy || loadFailed || !result.data.length}
              onClick={selectAllCustomers}
              className="h-8 cursor-pointer border-slate-200 bg-white text-xs text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-blue-500/20"
            >
              {selectingAll ? (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
              ) : (
                <CheckCheck className="size-4" />
              )}
              {selectingAll
                ? "Đang chọn khách hàng…"
                : keyword.trim()
                  ? "Chọn tất cả kết quả"
                  : "Chọn tất cả khách hàng"}
            </Button>
            {selectedIds.size > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={locked}
                onClick={() => onChange([], labels)}
                className="h-8 cursor-pointer text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-blue-500/20"
              >
                Bỏ chọn tất cả
              </Button>
            )}
          </div>
          <p className="w-full text-xs leading-5 text-slate-500">
            {keyword.trim()
              ? "Chọn mọi kết quả tìm kiếm trên tất cả các trang."
              : "Chọn tất cả khách hàng trên mọi trang."}{" "}
            Bỏ qua khách đã nhận.
          </p>
        </div>
      )}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Các mục đã chọn">
          {[...selectedIds].slice(0, isCustomer ? 2 : 6).map((key) => (
            <button
              key={key}
              type="button"
              disabled={locked}
              onClick={() =>
                onChange(
                  [...selectedIds].filter((v) => v !== key),
                  labels,
                )
              }
              className="flex max-w-full cursor-pointer items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-800 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
              aria-label={
                "Bỏ chọn " + (labels.find((i) => i._id === key)?.label || key)
              }
            >
              <span className="truncate">
                {labels.find((i) => i._id === key)?.label || key}
              </span>
              <X className="size-3 shrink-0" aria-hidden="true" />
            </button>
          ))}
          {selectedIds.size > (isCustomer ? 2 : 6) && (
            <span className="self-center text-xs text-slate-600">
              +{selectedIds.size - (isCustomer ? 2 : 6)}{" "}
              {isCustomer ? "khách hàng khác" : "mục khác"}
            </span>
          )}
        </div>
      )}
      <div
        className="overflow-hidden rounded-lg border border-slate-200 bg-white"
        aria-busy={busy || selectingAll}
      >
        {isCustomer && (
          <label className="flex cursor-pointer items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 shrink-0 cursor-pointer accent-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              checked={allOnPage}
              ref={(input) => {
                if (input)
                  input.indeterminate = selectedOnPage > 0 && !allOnPage;
              }}
              disabled={locked || busy || loadFailed || !available.length}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [
                        ...new Set([
                          ...selectedIds,
                          ...available.map((option) => option._id),
                        ]),
                      ]
                    : [...selectedIds].filter(
                        (key) =>
                          !available.some((option) => option._id === key),
                      ),
                  labels,
                )
              }
            />
            <span className="flex-1">Chọn tất cả trên trang này</span>
            <span className="text-xs font-medium tabular-nums text-slate-600">
              {busy ? "…" : `${selectedOnPage}/${available.length}`}
            </span>
          </label>
        )}
        <div className="max-h-52 overflow-y-auto overscroll-contain">
          {busy ? (
            <div
              role="status"
              className="flex min-h-32 items-center justify-center gap-2 p-4 text-sm text-slate-600"
            >
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
              Đang tải…
            </div>
          ) : loadFailed ? (
            <div
              role="alert"
              className="p-6 text-center text-sm text-slate-600"
            >
              <p>Không thể tải danh sách. Vui lòng thử lại.</p>
              <Button
                type="button"
                variant="outline"
                disabled={locked}
                onClick={() => setRetry((old) => old + 1)}
                className="mt-3 cursor-pointer"
              >
                Thử lại
              </Button>
            </div>
          ) : result.data.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-600">
              <Search className="mx-auto mb-3 size-6" aria-hidden="true" />
              <p className="font-semibold text-slate-900">
                Không tìm thấy kết quả
              </p>
              <p className="mt-1">Thử tìm bằng từ khóa khác.</p>
            </div>
          ) : (
            result.data.map((option) => (
              <label
                key={option._id}
                className={`flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2.5 text-sm transition-colors last:border-0 motion-reduce:transition-none ${excluded.includes(option._id) ? "cursor-not-allowed bg-slate-50" : selectedIds.has(option._id) ? "bg-blue-50/50 hover:bg-blue-50" : "hover:bg-slate-50"}`}
              >
                <input
                  type="checkbox"
                  className="size-4 shrink-0 cursor-pointer accent-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed"
                  checked={selectedIds.has(option._id)}
                  disabled={locked || excluded.includes(option._id)}
                  onChange={(e) =>
                    onChange(
                      e.target.checked
                        ? [...selectedIds, option._id]
                        : [...selectedIds].filter((v) => v !== option._id),
                      labels,
                    )
                  }
                />
                {!isCustomer && (
                  <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-100">
                    <Package
                      className="size-5 text-slate-500"
                      aria-hidden="true"
                    />
                    {option.image && (
                      <img
                        src={option.image}
                        alt=""
                        loading="lazy"
                        className="absolute inset-0 size-full object-cover"
                        onError={(event) => {
                          event.currentTarget.hidden = true;
                        }}
                      />
                    )}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{option.label}</span>
                  <span className="block break-all text-xs text-slate-600">
                    {option.description}
                  </span>
                </span>
                {excluded.includes(option._id) && (
                  <span className="shrink-0 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                    Đã nhận
                  </span>
                )}
              </label>
            ))
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <span>
          {isCustomer ? "" : `${selectedIds.size} đã chọn · `}Trang {page}/
          {totalPages}
        </span>
        <nav
          aria-label={
            isCustomer ? "Phân trang khách hàng" : "Phân trang món ăn"
          }
          className="flex flex-wrap items-center gap-1"
        >
          {pages.map((number, index) =>
            typeof number === "string" ? (
              <span key={`gap-${index}`} className="px-1" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={number}
                type="button"
                aria-label={`Trang ${number}`}
                aria-current={page === number ? "page" : undefined}
                disabled={locked || busy || loadFailed}
                onClick={() => setPage(number)}
                className={`flex size-8 cursor-pointer items-center justify-center rounded-md border text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none ${page === number ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"}`}
              >
                {number}
              </button>
            ),
          )}
        </nav>
      </div>
    </div>
  );
};
export default PromotionPicker;
