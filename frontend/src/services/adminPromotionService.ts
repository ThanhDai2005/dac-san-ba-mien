import api from "@/lib/adminAxios";
import type { PromotionPayload, PromotionQuery } from "@/types/adminPromotion";

export const adminPromotionService = {
  getList: async (params: PromotionQuery) => {
    const response = await api.get("/admin/promotions", { params });
    return response.data;
  },
  getDetail: async (promotionId: string) => {
    const response = await api.get(`/admin/promotions/${promotionId}`);
    return response.data;
  },
  create: async (payload: PromotionPayload) => {
    const response = await api.post("/admin/promotions", payload);
    return response.data;
  },
  update: async (promotionId: string, payload: PromotionPayload) => {
    const response = await api.patch(
      `/admin/promotions/update/${promotionId}`,
      payload,
    );
    return response.data;
  },
  changeStatus: async (promotionId: string, status: string) => {
    const response = await api.patch(
      `/admin/promotions/change-status/${promotionId}`,
      { status },
    );
    return response.data;
  },
  changeMulti: async (ids: string[], type: string) => {
    const response = await api.patch("/admin/promotions/change-multi", {
      ids,
      type,
    });
    return response.data;
  },
  deleteItem: async (promotionId: string) => {
    const response = await api.patch(`/admin/promotions/delete/${promotionId}`);
    return response.data;
  },
  issueVouchers: async (promotionId: string, customerIds: string[]) => {
    const response = await api.post(
      `/admin/promotions/${promotionId}/issue-vouchers`,
      { customerIds },
    );
    return response.data;
  },
  options: async (
    kind: "products" | "customers",
    keyword: string,
    page: number,
  ) => {
    const response = await api.get("/admin/promotions/options", {
      params: { kind, keyword, page },
    });
    return response.data;
  },
};
