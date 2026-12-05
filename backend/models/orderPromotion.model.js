import mongoose from "mongoose";

const orderPromotionSchema = new mongoose.Schema(
  {
    promotionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Promotion",
      required: true,
      index: true,
    },
    minOrderValue: {
      type: Number,
      required: true,
      min: 0,
    },
    maxOrderValue: { type: Number, default: null, min: 0 },
    discountType: {
      type: String,
      enum: ["percentage", "fixed"],
      required: true,
    },
    discountValue: { type: Number, min: 0, required: true },
    maxDiscountAmount: { type: Number, default: null, min: 0 },
    usageLimit: { type: Number, default: null, min: 1 },
    usedCount: { type: Number, default: 0, min: 0 },
    deleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

const OrderPromotion = mongoose.model(
  "OrderPromotion",
  orderPromotionSchema,
  "orderPromotions",
);
export default OrderPromotion;
