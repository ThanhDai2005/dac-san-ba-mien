import OrderPromotion from "../../../../models/orderPromotion.model.js";
import CustomerVoucher from "../../../../models/customerVoucher.model.js";
import Customer from "../../../../models/customer.model.js";
import Promotion from "../../../../models/promotion.model.js";
import { discountFor } from "../../../../helpers/productPromotion.js";
import logger from "../../../../config/logger.js";

const activeFilter = () => ({
  deleted: false,
  status: "active",
  startDate: { $lte: new Date() },
  endDate: { $gte: new Date() },
});
const active = (parent) =>
  parent &&
  !parent.deleted &&
  parent.status === "active" &&
  parent.startDate <= new Date() &&
  parent.endDate >= new Date();
// Dùng chung cho xem trước và checkout để hai nơi tính cùng một mức giảm.
export const resolveCheckoutPromotions = async ({
  customerId,
  orderValue,
  orderPromotionId,
  customerVoucherId,
}) => {
  let orderRule = null,
    voucher = null,
    orderDiscount = 0,
    voucherDiscount = 0;
  if (orderPromotionId) {
    orderRule = await OrderPromotion.findOne({
      _id: orderPromotionId,
      deleted: false,
    })
      .populate({ path: "promotionId" })
      .lean();
    if (!orderRule || !active(orderRule.promotionId))
      return { status: 409, message: "Ưu đãi hóa đơn đã ngưng hoặc hết hạn" };
    if (
      orderRule.usageLimit != null &&
      orderRule.usedCount >= orderRule.usageLimit
    )
      return { status: 409, message: "Bậc hóa đơn đã hết lượt dùng" };
    if (orderValue < orderRule.minOrderValue)
      return {
        status: 400,
        message: `Ưu đãi hóa đơn yêu cầu tiền hàng tối thiểu ${orderRule.minOrderValue.toLocaleString("vi-VN")}đ (không gồm phí vận chuyển). Cần mua thêm ${(orderRule.minOrderValue - orderValue).toLocaleString("vi-VN")}đ để áp dụng.`,
      };
    if (
      orderRule.maxOrderValue != null &&
      orderValue >= orderRule.maxOrderValue
    )
      return {
        status: 400,
        message: `Ưu đãi hóa đơn chỉ áp dụng cho tiền hàng từ ${orderRule.minOrderValue.toLocaleString("vi-VN")}đ đến dưới ${orderRule.maxOrderValue.toLocaleString("vi-VN")}đ (không gồm phí vận chuyển).`,
      };
    orderDiscount = discountFor(
      orderValue,
      orderRule.discountType ? orderRule : orderRule.promotionId,
    );
  }
  if (customerVoucherId) {
    voucher = await CustomerVoucher.findOne({
      _id: customerVoucherId,
      customerId,
      isUsed: false,
      deleted: false,
    })
      .populate({ path: "promotionId" })
      .lean();
    if (
      !voucher ||
      !active(voucher.promotionId) ||
      !voucher.promotionId.voucherConfig
    )
      return {
        status: 409,
        message:
          "Voucher không thuộc khách hàng, đã dùng hoặc không còn hiệu lực",
      };
    const config = voucher.promotionId.voucherConfig;
    const voucherBase = orderValue - orderDiscount;
    if (voucherBase < config.minOrderValue)
      return {
        status: 400,
        message: `Voucher yêu cầu tiền hàng sau giảm hóa đơn tối thiểu ${config.minOrderValue.toLocaleString("vi-VN")}đ (không gồm phí vận chuyển). Cần thêm ${(config.minOrderValue - voucherBase).toLocaleString("vi-VN")}đ tiền hàng sau giảm hóa đơn để áp dụng.`,
      };
    voucherDiscount = discountFor(voucherBase, config);
  }
  return {
    orderRule,
    voucher,
    orderDiscount,
    voucherDiscount,
    discountAmount: orderDiscount + voucherDiscount,
  };
};

// [GET] /api/v1/promotion/available
export const getAvailablePromotions = async (req, res) => {
  try {
    const customer = await Customer.findOne({ userId: req.user._id });
    if (!customer)
      return res.status(400).json({ message: "Không tìm thấy khách hàng" });
    const [orders, vouchers] = await Promise.all([
      OrderPromotion.find({ deleted: false })
        .populate({ path: "promotionId", match: activeFilter() })
        .sort({ minOrderValue: 1 })
        .lean(),
      CustomerVoucher.find({
        customerId: customer._id,
        isUsed: false,
        deleted: false,
      })
        .populate({ path: "promotionId", match: activeFilter() })
        .lean(),
    ]);
    res.status(200).json({
      message: "Lấy ưu đãi khả dụng thành công",
      data: {
        orderPromotions: orders
          .filter(
            (o) =>
              o.promotionId &&
              (o.usageLimit == null || o.usedCount < o.usageLimit),
          )
          .map((o) => ({
            type: "orderPromotion",
            orderPromotionId: o._id,
            minOrderValue: o.minOrderValue,
            maxOrderValue: o.maxOrderValue,
            promotion: {
              ...o.promotionId,
              discountType: o.discountType ?? o.promotionId.discountType,
              discountValue: o.discountValue ?? o.promotionId.discountValue,
              maxDiscountAmount: o.maxDiscountAmount,
              usageLimit: o.usageLimit,
              usedCount: o.usedCount,
            },
          })),
        customerVouchers: vouchers
          .filter((v) => v.promotionId?.voucherConfig)
          .map((v) => ({
            type: "customerVoucher",
            voucherId: v._id,
            minOrderValue: v.promotionId.voucherConfig.minOrderValue,
            promotion: { ...v.promotionId, ...v.promotionId.voucherConfig },
          })),
      },
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi getAvailablePromotions", error, {
      userId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [POST] /api/v1/promotion/calculate
export const calculateDiscount = async (req, res) => {
  try {
    const { orderValue, orderPromotionId, customerVoucherId } = req.body;
    if (
      typeof orderValue !== "number" ||
      !Number.isFinite(orderValue) ||
      orderValue <= 0
    )
      return res.status(400).json({ message: "Giá trị đơn hàng không hợp lệ" });
    const customer = await Customer.findOne({ userId: req.user._id });
    if (!customer)
      return res.status(400).json({ message: "Không tìm thấy khách hàng" });
    const result = await resolveCheckoutPromotions({
      customerId: customer._id,
      orderValue,
      orderPromotionId,
      customerVoucherId,
    });
    if (result.status)
      return res.status(result.status).json({ message: result.message });
    const selected =
      result.voucher?.promotionId || result.orderRule?.promotionId;
    res.status(200).json({
      message: "Tính giảm giá thành công",
      data: {
        orderValue,
        discountAmount: result.discountAmount,
        finalAmount: orderValue - result.discountAmount,
        orderDiscount: result.orderDiscount,
        voucherDiscount: result.voucherDiscount,
        appliedPromo: selected
          ? {
              type: result.voucher ? "customerVoucher" : "orderPromotion",
              code: selected.code,
              title: selected.title,
            }
          : null,
      },
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi calculateDiscount", error, {
      userId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [GET] /api/v1/promotion/collectible
export const getCollectibleVouchers = async (req, res) => {
  try {
    const customer = await Customer.findOne({ userId: req.user._id });
    if (!customer)
      return res.status(400).json({ message: "Không tìm thấy khách hàng" });
    const vouchers = await CustomerVoucher.find({
      customerId: customer._id,
      isUsed: false,
      deleted: false,
    })
      .populate({ path: "promotionId", match: activeFilter() })
      .lean();
    res.status(200).json({
      message: "Lấy voucher đã phát thành công",
      data: vouchers
        .filter((v) => v.promotionId?.voucherConfig)
        .map((v) => ({
          promotion: { ...v.promotionId, ...v.promotionId.voucherConfig },
          isCollected: true,
        })),
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi getCollectibleVouchers", error, {
      userId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [POST] /api/v1/promotion/collect/:promotionId
export const collectVoucher = async (req, res) => {
  try {
    const customer = await Customer.findOne({ userId: req.user._id });
    const parent = await Promotion.findOne({
      _id: req.params.promotionId,
      ...activeFilter(),
      voucherConfig: { $ne: null },
    });
    const voucher =
      customer &&
      parent &&
      (await CustomerVoucher.exists({
        promotionId: parent._id,
        customerId: customer._id,
        deleted: false,
        isUsed: false,
      }));
    if (!voucher)
      return res
        .status(403)
        .json({ message: "Voucher chỉ dành cho khách hàng được phát hành" });
    res.status(200).json({
      message: "Voucher đã có trong tài khoản của bạn",
      data: { promotionId: parent._id },
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi collectVoucher", error, {
      userId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};
