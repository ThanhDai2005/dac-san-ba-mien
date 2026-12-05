import type { AvailablePromotion, RankedPromotion } from "@/types/promotion";

// Cùng cách làm tròn, giới hạn và thứ tự tính với discountFor ở backend.
export const rankPromotions = (
  promotions: AvailablePromotion[],
  baseAmount: number,
  now = Date.now(),
): RankedPromotion[] =>
  promotions
    .map((item) => {
      const config = item.promotion;
      const minimum = item.minOrderValue ?? 0;
      const shortfall = Math.max(0, minimum - baseAmount);
      let reason = "";
      if (config.deleted || config.status !== "active") {
        reason = "Ưu đãi đã ngưng áp dụng";
      } else if (+new Date(config.startDate) > now) {
        reason = "Ưu đãi chưa bắt đầu";
      } else if (+new Date(config.endDate) < now) {
        reason = "Ưu đãi đã hết hạn";
      } else if (
        item.type === "orderPromotion" &&
        config.usageLimit != null &&
        config.usedCount >= config.usageLimit
      ) {
        reason = "Ưu đãi đã hết lượt dùng";
      } else if (shortfall > 0) {
        reason = `Tiền hàng tối thiểu ${minimum.toLocaleString("vi-VN")}đ. Mua thêm ${shortfall.toLocaleString("vi-VN")}đ để áp dụng.`;
      } else if (
        item.maxOrderValue != null &&
        baseAmount >= item.maxOrderValue
      ) {
        reason = `Chỉ áp dụng cho tiền hàng dưới ${item.maxOrderValue.toLocaleString("vi-VN")}đ.`;
      }
      let discount =
        config.discountType === "percentage"
          ? (baseAmount * config.discountValue) / 100
          : config.discountValue;
      if (config.maxDiscountAmount != null) {
        discount = Math.min(discount, config.maxDiscountAmount);
      }
      discount = Math.min(baseAmount, Math.max(0, Math.round(discount)));
      if (!reason && discount <= 0)
        reason = "Chưa có tiền hàng để áp dụng ưu đãi";
      return {
        item,
        eligible: !reason,
        actualDiscount: reason ? 0 : discount,
        shortfall,
        reason,
      };
    })
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        b.actualDiscount - a.actualDiscount ||
        a.shortfall - b.shortfall ||
        +new Date(a.item.promotion.endDate) -
          +new Date(b.item.promotion.endDate) ||
        (a.item.orderPromotionId ?? a.item.voucherId ?? "").localeCompare(
          b.item.orderPromotionId ?? b.item.voucherId ?? "",
        ),
    );
