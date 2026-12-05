import { create } from "zustand";
import { adminPromotionService } from "@/services/adminPromotionService";
import type { AdminPromotionState } from "@/types/store";

// Chỉ nhận kết quả tìm kiếm mới nhất khi các request trả về khác thứ tự.
let latestRequestId = 0;

export const useAdminPromotionStore = create<AdminPromotionState>((set) => ({
  promotions: [],
  totalItems: 0,
  totalPages: 0,
  loading: false,
  saving: false,

  fetchPromotions: async (query) => {
    const requestId = ++latestRequestId;
    try {
      set({ loading: true });
      const response = await adminPromotionService.getList(query);
      if (requestId !== latestRequestId) return;
      set({
        promotions: response.data,
        totalItems: response.totalItems,
        totalPages: response.totalPages,
      });
    } catch (error) {
      console.error("Lỗi khi tải chương trình khuyến mãi:", error);
      throw error;
    } finally {
      if (requestId === latestRequestId) set({ loading: false });
    }
  },

  getDetail: async (promotionId) => {
    try {
      const response = await adminPromotionService.getDetail(promotionId);
      return response.data;
    } catch (error) {
      console.error("Lỗi khi tải chi tiết chương trình:", error);
      throw error;
    }
  },

  savePromotion: async (payload, promotionId) => {
    try {
      set({ saving: true });
      if (promotionId) {
        await adminPromotionService.update(promotionId, payload);
      } else {
        await adminPromotionService.create(payload);
      }
    } catch (error) {
      console.error("Lỗi khi lưu chương trình khuyến mãi:", error);
      throw error;
    } finally {
      set({ saving: false });
    }
  },

  changeStatus: async (promotionId, status) => {
    try {
      set({ saving: true });
      await adminPromotionService.changeStatus(promotionId, status);
    } catch (error) {
      console.error("Lỗi khi đổi trạng thái chương trình:", error);
      throw error;
    } finally {
      set({ saving: false });
    }
  },

  changeMulti: async (ids, type) => {
    try {
      set({ saving: true });
      await adminPromotionService.changeMulti(ids, type);
    } catch (error) {
      console.error("Lỗi khi cập nhật nhiều chương trình:", error);
      throw error;
    } finally {
      set({ saving: false });
    }
  },

  deletePromotion: async (promotionId) => {
    try {
      set({ saving: true });
      await adminPromotionService.deleteItem(promotionId);
    } catch (error) {
      console.error("Lỗi khi xóa chương trình:", error);
      throw error;
    } finally {
      set({ saving: false });
    }
  },

  issueVouchers: async (promotionId, customerIds) => {
    try {
      set({ saving: true });
      await adminPromotionService.issueVouchers(promotionId, customerIds);
    } catch (error) {
      console.error("Lỗi khi phát voucher:", error);
      throw error;
    } finally {
      set({ saving: false });
    }
  },

  getOptions: async (kind, keyword, page) => {
    try {
      const response = await adminPromotionService.options(kind, keyword, page);
      return response;
    } catch (error) {
      console.error("Lỗi khi tải lựa chọn khuyến mãi:", error);
      throw error;
    }
  },
}));
