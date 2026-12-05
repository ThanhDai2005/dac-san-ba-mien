import multer from "multer";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter: (req, file, callback) => {
    if (!/\.xlsx$/i.test(file.originalname)) {
      return callback(new Error("Chỉ nhận file Excel .xlsx"));
    }
    callback(null, true);
  },
}).single("file");

export const uploadCustomerExcel = (req, res, next) => {
  upload(req, res, (error) => {
    if (error) {
      const message =
        error.code === "LIMIT_FILE_SIZE"
          ? "File Excel không được vượt quá 2 MB"
          : error instanceof multer.MulterError
            ? "Chỉ gửi một file Excel trong trường file"
            : error.message;
      return res.status(400).json({ message });
    }
    next();
  });
};
