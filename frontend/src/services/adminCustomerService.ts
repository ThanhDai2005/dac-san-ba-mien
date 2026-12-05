import adminAxios from "@/lib/adminAxios";
import type { CustomerImportResult } from "@/types/customerImport";

export const adminCustomerService = {
  downloadImportTemplate: async () => {
    const response = await adminAxios.get<Blob>(
      "/admin/customer/import-template",
      {
        responseType: "blob",
      },
    );
    if (
      !response.headers["content-type"]?.includes(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      )
    ) {
      throw new Error(
        "Máy chủ không trả về file Excel. Hãy kiểm tra backend và tải lại trang.",
      );
    }
    return response.data;
  },

  importExcel: async (file: File, mode: "preview" | "import") => {
    const formData = new FormData();
    formData.append("file", file);
    const response = await adminAxios.post<{
      message: string;
      data: CustomerImportResult;
    }>("/admin/customer/import-excel", formData, { params: { mode } });
    if (!response.data?.data || !Array.isArray(response.data.data.rows)) {
      throw new Error(
        "Máy chủ trả về kết quả đọc Excel không hợp lệ. Hãy kiểm tra backend và tải lại trang.",
      );
    }
    return response.data;
  },

  getList: async (keyword = "", status = "", page = 1, limit = 10) => {
    const response = await adminAxios.get(
      `/admin/customer?keyword=${keyword}&status=${status}&page=${page}&limit=${limit}`,
    );
    return response.data;
  },

  getDetail: async (customerId: string) => {
    const response = await adminAxios.get(`/admin/customer/${customerId}`);
    return response.data;
  },

  create: async (data: {
    displayName: string;
    email: string;
    phone: string;
    password: string;
    status?: string;
    address?: string;
  }) => {
    const response = await adminAxios.post("/admin/customer", data);
    return response.data;
  },

  update: async (
    customerId: string,
    data: {
      displayName?: string;
      email?: string;
      phone?: string;
      password?: string;
      status?: string;
      address?: string;
    },
  ) => {
    const response = await adminAxios.patch(
      `/admin/customer/update/${customerId}`,
      data,
    );
    return response.data;
  },

  changeStatus: async (customerId: string, status: string) => {
    const response = await adminAxios.patch(
      `/admin/customer/change-status/${customerId}`,
      { status },
    );
    return response.data;
  },

  changeMulti: async (
    ids: string[],
    type: "active" | "inactive" | "delete-all",
  ) => {
    const response = await adminAxios.patch("/admin/customer/change-multi", {
      ids,
      type,
    });
    return response.data;
  },

  delete: async (customerId: string) => {
    const response = await adminAxios.patch(
      `/admin/customer/delete/${customerId}`,
    );
    return response.data;
  },
};
