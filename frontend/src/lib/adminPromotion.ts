import type { DiscountConfig, PromotionProgram } from "@/types/adminPromotion";

export const promotionMoney = (amount: number) =>
  Math.round(amount).toLocaleString("vi-VN") + " ₫";
export const promotionDate = (date: string) =>
  new Date(date).toLocaleString("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  });
export const promotionAvailability = (item: PromotionProgram, now: number) =>
  now > +new Date(item.endDate)
    ? "Đã hết hạn"
    : item.status !== "active"
      ? "Ngưng áp dụng"
      : now < +new Date(item.startDate)
        ? "Sắp diễn ra"
        : "Đang diễn ra";
export const promotionPrice = (price: number, config: DiscountConfig) => {
  let discount =
    config.discountType === "percentage"
      ? (price * config.discountValue) / 100
      : config.discountValue;
  if (config.maxDiscountAmount != null)
    discount = Math.min(discount, config.maxDiscountAmount);
  return Math.max(0, price - Math.round(discount));
};
export const promotionDiscount = (config: DiscountConfig) =>
  (config.discountType === "percentage"
    ? config.discountValue + "%"
    : promotionMoney(config.discountValue)) +
  (config.maxDiscountAmount != null
    ? " · tối đa " + promotionMoney(config.maxDiscountAmount)
    : "");
export const promotionError = (error: unknown) => {
  if (typeof error === "object" && error && "response" in error) {
    const response = error.response as { data?: { message?: string } };
    if (response.data?.message) return response.data.message;
  }
  return error instanceof Error
    ? error.message
    : "Không thể thực hiện thao tác. Vui lòng thử lại.";
};
