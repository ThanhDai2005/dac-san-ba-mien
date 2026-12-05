import { useEffect, useId, useState } from "react";
import { CheckCircle2, ChevronDown, Sparkles, Ticket } from "lucide-react";
import { toast } from "sonner";
import { usePromotionStore } from "@/stores/usePromotionStore";
import {
  promotionDiscount,
  promotionError,
  promotionMoney,
} from "@/lib/adminPromotion";
import { rankPromotions } from "@/lib/promotion";
import { Button } from "@/components/ui/button";
import type { AvailablePromotion, RankedPromotion } from "@/types/promotion";

const PromotionOptions = ({
  title,
  entries,
  selectedId,
  excluded,
  loading,
  onSelect,
}: {
  title: string;
  entries: RankedPromotion[];
  selectedId?: string;
  excluded: boolean;
  loading: boolean;
  onSelect: (item: AvailablePromotion | null | undefined) => void;
}) => {
  const groupId = useId();
  const recommended = entries.find((entry) => entry.eligible);
  const selected = entries.find(
    ({ item }) => (item.orderPromotionId ?? item.voucherId) === selectedId,
  );
  return (
    <details className="group rounded-lg border border-red-100 bg-white">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-lg p-3 text-sm focus-visible:outline-2 focus-visible:outline-[#b51c00] [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">
            {title} ({entries.length})
          </span>
          <span className="mt-1 block text-xs text-slate-600">
            {selected?.eligible
              ? `${selected.item.promotion.code} · Giảm ${promotionMoney(selected.actualDiscount)}`
              : "Chưa chọn ưu đãi"}
          </span>
        </span>
        {selected?.eligible && selected === recommended && (
          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900">
            Đề xuất
          </span>
        )}
        <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <fieldset disabled={loading} className="border-t border-red-100">
        <legend className="sr-only">{title}</legend>
        <div className="max-h-72 overflow-y-auto overscroll-contain">
          {entries.map((entry) => {
            const { item, eligible, actualDiscount, reason } = entry;
            const id = item.orderPromotionId ?? item.voucherId;
            const checked = id === selectedId && eligible;
            return (
              <label
                key={id}
                className={`flex gap-2 border-b border-slate-100 p-3 text-xs transition-colors focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#b51c00] ${eligible ? "cursor-pointer hover:bg-red-50/50" : "cursor-not-allowed bg-slate-50 opacity-70"} ${checked ? "bg-green-50" : ""}`}
              >
                <input
                  type="radio"
                  name={groupId}
                  checked={checked}
                  disabled={!eligible}
                  onChange={() => onSelect(item)}
                  className="mt-1 accent-[#b51c00]"
                />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900">
                      {item.promotion.title}
                    </span>
                    {entry === recommended && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                        <Sparkles className="size-3" />
                        Đề xuất
                      </span>
                    )}
                    {checked && (
                      <span className="inline-flex items-center gap-1 font-semibold text-green-800">
                        <CheckCircle2 className="size-3" />
                        Đang dùng
                      </span>
                    )}
                  </span>
                  <span className="block font-semibold text-[#b51c00]">
                    {eligible
                      ? `Giảm ${promotionMoney(actualDiscount)}`
                      : `Giảm ${promotionDiscount(item.promotion)}`}
                  </span>
                  <span className="block text-slate-600">
                    {item.promotion.code} · {promotionDiscount(item.promotion)}
                  </span>
                  <span
                    className={`block leading-5 ${eligible ? "text-slate-600" : "font-medium text-amber-900"}`}
                  >
                    {eligible
                      ? `Tiền hàng từ ${promotionMoney(item.minOrderValue ?? 0)}${item.maxOrderValue != null ? ` đến dưới ${promotionMoney(item.maxOrderValue)}` : ""}`
                      : reason}
                  </span>
                </span>
              </label>
            );
          })}
          {!entries.length && (
            <p className="p-3 text-xs text-slate-600">
              Bạn chưa có ưu đãi trong nhóm này.
            </p>
          )}
          <label className="flex min-h-11 cursor-pointer items-center gap-2 p-3 text-xs focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#b51c00]">
            <input
              type="radio"
              name={groupId}
              checked={excluded}
              onChange={() => onSelect(null)}
              className="accent-[#b51c00]"
            />
            Không dùng ưu đãi nhóm này
          </label>
        </div>
        <button
          type="button"
          onClick={() => onSelect(undefined)}
          className="min-h-11 w-full cursor-pointer border-t border-slate-100 px-3 text-left text-xs font-semibold text-[#b51c00] hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-[#b51c00] disabled:cursor-wait"
        >
          Tự chọn ưu đãi đề xuất
        </button>
      </fieldset>
    </details>
  );
};

const CheckoutPromotions = ({ subtotal }: { subtotal: number }) => {
  const {
    availablePromotions,
    appliedPromotion,
    promotionChoices,
    discountResult,
    loading,
    getAvailablePromotions,
    applyPromotion,
    syncCheckoutPromotions,
  } = usePromotionStore();
  const inputId = useId();
  const [ready, setReady] = useState(false);
  const [code, setCode] = useState(
    () => localStorage.getItem("autoApplyPromoCode") ?? "",
  );
  useEffect(() => {
    let current = true;
    getAvailablePromotions()
      .catch((error: unknown) => {
        if (current) toast.error(promotionError(error));
      })
      .finally(() => {
        if (current) setReady(true);
      });
    return () => {
      current = false;
    };
  }, [getAvailablePromotions]);
  useEffect(() => {
    if (!ready || !availablePromotions || subtotal <= 0) return;
    const autoCode = localStorage.getItem("autoApplyPromoCode");
    if (autoCode) {
      localStorage.removeItem("autoApplyPromoCode");
      applyPromotion(autoCode, subtotal)
        .catch((error: unknown) => {
          toast.error(promotionError(error));
          return syncCheckoutPromotions(subtotal);
        })
        .catch((error: unknown) => toast.error(promotionError(error)));
    } else {
      syncCheckoutPromotions(subtotal).catch((error: unknown) =>
        toast.error(promotionError(error)),
      );
    }
  }, [
    ready,
    availablePromotions,
    subtotal,
    applyPromotion,
    syncCheckoutPromotions,
  ]);

  const orders = rankPromotions(
    availablePromotions?.orderPromotions ?? [],
    subtotal,
  );
  const orderId = appliedPromotion?.orderPromotionId;
  const voucherId = appliedPromotion?.customerVoucherId;
  const selectedOrder = orders.find(
    (p) => p.eligible && p.item.orderPromotionId === orderId,
  );
  const voucherBase = Math.max(
    0,
    subtotal - (selectedOrder?.actualDiscount ?? 0),
  );
  const vouchers = rankPromotions(
    availablePromotions?.customerVouchers ?? [],
    voucherBase,
  );
  const select = async (
    group: "orderPromotionId" | "customerVoucherId",
    item: AvailablePromotion | null | undefined,
  ) => {
    try {
      await syncCheckoutPromotions(subtotal, {
        ...promotionChoices,
        [group]:
          item === null ? null : (item?.orderPromotionId ?? item?.voucherId),
      });
    } catch (error) {
      toast.error(promotionError(error));
    }
  };
  const currentResult =
    discountResult?.orderValue === subtotal ? discountResult : null;
  return (
    <section
      className="my-5 space-y-3 rounded-xl border border-red-100 bg-red-50/30 p-4"
      aria-busy={loading}
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Ticket className="size-4 text-[#b51c00]" />
        Ưu đãi chương trình
      </h3>
      <PromotionOptions
        title="Ưu đãi hóa đơn"
        entries={orders}
        selectedId={orderId}
        excluded={promotionChoices.orderPromotionId === null}
        loading={loading || !ready}
        onSelect={(item) => select("orderPromotionId", item)}
      />
      <PromotionOptions
        title="Voucher của bạn"
        entries={vouchers}
        selectedId={voucherId}
        excluded={promotionChoices.customerVoucherId === null}
        loading={loading || !ready}
        onSelect={(item) => select("customerVoucherId", item)}
      />
      <label className="block text-xs" htmlFor={inputId}>
        Hoặc nhập mã khuyến mãi
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          disabled={loading || !ready}
          className="h-11 min-w-0 flex-1 rounded-lg border bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-[#b51c00]"
          placeholder="Mã chương trình"
        />
        <Button
          type="button"
          variant="outline"
          disabled={!code.trim() || loading || !ready}
          onClick={async () => {
            try {
              await applyPromotion(code, subtotal);
            } catch (error) {
              toast.error(promotionError(error));
            }
          }}
        >
          Áp dụng
        </Button>
      </div>
      <p className="text-xs leading-5 text-green-800" aria-live="polite">
        {loading
          ? "Đang tính ưu đãi…"
          : `Hóa đơn: −${promotionMoney(currentResult?.orderDiscount ?? 0)} · Voucher: −${promotionMoney(currentResult?.voucherDiscount ?? 0)}`}
      </p>
    </section>
  );
};
export default CheckoutPromotions;
