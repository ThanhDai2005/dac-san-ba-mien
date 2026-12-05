import { create } from "zustand";
import { promotionService } from "@/services/promotionService";
import type { PromotionState } from "@/types/store";
import type { AvailablePromotion } from "@/types/promotion";
import { rankPromotions } from "@/lib/promotion";

let checkoutRequestId = 0;

export const usePromotionStore = create<PromotionState>((set, get) => ({
  promotionChoices: {},
  availablePromotions: null,
  collectibleVouchers: [],
  appliedPromotion: null,
  discountResult: null,
  loading: false,
  collectLoading: false,

  getCollectibleVouchers: async () => {
    set({ loading: true });
    try {
      const response = await promotionService.getCollectible();
      set({ collectibleVouchers: response.data, loading: false });
    } catch (error) {
      console.error("Lỗi khi lấy danh sách voucher:", error);
      set({ loading: false });
      throw error;
    }
  },

  collectVoucher: async (promotionId: string) => {
    set({ collectLoading: true });
    try {
      await promotionService.collectVoucher(promotionId);
      // Cập nhật local state: đánh dấu voucher này đã collected
      set((state) => ({
        collectibleVouchers: state.collectibleVouchers.map((v) =>
          v.promotion._id === promotionId ? { ...v, isCollected: true } : v,
        ),
        collectLoading: false,
      }));
    } catch (error) {
      console.error("Lỗi khi thu thập voucher:", error);
      set({ collectLoading: false });
      throw error;
    }
  },

  getAvailablePromotions: async () => {
    try {
      set({ loading: true });
      const response = await promotionService.getAvailable();
      set({ availablePromotions: response.data, loading: false });
    } catch (error) {
      console.error("Lỗi khi lấy danh sách khuyến mãi:", error);
      set({ loading: false });
      throw error;
    }
  },

  // undefined tự chọn đề xuất, null bỏ nhóm, string giữ lựa chọn của khách.
  syncCheckoutPromotions: async (orderValue, choices, available) => {
    const requestId = ++checkoutRequestId;
    const selection = { ...(choices ?? get().promotionChoices) };
    set({ loading: true, promotionChoices: selection });
    try {
      const promotions: NonNullable<PromotionState["availablePromotions"]> =
        available ??
        get().availablePromotions ??
        (await promotionService.getAvailable()).data;
      if (requestId !== checkoutRequestId) return;
      if (orderValue <= 0) {
        set({ appliedPromotion: null, discountResult: null, loading: false });
        return;
      }
      const orders = rankPromotions(promotions.orderPromotions, orderValue);
      const order =
        selection.orderPromotionId === null
          ? undefined
          : (orders.find(
              (p) =>
                p.eligible &&
                p.item.orderPromotionId === selection.orderPromotionId,
            ) ?? orders.find((p) => p.eligible));
      if (
        selection.orderPromotionId &&
        order?.item.orderPromotionId !== selection.orderPromotionId
      ) {
        selection.orderPromotionId = undefined;
      }
      const voucherBase = orderValue - (order?.actualDiscount ?? 0);
      const vouchers = rankPromotions(promotions.customerVouchers, voucherBase);
      const voucher =
        selection.customerVoucherId === null
          ? undefined
          : (vouchers.find(
              (p) =>
                p.eligible && p.item.voucherId === selection.customerVoucherId,
            ) ?? vouchers.find((p) => p.eligible));
      if (
        selection.customerVoucherId &&
        voucher?.item.voucherId !== selection.customerVoucherId
      ) {
        selection.customerVoucherId = undefined;
      }
      const selected = voucher?.item ?? order?.item;
      if (!selected) {
        set({
          appliedPromotion: null,
          discountResult: null,
          promotionChoices: selection,
          availablePromotions: promotions,
          loading: false,
        });
        return;
      }
      const orderPromotionId = order?.item.orderPromotionId;
      const customerVoucherId = voucher?.item.voucherId;
      const response = await promotionService.calculate(
        orderValue,
        orderPromotionId,
        customerVoucherId,
      );
      if (requestId !== checkoutRequestId) return;
      set({
        appliedPromotion: {
          type: selected.type,
          orderPromotionId,
          customerVoucherId,
          code: selected.promotion.code,
          title: selected.promotion.title,
          discountAmount: response.data.discountAmount,
        },
        promotionChoices: selection,
        discountResult: response.data,
        availablePromotions: promotions,
        loading: false,
      });
    } catch (error) {
      if (requestId !== checkoutRequestId) return;
      console.error("Lỗi khi cập nhật ưu đãi thanh toán:", error);
      set({ appliedPromotion: null, discountResult: null, loading: false });
      throw error;
    }
  },

  applyPromotion: async (code: string, orderValue: number) => {
    const requestId = ++checkoutRequestId;
    set({ loading: true });
    try {
      const response = await promotionService.getAvailable();
      if (requestId !== checkoutRequestId) return;
      const promotions = response.data as NonNullable<
        PromotionState["availablePromotions"]
      >;
      const choices = get().promotionChoices;
      const orders = rankPromotions(promotions.orderPromotions, orderValue);
      const order =
        choices.orderPromotionId === null
          ? undefined
          : (orders.find(
              (p) =>
                p.eligible &&
                p.item.orderPromotionId === choices.orderPromotionId,
            ) ?? orders.find((p) => p.eligible));
      const voucherBase = orderValue - (order?.actualDiscount ?? 0);
      const normalizedCode = code.trim().toUpperCase();
      const matchingVouchers = rankPromotions(
        promotions.customerVouchers,
        voucherBase,
      ).filter((p) => p.item.promotion.code.toUpperCase() === normalizedCode);
      const matches = matchingVouchers.length
        ? matchingVouchers
        : orders.filter(
            (p) => p.item.promotion.code.toUpperCase() === normalizedCode,
          );
      if (!matches.length) {
        throw new Error(
          "Mã khuyến mãi không tồn tại, đã hết hiệu lực hoặc không khả dụng cho bạn",
        );
      }
      const matched = matches.find((p) => p.eligible);
      if (!matched) {
        const closest = [...matches].sort(
          (a, b) => a.shortfall - b.shortfall,
        )[0];
        const baseLabel =
          closest.item.type === "customerVoucher"
            ? "tiền hàng sau giảm hóa đơn"
            : "tiền hàng";
        throw new Error(
          "Mã " +
            normalizedCode +
            ": " +
            closest.reason +
            " Tính trên " +
            baseLabel +
            ", không gồm phí vận chuyển.",
        );
      }
      await get().syncCheckoutPromotions(
        orderValue,
        {
          ...choices,
          ...(matched.item.type === "orderPromotion"
            ? { orderPromotionId: matched.item.orderPromotionId }
            : { customerVoucherId: matched.item.voucherId }),
        },
        promotions,
      );
    } catch (error) {
      console.error("Lỗi khi áp dụng mã khuyến mãi:", error);
      if (requestId === checkoutRequestId) set({ loading: false });
      throw error;
    }
  },

  applyPromotionById: async (
    selectedPromo: AvailablePromotion,
    orderValue: number,
  ) => {
    const choices = get().promotionChoices;
    await get().syncCheckoutPromotions(orderValue, {
      ...choices,
      ...(selectedPromo.type === "orderPromotion"
        ? { orderPromotionId: selectedPromo.orderPromotionId }
        : { customerVoucherId: selectedPromo.voucherId }),
    });
  },

  calculateDiscount: async (
    orderValue,
    orderPromotionId,
    customerVoucherId,
  ) => {
    set({ loading: true });
    try {
      const response = await promotionService.calculate(
        orderValue,
        orderPromotionId,
        customerVoucherId,
      );
      const result = response.data;
      set({ discountResult: result, loading: false });
      return result;
    } catch (error) {
      console.error("Lỗi khi tính giảm giá:", error);
      set({ loading: false });
      throw error;
    }
  },

  clearPromotion: () => {
    ++checkoutRequestId;
    set({
      appliedPromotion: null,
      discountResult: null,
      promotionChoices: {},
      availablePromotions: null,
      loading: false,
    });
  },
}));
