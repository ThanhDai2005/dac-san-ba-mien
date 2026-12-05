import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAdminCustomerStore } from "@/stores/useAdminCustomerStore";
import type { CustomerImportResult } from "@/types/customerImport";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

const CustomerImportDialog = ({ onImported }: { onImported: () => Promise<void> }) => {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<CustomerImportResult | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const { importing, importCustomers, downloadImportTemplate } = useAdminCustomerStore();

  const handleTemplate = async () => {
    setNotice("");
    setDownloading(true);
    try {
      await downloadImportTemplate();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Không thể tải file mẫu khách hàng");
    } finally {
      setDownloading(false);
    }
  };

  const handleFile = async (nextFile: File | null) => {
    // Cancelling the file picker keeps the previous selection and preview.
    if (!nextFile || busyRef.current || importing) return;
    setResult(null);
    setNotice("");
    setFile(null);
    if (!/\.xlsx$/i.test(nextFile.name) || nextFile.size > 2 * 1024 * 1024) {
      const message = "Chọn file .xlsx, dung lượng tối đa 2 MB";
      setNotice(message);
      toast.error(message);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setFile(nextFile);
    await handleRead("preview", nextFile);
  };

  const handleRead = async (mode: "preview" | "import", selectedFile = file) => {
    if (!selectedFile || busyRef.current || importing) return;
    busyRef.current = true;
    setNotice("");
    if (mode === "preview") setResult(null);
    try {
      const response = await importCustomers(selectedFile, mode);
      setResult(response);
      if (mode === "import") {
        // Retire the selected file after a completed import to prevent accidental resubmission.
        setFile(null);
        if (inputRef.current) inputRef.current.value = "";
        if (response.created > 0) {
          try {
            await onImported();
          } catch {
            toast.error("Đã nhập khách hàng nhưng chưa tải lại được danh sách. Hãy tải lại trang.");
          }
        }
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Không thể đọc file khách hàng");
      if (mode === "import") {
        setResult(null);
        toast.warning("Hãy kiểm tra lại file trước khi nhập lại; yêu cầu trước có thể đã tạo một số khách hàng.");
      }
    } finally {
      busyRef.current = false;
    }
  };

  const handleOpen = (nextOpen: boolean) => {
    if (importing || busyRef.current) return;
    setOpen(nextOpen);
    if (!nextOpen) {
      setFile(null);
      setResult(null);
      setNotice("");
    }
  };

  const buttonClass = "inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed";

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${buttonClass} rounded-[20px]`}>
        <Upload className="h-4 w-4" /> Nhập Excel
      </button>
      <Dialog open={open} onOpenChange={handleOpen}>
        <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto" showCloseButton={!importing}>
          <DialogHeader>
            <DialogTitle>Nhập khách hàng từ Excel</DialogTitle>
            <DialogDescription>
              Kiểm tra file trước khi xác nhận. Mỗi dòng hợp lệ tạo một tài khoản khách hàng mới.
              Dòng lỗi hoặc trùng bị bỏ qua, không cập nhật khách hàng cũ.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg bg-blue-50 p-4 text-sm text-blue-900 space-y-2">
            <p><strong>1.</strong> Nếu chưa có file, tải mẫu và thay dòng minh họa bằng dữ liệu của bạn. Nếu đã có file mẫu, chọn file đó bên dưới. Giữ tiêu đề ở dòng 1, nhập vào sheet đầu tiên.</p>
            <p><strong>2.</strong> Bắt buộc: Họ tên, Email, Số điện thoại, Mật khẩu. Địa chỉ có thể trống; Trạng thái là active hoặc inactive (trống = active).</p>
            <p><strong>3.</strong> Đặt cột Số điện thoại và Mật khẩu là <strong>Text</strong> trước khi gõ. SĐT: 10 số, đầu 03/05/07/08/09. Mật khẩu: từ 6 ký tự, tối đa 72 byte.</p>
            <p>Khách hàng đăng nhập bằng SĐT và mật khẩu đã điền. Giữ file chứa mật khẩu ở nơi riêng tư.</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={downloading || importing} onClick={handleTemplate} className={buttonClass}>
              <Download className="h-4 w-4" /> {downloading ? "Đang tải..." : "Tải file mẫu"}
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium mb-2">File khách hàng (.xlsx, tối đa 2 MB, 500 dòng)</p>
              <div className="flex items-center gap-3">
                <button type="button" disabled={importing} onClick={() => inputRef.current?.click()} className={buttonClass}>
                  Chọn file Excel
                </button>
                <span className="min-w-0 break-all text-sm text-gray-600">{file?.name || "Chưa chọn file"}</span>
              </div>
              <input ref={inputRef} id="customer-excel-file" type="file" accept=".xlsx" disabled={importing}
                aria-label="Chọn file Excel khách hàng"
                onChange={(event) => handleFile(event.target.files?.[0] || null)}
                className="hidden" />
              <p className="mt-2 text-xs text-gray-500">File được kiểm tra ngay sau khi chọn. Chỉ tạo khách hàng khi bạn bấm xác nhận.</p>
            </div>
          </div>

          {notice && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{notice}</p>}

          {result && (
            <div className="space-y-3" aria-live="polite">
              <p className="text-sm font-semibold">
                {result.mode === "preview"
                  ? `Chưa lưu: ${result.total} dòng — ${result.valid} hợp lệ, ${result.invalid} bị bỏ qua.`
                  : `Đã tạo ${result.created}/${result.total} khách hàng. Bỏ qua ${result.total - result.created} dòng.`}
              </p>
              <div className="max-h-72 overflow-auto rounded-lg border border-gray-200">
                <table className="w-full text-sm text-left">
                  <thead className="sticky top-0 bg-gray-100"><tr>
                    <th className="p-3">Dòng</th><th className="p-3">Khách hàng</th><th className="p-3">SĐT</th><th className="p-3">Kết quả</th>
                  </tr></thead>
                  <tbody>{result.rows.map((row) => (
                    <tr key={row.row} className="border-t border-gray-100">
                      <td className="p-3">{row.row}</td>
                      <td className="p-3"><div>{row.displayName}</div><div className="text-gray-500 break-all">{row.email}</div></td>
                      <td className="p-3 whitespace-nowrap">{row.phone}</td>
                      <td className={`p-3 ${row.errors.length ? "text-red-700" : "text-green-700"}`}>
                        {row.errors.length ? row.errors.join("; ") : result.mode === "preview" ? "Hợp lệ" : "Đã tạo"}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-3 border-t border-gray-100 pt-4">
            <button type="button" disabled={importing} onClick={() => handleOpen(false)} className={buttonClass}>Đóng</button>
            <button type="button" disabled={!file || importing} onClick={() => handleRead("preview")} className={buttonClass}>
              {importing ? "Đang xử lý..." : "Kiểm tra file"}
            </button>
            <button type="button" disabled={importing || !file || result?.mode !== "preview" || !result.valid}
              onClick={() => handleRead("import")}
              className="rounded-lg bg-[#b51c00] px-4 py-2 text-sm font-semibold text-white hover:bg-[#8e1400] disabled:opacity-50 disabled:cursor-not-allowed">
              {importing ? "Đang xử lý..." : `Xác nhận tạo${result?.mode === "preview" ? ` ${result.valid} khách hàng` : " khách hàng"}`}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default CustomerImportDialog;
