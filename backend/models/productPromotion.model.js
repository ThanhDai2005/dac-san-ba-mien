import mongoose from "mongoose";

const productPromotionItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    discountType: {
      type: String,
      enum: ["percentage", "fixed"],
      required: true,
    },
    discountValue: {
      type: Number,
      required: true,
      validate: {
        validator(value) {
          return (
            Number.isFinite(value) &&
            value > 0 &&
            (this.discountType !== "percentage" || value <= 100)
          );
        },
        message: "Mức giảm phải lớn hơn 0; phần trăm tối đa 100%",
      },
    },
    maxDiscountAmount: { type: Number, default: null, min: 0 },
  },
  { _id: false },
);

const productPromotionSchema = new mongoose.Schema(
  {
    promotionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Promotion",
      required: true,
      index: true,
    },
    items: {
      type: [productPromotionItemSchema],
      required: true,
      validate: {
        validator: (items) =>
          items.length > 0 &&
          new Set(items.map((item) => item.productId?.toString())).size ===
            items.length,
        message: "Chọn ít nhất một món ăn và không chọn trùng món",
      },
    },
    // Một lượt là một đơn áp dụng nhóm ưu đãi, kể cả khi có nhiều món.
    usageLimit: { type: Number, default: null, min: 1 },
    usedCount: { type: Number, default: 0, min: 0 },
    deleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

productPromotionSchema.index({ "items.productId": 1 });

const ProductPromotion = mongoose.model(
  "ProductPromotion",
  productPromotionSchema,
  "productPromotions",
);
export default ProductPromotion;
