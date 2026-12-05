import { useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, Package, Plus, Receipt, Ticket, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAdminPromotionStore } from "@/stores/useAdminPromotionStore";
import type {
  DiscountConfig,
  PromotionDetail,
  PromotionOption,
  PromotionPayload,
} from "@/types/adminPromotion";
import {
  promotionError,
  promotionMoney,
  promotionPrice,
} from "@/lib/adminPromotion";
import PromotionPicker from "./PromotionPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const discountSchema = z.object({
  discountType: z.enum(["percentage", "fixed"]),
  discountValue: z.number().positive("Mức giảm phải lớn hơn 0"),
  maxDiscountAmount: z.number().nonnegative().nullable(),
});
const usage = z.number().int().positive().nullable();
const schema = z
  .object({
    title: z.string().trim().min(1, "Nhập tên chương trình"),
    code: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{2,40}$/, "Mã gồm 2–40 ký tự chữ, số, _ hoặc -"),
    description: z.string(),
    startDate: z.string().min(1),
    endDate: z.string().min(1),
    status: z.enum(["active", "inactive"]),
    productPromotion: z
      .object({
        _id: z.string().optional(),
        items: z
          .array(discountSchema.extend({ productId: z.string().min(1) }))
          .min(1, "Chọn ít nhất một món ăn"),
        usageLimit: usage,
        usedCount: z.number().optional(),
      })
      .nullable(),
    orderPromotions: z.array(
      discountSchema.extend({
        _id: z.string().optional(),
        minOrderValue: z.number().nonnegative(),
        maxOrderValue: z.number().nonnegative().nullable(),
        usageLimit: usage,
        usedCount: z.number().optional(),
      }),
    ),
    voucherConfig: discountSchema
      .extend({ minOrderValue: z.number().nonnegative() })
      .nullable(),
    customerIds: z.array(z.string()),
  })
  .superRefine((data, ctx) => {
    const invalid = (message: string) =>
      ctx.addIssue({ code: "custom", path: ["title"], message });
    if (
      !data.productPromotion &&
      !data.orderPromotions.length &&
      !data.voucherConfig
    )
      invalid("Bật ít nhất một loại ưu đãi");
    if (
      !Number.isFinite(+new Date(data.startDate)) ||
      !Number.isFinite(+new Date(data.endDate)) ||
      new Date(data.startDate) >= new Date(data.endDate)
    )
      invalid("Thời gian kết thúc phải sau thời gian bắt đầu");
    for (const config of [
      ...(data.productPromotion?.items || []),
      ...data.orderPromotions,
      data.voucherConfig,
    ]) {
      if (config?.discountType === "percentage" && config.discountValue > 100)
        invalid("Phần trăm giảm tối đa 100%");
    }
    if (data.productPromotion) {
      const product = data.productPromotion;
      if (
        new Set(product.items.map((item) => item.productId)).size !==
        product.items.length
      )
        invalid("Mỗi món chỉ được chọn một lần");
      if (
        product.usageLimit != null &&
        product.usageLimit < (product.usedCount || 0)
      )
        invalid("Giới hạn lượt không được thấp hơn số đã dùng");
    }
    const tiers = [...data.orderPromotions].sort(
      (a, b) => a.minOrderValue - b.minOrderValue,
    );
    tiers.forEach((tier, i) => {
      if (
        tier.maxOrderValue != null &&
        tier.maxOrderValue <= tier.minOrderValue
      )
        invalid("Cận trên phải lớn hơn cận dưới");
      if (
        i &&
        (tiers[i - 1].maxOrderValue == null ||
          tiers[i - 1].maxOrderValue! > tier.minOrderValue)
      )
        invalid("Các khoảng hóa đơn không được chồng lấn");
      if (tier.usageLimit != null && tier.usageLimit < (tier.usedCount || 0))
        invalid("Giới hạn lượt không được thấp hơn số đã dùng");
    });
  });
const emptyDiscount = {
  discountType: "percentage" as const,
  discountValue: 10,
  maxDiscountAmount: null,
};
const emptyTier = {
  ...emptyDiscount,
  minOrderValue: 0,
  maxOrderValue: null,
  usageLimit: null,
};
const localDate = (date: string) => {
  const d = new Date(date);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};

const PromotionForm = ({
  item,
  onClose,
  onSaved,
}: {
  item?: PromotionDetail;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const save = useAdminPromotionStore((s) => s.savePromotion);
  const saving = useAdminPromotionStore((s) => s.saving);
  const [selectingCustomers, setSelectingCustomers] = useState(false);
  const busy = saving || selectingCustomers;
  const product = item?.productPromotions[0];
  const [productOptions, setProductOptions] = useState<PromotionOption[]>(
    () =>
      product?.items.flatMap(({ productId: p }) =>
        p
          ? [
              {
                _id: p._id,
                label: p.name,
                description: promotionMoney(p.price),
                price: p.price,
                image: p.images[0],
              },
            ]
          : [],
      ) || [],
  );
  const [bulkDiscount, setBulkDiscount] = useState<DiscountConfig>({
    ...emptyDiscount,
  });
  const {
    register,
    control,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<PromotionPayload>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: item?.title || "",
      code: item?.code || "",
      description: item?.description || "",
      status: item?.status || "inactive",
      startDate: item ? localDate(item.startDate) : "",
      endDate: item ? localDate(item.endDate) : "",
      productPromotion: product
        ? {
            _id: product._id,
            usageLimit: product.usageLimit,
            usedCount: product.usedCount,
            items: product.items.flatMap(({ productId, ...discount }) =>
              productId ? [{ ...discount, productId: productId._id }] : [],
            ),
          }
        : null,
      orderPromotions: item?.orderPromotions || [],
      voucherConfig: item?.voucherConfig || null,
      customerIds: [],
    },
  });
  const values = useWatch({ control });
  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: "orderPromotions",
  });
  const nullableNumber = {
    setValueAs: (value: string) =>
      value === "" || value == null ? null : Number(value),
  };
  const discountInputs = (
    prefix: "voucherConfig" | `orderPromotions.${number}`,
    withUsage = true,
  ) => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm">
        <span>Loại giảm</span>
        <select
          {...register(`${prefix}.discountType`)}
          className="h-10 w-full rounded-md border bg-white px-3"
        >
          <option value="percentage">Phần trăm (%)</option>
          <option value="fixed">Số tiền (₫)</option>
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span>Mức giảm *</span>
        <Input
          type="number"
          min="0.01"
          step="any"
          required
          {...register(`${prefix}.discountValue`, { valueAsNumber: true })}
        />
      </label>
      <label className="space-y-1 text-sm">
        <span>Giảm tối đa (₫)</span>
        <Input
          type="number"
          min="0"
          placeholder="Không giới hạn"
          {...register(`${prefix}.maxDiscountAmount`, nullableNumber)}
        />
      </label>
      {withUsage && prefix !== "voucherConfig" && (
        <label className="space-y-1 text-sm">
          <span>Giới hạn lượt dùng</span>
          <Input
            type="number"
            min="1"
            step="1"
            placeholder="Không giới hạn"
            {...register(`${prefix}.usageLimit`, nullableNumber)}
          />
        </label>
      )}
    </div>
  );
  const submit = async (data: PromotionPayload) => {
    if (busy) return;
    try {
      await save(
        {
          ...data,
          startDate: new Date(data.startDate).toISOString(),
          endDate: new Date(data.endDate).toISOString(),
        },
        item?._id,
      );
      toast.success(item ? "Đã cập nhật chương trình" : "Đã tạo chương trình");
      onSaved();
    } catch (error) {
      toast.error(promotionError(error));
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {item
              ? "Sửa chương trình khuyến mãi"
              : "Tạo chương trình khuyến mãi"}
          </DialogTitle>
          <DialogDescription>
            Một chương trình có thể chứa đồng thời ưu đãi sản phẩm, nhiều bậc
            hóa đơn và voucher.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={handleSubmit(submit, () =>
            toast.error(
              "Kiểm tra thông tin, mức giảm, thời gian và các mục đã chọn",
            ),
          )}
          className="space-y-5"
          aria-busy={busy}
        >
          <fieldset disabled={busy} className="space-y-5">
            <section className="space-y-4 rounded-xl border p-4">
              <h3 className="font-semibold">1. Thông tin chương trình</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-1 text-sm">
                  <span>Tên chương trình *</span>
                  <Input
                    autoFocus
                    required
                    {...register("title")}
                    aria-invalid={Boolean(errors.title)}
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span>Mã chương trình *</span>
                  <Input required {...register("code")} className="uppercase" />
                  {errors.code && (
                    <span className="text-red-700">{errors.code.message}</span>
                  )}
                </label>
                <label className="space-y-1 text-sm">
                  <span>Bắt đầu *</span>
                  <Input
                    type="datetime-local"
                    required
                    {...register("startDate")}
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span>Kết thúc *</span>
                  <Input
                    type="datetime-local"
                    required
                    {...register("endDate")}
                  />
                </label>
              </div>
              <label className="block space-y-1 text-sm">
                <span>Mô tả</span>
                <textarea
                  {...register("description")}
                  rows={4}
                  className="w-full rounded-md border p-3"
                />
              </label>
              <label className="block space-y-1 text-sm">
                <span>Trạng thái</span>
                <select
                  {...register("status")}
                  className="h-10 w-full rounded-md border bg-white px-3"
                >
                  <option value="inactive">Ngưng áp dụng</option>
                  <option value="active">
                    Kích hoạt theo thời gian đã đặt
                  </option>
                </select>
              </label>
            </section>
            <div>
              <h3 className="font-semibold">2. Cấu hình ưu đãi</h3>
              <p className="mt-1 text-xs text-slate-600">
                Bật độc lập từng loại. Tắt một loại sẽ ngưng ưu đãi đó sau khi
                lưu; lịch sử đã dùng được giữ lại.
              </p>
            </div>
            <section className="space-y-4 rounded-xl border p-4">
              <label className="flex cursor-pointer items-center gap-3 font-semibold">
                <Package className="size-5 text-[#b51c00]" />
                <span className="flex-1">Giảm giá sản phẩm</span>
                <input
                  aria-label="Bật ưu đãi sản phẩm"
                  type="checkbox"
                  className="size-5 accent-[#b51c00]"
                  checked={Boolean(values.productPromotion)}
                  onChange={(e) =>
                    setValue(
                      "productPromotion",
                      e.target.checked ? { items: [], usageLimit: null } : null,
                    )
                  }
                />
              </label>
              {values.productPromotion && (
                <>
                  <p className="text-sm text-slate-600">
                    Chọn món rồi đặt mức giảm riêng cho từng món. Giá sau giảm
                    tính trên một sản phẩm.
                  </p>
                  <label className="block space-y-1 text-sm">
                    <span>Giới hạn lượt dùng của nhóm ưu đãi sản phẩm</span>
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      placeholder="Không giới hạn"
                      {...register(
                        "productPromotion.usageLimit",
                        nullableNumber,
                      )}
                    />
                  </label>
                  <p className="text-xs text-slate-600">
                    Đã dùng {product?.usedCount || 0} lượt. Một lượt là một đơn
                    có áp dụng ưu đãi này.
                  </p>
                  <PromotionPicker
                    kind="products"
                    value={
                      values.productPromotion.items?.flatMap((entry) =>
                        entry?.productId ? [entry.productId] : [],
                      ) || []
                    }
                    onChange={(ids, options) => {
                      setProductOptions((old) => [
                        ...old.filter(
                          (entry) =>
                            !options.some((option) => option._id === entry._id),
                        ),
                        ...options,
                      ]);
                      const current = values.productPromotion?.items || [];
                      setValue(
                        "productPromotion.items",
                        ids.map((productId) => {
                          const existing = current.find(
                            (entry) => entry?.productId === productId,
                          );
                          return {
                            productId,
                            discountType:
                              existing?.discountType || "percentage",
                            discountValue: existing?.discountValue ?? 10,
                            maxDiscountAmount:
                              existing?.maxDiscountAmount ?? null,
                          };
                        }),
                        { shouldDirty: true, shouldValidate: true },
                      );
                    }}
                    initial={productOptions}
                  />
                  {product?.items.some((entry) => !entry.productId) && (
                    <p className="text-sm text-amber-800">
                      Có món đã bị xóa khỏi danh mục. Các món đó sẽ được bỏ khỏi
                      ưu đãi khi lưu.
                    </p>
                  )}
                  {(values.productPromotion.items?.length || 0) > 0 && (
                    <div className="space-y-4">
                      <fieldset className="space-y-3 rounded-lg border border-blue-100 bg-blue-50/50 p-3">
                        <legend className="px-1 text-sm font-medium">
                          Áp dụng nhanh cho các món đã chọn
                        </legend>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <label className="space-y-1 text-sm">
                            <span>Loại giảm nhanh</span>
                            <select
                              value={bulkDiscount.discountType}
                              onChange={(event) =>
                                setBulkDiscount({
                                  ...bulkDiscount,
                                  discountType: event.target
                                    .value as DiscountConfig["discountType"],
                                })
                              }
                              className="h-10 w-full rounded-md border bg-white px-3"
                            >
                              <option value="percentage">Phần trăm (%)</option>
                              <option value="fixed">Số tiền (₫)</option>
                            </select>
                          </label>
                          <label className="space-y-1 text-sm">
                            <span>Mức giảm nhanh</span>
                            <Input
                              type="number"
                              step="any"
                              value={
                                Number.isFinite(bulkDiscount.discountValue)
                                  ? bulkDiscount.discountValue
                                  : ""
                              }
                              onChange={(event) =>
                                setBulkDiscount({
                                  ...bulkDiscount,
                                  discountValue: event.target.valueAsNumber,
                                })
                              }
                            />
                          </label>
                          <label className="space-y-1 text-sm">
                            <span>Giảm tối đa nhanh (₫)</span>
                            <Input
                              type="number"
                              step="any"
                              placeholder="Không giới hạn"
                              value={bulkDiscount.maxDiscountAmount ?? ""}
                              onChange={(event) =>
                                setBulkDiscount({
                                  ...bulkDiscount,
                                  maxDiscountAmount:
                                    event.target.value === ""
                                      ? null
                                      : event.target.valueAsNumber,
                                })
                              }
                            />
                          </label>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          className="cursor-pointer"
                          onClick={() => {
                            if (
                              !Number.isFinite(bulkDiscount.discountValue) ||
                              bulkDiscount.discountValue <= 0 ||
                              (bulkDiscount.discountType === "percentage" &&
                                bulkDiscount.discountValue > 100) ||
                              (bulkDiscount.maxDiscountAmount != null &&
                                (!Number.isFinite(
                                  bulkDiscount.maxDiscountAmount,
                                ) ||
                                  bulkDiscount.maxDiscountAmount < 0))
                            ) {
                              toast.error(
                                "Nhập mức giảm lớn hơn 0, tối đa 100% và giới hạn giảm không âm",
                              );
                              return;
                            }
                            const current =
                              values.productPromotion?.items || [];
                            current.forEach((_, index) => {
                              setValue(
                                `productPromotion.items.${index}.discountType`,
                                bulkDiscount.discountType,
                                { shouldDirty: true },
                              );
                              setValue(
                                `productPromotion.items.${index}.discountValue`,
                                bulkDiscount.discountValue,
                                { shouldDirty: true },
                              );
                              setValue(
                                `productPromotion.items.${index}.maxDiscountAmount`,
                                bulkDiscount.maxDiscountAmount,
                                { shouldDirty: true, shouldValidate: true },
                              );
                            });
                          }}
                        >
                          Áp dụng cho {values.productPromotion.items?.length}{" "}
                          món đã chọn
                        </Button>
                        <p className="text-xs text-slate-600">
                          Sau khi áp dụng, bạn vẫn có thể sửa mức giảm riêng bên
                          dưới.
                        </p>
                      </fieldset>
                      <div
                        className="space-y-3"
                        aria-label="Mức giảm từng món đã chọn"
                      >
                        {values.productPromotion.items?.map((entry, index) => {
                          const option = productOptions.find(
                            (option) => option._id === entry?.productId,
                          );
                          const valid =
                            entry?.discountType &&
                            Number.isFinite(entry.discountValue) &&
                            Number(entry.discountValue) > 0 &&
                            (entry.discountType !== "percentage" ||
                              Number(entry.discountValue) <= 100) &&
                            (entry.maxDiscountAmount == null ||
                              (Number.isFinite(entry.maxDiscountAmount) &&
                                entry.maxDiscountAmount >= 0));
                          const config: DiscountConfig = {
                            discountType: entry?.discountType || "percentage",
                            discountValue: entry?.discountValue ?? 0,
                            maxDiscountAmount: entry?.maxDiscountAmount ?? null,
                          };
                          return (
                            <div
                              key={entry?.productId || index}
                              className="space-y-3 rounded-lg border bg-slate-50 p-3"
                            >
                              <div className="flex items-center gap-3">
                                <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-100">
                                  <Package
                                    className="size-5 text-slate-500"
                                    aria-hidden="true"
                                  />
                                  {option?.image && (
                                    <img
                                      src={option.image}
                                      alt=""
                                      loading="lazy"
                                      className="absolute inset-0 size-full object-cover"
                                      onError={(event) => {
                                        event.currentTarget.hidden = true;
                                      }}
                                    />
                                  )}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <h4 className="break-words text-sm font-medium">
                                    {option?.label || entry?.productId}
                                  </h4>
                                  {option?.price != null && (
                                    <p className="text-xs text-slate-600">
                                      Giá gốc: {promotionMoney(option.price)}
                                    </p>
                                  )}
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="shrink-0 cursor-pointer"
                                  aria-label={`Bỏ chọn ${option?.label || "món ăn"}`}
                                  onClick={() =>
                                    setValue(
                                      "productPromotion.items",
                                      (
                                        values.productPromotion?.items || []
                                      ).flatMap((current, currentIndex) =>
                                        currentIndex !== index &&
                                        current?.productId
                                          ? [
                                              {
                                                productId: current.productId,
                                                discountType:
                                                  current.discountType ||
                                                  "percentage",
                                                discountValue:
                                                  current.discountValue ?? 0,
                                                maxDiscountAmount:
                                                  current.maxDiscountAmount ??
                                                  null,
                                              },
                                            ]
                                          : [],
                                      ),
                                      {
                                        shouldDirty: true,
                                        shouldValidate: true,
                                      },
                                    )
                                  }
                                >
                                  <Trash2 className="size-4" />
                                </Button>
                              </div>
                              <div className="grid gap-3 sm:grid-cols-3">
                                <label className="space-y-1 text-sm">
                                  <span>Loại giảm · {option?.label}</span>
                                  <select
                                    {...register(
                                      `productPromotion.items.${index}.discountType`,
                                    )}
                                    className="h-10 w-full rounded-md border bg-white px-3"
                                  >
                                    <option value="percentage">
                                      Phần trăm (%)
                                    </option>
                                    <option value="fixed">Số tiền (₫)</option>
                                  </select>
                                </label>
                                <label className="space-y-1 text-sm">
                                  <span>Mức giảm · {option?.label} *</span>
                                  <Input
                                    type="number"
                                    min="0.01"
                                    step="any"
                                    required
                                    max={
                                      entry?.discountType === "percentage"
                                        ? 100
                                        : undefined
                                    }
                                    aria-invalid={Boolean(
                                      errors.productPromotion?.items?.[index]
                                        ?.discountValue,
                                    )}
                                    {...register(
                                      `productPromotion.items.${index}.discountValue`,
                                      { valueAsNumber: true },
                                    )}
                                  />
                                </label>
                                <label className="space-y-1 text-sm">
                                  <span>Giảm tối đa (₫)</span>
                                  <Input
                                    type="number"
                                    min="0"
                                    placeholder="Không giới hạn"
                                    {...register(
                                      `productPromotion.items.${index}.maxDiscountAmount`,
                                      nullableNumber,
                                    )}
                                  />
                                </label>
                              </div>
                              {errors.productPromotion?.items?.[index]
                                ?.discountValue && (
                                <p
                                  role="alert"
                                  className="text-xs text-red-700"
                                >
                                  {
                                    errors.productPromotion.items[index]
                                      ?.discountValue?.message
                                  }
                                </p>
                              )}
                              <p
                                className="text-sm font-medium text-[#b51c00]"
                                aria-live="polite"
                              >
                                {valid && option?.price != null
                                  ? `Giá sau giảm: ${promotionMoney(promotionPrice(option.price, config))}`
                                  : "Nhập mức giảm hợp lệ để xem giá sau giảm"}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {errors.productPromotion?.items?.message && (
                    <p role="alert" className="text-sm text-red-700">
                      {errors.productPromotion.items.message}
                    </p>
                  )}
                </>
              )}
            </section>
            <section className="space-y-4 rounded-xl border p-4">
              <label className="flex cursor-pointer items-center gap-3 font-semibold">
                <Receipt className="size-5 text-[#b51c00]" />
                <span className="flex-1">Giảm theo khoảng tiền hóa đơn</span>
                <input
                  aria-label="Bật ưu đãi hóa đơn"
                  type="checkbox"
                  className="size-5 accent-[#b51c00]"
                  checked={fields.length > 0}
                  onChange={(e) =>
                    e.target.checked ? append({ ...emptyTier }) : replace([])
                  }
                />
              </label>
              {fields.length > 0 && (
                <>
                  <p className="text-xs text-slate-600">
                    Áp dụng khi: Từ ≤ tiền hàng sau giảm sản phẩm &lt; Đến. Để
                    trống “Đến” cho bậc cuối không giới hạn.
                  </p>
                  {fields.map((field, index) => (
                    <div
                      key={field.id}
                      className="space-y-3 rounded-lg bg-slate-50 p-3"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium">
                          Bậc {index + 1} · Đã dùng {field.usedCount || 0}
                        </h4>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Xóa bậc ${index + 1}`}
                          onClick={() => remove(index)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1 text-sm">
                          <span>Từ (₫) *</span>
                          <Input
                            type="number"
                            min="0"
                            required
                            {...register(
                              `orderPromotions.${index}.minOrderValue`,
                              { valueAsNumber: true },
                            )}
                          />
                        </label>
                        <label className="space-y-1 text-sm">
                          <span>Đến, không bao gồm (₫)</span>
                          <Input
                            type="number"
                            min="0"
                            placeholder="Không giới hạn"
                            {...register(
                              `orderPromotions.${index}.maxOrderValue`,
                              nullableNumber,
                            )}
                          />
                        </label>
                      </div>
                      {discountInputs(`orderPromotions.${index}`)}
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => append({ ...emptyTier })}
                  >
                    <Plus className="size-4" />
                    Thêm bậc hóa đơn
                  </Button>
                </>
              )}
            </section>
            <section className="space-y-4 rounded-xl border p-4">
              <label className="flex cursor-pointer items-center gap-3 font-semibold">
                <Ticket className="size-5 text-[#b51c00]" />
                <span className="flex-1">Voucher một lần / khách hàng</span>
                <input
                  aria-label="Bật voucher"
                  type="checkbox"
                  className="size-5 accent-[#b51c00]"
                  checked={Boolean(values.voucherConfig)}
                  onChange={(e) => {
                    setValue(
                      "voucherConfig",
                      e.target.checked
                        ? { ...emptyDiscount, minOrderValue: 0 }
                        : null,
                    );
                    if (!e.target.checked) setValue("customerIds", []);
                  }}
                />
              </label>
              {values.voucherConfig && (
                <>
                  {discountInputs("voucherConfig", false)}
                  <label className="block space-y-1 text-sm">
                    <span>Tiền hàng sau giảm hóa đơn tối thiểu (₫) *</span>
                    <Input
                      type="number"
                      min="0"
                      required
                      {...register("voucherConfig.minOrderValue", {
                        valueAsNumber: true,
                      })}
                    />
                  </label>
                  <p className="text-xs text-slate-600">
                    Có thể cấu hình trước, phát voucher sau. Mỗi khách chỉ nhận
                    một voucher của chương trình; khách đã nhận sẽ được bỏ qua.
                  </p>
                  <PromotionPicker
                    kind="customers"
                    disabled={busy}
                    onBusyChange={setSelectingCustomers}
                    value={
                      values.customerIds?.filter((id): id is string =>
                        Boolean(id),
                      ) || []
                    }
                    onChange={(ids) => setValue("customerIds", ids)}
                    excluded={item?.customerVouchers.flatMap((v) =>
                      v.customerId ? [v.customerId._id] : [],
                    )}
                  />
                </>
              )}
            </section>
          </fieldset>
          {errors.title && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
            >
              {errors.title.message}
            </p>
          )}
          <div className="sticky -bottom-6 flex justify-end gap-3 border-t bg-white py-4">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onClose}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={busy}
              className="bg-[#b51c00] text-white hover:bg-[#921700]"
            >
              {saving && <Loader2 className="size-4 animate-spin" />}Lưu chương
              trình
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
export default PromotionForm;
