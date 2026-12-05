import ProductPromotion from "../../../../models/productPromotion.model.js";
import { getActiveProductPromotions } from "../../../../helpers/productPromotion.js";
import { resolveCheckoutPromotions } from "./promotion.controller.js";
import Order from "../../../../models/order.model.js";
import Product from "../../../../models/product.model.js";
import OrderPromotion from "../../../../models/orderPromotion.model.js";
import CustomerVoucher from "../../../../models/customerVoucher.model.js";
import Promotion from "../../../../models/promotion.model.js";
import Customer from "../../../../models/customer.model.js";
import Cart from "../../../../models/cart.model.js";
import Review from "../../../../models/review.model.js";
import crypto from "crypto";
import { createMoMoPayment } from "../../../../helpers/momo.js";
import {
  createVNPAYPayment,
  verifyVNPAYCallback,
} from "../../../../helpers/vnpay.js";
import { sendEmail } from "../../../../helpers/mailer.js";
import { orderConfirmationTemplate } from "../../../../helpers/orderConfirmation.template.js";
import logger from "../../../../config/logger.js";

// [POST] /api/v1/order
export const create = async (req, res) => {
  const reservedProducts = [];
  const reservedProductPromotions = [];
  let reservedOrderPromotionId = null;
  let reservedVoucherId = null;
  let pendingOrderId = null;
  let orderSaved = false;
  let restored = false;
  // Chỉ hoàn những phần request này đã trừ khi chưa lưu được đơn.
  const restoreCheckout = async () => {
    if (orderSaved || restored) return;
    restored = true;
    const updates = reservedProducts.map((item) =>
      Product.updateOne(
        { _id: item.productId, deleted: false },
        { $inc: { stock: item.quantity } },
      ),
    );
    for (const promotionId of reservedProductPromotions) {
      updates.push(
        ProductPromotion.updateOne(
          { _id: promotionId, deleted: false, usedCount: { $gt: 0 } },
          { $inc: { usedCount: -1 } },
        ),
      );
    }
    if (reservedOrderPromotionId) {
      updates.push(
        OrderPromotion.updateOne(
          {
            _id: reservedOrderPromotionId,
            deleted: false,
            usedCount: { $gt: 0 },
          },
          { $inc: { usedCount: -1 } },
        ),
      );
    }
    if (reservedVoucherId) {
      updates.push(
        CustomerVoucher.updateOne(
          {
            _id: reservedVoucherId,
            deleted: false,
            orderId: pendingOrderId,
            isUsed: true,
          },
          { $set: { isUsed: false, usedAt: null, orderId: null } },
        ),
      );
    }
    const results = await Promise.allSettled(updates);
    for (const result of results) {
      if (result.status === "rejected") {
        logger.logError(
          "Lỗi khi hoàn kho hoặc ưu đãi cho đơn chưa lưu",
          result.reason,
          {
            userId: req.user?._id,
            orderId: pendingOrderId,
            endpoint: req.originalUrl,
          },
        );
      }
    }
  };
  try {
    const {
      items,
      shippingAddress,
      paymentMethod = "COD",
      orderPromotionId,
      customerVoucherId,
    } = req.body;
    if (!Array.isArray(items) || !items.length)
      return res
        .status(400)
        .json({ message: "Danh sách sản phẩm không hợp lệ" });
    if (
      !shippingAddress ||
      !shippingAddress.recipient ||
      !shippingAddress.phone ||
      !shippingAddress.address
    )
      return res
        .status(400)
        .json({ message: "Thông tin giao hàng không hợp lệ" });
    if (!["COD", "MOMO", "VNPAY"].includes(paymentMethod))
      return res
        .status(400)
        .json({ message: "Phương thức thanh toán không hợp lệ" });
    const orderItems = [];
    for (const item of items) {
      if (
        !item ||
        !item.productId ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1
      )
        return res
          .status(400)
          .json({ message: "Sản phẩm hoặc số lượng không hợp lệ" });
      const productId = String(item.productId).toLowerCase();
      const existingItem = orderItems.find(
        (orderItem) => orderItem.productId === productId,
      );
      if (existingItem) {
        existingItem.quantity += item.quantity;
      } else {
        orderItems.push({ productId, quantity: item.quantity });
      }
    }
    const customer = await Customer.findOne({ userId: req.user._id });
    if (!customer) {
      return res.status(400).json({ message: "Không tìm thấy khách hàng" });
    }
    const products = await Product.find({
      _id: { $in: orderItems.map((item) => item.productId) },
      deleted: false,
      status: "active",
    }).lean();
    if (products.length !== orderItems.length) {
      return res.status(404).json({
        message: "Có sản phẩm không tồn tại hoặc đã ngừng kinh doanh",
      });
    }
    if (
      products.some(
        (product) =>
          product.stock <
          orderItems.find((item) => item.productId === product._id.toString())
            .quantity,
      )
    ) {
      return res.status(409).json({ message: "Sản phẩm không đủ tồn kho" });
    }
    const promoMap = await getActiveProductPromotions(
      products.map((product) => product._id),
    );
    const normalizedItems = products.map((product) => ({
      productId: product._id,
      quantity: orderItems.find(
        (item) => item.productId === product._id.toString(),
      ).quantity,
      originalPrice: product.price,
      price: promoMap[product._id.toString()]?.discountedPrice ?? product.price,
      productPromotionId: promoMap[product._id.toString()]?._id ?? null,
    }));
    const subtotal = normalizedItems.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );
    const result = await resolveCheckoutPromotions({
      customerId: customer._id,
      orderValue: subtotal,
      orderPromotionId,
      customerVoucherId,
    });
    if (result.status) {
      return res.status(result.status).json({ message: result.message });
    }
    const order = new Order({
      customerId: customer._id,
      items: normalizedItems,
      shippingAddress,
      paymentMethod,
      paymentStatus: "Pending",
      orderStatus: "Pending",
      shippingFee: 30000,
      orderPromotionId: result.orderRule?._id ?? null,
      customerVoucherId: result.voucher?._id ?? null,
      discountAmount: result.discountAmount,
      totalAmount: subtotal + 30000 - result.discountAmount,
      promotionSnapshot: {
        orderDiscount: result.orderDiscount,
        voucherDiscount: result.voucherDiscount,
        orderCode: result.orderRule?.promotionId.code,
        voucherCode: result.voucher?.promotionId.code,
      },
    });
    await order.validate();
    pendingOrderId = order._id;
    const ruleIds = [
      ...new Set(
        Object.values(promoMap).map((promotion) => promotion._id.toString()),
      ),
    ];
    const parentIds = new Set(
      Object.values(promoMap).map((promotion) =>
        promotion.promotionId.toString(),
      ),
    );
    if (result.orderRule)
      parentIds.add(result.orderRule.promotionId._id.toString());
    if (result.voucher)
      parentIds.add(result.voucher.promotionId._id.toString());
    for (const promotionId of parentIds) {
      const now = new Date();
      const promotion = await Promotion.exists({
        _id: promotionId,
        deleted: false,
        status: "active",
        startDate: { $lte: now },
        endDate: { $gte: now },
      });
      if (!promotion) {
        return res.status(409).json({
          message: "Chương trình vừa thay đổi hoặc đã hết hạn",
        });
      }
    }
    for (const productPromotionId of ruleIds) {
      const usage = await ProductPromotion.updateOne(
        {
          _id: productPromotionId,
          deleted: false,
          $or: [
            { usageLimit: null },
            { $expr: { $lt: ["$usedCount", "$usageLimit"] } },
          ],
        },
        { $inc: { usedCount: 1 } },
      );
      if (!usage.modifiedCount) {
        await restoreCheckout();
        return res.status(409).json({
          message: "Ưu đãi sản phẩm vừa hết lượt sử dụng",
        });
      }
      reservedProductPromotions.push(productPromotionId);
    }
    if (result.orderRule) {
      const usage = await OrderPromotion.updateOne(
        {
          _id: result.orderRule._id,
          deleted: false,
          $or: [
            { usageLimit: null },
            { $expr: { $lt: ["$usedCount", "$usageLimit"] } },
          ],
        },
        { $inc: { usedCount: 1 } },
      );
      if (!usage.modifiedCount) {
        await restoreCheckout();
        return res
          .status(409)
          .json({ message: "Bậc hóa đơn vừa hết lượt sử dụng" });
      }
      reservedOrderPromotionId = result.orderRule._id;
    }
    for (const item of normalizedItems) {
      const stock = await Product.updateOne(
        {
          _id: item.productId,
          deleted: false,
          status: "active",
          stock: { $gte: item.quantity },
        },
        { $inc: { stock: -item.quantity } },
      );
      if (!stock.modifiedCount) {
        await restoreCheckout();
        return res.status(409).json({ message: "Sản phẩm không đủ tồn kho" });
      }
      reservedProducts.push(item);
    }
    if (result.voucher) {
      const used = await CustomerVoucher.updateOne(
        {
          _id: result.voucher._id,
          customerId: customer._id,
          deleted: false,
          isUsed: false,
        },
        { $set: { isUsed: true, usedAt: new Date(), orderId: order._id } },
      );
      if (!used.modifiedCount) {
        await restoreCheckout();
        return res.status(409).json({
          message: "Voucher đã được sử dụng trong đơn hàng khác",
        });
      }
      reservedVoucherId = result.voucher._id;
    }
    await order.save();
    orderSaved = true;
    const createdOrder = order;
    try {
      await Cart.updateOne(
        { customerId: customer._id },
        { $set: { items: [] } },
      );
    } catch (error) {
      logger.logWarning("Đơn đã được tạo nhưng chưa cập nhật được giỏ hàng", {
        orderId: createdOrder._id,
        message: error.message,
      });
    }
    const populatedOrder = await Order.findOne({ _id: createdOrder._id })
      .populate("customerId")
      .populate("items.productId", "name images price");
    try {
      if (req.user.email)
        await sendEmail(
          req.user.email,
          "Xác nhận đơn hàng - Đặc Sản Ba Miền",
          orderConfirmationTemplate(populatedOrder),
        );
    } catch (error) {
      logger.logWarning("Lỗi gửi email xác nhận đơn hàng", {
        orderId: createdOrder._id,
        message: error.message,
      });
    }
    // Chỉ gọi cổng thanh toán sau khi đã lưu đơn thành công.
    try {
      if (paymentMethod === "MOMO") {
        const payment = await createMoMoPayment(
          createdOrder,
          createdOrder.totalAmount,
        );
        if (payment)
          return res.status(201).json({
            message: "Tạo đơn hàng thành công",
            data: populatedOrder,
            paymentUrl: payment.payUrl,
          });
      } else if (paymentMethod === "VNPAY") {
        const paymentUrl = await createVNPAYPayment(
          createdOrder,
          createdOrder.totalAmount,
        );
        if (paymentUrl)
          return res.status(201).json({
            message: "Tạo đơn hàng thành công",
            data: populatedOrder,
            paymentUrl,
          });
      }
    } catch (error) {
      logger.logWarning("Tạo link thanh toán thất bại, có thể thanh toán lại", {
        orderId: createdOrder._id,
        message: error.message,
      });
    }
    res
      .status(201)
      .json({ message: "Tạo đơn hàng thành công", data: populatedOrder });
  } catch (error) {
    await restoreCheckout();
    logger.logError("Lỗi khi gọi create order", error, {
      userId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const momoCallback = async (req, res) => {
  try {
    const {
      partnerCode,
      orderId,
      requestId,
      amount,
      orderInfo,
      orderType,
      transId,
      resultCode,
      message,
      payType,
      responseTime,
      extraData,
      signature,
    } = req.body;

    const accessKey = process.env.MOMO_ACCESS_KEY;
    const secretkey = process.env.MOMO_SECRET_KEY;

    const rawSignature = `accessKey=${accessKey}&amount=${amount}&extraData=${extraData}&message=${message}&orderId=${orderId}&orderInfo=${orderInfo}&orderType=${orderType}&partnerCode=${partnerCode}&payType=${payType}&requestId=${requestId}&responseTime=${responseTime}&resultCode=${resultCode}&transId=${transId}`;

    const calculatedSignature = crypto
      .createHmac("sha256", secretkey)
      .update(rawSignature)
      .digest("hex");

    if (calculatedSignature !== signature) {
      return res.status(400).json({ message: "Sai chữ ký bảo mật" });
    }

    const realOrderId = orderId.split("_")[0];

    const order = await Order.findOne({ _id: realOrderId });
    if (!order) {
      return res.status(404).json({ message: "Không tìm thấy đơn hàng" });
    }

    if (order.paymentStatus !== "Pending") {
      return res
        .status(200)
        .json({ message: "Đơn hàng đã được xử lý từ trước" });
    }

    if (resultCode === 0) {
      await Order.updateOne(
        { _id: realOrderId },
        {
          paymentStatus: "Paid",
          orderStatus: "Processing",
        },
      );
      logger.logInfo("MoMo IPN: Thanh toán thành công", {
        orderId: realOrderId,
        transId: transId,
        amount: amount,
        endpoint: req.originalUrl,
      });
    } else {
      await Order.updateOne(
        { _id: realOrderId },
        {
          paymentStatus: "Failed",
        },
      );
      logger.logWarning("MoMo IPN: Thanh toán thất bại", {
        orderId: realOrderId,
        resultCode: resultCode,
        endpoint: req.originalUrl,
      });
    }

    return res.status(200).json({ message: "Đã xác nhận IPN" });
  } catch (error) {
    logger.logError("Lỗi khi xử lý MoMo IPN Callback", error, {
      orderId: req.body?.orderId,
      endpoint: req.originalUrl,
    });
    res.status(500).json({ message: "Lỗi hệ thống khi xử lý IPN" });
  }
};

// [GET] /api/v1/order/vnpay-ipn
export const vnpayIpn = async (req, res) => {
  try {
    const { isValid, responseCode, txnRef, amount } = verifyVNPAYCallback(
      req.query,
    );

    if (!isValid) {
      return res
        .status(200)
        .json({ RspCode: "97", Message: "Invalid signature" });
    }

    const realOrderId = txnRef.split("_")[0];

    const order = await Order.findOne({ _id: realOrderId });
    if (!order) {
      return res
        .status(200)
        .json({ RspCode: "01", Message: "Order not found" });
    }

    // So sánh amount với Math.round để tránh floating point
    if (Math.round(order.totalAmount) !== amount) {
      logger.logWarning("VNPAY: Amount mismatch", {
        orderId: realOrderId,
        expectedAmount: order.totalAmount,
        actualAmount: amount,
        endpoint: req.originalUrl,
      });
      return res.status(200).json({ RspCode: "04", Message: "Amount invalid" });
    }

    if (order.paymentStatus !== "Pending") {
      return res
        .status(200)
        .json({ RspCode: "02", Message: "Order already confirmed" });
    }

    if (responseCode === "00") {
      await Order.updateOne(
        { _id: realOrderId },
        { paymentStatus: "Paid", orderStatus: "Processing" },
      );
      logger.logInfo("VNPAY IPN: Thanh toán thành công", {
        orderId: realOrderId,
        responseCode: responseCode,
        amount: amount,
        endpoint: req.originalUrl,
      });
    } else {
      await Order.updateOne({ _id: realOrderId }, { paymentStatus: "Failed" });
      logger.logWarning("VNPAY IPN: Thanh toán thất bại", {
        orderId: realOrderId,
        responseCode: responseCode,
        endpoint: req.originalUrl,
      });
    }

    return res.status(200).json({ RspCode: "00", Message: "Confirm success" });
  } catch (error) {
    logger.logError("Lỗi khi xử lý VNPAY IPN Callback", error, {
      orderId: req.query?.vnp_TxnRef,
      endpoint: req.originalUrl,
    });
    return res.status(200).json({ RspCode: "99", Message: "Input error" });
  }
};

// [POST] /api/v1/order/:orderId/retry-payment
export const retryPayment = async (req, res) => {
  try {
    const orderId = req.params.orderId;
    const userId = req.user._id;

    const customer = await Customer.findOne({ userId: userId });
    if (!customer) {
      return res.status(400).json({
        message: "Không tìm thấy thông tin khách hàng",
      });
    }

    // Kiểm tra đơn hàng tồn tại và thuộc về customer
    const order = await Order.findOne({
      _id: orderId,
      customerId: customer._id,
    });

    if (!order) {
      return res.status(404).json({
        message: "Đơn hàng không tồn tại",
      });
    }

    // Chỉ cho phép retry payment với đơn hàng chưa thanh toán
    if (order.paymentStatus !== "Pending" && order.paymentStatus !== "Failed") {
      return res.status(400).json({
        message: "Đơn hàng đã được thanh toán hoặc không thể thanh toán",
      });
    }

    // Chỉ cho phép retry với đơn hàng chưa bị hủy
    if (order.orderStatus === "Cancelled") {
      return res.status(400).json({
        message: "Đơn hàng đã bị hủy, không thể thanh toán",
      });
    }

    // Chỉ hỗ trợ MoMo và VNPAY payment retry
    if (order.paymentMethod !== "MOMO" && order.paymentMethod !== "VNPAY") {
      return res.status(400).json({
        message: "Phương thức thanh toán không hỗ trợ thanh toán lại",
      });
    }

    if (order.paymentMethod === "MOMO") {
      const momoResponse = await createMoMoPayment(order, order.totalAmount);

      if (momoResponse) {
        return res.status(200).json({
          message: "Tạo link thanh toán lại thành công",
          paymentUrl: momoResponse.payUrl,
        });
      } else {
        return res
          .status(500)
          .json({ message: "Không thể tạo link thanh toán MoMo" });
      }
    } else if (order.paymentMethod === "VNPAY") {
      const vnpayResponse = await createVNPAYPayment(order, order.totalAmount);

      if (vnpayResponse) {
        return res.status(200).json({
          message: "Tạo link thanh toán lại thành công",
          paymentUrl: vnpayResponse,
        });
      } else {
        return res
          .status(500)
          .json({ message: "Không thể tạo link thanh toán VNPAY" });
      }
    }
  } catch (error) {
    logger.logError("Lỗi khi thanh toán lại đơn hàng", error, {
      userId: req.user?._id,
      orderId: req.params?.orderId,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [GET] /api/v1/order/my
export const myOrders = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const customer = await Customer.findOne({ userId: req.user._id });
    if (!customer) {
      return res.status(400).json({
        message: "Không tìm thấy thông tin khách hàng",
      });
    }

    const filter = { customerId: customer._id };

    if (req.query.orderStatus) {
      filter.orderStatus = req.query.orderStatus;
    }

    const [data, totalItems] = await Promise.all([
      Order.find(filter)
        .populate("items.productId", "name images price")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Order.countDocuments(filter),
    ]);

    res.status(200).json({
      message: "Lấy danh sách đơn hàng thành công",
      data: data,
      totalItems: totalItems,
      totalPages: Math.ceil(totalItems / limit),
    });
  } catch (error) {
    logger.logError("Lỗi khi lấy danh sách đơn hàng", error, {
      userId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [GET] /api/v1/order/detail/:orderId
export const detail = async (req, res) => {
  try {
    const orderId = req.params.orderId;

    const customer = await Customer.findOne({ userId: req.user._id });
    if (!customer) {
      return res.status(400).json({
        message: "Không tìm thấy thông tin khách hàng",
      });
    }

    const order = await Order.findOne({
      _id: orderId,
      customerId: customer._id,
    }).populate("items.productId", "name images price");

    if (!order) {
      return res.status(404).json({
        message: "Đơn hàng không tồn tại",
      });
    }

    res.status(200).json({
      message: "Lấy chi tiết đơn hàng thành công",
      data: order,
    });
  } catch (error) {
    logger.logError("Lỗi khi lấy chi tiết đơn hàng", error, {
      userId: req.user?._id,
      orderId: req.params?.orderId,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [GET] /api/v1/order/:orderId/reviews
export const getOrderReviews = async (req, res) => {
  try {
    const orderId = req.params.orderId;

    const customer = await Customer.findOne({ userId: req.user._id });
    if (!customer) {
      return res.status(400).json({
        message: "Không tìm thấy thông tin khách hàng",
      });
    }

    // Kiểm tra đơn hàng tồn tại và thuộc về customer
    const order = await Order.findOne({
      _id: orderId,
      customerId: customer._id,
    }).populate("items.productId", "name images price");

    if (!order) {
      return res.status(404).json({
        message: "Đơn hàng không tồn tại",
      });
    }

    // Lấy danh sách productId trong đơn hàng
    const productIds = order.items.map((item) => item.productId._id);

    // Lấy tất cả reviews của customer cho các sản phẩm trong đơn hàng
    const reviews = await Review.find({
      customerId: customer._id,
      productId: { $in: productIds },
    }).populate({
      path: "customerId",
      select: "userId",
      populate: {
        path: "userId",
        select: "displayName avatarUrl",
      },
    });

    res.status(200).json({
      message: "Lấy danh sách đánh giá thành công",
      data: {
        order: order,
        reviews: reviews,
      },
    });
  } catch (error) {
    logger.logError("Lỗi khi lấy danh sách đánh giá đơn hàng", error, {
      userId: req.user?._id,
      orderId: req.params?.orderId,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [PATCH] /api/v1/order/cancel/:orderId
export const cancelOrder = async (req, res) => {
  try {
    const customer = await Customer.findOne({ userId: req.user._id });
    if (!customer) {
      return res.status(400).json({ message: "Không tìm thấy khách hàng" });
    }
    const order = await Order.findOne({
      _id: req.params.orderId,
      customerId: customer._id,
    });
    if (!order) {
      return res.status(404).json({ message: "Đơn hàng không tồn tại" });
    }
    if (order.orderStatus !== "Pending") {
      return res
        .status(409)
        .json({ message: "Chỉ có thể hủy đơn hàng đang chờ xử lý" });
    }
    if (order.paymentStatus === "Paid") {
      return res
        .status(409)
        .json({ message: "Đơn đã thanh toán cần liên hệ hỗ trợ để hủy" });
    }
    const cancelledOrder = await Order.findOneAndUpdate(
      {
        _id: order._id,
        customerId: customer._id,
        orderStatus: "Pending",
        paymentStatus: { $ne: "Paid" },
      },
      { $set: { orderStatus: "Cancelled" } },
      { new: true },
    );
    if (!cancelledOrder) {
      return res.status(409).json({ message: "Đơn hàng vừa được cập nhật" });
    }
    // Chỉ request hủy thành công mới hoàn kho; giữ lịch sử đã dùng ưu đãi.
    for (const item of order.items) {
      await Product.updateOne(
        { _id: item.productId, deleted: false },
        { $inc: { stock: item.quantity } },
      );
    }
    await cancelledOrder.populate("items.productId", "name images price");
    res
      .status(200)
      .json({ message: "Hủy đơn hàng thành công", data: cancelledOrder });
  } catch (error) {
    logger.logError("Lỗi khi gọi cancelOrder order", error, {
      userId: req.user?._id,
      orderId: req.params.orderId,
      endpoint: req.originalUrl,
    });
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
