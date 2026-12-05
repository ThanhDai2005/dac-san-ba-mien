import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  Loader2,
  Package,
  PauseCircle,
  Pencil,
  Plus,
  Search,
  Send,
  Tag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useAdminPromotionStore } from "@/stores/useAdminPromotionStore";
import { useAdminAuthStore } from "@/stores/useAdminAuthStore";
import { hasPermission } from "@/lib/permissions";
import { confirmDelete } from "@/lib/sweetalert";
import {
  promotionAvailability,
  promotionDate,
  promotionError,
} from "@/lib/adminPromotion";
import type { PromotionDetail, PromotionProgram } from "@/types/adminPromotion";
import AdminHeader from "@/components/admin/AdminHeader";
import AdminPagination from "@/components/admin/AdminPagination";
import NoPermissionScreen from "@/components/admin/NoPermissionScreen";
import PromotionForm from "@/components/admin/PromotionForm";
import PromotionDetailPanel from "@/components/admin/PromotionDetailPanel";
import PromotionPicker from "@/components/admin/PromotionPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const PromotionManagement = () => {
  const [params, setParams] = useSearchParams();
  const searchTerm = params.get("keyword") || "",
    status = params.get("status") || "";
  const page = Math.max(1, Number(params.get("page")) || 1),
    limit = Number(params.get("limit")) || 10;
  const queryKey = params.toString();
  const user = useAdminAuthStore((s) => s.user);
  const canView = hasPermission(user, "promotions_view"),
    canCreate = hasPermission(user, "promotions_create"),
    canEdit = hasPermission(user, "promotions_edit"),
    canDelete = hasPermission(user, "promotions_delete");
  const {
    promotions,
    loading,
    saving,
    totalItems,
    totalPages,
    fetchPromotions,
    getDetail,
    changeStatus,
    changeMulti,
    deletePromotion,
    issueVouchers,
  } = useAdminPromotionStore();
  const [localKeyword, setLocalKeyword] = useState(searchTerm);
  const [preview, setPreview] = useState<{
    id: string;
    pinned: boolean;
    queryKey: string;
  } | null>(null);
  const [editor, setEditor] = useState<{ item?: PromotionDetail } | null>(null);
  const [editing, setEditing] = useState(false);
  const [issueItem, setIssueItem] = useState<PromotionDetail | null>(null);
  const [customers, setCustomers] = useState<string[]>([]);
  const [selectingCustomers, setSelectingCustomers] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const issueBusy = saving || selectingCustomers || issuing;
  const [selected, setSelected] = useState<{ queryKey: string; ids: string[] }>(
    { queryKey, ids: [] },
  );
  const [now, setNow] = useState(() => Date.now());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activePreview =
    preview?.queryKey === queryKey &&
    promotions.some((p) => p._id === preview.id)
      ? preview
      : null;
  const selectedIds = selected.queryKey === queryKey ? selected.ids : [];
  const updateURL = useCallback(
    (updates: Record<string, string>) => {
      const next = new URLSearchParams(params);
      Object.entries(updates).forEach(([key, value]) => {
        if (value && !(key === "page" && value === "1")) next.set(key, value);
        else next.delete(key);
      });
      setParams(next);
      setPreview(null);
    },
    [params, setParams],
  );

  // Đồng bộ ô tìm kiếm khi người dùng bấm Back/Forward trên trình duyệt.
  useEffect(() => {
    setLocalKeyword(searchTerm);
  }, [searchTerm]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (localKeyword !== searchTerm) {
        updateURL({ keyword: localKeyword, page: "1" });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [localKeyword, searchTerm, updateURL]);

  const refetchPromotions = async () => {
    await fetchPromotions({ keyword: searchTerm, status, page, limit });
  };

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => {
      clearInterval(interval);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (canView)
      fetchPromotions({ keyword: searchTerm, status, page, limit }).catch(
        (error: unknown) => toast.error(promotionError(error)),
      );
    // Cập nhật lại nhóm và thứ tự khi chương trình đến giờ bắt đầu/kết thúc.
  }, [canView, searchTerm, status, page, limit, now, fetchPromotions]);
  useEffect(() => {
    if (!activePreview) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreview(null);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [activePreview]);
  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
  };
  const show = (id: string, pinned = false) => {
    clearTimer();
    if (!pinned && activePreview?.pinned) return;
    if (pinned)
      setPreview({
        id,
        pinned: activePreview?.id === id ? !activePreview.pinned : true,
        queryKey,
      });
    else
      timer.current = setTimeout(
        () => setPreview({ id, pinned: false, queryKey }),
        180,
      );
  };
  const edit = async (item: PromotionProgram) => {
    setEditing(true);
    try {
      setEditor({ item: await getDetail(item._id) });
    } catch (error) {
      toast.error(promotionError(error));
    } finally {
      setEditing(false);
    }
  };
  const handleChangeStatus = async (
    promotionId: string,
    nextStatus: "active" | "inactive",
  ) => {
    try {
      await changeStatus(promotionId, nextStatus);
      setPreview(null);
      await refetchPromotions();
      toast.success("Đã cập nhật trạng thái chương trình");
    } catch (error) {
      toast.error(promotionError(error));
    }
  };

  const handleDelete = async (promotionId: string) => {
    const result = await confirmDelete(
      "Xóa chương trình?",
      "Các ưu đãi sẽ ngưng áp dụng. Lịch sử đã dùng được giữ lại.",
    );
    if (!result.isConfirmed) return;
    try {
      await deletePromotion(promotionId);
      setPreview(null);
      setSelected({ queryKey, ids: [] });
      await refetchPromotions();
      toast.success("Đã xóa chương trình");
    } catch (error) {
      toast.error(promotionError(error));
    }
  };

  const handleBulkAction = async (
    type: "active" | "inactive" | "delete-all",
  ) => {
    if (!selectedIds.length) return;
    if (type === "delete-all") {
      const result = await confirmDelete(
        "Xóa các chương trình đã chọn?",
        "Các ưu đãi thuộc chương trình sẽ ngưng áp dụng.",
      );
      if (!result.isConfirmed) return;
    }
    try {
      await changeMulti(selectedIds, type);
      setPreview(null);
      setSelected({ queryKey, ids: [] });
      await refetchPromotions();
      toast.success("Đã cập nhật chương trình");
    } catch (error) {
      toast.error(promotionError(error));
    }
  };

  const openIssue = (item: PromotionDetail) => {
    setCustomers([]);
    setSelectingCustomers(false);
    setIssueItem(item);
  };
  if (!canView)
    return (
      <NoPermissionScreen
        breadcrumbItems={[
          { label: "Chương trình khuyến mãi", isCurrentPage: true },
        ]}
      />
    );
  return (
    <>
      <AdminHeader
        items={[
          { label: "Quản lý", href: "/admin/dashboard" },
          { label: "Quản lý khuyến mãi", isCurrentPage: true },
        ]}
      />
      <main className="min-w-0 space-y-5 bg-slate-50 p-6 text-slate-900 lg:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#b51c00]">
              <Tag className="size-4" />
              Quản lý khuyến mãi
            </div>
            <h1 className="text-2xl font-bold">Chương trình khuyến mãi</h1>
          </div>
          {canCreate && (
            <Button
              disabled={saving || editing}
              onClick={() => setEditor({})}
              className="cursor-pointer bg-[#b51c00] text-white hover:bg-[#921700]"
            >
              <Plus className="size-4" />
              Tạo chương trình
            </Button>
          )}
        </div>
        <div
          className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)]"
          onMouseEnter={clearTimer}
          onMouseLeave={() => {
            clearTimer();
            if (!activePreview?.pinned)
              timer.current = setTimeout(
                () => setPreview((p) => (p?.pinned ? p : null)),
                280,
              );
          }}
        >
          <section
            className="min-w-0 self-start overflow-hidden rounded-xl border bg-white shadow-sm"
            aria-label="Danh sách chương trình"
            aria-busy={loading}
          >
            <div className="flex flex-wrap items-center gap-3 border-b p-4">
              <form
                className="flex min-w-0 flex-1 gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  updateURL({ keyword: localKeyword, page: "1" });
                }}
              >
                <Input
                  aria-label="Tìm tên hoặc mã chương trình"
                  placeholder="Tìm tên hoặc mã chương trình…"
                  value={localKeyword}
                  onChange={(e) => setLocalKeyword(e.target.value)}
                  className="min-w-0"
                />
                <Button
                  type="submit"
                  variant="outline"
                  size="icon"
                  aria-label="Tìm kiếm"
                >
                  <Search className="size-4" />
                </Button>
              </form>
              <select
                aria-label="Lọc trạng thái"
                value={status}
                onChange={(e) =>
                  updateURL({ status: e.target.value, page: "1" })
                }
                className="h-9 rounded-md border bg-white px-2 text-sm"
              >
                <option value="">Tất cả</option>
                <option value="ongoing">Đang diễn ra</option>
                <option value="upcoming">Sắp diễn ra</option>
                <option value="inactive">Ngưng áp dụng</option>
                <option value="expired">Đã hết hạn</option>
                {status === "active" && (
                  <option value="active">Kích hoạt (tất cả thời gian)</option>
                )}
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-slate-600">
              <span>
                {totalItems} chương trình · Hover xem nhanh, click để ghim
              </span>
              {loading && (
                <span role="status" className="flex gap-1">
                  <Loader2 className="size-4 animate-spin" />
                  Đang tải
                </span>
              )}
            </div>
            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-y bg-red-50 px-4 py-2 text-xs">
                <strong>{selectedIds.length} đã chọn</strong>
                {canEdit && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() => handleBulkAction("active")}
                    >
                      Kích hoạt
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() => handleBulkAction("inactive")}
                    >
                      Ngưng áp dụng
                    </Button>
                  </>
                )}
                {canDelete && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => handleBulkAction("delete-all")}
                  >
                    Xóa đã chọn
                  </Button>
                )}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-3">
                      {(canEdit || canDelete) && (
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả chương trình trên trang"
                          checked={
                            promotions.length > 0 &&
                            promotions.every((p) => selectedIds.includes(p._id))
                          }
                          onChange={(e) =>
                            setSelected({
                              queryKey,
                              ids: e.target.checked
                                ? promotions.map((p) => p._id)
                                : [],
                            })
                          }
                        />
                      )}
                    </th>
                    <th className="py-3 pr-3">STT</th>
                    <th className="min-w-40 py-3 pr-3">
                      Tên / Mã chương trình
                    </th>
                    <th className="min-w-24 py-3 pr-3">Loại áp dụng</th>
                    <th className="min-w-36 py-3 pr-3">Thời gian</th>
                    <th className="py-3 pr-3">Trạng thái</th>
                    <th className="py-3 pr-3">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {promotions.map((item, index) => (
                    <tr
                      key={item._id}
                      onMouseEnter={() => show(item._id)}
                      onClick={() => show(item._id, true)}
                      className={`cursor-pointer transition-colors motion-reduce:transition-none ${activePreview?.id === item._id ? "bg-red-50/70" : "hover:bg-slate-50"}`}
                    >
                      <td
                        className="px-3 py-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(canEdit || canDelete) && (
                          <input
                            type="checkbox"
                            aria-label={`Chọn ${item.title}`}
                            checked={selectedIds.includes(item._id)}
                            onChange={(e) =>
                              setSelected({
                                queryKey,
                                ids: e.target.checked
                                  ? [...selectedIds, item._id]
                                  : selectedIds.filter((id) => id !== item._id),
                              })
                            }
                          />
                        )}
                      </td>
                      <td className="pr-3 text-xs text-slate-600">
                        {(page - 1) * limit + index + 1}
                      </td>
                      <td className="py-4 pr-3">
                        <button
                          type="button"
                          className="cursor-pointer text-left font-semibold focus-visible:rounded focus-visible:outline-2 focus-visible:outline-[#b51c00]"
                          aria-expanded={activePreview?.id === item._id}
                          onClick={(e) => {
                            e.stopPropagation();
                            show(item._id, true);
                          }}
                          onFocus={() => show(item._id)}
                        >
                          {item.title}
                        </button>
                        <span className="mt-1 block font-mono text-xs text-slate-600">
                          {item.code}
                        </span>
                      </td>
                      <td className="py-4 pr-3">
                        <div className="flex flex-wrap gap-1">
                          {item.hasProductPromotion && (
                            <Badge
                              variant="outline"
                              className="border-blue-200 bg-blue-50 text-blue-800"
                            >
                              Sản phẩm
                            </Badge>
                          )}
                          {item.hasOrderPromotion && (
                            <Badge
                              variant="outline"
                              className="border-amber-200 bg-amber-50 text-amber-900"
                            >
                              Hóa đơn
                            </Badge>
                          )}
                          {item.hasCustomerVoucher && (
                            <Badge
                              variant="outline"
                              className="border-violet-200 bg-violet-50 text-violet-800"
                            >
                              Voucher
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="py-4 pr-3 text-xs">
                        <span className="block">
                          {promotionDate(item.startDate)}
                        </span>
                        <span className="mt-1 block text-slate-600">
                          đến {promotionDate(item.endDate)}
                        </span>
                        <span className="mt-2 block font-medium">
                          {promotionAvailability(item, now)}
                        </span>
                      </td>
                      <td className="py-4 pr-3">
                        <Badge
                          variant="outline"
                          className={
                            item.status === "active"
                              ? "bg-emerald-50 text-emerald-800"
                              : "bg-slate-100 text-slate-700"
                          }
                        >
                          {item.status === "active" ? "Kích hoạt" : "Đã ngưng"}
                        </Badge>
                      </td>
                      <td
                        className="py-4 pr-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex">
                          {canEdit && (
                            <>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`Sửa ${item.title}`}
                                title="Sửa"
                                disabled={saving || editing}
                                onClick={() => edit(item)}
                              >
                                <Pencil className="size-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={
                                  item.status === "active"
                                    ? "Ngưng áp dụng"
                                    : "Kích hoạt"
                                }
                                title={
                                  item.status === "active"
                                    ? "Ngưng áp dụng"
                                    : "Kích hoạt"
                                }
                                disabled={saving}
                                onClick={() =>
                                  handleChangeStatus(
                                    item._id,
                                    item.status === "active"
                                      ? "inactive"
                                      : "active",
                                  )
                                }
                              >
                                <PauseCircle className="size-4" />
                              </Button>
                            </>
                          )}
                          {canDelete && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Xóa ${item.title}`}
                              title="Xóa"
                              className="text-red-700"
                              disabled={saving}
                              onClick={() => handleDelete(item._id)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!loading && !promotions.length && (
                    <tr>
                      <td colSpan={7} className="p-12 text-center">
                        <Package className="mx-auto mb-3 size-9 text-slate-400" />
                        <p className="font-medium">
                          Chưa có chương trình phù hợp
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          Thử đổi bộ lọc hoặc tạo chương trình khuyến mãi đầu
                          tiên.
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <AdminPagination
              currentPage={page}
              totalPages={totalPages}
              limit={limit}
              onPageChange={(p) => updateURL({ page: String(p) })}
              onLimitChange={(l) => updateURL({ limit: String(l), page: "1" })}
            />
          </section>
          <div className="min-w-0 self-start">
            {activePreview ? (
              <PromotionDetailPanel
                key={activePreview.id}
                id={activePreview.id}
                pinned={activePreview.pinned}
                canEdit={canEdit}
                onPin={() =>
                  setPreview({
                    ...activePreview,
                    pinned: !activePreview.pinned,
                  })
                }
                onClose={() => {
                  clearTimer();
                  setPreview(null);
                }}
                onIssue={openIssue}
              />
            ) : (
              <div className="flex min-h-80 flex-col items-center justify-center rounded-xl border border-dashed bg-white p-8 text-center">
                <Tag className="mb-4 size-10 text-[#b51c00]/60" />
                <h2 className="font-semibold">Chi tiết chương trình</h2>
                <p className="mt-2 max-w-64 text-sm leading-6 text-slate-600">
                  Di chuột lên chương trình để xem nhanh. Bấm tên chương trình
                  để ghim và thao tác với các ưu đãi bên trong.
                </p>
              </div>
            )}
          </div>
        </div>
      </main>
      {editor && (
        <PromotionForm
          item={editor.item}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            setPreview(null);
            refetchPromotions().catch((error: unknown) =>
              toast.error(promotionError(error)),
            );
          }}
        />
      )}
      <Dialog
        open={Boolean(issueItem)}
        onOpenChange={(open) => {
          if (!open && !issueBusy) setIssueItem(null);
        }}
      >
        <DialogContent
          showCloseButton={!issueBusy}
          className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
        >
          <DialogHeader className="text-left">
            <DialogTitle>Phát voucher</DialogTitle>
            <DialogDescription className="break-words leading-5">
              {issueItem?.title} · Mỗi khách chỉ nhận một voucher của chương
              trình.
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0">
            {issueItem && (
              <PromotionPicker
                key={issueItem._id}
                kind="customers"
                value={customers}
                onChange={setCustomers}
                disabled={issueBusy}
                onBusyChange={setSelectingCustomers}
                excluded={issueItem.customerVouchers.flatMap((v) =>
                  v.customerId ? [v.customerId._id] : [],
                )}
              />
            )}
          </div>
          <DialogFooter className="flex-col gap-2 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={issueBusy}
              onClick={() => setIssueItem(null)}
              className="h-9 cursor-pointer"
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={issueBusy || !customers.length}
              className="h-9 cursor-pointer bg-[#b51c00] text-white hover:bg-[#8e1400] focus-visible:ring-[#b51c00]/20"
              onClick={async () => {
                if (!issueItem || issueBusy) return;
                setIssuing(true);
                try {
                  await issueVouchers(issueItem._id, customers);
                  toast.success("Đã phát voucher cho khách hàng chưa nhận");
                  setIssueItem(null);
                  setPreview(null);
                  await refetchPromotions();
                } catch (error) {
                  toast.error(promotionError(error));
                } finally {
                  setIssuing(false);
                }
              }}
            >
              {issuing ? (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
              ) : (
                <Send className="size-4" />
              )}
              {issuing
                ? "Đang gửi voucher…"
                : `Gửi cho ${customers.length} khách hàng`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
export default PromotionManagement;
