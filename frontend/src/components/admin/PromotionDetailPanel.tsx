import { useEffect, useState } from "react";
import { Loader2, Package, Pin, Receipt, Ticket, X } from "lucide-react";
import { Tabs } from "radix-ui";
import { useAdminPromotionStore } from "@/stores/useAdminPromotionStore";
import {
  promotionDate,
  promotionDiscount,
  promotionError,
  promotionMoney,
  promotionPrice,
} from "@/lib/adminPromotion";
import type { PromotionDetail } from "@/types/adminPromotion";
import { Button } from "@/components/ui/button";

const PromotionDetailPanel = ({
  id,
  pinned,
  onPin,
  onClose,
  onIssue,
  canEdit,
}: {
  id: string;
  pinned: boolean;
  canEdit: boolean;
  onPin: () => void;
  onClose: () => void;
  onIssue: (item: PromotionDetail) => void;
}) => {
  const getDetail = useAdminPromotionStore((s) => s.getDetail);
  const [item, setItem] = useState<PromotionDetail | null>(null);
  const [failure, setFailure] = useState("");
  const [voucherPage, setVoucherPage] = useState(1);
  const vouchersPerPage = 5;
  const voucherPages = Math.max(
    1,
    Math.ceil((item?.customerVouchers.length || 0) / vouchersPerPage),
  );
  const currentVoucherPage = Math.min(voucherPage, voucherPages);
  const detailTabs = [
    {
      value: "products",
      label: "Ưu đãi sản phẩm",
      visible: !!item?.productPromotions.length,
    },
    {
      value: "orders",
      label: "Các bậc hóa đơn",
      visible: !!item?.orderPromotions.length,
    },
    {
      value: "vouchers",
      label: "Voucher khách hàng",
      visible: !!item?.voucherConfig,
    },
  ].filter((tab) => tab.visible);
  useEffect(() => {
    let current = true;
    getDetail(id)
      .then((data) => {
        if (current) setItem(data);
      })
      .catch((error: unknown) => {
        if (current) setFailure(promotionError(error));
      });
    return () => {
      current = false;
    };
  }, [id, getDetail]);
  return (
    <aside
      aria-labelledby="promotion-detail-title"
      className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="flex items-start justify-between gap-2 border-b p-5">
        <div>
          <h2 id="promotion-detail-title" className="font-semibold">
            Chi tiết chương trình
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            {pinned
              ? "Đã ghim · Di chuột không đổi chương trình"
              : "Xem nhanh · Bấm vào dòng để ghim"}
          </p>
        </div>
        <div className="flex">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={pinned ? "Bỏ ghim" : "Ghim chương trình"}
            aria-pressed={pinned}
            onClick={onPin}
            className={pinned ? "bg-red-50 text-[#b51c00]" : ""}
          >
            <Pin className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Đóng chi tiết"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>
      <div className="space-y-5 p-4 sm:p-5">
        {failure ? (
          <p role="alert" className="text-sm text-red-700">
            {failure}
          </p>
        ) : !item ? (
          <div className="flex items-center gap-2 p-8 text-sm" role="status">
            <Loader2 className="size-5 animate-spin" />
            Đang tải chi tiết…
          </div>
        ) : (
          <>
            <div>
              <p className="font-mono text-xs font-medium text-[#b51c00]">
                {item.code}
              </p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">
                {item.title}
              </h3>
              {item.description && (
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-600">
                  {item.description}
                </p>
              )}
              <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
                <div>
                  <dt className="text-slate-600">Bắt đầu</dt>
                  <dd className="mt-1 font-medium">
                    {promotionDate(item.startDate)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-600">Kết thúc</dt>
                  <dd className="mt-1 font-medium">
                    {promotionDate(item.endDate)}
                  </dd>
                </div>
              </dl>
            </div>
            <Tabs.Root
              defaultValue={detailTabs[0]?.value}
              className="min-w-0 space-y-4"
            >
              <Tabs.List
                aria-label="Loại ưu đãi của chương trình"
                className="flex w-full gap-1 rounded-lg bg-slate-100 p-1"
              >
                {detailTabs.map((tab) => (
                  <Tabs.Trigger
                    key={tab.value}
                    value={tab.value}
                    className="min-h-12 min-w-0 flex-1 cursor-pointer rounded-md px-2 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-white/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b51c00] data-[state=active]:bg-white data-[state=active]:text-[#b51c00] data-[state=active]:shadow-sm motion-reduce:transition-none"
                  >
                    {tab.label}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              {!detailTabs.length && (
                <p className="text-sm text-slate-600">
                  Chương trình chưa có ưu đãi.
                </p>
              )}
              <Tabs.Content
                value="products"
                className="space-y-4 outline-none focus-visible:ring-2 focus-visible:ring-[#b51c00]"
              >
                {item.productPromotions.map((rule) => (
                  <section key={rule._id} className="rounded-lg border p-4">
                    <h3 className="flex items-center gap-2 text-sm font-semibold">
                      <Package className="size-4 text-blue-700" />
                      Ưu đãi sản phẩm
                    </h3>
                    <p className="mt-2 text-xs font-medium text-blue-800">
                      Mỗi món có mức giảm riêng
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Đã dùng {rule.usedCount || 0}/
                      {rule.usageLimit ?? "không giới hạn"} lượt
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Giá dự kiến theo cấu hình của chương trình.
                    </p>
                    <ul className="mt-3 space-y-3">
                      {rule.items.map(
                        ({ productId: product, ...discount }, index) => (
                          <li
                            key={product?._id || index}
                            className="flex items-center gap-3"
                          >
                            <div className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-100">
                              <Package
                                aria-hidden
                                className="size-5 text-slate-500"
                              />
                              {product?.images[0] && (
                                <img
                                  src={product.images[0]}
                                  alt=""
                                  loading="lazy"
                                  className="absolute inset-0 size-full object-cover"
                                  onError={(event) => {
                                    event.currentTarget.hidden = true;
                                  }}
                                />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="break-words text-sm font-medium">
                                {product?.name || "Món ăn đã bị xóa"}
                              </p>
                              <p className="mt-1 text-xs text-blue-800">
                                Giảm {promotionDiscount(discount)}
                              </p>
                              {product && (
                                <p className="text-xs">
                                  <del className="mr-2 text-slate-500">
                                    {promotionMoney(product.price)}
                                  </del>
                                  <strong className="text-[#b51c00]">
                                    {promotionMoney(
                                      promotionPrice(product.price, discount),
                                    )}
                                  </strong>
                                </p>
                              )}
                            </div>
                          </li>
                        ),
                      )}
                    </ul>
                  </section>
                ))}
              </Tabs.Content>
              <Tabs.Content
                value="orders"
                className="outline-none focus-visible:ring-2 focus-visible:ring-[#b51c00]"
              >
                {item.orderPromotions.length > 0 && (
                  <section className="rounded-lg border p-4">
                    <h3 className="flex items-center gap-2 text-sm font-semibold">
                      <Receipt className="size-4 text-amber-700" />
                      Các bậc hóa đơn
                    </h3>
                    <p className="mt-2 text-xs text-slate-600">
                      Tính trên tiền hàng sau giảm sản phẩm.
                    </p>
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b text-slate-600">
                            <th className="pb-2 pr-3 font-medium">
                              Khoảng tiền
                            </th>
                            <th className="pb-2 pr-3 font-medium">Mức giảm</th>
                            <th className="pb-2 font-medium">Đã dùng</th>
                          </tr>
                        </thead>
                        <tbody>
                          {item.orderPromotions.map((tier) => (
                            <tr
                              key={tier._id}
                              className="border-b last:border-0"
                            >
                              <td className="py-3 pr-3">
                                {promotionMoney(tier.minOrderValue)}
                                <span className="block text-slate-600">
                                  {tier.maxOrderValue == null
                                    ? "trở lên"
                                    : "đến dưới " +
                                      promotionMoney(tier.maxOrderValue)}
                                </span>
                              </td>
                              <td className="py-3 pr-3">
                                {promotionDiscount(tier)}
                              </td>
                              <td className="py-3">
                                {tier.usedCount || 0}/{tier.usageLimit ?? "∞"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </Tabs.Content>
              <Tabs.Content
                value="vouchers"
                className="outline-none focus-visible:ring-2 focus-visible:ring-[#b51c00]"
              >
                {item.voucherConfig && (
                  <section className="rounded-lg border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 text-sm font-semibold">
                        <Ticket className="size-4 text-violet-700" />
                        Voucher khách hàng
                      </h3>
                      {canEdit && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onIssue(item)}
                        >
                          Phát voucher
                        </Button>
                      )}
                    </div>
                    <p className="mt-3 text-sm font-medium">
                      Giảm {promotionDiscount(item.voucherConfig)}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Tiền hàng sau giảm hóa đơn tối thiểu{" "}
                      {promotionMoney(item.voucherConfig.minOrderValue)} · Mỗi
                      khách dùng một lần.
                    </p>
                    <div className="mt-3 flex gap-3 text-xs">
                      <span className="rounded-md bg-violet-50 px-3 py-2 text-violet-800">
                        Đã phát: {item.totalIssued}
                      </span>
                      <span className="rounded-md bg-emerald-50 px-3 py-2 text-emerald-800">
                        Đã dùng: {item.totalUsed}
                      </span>
                    </div>
                    <ul className="mt-3 divide-y">
                      {item.customerVouchers
                        .slice(
                          (currentVoucherPage - 1) * vouchersPerPage,
                          currentVoucherPage * vouchersPerPage,
                        )
                        .map((voucher) => (
                          <li
                            key={voucher._id}
                            className="flex items-start justify-between gap-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-medium">
                                {voucher.customerId?.userId?.displayName ||
                                  "Khách hàng đã ngưng hoạt động"}
                              </p>
                              <p className="mt-1 break-all text-slate-600">
                                {voucher.customerId?.userId?.email}
                              </p>
                              {voucher.usedAt && (
                                <p className="mt-1 text-slate-600">
                                  {promotionDate(voucher.usedAt)}
                                </p>
                              )}
                            </div>
                            <span
                              className={
                                voucher.isUsed
                                  ? "shrink-0 text-slate-600"
                                  : "shrink-0 text-emerald-800"
                              }
                            >
                              {voucher.isUsed ? "Đã dùng" : "Chưa dùng"}
                            </span>
                          </li>
                        ))}
                    </ul>
                    {voucherPages > 1 && (
                      <nav
                        aria-label="Phân trang người nhận voucher"
                        className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3"
                      >
                        <p
                          aria-live="polite"
                          className="text-xs text-slate-600"
                        >
                          Trang {currentVoucherPage}/{voucherPages} ·{" "}
                          {item.customerVouchers.length} người nhận
                        </p>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="cursor-pointer"
                            disabled={currentVoucherPage === 1}
                            onClick={() =>
                              setVoucherPage(currentVoucherPage - 1)
                            }
                          >
                            Trước
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="cursor-pointer"
                            disabled={currentVoucherPage === voucherPages}
                            onClick={() =>
                              setVoucherPage(currentVoucherPage + 1)
                            }
                          >
                            Sau
                          </Button>
                        </div>
                      </nav>
                    )}
                    {!item.totalIssued && (
                      <p className="mt-3 text-xs text-slate-600">
                        Chưa phát voucher. Chọn “Phát voucher” để thêm khách
                        nhận.
                      </p>
                    )}
                  </section>
                )}
              </Tabs.Content>
            </Tabs.Root>
          </>
        )}
      </div>
    </aside>
  );
};
export default PromotionDetailPanel;
