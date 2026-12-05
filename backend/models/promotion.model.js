import mongoose from "mongoose";

// Cấu hình voucher dùng chung trong chương trình.
const voucherConfigSchema = new mongoose.Schema(
  {
    discountType: {
      type: String,
      enum: ["percentage", "fixed"],
      required: true,
    },
    discountValue: { type: Number, required: true, min: 0 },
    maxDiscountAmount: { type: Number, default: null, min: 0 },
    minOrderValue: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const promotionSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    description: { type: String, trim: true, default: "" },
    voucherConfig: {
      type: voucherConfigSchema,
      default: null,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },
    deleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

promotionSchema.index({
  deleted: 1,
  status: 1,
  startDate: 1,
  endDate: 1,
});

const Promotion = mongoose.model("Promotion", promotionSchema, "promotions");
export default Promotion;
