import ProductPromotion from "../models/productPromotion.model.js";
import Product from "../models/product.model.js";

export const discountFor = (amount, config) => {
  let discount =
    config.discountType === "percentage"
      ? (amount * config.discountValue) / 100
      : config.discountValue;
  if (config.maxDiscountAmount != null)
    discount = Math.min(discount, config.maxDiscountAmount);
  return Math.min(amount, Math.max(0, Math.round(discount)));
};

// Đọc chương trình cũ với mức giảm chung; lần lưu tiếp theo sẽ ghi items.
export const getProductPromotionItems = (rule) => {
  if (Array.isArray(rule.items)) return rule.items;
  const config = rule.discountType ? rule : rule.promotionId;
  return (rule.productIds || []).map((productId) => ({
    productId,
    discountType: config.discountType,
    discountValue: config.discountValue,
    maxDiscountAmount: config.maxDiscountAmount ?? null,
  }));
};

// Compare actual VND savings, including caps, across all active programs.
export const getActiveProductPromotions = async (productIds) => {
  const now = new Date();
  const rules = await ProductPromotion.find({
    $or: [
      { "items.productId": { $in: productIds } },
      { productIds: { $in: productIds } },
    ],
    deleted: false,
  })
    .populate({
      path: "promotionId",
      match: {
        deleted: false,
        status: "active",
        startDate: { $lte: now },
        endDate: { $gte: now },
      },
    })
    .sort({ _id: 1 })
    .lean();
  const products = await Product.find({
    _id: { $in: productIds },
    deleted: false,
  })
    .select("price")
    .lean();
  const prices = new Map(products.map((p) => [p._id.toString(), p.price]));
  const result = {};
  for (const rule of rules) {
    const parent = rule.promotionId;
    if (
      !parent ||
      (rule.usageLimit != null && rule.usedCount >= rule.usageLimit)
    )
      continue;
    for (const config of getProductPromotionItems(rule)) {
      const key = config.productId.toString(),
        price = prices.get(key);
      if (price == null) continue;
      const discount = discountFor(price, config);
      if (
        discount <= 0 ||
        (result[key] && result[key].discountAmount >= discount)
      )
        continue;
      result[key] = {
        _id: rule._id,
        promotionId: parent._id,
        title: parent.title,
        code: parent.code,
        discountType: config.discountType,
        discountValue: config.discountValue,
        maxDiscountAmount: config.maxDiscountAmount,
        endDate: parent.endDate,
        originalPrice: price,
        discountedPrice: price - discount,
        discountAmount: discount,
      };
    }
  }
  return result;
};
export const getEffectivePrice = async (productId, originalPrice) => {
  const map = await getActiveProductPromotions([productId]);
  return map[productId.toString()]?.discountedPrice ?? originalPrice;
};
