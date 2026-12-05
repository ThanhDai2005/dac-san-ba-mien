export interface DiscountConfig {
  discountType: "percentage" | "fixed";
  discountValue: number;
  maxDiscountAmount: number | null;
}
export interface PromotionProductItem extends DiscountConfig {
  productId: string;
}
export interface PromotionProductRule {
  _id?: string;
  items: PromotionProductItem[];
  usageLimit: number | null;
  usedCount?: number;
}
export interface PromotionOrderRule extends DiscountConfig {
  _id?: string;
  minOrderValue: number;
  maxOrderValue: number | null;
  usageLimit: number | null;
  usedCount?: number;
}
export interface PromotionVoucherConfig extends DiscountConfig {
  minOrderValue: number;
}
export interface PromotionPayload {
  title: string;
  code: string;
  description: string;
  startDate: string;
  endDate: string;
  status: "active" | "inactive";
  productPromotion: PromotionProductRule | null;
  orderPromotions: PromotionOrderRule[];
  voucherConfig: PromotionVoucherConfig | null;
  customerIds: string[];
}
export interface PromotionProgram {
  _id: string;
  title: string;
  code: string;
  description: string;
  startDate: string;
  endDate: string;
  status: "active" | "inactive";
  voucherConfig: PromotionVoucherConfig | null;
  hasProductPromotion: boolean;
  hasOrderPromotion: boolean;
  hasCustomerVoucher: boolean;
}
export interface PromotionProduct {
  _id: string;
  name: string;
  price: number;
  images: string[];
}
export interface IssuedPromotionVoucher {
  _id: string;
  customerId: {
    _id: string;
    userId: { displayName: string; email: string } | null;
  } | null;
  isUsed: boolean;
  usedAt: string | null;
  orderId: string | null;
}
export interface PromotionDetail extends PromotionProgram {
  productPromotions: (Omit<PromotionProductRule, "items"> & {
    productIds: PromotionProduct[];
    items: (DiscountConfig & { productId: PromotionProduct | null })[];
  })[];
  orderPromotions: PromotionOrderRule[];
  customerVouchers: IssuedPromotionVoucher[];
  totalIssued: number;
  totalUsed: number;
}
export interface PromotionOption {
  _id: string;
  label: string;
  description: string;
  price?: number;
  image?: string;
}
export interface PromotionQuery {
  keyword: string;
  status: string;
  page: number;
  limit: number;
}
