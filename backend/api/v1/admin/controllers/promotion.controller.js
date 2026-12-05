import Promotion from "../../../../models/promotion.model.js";
import ProductPromotion from "../../../../models/productPromotion.model.js";
import OrderPromotion from "../../../../models/orderPromotion.model.js";
import CustomerVoucher from "../../../../models/customerVoucher.model.js";
import Customer from "../../../../models/customer.model.js";
import User from "../../../../models/user.model.js";
import Product from "../../../../models/product.model.js";
import logger from "../../../../config/logger.js";
import { getProductPromotionItems } from "../../../../helpers/productPromotion.js";

const getDiscountFields = (config) => ({
  discountType: config.discountType,
  discountValue: config.discountValue,
  maxDiscountAmount: config.maxDiscountAmount ?? null,
});

const getPromotionPayload = (body) => ({
  common: {
    title: body.title.trim(),
    code: body.code.trim().toUpperCase(),
    description: body.description?.trim() || "",
    startDate: new Date(body.startDate),
    endDate: new Date(body.endDate),
    status: body.status,
    voucherConfig: body.voucherConfig
      ? {
          ...getDiscountFields(body.voucherConfig),
          minOrderValue: body.voucherConfig.minOrderValue,
        }
      : null,
  },
  product: body.productPromotion
    ? {
        _id: body.productPromotion._id,
        items: body.productPromotion.items.map((item) => ({
          productId: item.productId,
          ...getDiscountFields(item),
        })),
        usageLimit: body.productPromotion.usageLimit ?? null,
      }
    : null,
  orders: body.orderPromotions.map((tier) => ({
    ...getDiscountFields(tier),
    _id: tier._id,
    minOrderValue: tier.minOrderValue,
    maxOrderValue: tier.maxOrderValue ?? null,
    usageLimit: tier.usageLimit ?? null,
  })),
  customerIds: [...new Set(body.customerIds || [])],
});

const validateCustomers = async (customerIds) => {
  const customers = await Customer.find({ _id: { $in: customerIds } }).lean();
  const count = await User.countDocuments({
    _id: { $in: customers.map((c) => c.userId) },
    deleted: false,
    status: "active",
  });
  if (count !== customerIds.length)
    return {
      status: 400,
      message: "Có khách hàng không tồn tại hoặc đã ngưng hoạt động",
    };
};

const issueCustomerVouchers = async (promotionId, customerIds) => {
  const validation = await validateCustomers(customerIds);
  if (validation) return validation;
  let issued = 0;
  for (const customerId of customerIds) {
    // Giữ khóa duy nhất để khách đã nhận hoặc đã dùng không được phát lại.
    const result = await CustomerVoucher.updateOne(
      { promotionId, customerId },
      { $setOnInsert: { promotionId, customerId, deleted: false } },
      { upsert: true },
    );
    issued += result.upsertedCount;
  }
  return { issued, skipped: customerIds.length - issued };
};
const savePromotionDetails = async (promotionId, payload) => {
  let productPromotionId = null;
  if (payload.product) {
    const { _id, ...productData } = payload.product;
    if (_id) {
      await ProductPromotion.updateOne(
        { _id, promotionId, deleted: false },
        {
          $set: productData,
          $unset: {
            productIds: "",
            discountType: "",
            discountValue: "",
            maxDiscountAmount: "",
          },
        },
        { runValidators: true, strict: false },
      );
      productPromotionId = _id;
    } else {
      const productPromotion = await ProductPromotion.create({
        ...productData,
        promotionId,
      });
      productPromotionId = productPromotion._id;
    }
  }
  await ProductPromotion.updateMany(
    { promotionId, deleted: false, _id: { $ne: productPromotionId } },
    { $set: { deleted: true, deletedAt: new Date() } },
  );

  const retainedOrderIds = [];
  for (const orderPromotion of payload.orders) {
    const { _id, ...orderData } = orderPromotion;
    if (_id) {
      await OrderPromotion.updateOne(
        { _id, promotionId, deleted: false },
        { $set: orderData },
      );
      retainedOrderIds.push(_id);
    } else {
      const createdOrderPromotion = await OrderPromotion.create({
        ...orderData,
        promotionId,
      });
      retainedOrderIds.push(createdOrderPromotion._id);
    }
  }
  await OrderPromotion.updateMany(
    { promotionId, deleted: false, _id: { $nin: retainedOrderIds } },
    { $set: { deleted: true, deletedAt: new Date() } },
  );
  if (payload.customerIds.length) {
    await issueCustomerVouchers(promotionId, payload.customerIds);
  }
};

// [GET] /api/v1/admin/promotions
export const list = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1),
      limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 10));
    const now = new Date();
    const filter = { deleted: false };
    if (req.query.status) {
      switch (req.query.status) {
        case "ongoing":
          Object.assign(filter, {
            status: "active",
            startDate: { $lte: now },
            endDate: { $gte: now },
          });
          break;
        case "upcoming":
          Object.assign(filter, {
            status: "active",
            startDate: { $gt: now },
            endDate: { $gte: now },
          });
          break;
        case "inactive":
          Object.assign(filter, { status: "inactive", endDate: { $gte: now } });
          break;
        case "expired":
          filter.endDate = { $lt: now };
          break;
        case "active":
          // Giữ tương thích với URL/API cũ lọc theo công tắc kích hoạt.
          filter.status = "active";
          break;
        default:
          return res.status(400).json({ message: "Trạng thái không hợp lệ" });
      }
    }
    if (req.query.keyword) {
      const keyword = String(req.query.keyword)
        .slice(0, 200)
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { title: { $regex: keyword, $options: "i" } },
        { code: { $regex: keyword, $options: "i" } },
      ];
    }
    const [data, totalItems] = await Promise.all([
      Promotion.aggregate([
        { $match: filter },
        {
          $addFields: {
            _sortPriority: {
              $switch: {
                branches: [
                  { case: { $lt: ["$endDate", now] }, then: 3 },
                  { case: { $eq: ["$status", "inactive"] }, then: 2 },
                  { case: { $gt: ["$startDate", now] }, then: 1 },
                ],
                default: 0,
              },
            },
          },
        },
        {
          $addFields: {
            _sortDate: {
              $switch: {
                branches: [
                  {
                    case: { $eq: ["$_sortPriority", 0] },
                    then: { $toLong: "$endDate" },
                  },
                  {
                    case: { $eq: ["$_sortPriority", 1] },
                    then: { $toLong: "$startDate" },
                  },
                  {
                    case: { $eq: ["$_sortPriority", 3] },
                    then: { $multiply: [{ $toLong: "$endDate" }, -1] },
                  },
                ],
                default: 0,
              },
            },
          },
        },
        // Sắp xếp toàn bộ kết quả trước khi phân trang; ngày tạo và _id giữ thứ tự ổn định.
        { $sort: { _sortPriority: 1, _sortDate: 1, createdAt: -1, _id: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $project: { _sortPriority: 0, _sortDate: 0 } },
      ]),
      Promotion.countDocuments(filter),
    ]);
    const promotionIds = data.map((p) => p._id);
    const [products, orders] = await Promise.all([
      ProductPromotion.distinct("promotionId", {
        promotionId: { $in: promotionIds },
        deleted: false,
      }),
      OrderPromotion.distinct("promotionId", {
        promotionId: { $in: promotionIds },
        deleted: false,
      }),
    ]);
    res.status(200).json({
      message: "Lấy chương trình khuyến mãi thành công",
      data: data.map((p) => ({
        ...p,
        hasProductPromotion: products.some((id) => id.equals(p._id)),
        hasOrderPromotion: orders.some((id) => id.equals(p._id)),
        hasCustomerVoucher: Boolean(p.voucherConfig),
      })),
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi list promotions", error, {
      adminId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [GET] /api/v1/admin/promotions/options
export const options = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1),
      limit = 10;
    const keyword = String(req.query.keyword || "")
      .slice(0, 100)
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const search = { $regex: keyword, $options: "i" };
    if (req.query.kind === "products") {
      const filter = { deleted: false, name: search };
      const [data, count] = await Promise.all([
        Product.find(filter)
          .select("name price images")
          .sort({ name: 1, _id: 1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        Product.countDocuments(filter),
      ]);
      return res.status(200).json({
        message: "Lấy sản phẩm thành công",
        data: data.map((p) => ({
          _id: p._id,
          label: p.name,
          description: p.price.toLocaleString("vi-VN") + " ₫",
          price: p.price,
          image: p.images?.[0] || "",
        })),
        totalPages: Math.ceil(count / limit),
      });
    }
    if (req.query.kind !== "customers")
      return res.status(400).json({ message: "Loại lựa chọn không hợp lệ" });
    const filter = {
      deleted: false,
      status: "active",
      $or: [{ displayName: search }, { email: search }, { phone: search }],
    };
    const customerUserIds = await Customer.distinct("userId");
    filter._id = { $in: customerUserIds };
    const [users, count] = await Promise.all([
      User.find(filter)
        .select("displayName email")
        .sort({ displayName: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);
    const customers = await Customer.find({
      userId: { $in: users.map((u) => u._id) },
    }).lean();
    res.status(200).json({
      message: "Lấy khách hàng thành công",
      data: users.map((u) => ({
        _id: customers.find((c) => c.userId.equals(u._id))._id,
        label: u.displayName,
        description: u.email,
      })),
      totalPages: Math.ceil(count / limit),
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi options promotion", error, {
      adminId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [GET] /api/v1/admin/promotions/:promotionId
export const detail = async (req, res) => {
  try {
    const promotion = await Promotion.findOne({
      _id: req.params.promotionId,
      deleted: false,
    }).lean();
    if (!promotion)
      return res.status(404).json({ message: "Chương trình không tồn tại" });
    const filter = { promotionId: promotion._id, deleted: false };
    const [productPromotions, orderPromotions, customerVouchers] =
      await Promise.all([
        ProductPromotion.find(filter).lean(),
        OrderPromotion.find(filter).sort({ minOrderValue: 1 }).lean(),
        CustomerVoucher.find(filter)
          .populate({
            path: "customerId",
            populate: {
              path: "userId",
              match: { deleted: false },
              select: "displayName email",
            },
          })
          .sort({ createdAt: -1 })
          .lean(),
      ]);
    const rules = productPromotions.map((rule) => ({
      ...rule,
      items: getProductPromotionItems({ ...rule, promotionId: promotion }),
    }));
    const products = await Product.find({
      _id: {
        $in: rules.flatMap((rule) => rule.items.map((item) => item.productId)),
      },
      deleted: false,
    })
      .select("name price images status")
      .lean();
    const productMap = new Map(
      products.map((product) => [product._id.toString(), product]),
    );
    res.status(200).json({
      message: "Lấy chi tiết chương trình thành công",
      data: {
        ...promotion,
        productPromotions: rules.map((rule) => ({
          ...rule,
          productIds: rule.items.flatMap((item) => {
            const product = productMap.get(item.productId.toString());
            return product ? [product] : [];
          }),
          items: rule.items.map((item) => ({
            ...item,
            productId: productMap.get(item.productId.toString()) || null,
          })),
        })),
        orderPromotions,
        customerVouchers,
        totalIssued: customerVouchers.length,
        totalUsed: customerVouchers.filter((v) => v.isUsed).length,
      },
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi detail promotion", error, {
      adminId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [POST] /api/v1/admin/promotions
export const create = async (req, res) => {
  try {
    const {
      title,
      code,
      startDate,
      endDate,
      status,
      description,
      productPromotion,
      orderPromotions,
      voucherConfig,
      customerIds = [],
    } = req.body ?? {};
    if (!title || !code || !startDate || !endDate) {
      return res.status(400).json({ message: "Thiếu thông tin chương trình" });
    }
    if (
      typeof title !== "string" ||
      typeof code !== "string" ||
      !title.trim() ||
      !code.trim()
    ) {
      return res
        .status(400)
        .json({ message: "Tên hoặc mã chương trình không hợp lệ" });
    }
    if (
      isNaN(new Date(startDate).getTime()) ||
      isNaN(new Date(endDate).getTime()) ||
      new Date(startDate) >= new Date(endDate)
    ) {
      return res
        .status(400)
        .json({ message: "Thời gian kết thúc phải sau thời gian bắt đầu" });
    }
    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({ message: "Trạng thái không hợp lệ" });
    }
    if (description != null && typeof description !== "string") {
      return res.status(400).json({ message: "Mô tả không hợp lệ" });
    }
    if (!Array.isArray(orderPromotions) || !Array.isArray(customerIds)) {
      return res.status(400).json({
        message: "Danh sách bậc hóa đơn hoặc khách hàng không hợp lệ",
      });
    }
    if (!productPromotion && !orderPromotions.length && !voucherConfig) {
      return res.status(400).json({ message: "Bật ít nhất một loại ưu đãi" });
    }
    if (productPromotion) {
      if (
        !Array.isArray(productPromotion.items) ||
        !productPromotion.items.length ||
        productPromotion.items.some(
          (item) => !item || typeof item.productId !== "string",
        )
      ) {
        return res
          .status(400)
          .json({ message: "Chọn danh sách sản phẩm hợp lệ" });
      }
      const productIds = productPromotion.items.map((item) =>
        item.productId.toLowerCase(),
      );
      if (new Set(productIds).size !== productIds.length) {
        return res
          .status(400)
          .json({ message: "Mỗi món chỉ được xuất hiện một lần trong ưu đãi" });
      }
      if (
        productPromotion.usageLimit != null &&
        (!Number.isInteger(productPromotion.usageLimit) ||
          productPromotion.usageLimit < 1)
      ) {
        return res
          .status(400)
          .json({ message: "Giới hạn lượt phải là số nguyên dương" });
      }
    }
    if (customerIds.length && !voucherConfig) {
      return res
        .status(400)
        .json({ message: "Bật voucher trước khi chọn khách hàng" });
    }

    const configs = [...orderPromotions];
    if (productPromotion) configs.push(...productPromotion.items);
    if (voucherConfig) configs.push(voucherConfig);
    for (const config of configs) {
      if (!config || !["percentage", "fixed"].includes(config.discountType)) {
        return res.status(400).json({ message: "Loại giảm giá không hợp lệ" });
      }
      if (
        !Number.isFinite(config.discountValue) ||
        config.discountValue <= 0 ||
        (config.discountType === "percentage" && config.discountValue > 100)
      ) {
        return res
          .status(400)
          .json({ message: "Mức giảm phải lớn hơn 0; phần trăm tối đa 100%" });
      }
      if (
        config.maxDiscountAmount != null &&
        (!Number.isFinite(config.maxDiscountAmount) ||
          config.maxDiscountAmount < 0)
      ) {
        return res
          .status(400)
          .json({ message: "Giảm tối đa phải là số không âm" });
      }
      if (
        config.usageLimit != null &&
        (!Number.isInteger(config.usageLimit) || config.usageLimit < 1)
      ) {
        return res
          .status(400)
          .json({ message: "Giới hạn lượt phải là số nguyên dương" });
      }
    }
    const tiers = [...orderPromotions].sort(
      (a, b) => a.minOrderValue - b.minOrderValue,
    );
    for (let index = 0; index < tiers.length; index++) {
      const tier = tiers[index];
      if (!Number.isFinite(tier.minOrderValue) || tier.minOrderValue < 0) {
        return res
          .status(400)
          .json({ message: "Hóa đơn tối thiểu phải là số không âm" });
      }
      if (
        tier.maxOrderValue != null &&
        (!Number.isFinite(tier.maxOrderValue) ||
          tier.maxOrderValue <= tier.minOrderValue)
      ) {
        return res
          .status(400)
          .json({ message: "Cận trên phải lớn hơn cận dưới" });
      }
      if (
        index > 0 &&
        (tiers[index - 1].maxOrderValue == null ||
          tiers[index - 1].maxOrderValue > tier.minOrderValue)
      ) {
        return res
          .status(400)
          .json({ message: "Các khoảng hóa đơn không được chồng lấn" });
      }
    }
    if (
      voucherConfig &&
      (!Number.isFinite(voucherConfig.minOrderValue) ||
        voucherConfig.minOrderValue < 0)
    ) {
      return res
        .status(400)
        .json({ message: "Hóa đơn tối thiểu voucher không hợp lệ" });
    }

    const payload = getPromotionPayload(req.body);
    const existedPromotion = await Promotion.findOne({
      code: payload.common.code,
      deleted: false,
    });
    if (existedPromotion) {
      return res.status(409).json({ message: "Mã chương trình đã tồn tại" });
    }
    const promotion = new Promotion(payload.common);
    if (payload.product) {
      const productCount = await Product.countDocuments({
        _id: { $in: payload.product.items.map((item) => item.productId) },
        deleted: false,
      });
      if (productCount !== payload.product.items.length) {
        return res.status(400).json({ message: "Có sản phẩm không tồn tại" });
      }
      if (payload.product._id) {
        const existingProductPromotion = await ProductPromotion.findOne({
          _id: payload.product._id,
          promotionId: promotion._id,
          deleted: false,
        });
        if (!existingProductPromotion) {
          return res
            .status(400)
            .json({ message: "Ưu đãi sản phẩm không thuộc chương trình này" });
        }
        if (
          payload.product.usageLimit != null &&
          payload.product.usageLimit < existingProductPromotion.usedCount
        ) {
          return res
            .status(409)
            .json({ message: "Giới hạn không được thấp hơn số lượt đã dùng" });
        }
      }
    }
    const orderIds = [];
    for (const tier of payload.orders) {
      if (!tier._id) continue;
      if (orderIds.includes(tier._id)) {
        return res.status(400).json({ message: "ID bậc hóa đơn bị lặp" });
      }
      orderIds.push(tier._id);
      const existingOrderPromotion = await OrderPromotion.findOne({
        _id: tier._id,
        promotionId: promotion._id,
        deleted: false,
      });
      if (!existingOrderPromotion) {
        return res
          .status(400)
          .json({ message: "Bậc hóa đơn không thuộc chương trình này" });
      }
      if (
        tier.usageLimit != null &&
        tier.usageLimit < existingOrderPromotion.usedCount
      ) {
        return res
          .status(409)
          .json({ message: "Giới hạn không được thấp hơn số lượt đã dùng" });
      }
    }
    if (payload.customerIds.length) {
      const customerValidation = await validateCustomers(payload.customerIds);
      if (customerValidation) {
        return res
          .status(customerValidation.status)
          .json({ message: customerValidation.message });
      }
    }
    await promotion.save();
    await savePromotionDetails(promotion._id, payload);
    res.status(201).json({
      message: "Tạo chương trình khuyến mãi thành công",
      data: promotion,
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi create promotion", error, {
      adminId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [PATCH] /api/v1/admin/promotions/update/:promotionId
export const update = async (req, res) => {
  try {
    const promotionId = req.params.promotionId;
    const {
      title,
      code,
      startDate,
      endDate,
      status,
      description,
      productPromotion,
      orderPromotions,
      voucherConfig,
      customerIds = [],
    } = req.body ?? {};
    if (!title || !code || !startDate || !endDate) {
      return res.status(400).json({ message: "Thiếu thông tin chương trình" });
    }
    if (
      typeof title !== "string" ||
      typeof code !== "string" ||
      !title.trim() ||
      !code.trim()
    ) {
      return res
        .status(400)
        .json({ message: "Tên hoặc mã chương trình không hợp lệ" });
    }
    if (
      isNaN(new Date(startDate).getTime()) ||
      isNaN(new Date(endDate).getTime()) ||
      new Date(startDate) >= new Date(endDate)
    ) {
      return res
        .status(400)
        .json({ message: "Thời gian kết thúc phải sau thời gian bắt đầu" });
    }
    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({ message: "Trạng thái không hợp lệ" });
    }
    if (description != null && typeof description !== "string") {
      return res.status(400).json({ message: "Mô tả không hợp lệ" });
    }
    if (!Array.isArray(orderPromotions) || !Array.isArray(customerIds)) {
      return res.status(400).json({
        message: "Danh sách bậc hóa đơn hoặc khách hàng không hợp lệ",
      });
    }
    if (!productPromotion && !orderPromotions.length && !voucherConfig) {
      return res.status(400).json({ message: "Bật ít nhất một loại ưu đãi" });
    }
    if (productPromotion) {
      if (
        !Array.isArray(productPromotion.items) ||
        !productPromotion.items.length ||
        productPromotion.items.some(
          (item) => !item || typeof item.productId !== "string",
        )
      ) {
        return res
          .status(400)
          .json({ message: "Chọn danh sách sản phẩm hợp lệ" });
      }
      const productIds = productPromotion.items.map((item) =>
        item.productId.toLowerCase(),
      );
      if (new Set(productIds).size !== productIds.length) {
        return res
          .status(400)
          .json({ message: "Mỗi món chỉ được xuất hiện một lần trong ưu đãi" });
      }
      if (
        productPromotion.usageLimit != null &&
        (!Number.isInteger(productPromotion.usageLimit) ||
          productPromotion.usageLimit < 1)
      ) {
        return res
          .status(400)
          .json({ message: "Giới hạn lượt phải là số nguyên dương" });
      }
    }
    if (customerIds.length && !voucherConfig) {
      return res
        .status(400)
        .json({ message: "Bật voucher trước khi chọn khách hàng" });
    }

    const configs = [...orderPromotions];
    if (productPromotion) configs.push(...productPromotion.items);
    if (voucherConfig) configs.push(voucherConfig);
    for (const config of configs) {
      if (!config || !["percentage", "fixed"].includes(config.discountType)) {
        return res.status(400).json({ message: "Loại giảm giá không hợp lệ" });
      }
      if (
        !Number.isFinite(config.discountValue) ||
        config.discountValue <= 0 ||
        (config.discountType === "percentage" && config.discountValue > 100)
      ) {
        return res
          .status(400)
          .json({ message: "Mức giảm phải lớn hơn 0; phần trăm tối đa 100%" });
      }
      if (
        config.maxDiscountAmount != null &&
        (!Number.isFinite(config.maxDiscountAmount) ||
          config.maxDiscountAmount < 0)
      ) {
        return res
          .status(400)
          .json({ message: "Giảm tối đa phải là số không âm" });
      }
      if (
        config.usageLimit != null &&
        (!Number.isInteger(config.usageLimit) || config.usageLimit < 1)
      ) {
        return res
          .status(400)
          .json({ message: "Giới hạn lượt phải là số nguyên dương" });
      }
    }
    const tiers = [...orderPromotions].sort(
      (a, b) => a.minOrderValue - b.minOrderValue,
    );
    for (let index = 0; index < tiers.length; index++) {
      const tier = tiers[index];
      if (!Number.isFinite(tier.minOrderValue) || tier.minOrderValue < 0) {
        return res
          .status(400)
          .json({ message: "Hóa đơn tối thiểu phải là số không âm" });
      }
      if (
        tier.maxOrderValue != null &&
        (!Number.isFinite(tier.maxOrderValue) ||
          tier.maxOrderValue <= tier.minOrderValue)
      ) {
        return res
          .status(400)
          .json({ message: "Cận trên phải lớn hơn cận dưới" });
      }
      if (
        index > 0 &&
        (tiers[index - 1].maxOrderValue == null ||
          tiers[index - 1].maxOrderValue > tier.minOrderValue)
      ) {
        return res
          .status(400)
          .json({ message: "Các khoảng hóa đơn không được chồng lấn" });
      }
    }
    if (
      voucherConfig &&
      (!Number.isFinite(voucherConfig.minOrderValue) ||
        voucherConfig.minOrderValue < 0)
    ) {
      return res
        .status(400)
        .json({ message: "Hóa đơn tối thiểu voucher không hợp lệ" });
    }

    const payload = getPromotionPayload(req.body);
    const duplicatePromotion = await Promotion.findOne({
      _id: { $ne: promotionId },
      code: payload.common.code,
      deleted: false,
    });
    if (duplicatePromotion) {
      return res.status(409).json({ message: "Mã chương trình đã tồn tại" });
    }
    const promotion = await Promotion.findOne({
      _id: promotionId,
      deleted: false,
    });
    if (!promotion) {
      return res.status(404).json({ message: "Chương trình không tồn tại" });
    }
    if (payload.product) {
      const productCount = await Product.countDocuments({
        _id: { $in: payload.product.items.map((item) => item.productId) },
        deleted: false,
      });
      if (productCount !== payload.product.items.length) {
        return res.status(400).json({ message: "Có sản phẩm không tồn tại" });
      }
      const existingProductPromotion = await ProductPromotion.findOne({
        ...(payload.product._id ? { _id: payload.product._id } : {}),
        promotionId: promotion._id,
        deleted: false,
      });
      if (payload.product._id && !existingProductPromotion) {
        return res
          .status(400)
          .json({ message: "Ưu đãi sản phẩm không thuộc chương trình này" });
      }
      if (existingProductPromotion) {
        // Không tạo nhóm mới và đặt lại lượt dùng nếu form không gửi ID nhóm.
        payload.product._id = existingProductPromotion._id;
        if (
          payload.product.usageLimit != null &&
          payload.product.usageLimit < existingProductPromotion.usedCount
        ) {
          return res
            .status(409)
            .json({ message: "Giới hạn không được thấp hơn số lượt đã dùng" });
        }
      }
    }
    const orderIds = [];
    for (const tier of payload.orders) {
      if (!tier._id) continue;
      if (orderIds.includes(tier._id)) {
        return res.status(400).json({ message: "ID bậc hóa đơn bị lặp" });
      }
      orderIds.push(tier._id);
      const existingOrderPromotion = await OrderPromotion.findOne({
        _id: tier._id,
        promotionId: promotion._id,
        deleted: false,
      });
      if (!existingOrderPromotion) {
        return res
          .status(400)
          .json({ message: "Bậc hóa đơn không thuộc chương trình này" });
      }
      if (
        tier.usageLimit != null &&
        tier.usageLimit < existingOrderPromotion.usedCount
      ) {
        return res
          .status(409)
          .json({ message: "Giới hạn không được thấp hơn số lượt đã dùng" });
      }
    }
    if (payload.customerIds.length) {
      const customerValidation = await validateCustomers(payload.customerIds);
      if (customerValidation) {
        return res
          .status(customerValidation.status)
          .json({ message: customerValidation.message });
      }
    }
    const updatedPromotion = await Promotion.findOneAndUpdate(
      { _id: promotionId, deleted: false },
      { $set: payload.common },
      { new: true },
    );
    if (!updatedPromotion) {
      return res.status(404).json({ message: "Chương trình không tồn tại" });
    }
    await savePromotionDetails(promotionId, payload);
    res.status(200).json({
      message: "Cập nhật chương trình thành công",
      data: updatedPromotion,
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi update promotion", error, {
      adminId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [POST] /api/v1/admin/promotions/:promotionId/issue-vouchers
export const issueVouchers = async (req, res) => {
  try {
    const promotionId = req.params.promotionId;
    const { customerIds } = req.body;
    if (!Array.isArray(customerIds) || !customerIds.length)
      return res
        .status(400)
        .json({ message: "Chọn danh sách khách hàng hợp lệ" });
    const promotion = await Promotion.findOne({
      _id: promotionId,
      deleted: false,
      voucherConfig: { $ne: null },
    });
    if (!promotion) {
      return res
        .status(404)
        .json({ message: "Chương trình không tồn tại hoặc chưa bật voucher" });
    }
    if (promotion.endDate < new Date()) {
      return res.status(409).json({ message: "Chương trình đã hết hạn" });
    }
    const result = await issueCustomerVouchers(promotionId, [
      ...new Set(customerIds),
    ]);
    if (result.status) {
      return res.status(result.status).json({ message: result.message });
    }
    res.status(201).json({
      message: `Đã phát ${result.issued} voucher; bỏ qua ${result.skipped} khách đã có`,
      data: result,
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi issueVouchers", error, {
      adminId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [PATCH] /api/v1/admin/promotions/change-status/:promotionId
export const changeStatus = async (req, res) => {
  try {
    if (!["active", "inactive"].includes(req.body.status))
      return res.status(400).json({ message: "Trạng thái không hợp lệ" });
    const data = await Promotion.findOneAndUpdate(
      { _id: req.params.promotionId, deleted: false },
      { $set: { status: req.body.status } },
      { new: true },
    );
    if (!data)
      return res.status(404).json({ message: "Chương trình không tồn tại" });
    res.status(200).json({ message: "Đổi trạng thái thành công", data });
  } catch (error) {
    logger.logError("Lỗi khi gọi changeStatus promotion", error, {
      adminId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [PATCH] /api/v1/admin/promotions/change-multi
export const changeMulti = async (req, res) => {
  try {
    const { type, ids } = req.body ?? {};

    if (!type) {
      return res.status(400).json({ message: "Thiếu type" });
    }
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({
        message: "Thiếu danh sách ids hoặc danh sách rỗng",
      });
    }
    const filter = { _id: { $in: ids }, deleted: false };
    const role = req.user?.roleId;
    const permissions = role && !role.deleted ? (role.permissions ?? []) : [];
    let data;
    let message;

    switch (type) {
      case "active":
        if (!permissions.includes("promotions_edit")) {
          return res.status(403).json({
            message: "Bạn không có quyền kích hoạt chương trình",
          });
        }
        data = await Promotion.updateMany(filter, {
          $set: { status: "active" },
        });
        message = `Kích hoạt thành công ${data.modifiedCount} chương trình`;
        break;

      case "inactive":
        if (!permissions.includes("promotions_edit")) {
          return res.status(403).json({
            message: "Bạn không có quyền ngưng hoạt động chương trình",
          });
        }
        data = await Promotion.updateMany(filter, {
          $set: { status: "inactive" },
        });
        message = `Ngưng hoạt động thành công ${data.modifiedCount} chương trình`;
        break;

      case "delete-all":
        if (!permissions.includes("promotions_delete")) {
          return res.status(403).json({
            message: "Bạn không có quyền xóa chương trình",
          });
        }
        data = await Promotion.updateMany(filter, {
          $set: { deleted: true, deletedAt: new Date() },
        });
        message = `Xóa thành công ${data.modifiedCount} chương trình`;
        break;

      default:
        return res.status(400).json({ message: "Type không hợp lệ" });
    }

    if (data.matchedCount === 0) {
      return res.status(404).json({
        message: "Không tìm thấy chương trình khuyến mãi nào",
      });
    }
    res.status(200).json({
      message,
      data: { modifiedCount: data.modifiedCount },
    });
  } catch (error) {
    logger.logError("Lỗi khi gọi changeMulti promotion", error, {
      adminId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};

// [PATCH] /api/v1/admin/promotions/delete/:promotionId
export const deleteItem = async (req, res) => {
  try {
    const data = await Promotion.findOneAndUpdate(
      { _id: req.params.promotionId, deleted: false },
      { $set: { deleted: true, deletedAt: new Date() } },
      { new: true },
    );
    if (!data)
      return res.status(404).json({ message: "Chương trình không tồn tại" });
    res.status(200).json({ message: "Xóa chương trình thành công", data });
  } catch (error) {
    logger.logError("Lỗi khi gọi delete promotion", error, {
      adminId: req.user?._id,
      endpoint: req.originalUrl,
    });
    res.status(500).json({
      message: "Lỗi hệ thống",
    });
  }
};
