export interface CustomerImportResult {
  mode: "preview" | "import";
  total: number;
  valid: number;
  invalid: number;
  created: number;
  rows: {
    row: number;
    displayName: string;
    email: string;
    phone: string;
    address: string;
    status: string;
    errors: string[];
  }[];
}
