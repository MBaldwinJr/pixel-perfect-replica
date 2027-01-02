export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type FiscalCatalogBase = {
  id: string;
  company_id: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};
type FiscalSupplierRow = FiscalCatalogBase & {
  cnpj: string;
  legal_name: string;
  trade_name: string | null;
  state: string;
};
type FiscalProductRow = FiscalCatalogBase & {
  sku: string;
  description: string;
  unit: string;
  ncm: string | null;
  cest: string | null;
};
type FiscalDocumentRow = {
  id: string;
  company_id: string;
  access_key: string;
  issued_at: string;
  issue_date: string;
  series: string;
  number: string;
  issuer_cnpj: string;
  issuer_name: string;
  issuer_crt: string | null;
  recipient_cnpj: string | null;
  direction: "received" | "issued";
  recipient_kind: "CNPJ" | "CPF";
  operation_type: "0" | "1" | null;
  protocol: string;
  status_code: string;
  invoice_total: number;
  product_total: number;
  invoice_total_rtc: number | null;
  freight: number | null;
  discount: number | null;
  icms: number | null;
  icms_st: number | null;
  ipi: number | null;
  pis: number | null;
  cofins: number | null;
  ibs: number | null;
  cbs: number | null;
  item_count: number;
  source_sha256: string;
  imported_by: string;
  created_at: string;
};
type FiscalItemRow = {
  company_id: string;
  document_id: string;
  line: number;
  supplier_code: string;
  description: string;
  ncm: string;
  cest: string | null;
  cfop: string;
  unit: string;
  quantity: number;
  unit_price: number;
  product_total: number;
  icms_code: string | null;
  product_discount: number | null;
  icms_origin: string | null;
  sn_credit_rate: number | null;
  sn_credit_amount: number | null;
  pis_code: string | null;
  cofins_code: string | null;
  ibs_cbs_code: string | null;
  tax_class: string | null;
  rtc_base: number | null;
  rtc_ibs: number | null;
  rtc_cbs: number | null;
};
type AgneImportRow = {
  id: string;
  company_id: string;
  report_company: string;
  page_count: number;
  row_count: number;
  source_sha256: string;
  rows_digest: string;
  imported_by: string;
  imported_at: string;
};
type SupplierLinkRow = {
  position_description: string;
  position_date: string;
  id: string;
  company_id: string;
  position_id: string;
  sku: string;
  unit: string;
  issuer_cnpj: string;
  issuer_name: string;
  supplier_code: string;
  ncm: string;
  cfop: string;
  evidence_document_id: string;
  evidence_line: number;
  evidence_date: string;
  valid_from: string;
  valid_until: string;
  review_note: string;
  reviewed_by: string;
  reviewed_at: string;
  revoked_by: string | null;
  revoked_at: string | null;
  revoke_note: string | null;
};
type AgnePositionImportRow = {
  id: string;
  company_id: string;
  report_company: string;
  report_cnpj: string;
  emitted_at: string;
  position_date: string;
  valuation: "Última Compra" | "Custo Médio";
  scope: "Sem Filtro de Empresa";
  page_count: number;
  row_count: number;
  declared_quantity: number;
  declared_value: number;
  stats: Json;
  source_sha256: string;
  rows_digest: string;
  imported_by: string;
  imported_at: string;
};
type AgnePositionRow = {
  company_id: string;
  import_id: string;
  sku: string;
  description: string;
  unit: string;
  quantity: number;
  unit_value: number;
  reported_total: number;
  joined_fields: boolean;
  source_page: number;
  large_flag: boolean;
  negative_flag: boolean;
  zero_cost_flag: boolean;
  arithmetic_flag: boolean;
  review_flag: boolean;
};
type AgneMovementImportRow = {
  id: string;
  company_id: string;
  period_start: string;
  period_end: string;
  page_count: number;
  row_count: number;
  declared_total: number;
  stats: Json;
  source_sha256: string;
  rows_digest: string;
  imported_by: string;
  imported_at: string;
};
type AgneMovementRow = {
  company_id: string;
  import_id: string;
  sku: string;
  description: string;
  first_page: number;
  last_page: number;
  movement_count: number;
  first_date: string;
  last_date: string;
  opening_quantity: number | null;
  closing_quantity: number;
  last_balance: number;
  balance_day_sum: number | null;
  negative_days: number | null;
  zero_days: number | null;
  continuity_errors: number;
  order_errors: number;
  unknown_operations: number;
  sale_quantity: number;
  return_quantity: number;
  reversal_quantity: number;
  entry_quantity: number;
};
type AgneSalesImportRow = {
  id: string;
  company_id: string;
  period_start: string;
  period_end: string;
  row_count: number;
  summary: Json;
  row_sums: Json;
  stats: Json;
  source_sha256: string;
  rows_digest: string;
  imported_at: string;
  imported_by: string;
};
type AgneSalesRow = {
  company_id: string;
  import_id: string;
  sku: string;
  description: string;
  gross_sales: number;
  discount: number;
  discount_rate: number;
  returns: number;
  freight: number;
  cost: number;
  result: number;
  result_rate: number;
  customer_count: number;
  avg_ticket: number;
  avg_price: number;
  quantity: number;
  net_sales: number;
  source_row: number;
  abc_class: "A" | "B" | "C" | "N";
  abc_rank: number;
};
type AgneStockImportRow = AgneImportRow & {
  page_dates: string[];
  store_code: string;
  store_name: string;
  reported_quantity: number;
  reported_cost: number;
  reported_wholesale: number;
  reported_retail: number;
  rows_quantity: number;
  rows_cost: number;
  rows_wholesale: number;
  rows_retail: number;
  positive_count: number;
  negative_count: number;
  zero_count: number;
  positive_zero_cost_count: number;
  joined_reference_count: number;
};
type AgneStockRow = {
  company_id: string;
  import_id: string;
  sku: string;
  description: string;
  reference: string | null;
  reference_joined: boolean;
  barcode: string | null;
  unit: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  wholesale_price: number;
  total_wholesale: number;
  retail_price: number;
  total_retail: number;
  flag: string;
  source_page: number;
};
type AgneSupplierImportRow = AgneImportRow & { report_date: string };
type AgneSupplierRow = {
  company_id: string;
  import_id: string;
  code: string;
  name: string;
  person_type: "legal" | "natural" | null;
  document_kind: "cnpj" | "cpf" | "none";
  cnpj: string | null;
  cnpj_valid: boolean | null;
  status: "active" | "inactive";
  source_page: number;
  printed_page: number;
};
type AgneProductRow = {
  company_id: string;
  import_id: string;
  sku: string;
  barcode: string | null;
  description: string;
  ncm: string;
  cest: string | null;
  st_flag: "S" | "N";
  icms_rate: number;
  mva_rate: number;
  base_reduction: number;
  last_purchase: number;
  real_cost: number;
  sale_price: number;
  source_page: number;
};
type FiscalCatalogTable<Row extends FiscalCatalogBase> = {
  Row: Row;
  Insert: Omit<Row, "id" | "created_at" | "updated_at">;
  Update: Partial<Omit<Row, "company_id" | "id" | "created_at" | "updated_at">>;
  Relationships: [];
};

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      fiscal_suppliers: FiscalCatalogTable<FiscalSupplierRow>;
      fiscal_products: FiscalCatalogTable<FiscalProductRow>;
      fiscal_supplier_product_links: {
        Row: SupplierLinkRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_position_imports: {
        Row: AgnePositionImportRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_position_rows: {
        Row: AgnePositionRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_movement_imports: {
        Row: AgneMovementImportRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_movement_rows: {
        Row: AgneMovementRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_sales_imports: {
        Row: AgneSalesImportRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_sales_rows: { Row: AgneSalesRow; Insert: never; Update: never; Relationships: [] };
      fiscal_erp_stock_imports: {
        Row: AgneStockImportRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_stock_rows: { Row: AgneStockRow; Insert: never; Update: never; Relationships: [] };
      fiscal_erp_supplier_imports: {
        Row: AgneSupplierImportRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_supplier_rows: {
        Row: AgneSupplierRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_product_imports: {
        Row: AgneImportRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_erp_product_rows: {
        Row: AgneProductRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_documents: { Row: FiscalDocumentRow; Insert: never; Update: never; Relationships: [] };
      fiscal_document_items: {
        Row: FiscalItemRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      fiscal_document_sources: {
        Row: { company_id: string; document_id: string; xml_text: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };

      audit_logs: {
        Row: {
          action: string;
          company_id: string | null;
          created_at: string;
          details: Json;
          entity: string;
          entity_id: string | null;
          id: string;
          user_id: string | null;
        };
        Insert: {
          action: string;
          company_id?: string | null;
          created_at?: string;
          details?: Json;
          entity: string;
          entity_id?: string | null;
          id?: string;
          user_id?: string | null;
        };
        Update: {
          action?: string;
          company_id?: string | null;
          created_at?: string;
          details?: Json;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          },
        ];
      };
      branches: {
        Row: {
          active: boolean;
          city: string | null;
          cnpj: string;
          company_id: string;
          created_at: string;
          id: string;
          name: string;
          state: string;
        };
        Insert: {
          active?: boolean;
          city?: string | null;
          cnpj: string;
          company_id: string;
          created_at?: string;
          id?: string;
          name: string;
          state: string;
        };
        Update: {
          active?: boolean;
          city?: string | null;
          cnpj?: string;
          company_id?: string;
          created_at?: string;
          id?: string;
          name?: string;
          state?: string;
        };
        Relationships: [
          {
            foreignKeyName: "branches_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          },
        ];
      };
      companies: {
        Row: {
          active: boolean;
          city: string | null;
          cnpj: string;
          created_at: string;
          data_confirmed_at: string | null;
          data_confirmed_by: string | null;
          id: string;
          legal_name: string;
          municipal_registration: string | null;
          state: string;
          state_registration: string | null;
          tax_regime: Database["public"]["Enums"]["tax_regime"];
          trade_name: string | null;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          city?: string | null;
          cnpj: string;
          created_at?: string;
          data_confirmed_at?: string | null;
          data_confirmed_by?: string | null;
          id?: string;
          legal_name: string;
          municipal_registration?: string | null;
          state: string;
          state_registration?: string | null;
          tax_regime: Database["public"]["Enums"]["tax_regime"];
          trade_name?: string | null;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          city?: string | null;
          cnpj?: string;
          created_at?: string;
          data_confirmed_at?: string | null;
          data_confirmed_by?: string | null;
          id?: string;
          legal_name?: string;
          municipal_registration?: string | null;
          state?: string;
          state_registration?: string | null;
          tax_regime?: Database["public"]["Enums"]["tax_regime"];
          trade_name?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      integration_configs: {
        Row: {
          company_id: string;
          configuration: Json;
          created_at: string;
          id: string;
          integration_type: Database["public"]["Enums"]["integration_type"];
          last_sync_at: string | null;
          provider: string;
          status: Database["public"]["Enums"]["integration_status"];
          updated_at: string;
        };
        Insert: {
          company_id: string;
          configuration?: Json;
          created_at?: string;
          id?: string;
          integration_type: Database["public"]["Enums"]["integration_type"];
          last_sync_at?: string | null;
          provider: string;
          status?: Database["public"]["Enums"]["integration_status"];
          updated_at?: string;
        };
        Update: {
          company_id?: string;
          configuration?: Json;
          created_at?: string;
          id?: string;
          integration_type?: Database["public"]["Enums"]["integration_type"];
          last_sync_at?: string | null;
          provider?: string;
          status?: Database["public"]["Enums"]["integration_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "integration_configs_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          active: boolean;
          created_at: string;
          email: string;
          full_name: string | null;
          id: string;
        };
        Insert: {
          active?: boolean;
          created_at?: string;
          email: string;
          full_name?: string | null;
          id: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          email?: string;
          full_name?: string | null;
          id?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          active: boolean;
          branch_id: string | null;
          company_id: string;
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          active?: boolean;
          branch_id?: string | null;
          company_id: string;
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          active?: boolean;
          branch_id?: string | null;
          company_id?: string;
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_roles_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_roles_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      import_agne_position_report: {
        Args: {
          _company_id: string;
          _actor_id: string;
          _source_hash: string;
          _report_company: string;
          _report_cnpj: string;
          _emitted_at: string;
          _page_count: number;
          _summary: Json;
          _rows: Json;
        };
        Returns: Json;
      };
      review_supplier_product_link: {
        Args: {
          _company_id: string;
          _actor_id: string;
          _position_id: string;
          _sku: string;
          _document_id: string;
          _line: number;
          _valid_from: string;
          _valid_until: string;
          _note: string;
        };
        Returns: Json;
      };
      revoke_supplier_product_link: {
        Args: { _company_id: string; _actor_id: string; _id: string; _note: string };
        Returns: Json;
      };
      supplier_product_link_candidates: {
        Args: {
          _company_id: string;
          _position_id: string;
          _sku: string;
          _issuer_cnpj: string;
          _supplier_code: string;
          _cfop: string;
          _start: string;
          _end: string;
        };
        Returns: Json;
      };
      supplier_product_history: {
        Args: {
          _company_id: string;
          _position_id: string;
          _sku: string;
          _start: string;
          _end: string;
        };
        Returns: Json;
      };
      fiscal_supplier_rtc_summary: {
        Args: { _company_id: string; _period: string; _issuer_cnpj: string | null; _page: number };
        Returns: Json;
      };
      agne_position_invoice_evidence: {
        Args: {
          _company_id: string;
          _position_id: string;
          _sku: string;
          _issuer_cnpj: string;
          _supplier_code: string;
          _cfop: string;
          _start: string;
          _end: string;
        };
        Returns: Json;
      };
      agne_position_movement_review: {
        Args: { _company_id: string; _position_id: string; _movement_id: string };
        Returns: Json;
      };
      import_agne_movement_report: {
        Args: {
          _company_id: string;
          _actor_id: string;
          _source_hash: string;
          _period_start: string;
          _period_end: string;
          _page_count: number;
          _declared_total: number;
          _rows: Json;
        };
        Returns: Json;
      };
      agne_movement_sales_review: {
        Args: { _company_id: string; _movement_id: string; _sales_id: string };
        Returns: Json;
      };
      import_agne_sales_report: {
        Args: {
          _company_id: string;
          _actor_id: string;
          _source_hash: string;
          _period_start: string;
          _period_end: string;
          _summary: Json;
          _rows: Json;
        };
        Returns: Json;
      };
      agne_sales_abc: { Args: { _company_id: string; _sales_id: string }; Returns: Json };
      agne_sales_catalog_coverage: {
        Args: { _company_id: string; _sales_id: string; _product_id: string };
        Returns: Json;
      };
      agne_sales_stock_review: {
        Args: { _company_id: string; _sales_id: string; _stock_id: string };
        Returns: Json;
      };
      import_agne_stock_report: {
        Args: {
          _company_id: string;
          _actor_id: string;
          _source_hash: string;
          _report_company: string;
          _page_count: number;
          _page_dates: Json;
          _summary: Json;
          _rows: Json;
        };
        Returns: Json;
      };
      agne_stock_catalog_coverage: {
        Args: { _company_id: string; _stock_id: string; _product_id: string };
        Returns: Json;
      };
      import_agne_supplier_report: {
        Args: {
          _company_id: string;
          _actor_id: string;
          _source_hash: string;
          _report_company: string;
          _report_date: string;
          _page_count: number;
          _rows: Json;
        };
        Returns: Json;
      };
      import_agne_product_report: {
        Args: {
          _company_id: string;
          _actor_id: string;
          _source_hash: string;
          _report_company: string;
          _page_count: number;
          _rows: Json;
        };
        Returns: Json;
      };
      can_import_fiscal_nfe: { Args: { _company_id: string }; Returns: boolean };
      import_fiscal_nfe: {
        Args: { _company_id: string; _actor_id: string; _xml: string; _data: Json };
        Returns: Json;
      };
      fiscal_document_summary: { Args: { _company_id: string; _period: string }; Returns: Json };
      fiscal_document_summary_direction: {
        Args: { _company_id: string; _period: string; _direction: "received" | "issued" };
        Returns: Json;
      };

      can_provision_company_member: { Args: { _company_id: string }; Returns: boolean };
      can_provision_company_member_v2: { Args: { _company_id: string }; Returns: boolean };
      replace_company_member_roles: {
        Args: {
          _company_id: string;
          _user_id: string;
          _expected_roles: Database["public"]["Enums"]["app_role"][];
          _roles: Database["public"]["Enums"]["app_role"][];
        };
        Returns: number;
      };
      set_company_member_active: {
        Args: { _company_id: string; _user_id: string; _active: boolean };
        Returns: number;
      };
      has_company_role: {
        Args: {
          _company_id: string;
          _roles: Database["public"]["Enums"]["app_role"][];
        };
        Returns: boolean;
      };
      is_company_member: { Args: { _company_id: string }; Returns: boolean };
      shares_company_with: { Args: { _other: string }; Returns: boolean };
    };
    Enums: {
      app_role:
        "admin" | "diretoria" | "fiscal" | "compras" | "financeiro" | "comercial" | "auditor";
      integration_status: "nao_configurada" | "em_configuracao" | "ativa" | "inativa" | "erro";
      integration_type: "erp" | "adquirente" | "documento_fiscal" | "conciliacao";
      tax_regime: "simples_nacional" | "lucro_presumido" | "lucro_real";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "diretoria", "fiscal", "compras", "financeiro", "comercial", "auditor"],
      integration_status: ["nao_configurada", "em_configuracao", "ativa", "inativa", "erro"],
      integration_type: ["erp", "adquirente", "documento_fiscal", "conciliacao"],
      tax_regime: ["simples_nacional", "lucro_presumido", "lucro_real"],
    },
  },
} as const;
