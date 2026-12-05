import ExcelJS from "exceljs";
import bcrypt from "bcrypt";
import User from "../../../../models/user.model.js";
import Customer from "../../../../models/customer.model.js";

const columns = [
  { header: "Họ tên", key: "displayName", width: 28 },
  { header: "Email", key: "email", width: 36 },
  { header: "Số điện thoại", key: "phone", width: 20 },
  { header: "Mật khẩu", key: "password", width: 24 },
  { header: "Địa chỉ", key: "address", width: 45 },
  { header: "Trạng thái", key: "status", width: 18 },
];

// [GET] /api/v1/admin/customer/import-template
export const downloadTemplate = async (req, res) => {
  try {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("KhachHang");
    sheet.columns = columns;
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.getRow(1).font = { bold: true };
    // Text format preserves leading zeroes in phone numbers and passwords.
    sheet.getColumn("phone").numFmt = "@";
    sheet.getColumn("password").numFmt = "@";
    sheet.addRow({
      displayName: "Nguyễn Văn An",
      email: "khachhang.mau@example.com",
      phone: "0912345678",
      password: "An2026!abc",
      address: "12 Nguyễn Huệ, TP. Hồ Chí Minh",
      status: "active",
    });
    sheet.getCell("A2").note =
      "Dòng minh họa. Hãy thay bằng thông tin khách hàng thật hoặc xóa trước khi nhập.";
    for (let row = 2; row <= 501; row += 1) {
      sheet.getCell(row, 6).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: ['"active,inactive"'],
        showErrorMessage: true,
        error: "Chọn active hoặc inactive",
      };
    }
    const guide = workbook.addWorksheet("HuongDan");
    guide.getColumn(1).width = 110;
    [
      "Chỉ đọc sheet đầu tiên (KhachHang). Dòng 1 là tiêu đề, mỗi dòng sau là một khách hàng.",
      "Bắt buộc: Họ tên, Email, Số điện thoại, Mật khẩu. Giữ nguyên tên các cột.",
      "Số điện thoại và Mật khẩu phải có định dạng Text trước khi nhập để giữ số 0 đầu.",
      "Số điện thoại Việt Nam: 10 chữ số, đầu 03, 05, 07, 08 hoặc 09.",
      "Mật khẩu ít nhất 6 ký tự, tối đa 72 byte. Không dùng chung mật khẩu cho mọi khách hàng.",
      "Địa chỉ có thể trống. Trạng thái: active (hoạt động), inactive (khóa); trống mặc định active.",
      "Thay hoặc xóa dòng minh họa trước khi gửi. Tối đa 500 khách hàng/file, dung lượng 2 MB, định dạng .xlsx.",
      "Chỉ tạo mới. Dòng sai hoặc trùng email/SĐT bị bỏ qua; không cập nhật tài khoản cũ.",
      "Mật khẩu được mã hóa khi lưu. Khách hàng đăng nhập bằng SĐT và mật khẩu trong file.",
      "Giữ file có mật khẩu ở nơi riêng tư. Không hỗ trợ công thức trong các ô dữ liệu.",
    ].forEach((text) => guide.addRow([text]));
    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="Mau_Nhap_Khach_Hang.xlsx"',
    );
    res.status(200).send(buffer);
  } catch (error) {
    console.log("Lỗi khi gọi downloadTemplate customer", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// Preview and import use the same parser and validation; preview never writes.
// [POST] /api/v1/admin/customer/import-excel?mode=preview|import
export const importExcel = async (req, res) => {
  try {
    const mode = req.query.mode || "preview";
    if (!["preview", "import"].includes(mode)) {
      return res.status(400).json({ message: "Chế độ nhập không hợp lệ" });
    }
    if (!req.file) {
      return res
        .status(400)
        .json({ message: "Vui lòng chọn file Excel .xlsx" });
    }
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(req.file.buffer);
    } catch {
      return res.status(400).json({
        message:
          "Không đọc được file .xlsx. File có thể hỏng hoặc sai định dạng.",
      });
    }
    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.actualRowCount < 2) {
      return res
        .status(400)
        .json({ message: "Sheet đầu tiên chưa có dữ liệu khách hàng" });
    }
    if (sheet.columnCount > 20 || sheet.rowCount > 5000) {
      return res.status(400).json({
        message:
          "Sheet quá lớn. Hãy dùng file mẫu, tối đa 500 dòng khách hàng.",
      });
    }
    const columnMap = {};
    const invalidHeaders = [];
    sheet.getRow(1).eachCell((cell, index) => {
      const column = columns.find((item) => item.header === cell.text.trim());
      if (!column || columnMap[column.key]) invalidHeaders.push(cell.address);
      else columnMap[column.key] = index;
    });
    if (
      invalidHeaders.length ||
      columns.slice(0, 4).some((column) => !columnMap[column.key])
    ) {
      return res.status(400).json({
        message:
          "Tiêu đề không đúng hoặc bị lặp. Dùng các cột: Họ tên, Email, Số điện thoại, Mật khẩu, Địa chỉ, Trạng thái.",
      });
    }
    const rows = [];
    const seenEmails = new Set();
    const seenPhones = new Set();
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1 || !row.hasValues) return;
      const values = {};
      const errors = [];
      for (const column of columns) {
        const cell = columnMap[column.key]
          ? row.getCell(columnMap[column.key])
          : null;
        if (
          cell?.type === ExcelJS.ValueType.Formula ||
          cell?.type === ExcelJS.ValueType.Error
        ) {
          errors.push(`${column.header}: không chấp nhận công thức hoặc ô lỗi`);
        }
        if (
          ["phone", "password"].includes(column.key) &&
          cell?.value != null &&
          typeof cell.value !== "string"
        ) {
          errors.push(`${column.header}: cần nhập ở định dạng Text`);
        }
        values[column.key] =
          column.key === "password"
            ? cell?.text || ""
            : (cell?.text || "").trim();
      }
      if (Object.values(values).every((value) => !value.trim())) return;
      values.email = values.email.toLowerCase();
      values.status = values.status.toLowerCase() || "active";
      if (!values.displayName || values.displayName.length > 200)
        errors.push("Họ tên bắt buộc, tối đa 200 ký tự");
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email) ||
        values.email.length > 254
      )
        errors.push("Email không hợp lệ");
      // Match the client sign-in validator so imported customers can sign in.
      if (!/^(03|05|07|08|09)\d{8}$/.test(values.phone))
        errors.push("SĐT cần 10 chữ số, đầu 03/05/07/08/09; giữ số 0 đầu");
      if (
        values.password.trim().length < 6 ||
        Buffer.byteLength(values.password, "utf8") > 72
      )
        errors.push("Mật khẩu cần ít nhất 6 ký tự, tối đa 72 byte");
      if (values.address.length > 1000)
        errors.push("Địa chỉ tối đa 1000 ký tự");
      if (!["active", "inactive"].includes(values.status))
        errors.push("Trạng thái phải là active hoặc inactive");
      if (seenEmails.has(values.email)) errors.push("Email bị lặp trong file");
      if (seenPhones.has(values.phone)) errors.push("SĐT bị lặp trong file");
      seenEmails.add(values.email);
      seenPhones.add(values.phone);
      rows.push({ row: rowNumber, values, errors });
    });
    if (!rows.length || rows.length > 500) {
      return res
        .status(400)
        .json({ message: "File cần có từ 1 đến 500 dòng khách hàng" });
    }

    const existingUsers = await User.find({
      deleted: false,
      $or: [
        { email: { $in: rows.map((row) => row.values.email) } },
        { phone: { $in: rows.map((row) => row.values.phone) } },
      ],
    })
      .select("email phone")
      .lean();
    // The unique email index also reserves emails of soft-deleted users.
    const reservedUsers = await User.find({
      deleted: true,
      email: { $in: rows.map((row) => row.values.email) },
    })
      .select("email")
      .lean();
    const existingEmails = new Set(
      [...existingUsers, ...reservedUsers].map((user) => user.email),
    );
    const existingPhones = new Set(existingUsers.map((user) => user.phone));
    for (const row of rows) {
      if (existingEmails.has(row.values.email))
        row.errors.push("Email đã được sử dụng trong hệ thống");
      if (existingPhones.has(row.values.phone))
        row.errors.push("SĐT đã tồn tại trong hệ thống");
    }

    let created = 0;
    for (const row of rows) {
      if (mode !== "import" || row.errors.length) continue;
      const { password, ...userData } = row.values;
      const hashedPassword = await bcrypt.hash(password, 10);
      try {
        // Both records commit together. A failed insert cannot leave a login without a customer profile.
        await User.db.transaction(async (session) => {
          const duplicate = await User.exists({
            deleted: false,
            $or: [{ email: userData.email }, { phone: userData.phone }],
          }).session(session);
          if (duplicate) {
            const conflict = new Error(
              "Email hoặc SĐT vừa được sử dụng. Dòng này được bỏ qua.",
            );
            conflict.code = "CUSTOMER_CONFLICT";
            throw conflict;
          }
          const [user] = await User.create(
            [
              {
                displayName: userData.displayName,
                email: userData.email,
                phone: userData.phone,
                hashedPassword,
                status: userData.status,
              },
            ],
            { session },
          );
          await Customer.create(
            [{ userId: user._id, address: userData.address }],
            { session },
          );
        });
        created += 1;
      } catch (error) {
        if (error.code === 11000 || error.code === "CUSTOMER_CONFLICT") {
          row.errors.push(
            "Email hoặc SĐT đã được sử dụng. Dòng này được bỏ qua.",
          );
        } else {
          console.log(
            "Lỗi khi gọi importExcel customer, dòng",
            row.row,
            "mã",
            error.code,
          );
          row.errors.push(
            "Không thể tạo khách hàng do lỗi hệ thống. Hãy thử lại dòng này.",
          );
        }
      }
    }
    const valid = rows.filter((row) => !row.errors.length).length;
    res.status(mode === "import" && created > 0 ? 201 : 200).json({
      message:
        mode === "preview"
          ? "Đã kiểm tra file, chưa tạo khách hàng"
          : `Đã tạo ${created} khách hàng, bỏ qua ${rows.length - created} dòng`,
      data: {
        mode,
        total: rows.length,
        valid,
        invalid: rows.length - valid,
        created,
        // Never return passwords to the browser or logs.
        rows: rows.map(({ row, values, errors }) => ({
          row,
          displayName: values.displayName,
          email: values.email,
          phone: values.phone,
          address: values.address,
          status: values.status,
          errors,
        })),
      },
    });
  } catch (error) {
    console.log("Lỗi khi gọi importExcel customer, mã", error.code);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
